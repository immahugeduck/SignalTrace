import { getOpenCellIdApiKey } from '@/services/apiKeys';
import { CellReading, TowerLookupResult } from '@/types';

const REQUEST_TIMEOUT_MS = 8000;

interface OpenCellIdResponse {
  lat?: number;
  lon?: number;
  range?: number;
  error?: string;
  code?: number;
}

export async function fetchTowerFromOpenCellId(
  reading: CellReading,
): Promise<TowerLookupResult> {
  const key = (await getOpenCellIdApiKey()).trim();
  if (!key) {
    return { status: 'not_configured' };
  }

  if (reading.mcc == null || reading.mnc == null || reading.cid == null) {
    return { status: 'error', error: 'Incomplete cell identity' };
  }

  const lac = reading.lac ?? reading.tac;
  if (lac == null) {
    return { status: 'error', error: 'Missing LAC/TAC' };
  }

  const params = new URLSearchParams({
    key,
    mcc: String(reading.mcc),
    mnc: String(reading.mnc),
    lac: String(lac),
    cellid: String(reading.cid),
    format: 'json',
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`https://opencellid.org/cell/get?${params.toString()}`, {
      signal: controller.signal,
    });
    if (response.status === 404) {
      return { status: 'not_found' };
    }
    if (!response.ok) {
      return { status: 'error', error: `OpenCellID HTTP ${response.status}` };
    }

    const payload = (await response.json()) as OpenCellIdResponse;
    if (typeof payload.lat === 'number' && typeof payload.lon === 'number') {
      const now = Date.now();
      return {
        status: 'resolved',
        tower: {
          cid: reading.cid,
          lac,
          mcc: reading.mcc,
          mnc: reading.mnc,
          latitude: payload.lat,
          longitude: payload.lon,
          rangeMeters: payload.range,
          source: 'OpenCellID',
          firstSeenAt: now,
          lastSeenAt: now,
          confidence: 0.85,
        },
      };
    }

    // OpenCellID returns { error: "Cell not found", code: 1 } for unknown towers.
    if (payload.code === 1 || payload.error?.toLowerCase().includes('not found')) {
      return { status: 'not_found' };
    }

    return { status: 'error', error: payload.error ?? 'Unexpected OpenCellID response' };
  } catch (err) {
    const timedOut = controller.signal.aborted;
    return {
      status: 'error',
      error: timedOut
        ? 'OpenCellID request timed out'
        : err instanceof Error
          ? err.message
          : 'OpenCellID request failed',
    };
  } finally {
    clearTimeout(timer);
  }
}
