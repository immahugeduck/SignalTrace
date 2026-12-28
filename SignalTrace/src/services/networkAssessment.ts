import { NetworkFinding, NetworkInfo, PingResult, PublicIpInfo, StatusLevel } from '@/types';

export function buildNetworkFindings(
  net: NetworkInfo,
  pub: PublicIpInfo | null,
  ping: PingResult | null,
): NetworkFinding[] {
  const findings: NetworkFinding[] = [];

  if (net.isAirplaneMode) {
    findings.push({
      id: 'airplane',
      title: 'Airplane mode is on',
      detail: 'Wireless radios are disabled by the system.',
      level: 'caution',
    });
  }

  if (net.isConnected === false) {
    findings.push({
      id: 'offline',
      title: 'No network connection',
      detail: 'This device is currently offline.',
      level: 'risk',
    });
  } else if (net.isConnected && net.isInternetReachable === false) {
    findings.push({
      id: 'no-internet',
      title: 'Connected without internet reachability',
      detail: 'Local link is up, but external internet access is not reachable.',
      level: 'risk',
    });
  } else if (net.isConnected) {
    findings.push({
      id: 'online',
      title: `Connected via ${net.type}`,
      detail: net.ipAddress ? `Local IP ${net.ipAddress}` : 'Active network link.',
      level: 'secure',
    });
  }

  if (ping) {
    // ~30 ms of jitter is where voice and video calls commonly start to break up.
    const highJitter = ping.jitterMs >= 30;
    const latencyLevel: StatusLevel =
      ping.latencyMs < 60 ? 'secure' : ping.latencyMs < 150 ? 'caution' : 'risk';
    const level: StatusLevel = latencyLevel === 'secure' && highJitter ? 'caution' : latencyLevel;
    findings.push({
      id: 'latency',
      title: `Latency ${ping.latencyMs} ms · jitter ${ping.jitterMs} ms`,
      detail: (
        latencyLevel === 'secure'
          ? 'Responsive connection for calls, streaming, and real-time traffic.'
          : latencyLevel === 'caution'
            ? 'Moderate latency; real-time apps may feel slightly sluggish.'
            : 'High latency detected.'
      ).concat(highJitter ? ' High jitter: calls and video may be choppy even when speed looks fine.' : ''),
      level,
    });
  }

  const isWifi = net.type.toLowerCase() === 'wifi';
  findings.push(
    net.isVpn
      ? {
          id: 'vpn-on',
          title: 'VPN active',
          detail: 'Traffic is routed through a VPN tunnel.',
          level: 'secure',
        }
      : {
          id: 'vpn-off',
          title: 'No VPN detected',
          detail: isWifi
            ? 'On Wi-Fi without a VPN. Consider a VPN on untrusted networks.'
            : 'No VPN tunnel is active.',
          level: isWifi ? 'caution' : 'unknown',
        },
  );

  if (pub) {
    findings.push({
      id: 'isp',
      title: pub.isp,
      detail: `Public IP ${pub.ip} · ${pub.city}, ${pub.country}`,
      level: 'secure',
    });
  }

  return findings;
}

export function overallNetworkLevel(findings: NetworkFinding[]): StatusLevel {
  if (findings.some((f) => f.level === 'risk')) {
    return 'risk';
  }
  if (findings.some((f) => f.level === 'caution')) {
    return 'caution';
  }
  if (findings.length > 0) {
    return 'secure';
  }
  return 'unknown';
}
