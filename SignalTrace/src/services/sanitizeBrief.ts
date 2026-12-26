import {
  BleDevice,
  CellReading,
  NetworkFinding,
  NetworkInfo,
  PingResult,
  SpeedRun,
  TrafficAnomaly,
  WifiAccessPoint,
  BaselineStats,
  DetectionEvent,
} from '@/types';
import { summarizeSpeedRuns } from '@/services/speedHistory';
import { distinctCellReadings, distinctRadios } from '@/services/cellIdentity';

export interface SanitizedBriefPayload {
  schemaVersion: 3;
  detections: {
    baselineKnownTowers: number;
    baselineReadings: number;
    totalEvents: number;
    countsByKind: Record<string, number>;
  };
  cells: {
    /** Distinct usable cells/sectors in the latest scan (not accumulated scan history). */
    count: number;
    radios: string[];
    ghostFlagCount: number;
    strongestRsrp?: number;
  };
  wifi: {
    apCount: number;
    bands: string[];
    securityCounts: Record<string, number>;
    hiddenCount: number;
    duplicateSsidGroups: number;
  };
  bluetooth: {
    deviceCount: number;
    namedCount: number;
  };
  traffic: {
    anomalyCount: number;
    severities: string[];
  };
  network: {
    connectionType: string;
    isConnected: boolean | null;
    isVpn: boolean;
    latencyMs?: number;
    jitterMs?: number;
    findingRiskCount: number;
    findingCautionCount: number;
    speedRunCount: number;
    latestDownloadMbps?: number;
    latestUploadMbps?: number;
    avgDownloadMbps?: number;
    avgUploadMbps?: number;
  };
}

export function sanitizeBriefInput(input: {
  cells: CellReading[];
  ghostFlagCount: number;
  wifi: WifiAccessPoint[];
  ble: BleDevice[];
  anomalies: TrafficAnomaly[];
  network: NetworkInfo;
  ping: PingResult | null;
  findings: NetworkFinding[];
  speedRuns: SpeedRun[];
  detectionEvents: DetectionEvent[];
  baseline: BaselineStats;
}): SanitizedBriefPayload {
  const securityCounts: Record<string, number> = {};
  const ssidCounts = new Map<string, number>();
  for (const ap of input.wifi) {
    securityCounts[ap.security] = (securityCounts[ap.security] ?? 0) + 1;
    if (ap.ssid !== '(hidden)') {
      ssidCounts.set(ap.ssid, (ssidCounts.get(ap.ssid) ?? 0) + 1);
    }
  }
  const distinctCells = distinctCellReadings(input.cells);
  const rsrps = distinctCells
    .map((c) => c.rsrp)
    .filter((n): n is number => typeof n === 'number');

  const speedSummary = summarizeSpeedRuns(input.speedRuns);

  return {
    schemaVersion: 3,
    detections: {
      baselineKnownTowers: input.baseline.knownTowers,
      baselineReadings: input.baseline.totalReadings,
      totalEvents: input.detectionEvents.length,
      countsByKind: input.detectionEvents.reduce<Record<string, number>>((acc, e) => {
        acc[e.kind] = (acc[e.kind] ?? 0) + 1;
        return acc;
      }, {}),
    },
    cells: {
      count: distinctCells.length,
      radios: distinctRadios(distinctCells),
      ghostFlagCount: input.ghostFlagCount,
      strongestRsrp: rsrps.length ? Math.max(...rsrps) : undefined,
    },
    wifi: {
      apCount: input.wifi.length,
      bands: [...new Set(input.wifi.map((a) => a.band))],
      securityCounts,
      hiddenCount: input.wifi.filter((a) => a.ssid === '(hidden)').length,
      duplicateSsidGroups: [...ssidCounts.values()].filter((n) => n > 1).length,
    },
    bluetooth: {
      deviceCount: input.ble.length,
      namedCount: input.ble.filter((d) => Boolean(d.name)).length,
    },
    traffic: {
      anomalyCount: input.anomalies.length,
      severities: [...new Set(input.anomalies.map((a) => a.severity))],
    },
    network: {
      connectionType: input.network.type,
      isConnected: input.network.isConnected,
      isVpn: input.network.isVpn,
      latencyMs: input.ping?.latencyMs,
      jitterMs: input.ping?.jitterMs,
      findingRiskCount: input.findings.filter((f) => f.level === 'risk').length,
      findingCautionCount: input.findings.filter((f) => f.level === 'caution').length,
      speedRunCount: input.speedRuns.length,
      latestDownloadMbps: speedSummary ? Number(speedSummary.latest.downloadMbps.toFixed(1)) : undefined,
      latestUploadMbps: speedSummary ? Number(speedSummary.latest.uploadMbps.toFixed(1)) : undefined,
      avgDownloadMbps: speedSummary?.avgDownload,
      avgUploadMbps: speedSummary?.avgUpload,
    },
  };
}

