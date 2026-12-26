import { getWigleApiToken } from '@/services/apiKeys';
import { CellReading, TowerLookupResult } from '@/types';

const REQUEST_TIMEOUT_MS = 8000;

interface WigleResult {
  lat?: number;
  trilat?: number;
  lon?: number;
  trilong?: number;
}

interface WiglePayload {
  success?: boolean;
  message?: string;
  results?: WigleResult[];
}

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function encodeBase64(input: string): string {
  let out = '';
  let i = 0;
  while (i < input.length) {
    const a = input.charCodeAt(i++) & 0xff;
    const hasB = i < input.length;
    const b = hasB ? input.charCodeAt(i++) & 0xff : 0;
    const hasC = i < input.length;
    const c = hasC ? input.charCodeAt(i++) & 0xff : 0;
    const triple = (a << 16) | (b << 8) | c;
    out += B64_CHARS[(triple >> 18) & 0x3f];
    out += B64_CHARS[(triple >> 12) & 0x3f];
    out += hasB ? B64_CHARS[(triple >> 6) & 0x3f] : '=';
    out += hasC ? B64_CHARS[triple & 0x3f] : '=';
  }
  return out;
}

/**
 * Accepts either WiGLE's pre-encoded token ("Encoded for use"), a "Basic <token>"
 * string, or a raw "apiName:apiToken" pair and returns the Authorization header
 * value, or null if the token is empty/placeholder.
 */
function buildAuthHeader(rawToken: string): string | null {
  const trimmed = rawToken.trim();
  if (!trimmed || trimmed.startsWith('base64(')) {
    return null;
  }
  if (/^Basic\s+/i.test(trimmed)) {
    const token = trimmed.replace(/^Basic\s+/i, '').trim();
    return token ? `Basic ${token}` : null;
  }
  if (trimmed.includes(':')) {
    return `Basic ${encodeBase64(trimmed)}`;
  }
  return `Basic ${trimmed}`;
}

export async function fetchTowerFromWigle(
  reading: CellReading,
): Promise<TowerLookupResult> {
  const authHeader = buildAuthHeader(await getWigleApiToken());
  if (!authHeader) {
    return { status: 'not_configured' };
  }

  if (reading.mcc == null || reading.mnc == null || reading.cid == null) {
    return { status: 'error', error: 'Incomplete cell identity' };
  }

  const lac = reading.lac ?? reading.tac;
  if (lac == null) {
    return { status: 'error', error: 'Missing LAC/TAC' };
  }

  // WiGLE /api/v2/cell/search parameters (from WiGLE OpenAPI spec):
  //   cell_op  = MCC + MNC operator code (e.g. 310410)
  //   cell_net = LAC / TAC
  //   cell_id  = Cell ID
  const cellOp = `${reading.mcc}${String(reading.mnc).padStart(2, '0')}`;
  const params = new URLSearchParams({
    cell_op: cellOp,
    cell_net: String(lac),
    cell_id: String(reading.cid),
    resultsPerPage: '1',
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(
      `https://api.wigle.net/api/v2/cell/search?${params.toString()}`,
      {
        headers: {
          Authorization: authHeader,
          Accept: 'application/json',
        },
        signal: controller.signal,
      },
    );

    if (!response.ok) {
      return { status: 'error', error: `WiGLE HTTP ${response.status}` };
    }

    const payload = (await response.json()) as WiglePayload;
    if (payload.success === false) {
      return { status: 'error', error: payload.message ?? 'WiGLE rejected the query' };
    }

    const top = payload.results?.[0];
    const lat = top?.lat ?? top?.trilat;
    const lon = top?.lon ?? top?.trilong;

    if (typeof lat !== 'number' || typeof lon !== 'number') {
      return { status: 'not_found' };
    }

    const now = Date.now();
    return {
      status: 'resolved',
      tower: {
        cid: reading.cid,
        lac,
        mcc: reading.mcc,
        mnc: reading.mnc,
        latitude: lat,
        longitude: lon,
        source: 'WiGLE',
        firstSeenAt: now,
        lastSeenAt: now,
        confidence: 0.75,
      },
    };
  } catch (err) {
    const timedOut = controller.signal.aborted;
    return {
      status: 'error',
      error: timedOut
        ? 'WiGLE request timed out'
        : err instanceof Error
          ? err.message
          : 'WiGLE request failed',
    };
  } finally {
    clearTimeout(timer);
  }
}
