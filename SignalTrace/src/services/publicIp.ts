import { PublicIpInfo } from '@/types';

const REQUEST_TIMEOUT_MS = 8000;

interface IpWhoResponse {
  success?: boolean;
  message?: string;
  ip?: string;
  type?: string;
  city?: string;
  region?: string;
  country?: string;
  country_code?: string;
  connection?: {
    isp?: string;
    org?: string;
    asn?: number;
  };
  timezone?: {
    id?: string;
  };
}

export async function fetchPublicIp(): Promise<PublicIpInfo> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch('https://ipwho.is/', {
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Public IP lookup returned HTTP ${res.status}`);
    }
    const j = (await res.json()) as IpWhoResponse;
    if (!j || j.success === false) {
      throw new Error(j?.message ?? 'Public IP lookup failed');
    }
    return {
      ip: j.ip ?? 'Unknown',
      type: j.type ?? 'Unknown',
      city: j.city ?? 'Unknown',
      region: j.region ?? 'Unknown',
      country: j.country ?? 'Unknown',
      countryCode: j.country_code ?? '',
      isp: j.connection?.isp ?? 'Unknown',
      org: j.connection?.org ?? j.connection?.isp ?? 'Unknown',
      asn: j.connection?.asn ? `AS${j.connection.asn}` : 'Unknown',
      timezone: j.timezone?.id ?? 'Unknown',
    };
  } catch (err) {
    if (controller.signal.aborted) {
      throw new Error('Public IP lookup timed out');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