export function localBrief(payload: SanitizedBriefPayload): string {
  const netLines: string[] = [
    `Network: ${payload.network.connectionType} (${payload.network.isConnected ? 'online' : 'offline'}), VPN ${payload.network.isVpn ? 'active' : 'off'}.`,
  ];
  if (payload.network.latencyMs != null) {
    netLines.push(
      `Latency: ${payload.network.latencyMs} ms (jitter ${payload.network.jitterMs ?? 0} ms).`,
    );
  }
  if (payload.network.speedRunCount > 0) {
    netLines.push(
      `Speed (${payload.network.speedRunCount} saved run(s)): latest ${payload.network.latestDownloadMbps} Mbps down / ${payload.network.latestUploadMbps} Mbps up (avg ${payload.network.avgDownloadMbps} / ${payload.network.avgUploadMbps} Mbps).`,
    );
  } else {
    netLines.push('Speed: no saved speed tests yet (run one in the Network tab).');
  }

  return [
    'On-device brief (no raw identifiers left this phone).',
    `Cells: ${payload.cells.count} distinct visible cell(s) in the latest scan, radios ${payload.cells.radios.join(', ') || 'none'}.`,
    payload.cells.ghostFlagCount
      ? `Ghost heuristics flagged ${payload.cells.ghostFlagCount} reading(s). That is a lead, not proof of a stingray.`
      : 'No ghost-tower heuristic flags in the current window.',
    `Wi-Fi: ${payload.wifi.apCount} APs. Security mix: ${JSON.stringify(payload.wifi.securityCounts)}.`,
    payload.wifi.securityCounts.open || payload.wifi.securityCounts.weak
      ? 'Open or weak encryption APs are present. Prefer WPA2/WPA3 for anything you join.'
      : 'No open/WEP/TKIP APs in this sweep.',
    payload.wifi.duplicateSsidGroups
      ? `${payload.wifi.duplicateSsidGroups} SSID name(s) appeared on more than one BSSID. Could be mesh, extender, or a lookalike network.`
      : 'No duplicate SSID groups in this sweep.',
    `Bluetooth: ${payload.bluetooth.deviceCount} advertisements (${payload.bluetooth.namedCount} named).`,
    `Traffic anomalies: ${payload.traffic.anomalyCount}.`,
    ...netLines,
    `Local baseline: ${payload.detections.baselineKnownTowers} known tower(s) from ${payload.detections.baselineReadings} reading(s).`,
    payload.detections.totalEvents
      ? `Detection log: ${payload.detections.totalEvents} event(s) — ${Object.entries(payload.detections.countsByKind)
          .map(([kind, n]) => `${kind.replace(/_/g, ' ')}: ${n}`)
          .join(', ')}. These are leads, not proof.`
      : 'Detection log: no new-tower, downgrade, handoff-latency, LAC/TAC, or signal-drop events.',
    'Next checks: Location On before Wi-Fi/cell scans; ignore one-off RSSI jumps; do not treat BLE names as identity.',
  ].join('\n');
}
