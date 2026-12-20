import { DnsRecord, DnsResult, PingResult, ProbeResult } from '@/types';

const DNS_TIMEOUT_MS = 8000;
const PING_SAMPLE_TIMEOUT_MS = 4000;

function cleanHost(input: string): string {
  return input
    .trim()
    .replace(/^[a-z]+:\/\//i, '')
    .replace(/\/.*$/, '')
    .replace(/\s+/g, '');
}

const DNS_TYPE_CODE: Record<number, 'A' | 'AAAA'> = { 1: 'A', 28: 'AAAA' };

function createTimedSignal(timeoutMs: number, externalSignal?: AbortSignal): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onAbort, { once: true });
    }
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onAbort);
    },
  };
}

export async function dnsLookup(input: string, signal?: AbortSignal): Promise<DnsResult> {
  const host = cleanHost(input);
  if (!host) {
    throw new Error('Enter a valid hostname to look up.');
  }

  const start = Date.now();
  const records: DnsRecord[] = [];
  const timed = createTimedSignal(DNS_TIMEOUT_MS, signal);

  try {
    for (const type of ['A', 'AAAA'] as const) {
      const res = await fetch(
        `https://dns.google/resolve?name=${encodeURIComponent(host)}&type=${type}`,
        {
          headers: { accept: 'application/dns-json' },
          cache: 'no-store',
          signal: timed.signal,
        },
      );
      if (!res.ok) {
        throw new Error(`DNS resolver returned HTTP ${res.status}`);
      }
      const json = (await res.json()) as {
        Answer?: { type: number; data: string; TTL: number }[];
      };
      for (const ans of json.Answer ?? []) {
        const mapped = DNS_TYPE_CODE[ans.type];
        if (mapped) {
          records.push({ type: mapped, data: ans.data, ttl: ans.TTL });
        }
      }
    }
  } finally {
    timed.cleanup();
  }

  return { host, records, ms: Date.now() - start, resolved: records.length > 0 };
}

export async function quickPing(samples = 4, signal?: AbortSignal): Promise<PingResult | null> {
  const times: number[] = [];
  try {
    for (let i = 0; i < samples; i++) {
      if (signal?.aborted) {
        return null;
      }
      const timed = createTimedSignal(PING_SAMPLE_TIMEOUT_MS, signal);
      try {
        const start = Date.now();
        await fetch('https://speed.cloudflare.com/__down?bytes=0', {
          cache: 'no-store',
          signal: timed.signal,
        });
        times.push(Date.now() - start);
      } finally {
        timed.cleanup();
      }
    }
  } catch {
    return null;
  }

  if (times.length === 0) {
    return null;
  }

  const useful = times.length > 1 ? times.slice(1) : times;
  const avg = useful.reduce((a, b) => a + b, 0) / useful.length;
  const jitter = useful.reduce((a, b) => a + Math.abs(b - avg), 0) / useful.length;
  return {
    latencyMs: Math.round(Math.min(...useful)),
    jitterMs: Math.round(jitter),
  };
}

export async function probeHost(input: string, timeoutMs = 8000): Promise<ProbeResult> {
  const host = cleanHost(input);
  if (!host) {
    return { host: '', reachable: false, ms: null, error: 'Enter a valid host or URL.' };
  }
  const url = /^https?:\/\//i.test(input.trim()) ? input.trim() : `https://${host}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const start = Date.now();

  try {
    const res = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    return { host, reachable: true, ms: Date.now() - start, status: res.status };
  } catch {
    const aborted = controller.signal.aborted;
    return {
      host,
      reachable: false,
      ms: aborted ? null : Date.now() - start,
      error: aborted ? 'Timed out' : 'No response',
    };
  } finally {
    clearTimeout(timer);
  }
}
