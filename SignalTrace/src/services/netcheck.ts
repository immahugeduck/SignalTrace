import { DnsRecord, DnsResult, PingResult, ProbeResult } from '@/types';

function cleanHost(input: string): string {
  return input
    .trim()
    .replace(/^[a-z]+:\/\//i, '')
    .replace(/\/.*$/, '')
    .replace(/\s+/g, '');
}

const DNS_TYPE_CODE: Record<number, 'A' | 'AAAA'> = { 1: 'A', 28: 'AAAA' };

export async function dnsLookup(input: string, signal?: AbortSignal): Promise<DnsResult> {
  const host = cleanHost(input);
  const start = Date.now();
  const records: DnsRecord[] = [];

  for (const type of ['A', 'AAAA'] as const) {
    const res = await fetch(
      `https://dns.google/resolve?name=${encodeURIComponent(host)}&type=${type}`,
      {
        headers: { accept: 'application/dns-json' },
        cache: 'no-store',
        signal,
      },
    );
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

  return { host, records, ms: Date.now() - start, resolved: records.length > 0 };
}

export async function quickPing(samples = 4, signal?: AbortSignal): Promise<PingResult | null> {
  const times: number[] = [];
  try {
    for (let i = 0; i < samples; i++) {
      if (signal?.aborted) {
        return null;
      }
      const start = Date.now();
      await fetch('https://speed.cloudflare.com/__down?bytes=0', {
        cache: 'no-store',
        signal,
      });
      times.push(Date.now() - start);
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
