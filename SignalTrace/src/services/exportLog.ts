import { Share } from 'react-native';
import { useNetworkStore } from '@/store/useNetworkStore';
import { useTrafficStore } from '@/store/useTrafficStore';
import { BaselineStats, DetectionEvent, NetworkFinding, TrafficAnomaly } from '@/types';
import { SanitizedBriefPayload } from '@/services/sanitizeBrief';
import { BUILD_SHA, BUILD_TIME_UTC } from '@/buildInfo';
import { loadLastSpeedError } from '@/services/speedDiagnostics';

export interface ExportInput {
  events: DetectionEvent[];
  baseline: BaselineStats;
  brief?: SanitizedBriefPayload;
  briefText?: string | null;
  /** Real traffic anomalies currently recorded on this phone. */
  anomalies?: TrafficAnomaly[];
  /** Real network diagnostic findings currently computed on this phone. */
  findings?: NetworkFinding[];
  /** Last speed-test failure message recorded on this phone, if any. */
  lastSpeedError?: string | null;
}

function formatEvent(event: DetectionEvent): string {
  const trusted = event.trusted ? ' (trusted by you)' : '';
  return `[${new Date(event.timestamp).toLocaleString()}] ${event.severity.toUpperCase()} · ${event.title}${trusted}
  ${event.detail}`;
}

function detectionCounts(events: DetectionEvent[], baseline: BaselineStats) {
  return {
    baselineKnownTowers: baseline.knownTowers,
    baselineReadings: baseline.totalReadings,
    totalEvents: events.length,
    countsByKind: events.reduce<Record<string, number>>((acc, e) => {
      acc[e.kind] = (acc[e.kind] ?? 0) + 1;
      return acc;
    }, {}),
  };
}

/**
 * Builds a plain-text + JSON export of the real on-device detection log (and brief, if generated).
 * brief.detections is always re-derived from the live merged event log at export time, so a brief
 * generated before background events were merged can never disagree with the exported log.
 * Traffic anomaly and network caution/risk details are included (local share only; nothing is uploaded).
 */
export function buildExportText({ events, baseline, brief, briefText, anomalies, findings, lastSpeedError }: ExportInput): string {
  const flaggedFindings = (findings ?? []).filter((f) => f.level === 'caution' || f.level === 'risk');
  const lines: string[] = [
    `SignalTrace export · build ${BUILD_SHA}`,
    `Generated ${new Date().toLocaleString()}`,
    `Build time (UTC): ${BUILD_TIME_UTC}`,
    '',
    `Local baseline: ${baseline.knownTowers} known tower(s), ${baseline.groups} group(s), ${baseline.totalReadings} reading(s).`,
    '',
    `Detection event log (${events.length})`,
  ];
  if (events.length === 0) {
    lines.push('  No detection events logged.');
  } else {
    events.forEach((e) => lines.push(formatEvent(e)));
  }

  if (anomalies) {
    lines.push('', `Traffic anomalies (${anomalies.length})`);
    if (anomalies.length === 0) {
      lines.push('  No traffic anomalies recorded.');
    } else {
      anomalies.forEach((a) =>
        lines.push(
          `[${new Date(a.timestamp).toLocaleString()}] ${a.severity.toUpperCase()} · ${a.title}`,
          `  ${a.detail}`,
        ),
      );
    }
  }

  if (findings) {
    lines.push('', `Network cautions / risks (${flaggedFindings.length})`);
    if (flaggedFindings.length === 0) {
      lines.push('  No network cautions or risks in the latest diagnostics.');
    } else {
      flaggedFindings.forEach((f) => lines.push(`${f.level.toUpperCase()} · ${f.title}`, `  ${f.detail}`));
    }
  }

  if (lastSpeedError !== undefined) {
    lines.push('', 'Last speed test error');
    lines.push(lastSpeedError ? `  ${lastSpeedError}` : '  None recorded.');
  }

  const syncedBrief = brief
    ? { ...brief, detections: detectionCounts(events, baseline) }
    : undefined;

  if (briefText) {
    lines.push('', 'Brief', briefText);
  }
  lines.push(
    '',
    'JSON',
    JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        buildSha: BUILD_SHA,
        buildTimeUtc: BUILD_TIME_UTC,
        baseline,
        events,
        ...(anomalies ? { trafficAnomalies: anomalies } : {}),
        ...(findings ? { networkFindings: flaggedFindings } : {}),
        ...(lastSpeedError !== undefined ? { lastSpeedError } : {}),
        ...(syncedBrief ? { brief: syncedBrief } : {}),
      },
      null,
      2,
    ),
  );
  return lines.join('\n');
}

export async function shareLog(input: ExportInput): Promise<void> {
  // Always include the real traffic anomalies and network findings recorded on this phone,
  // even if a caller forgets to pass them, so the export can never silently drop them.
  // Saved speed runs / last error live on disk; load them so the brief count and diagnostics
  // are right even if the Network tab was never opened in this session.
  await useNetworkStore.getState().loadHistory().catch(() => undefined);
  const storedError =
    useNetworkStore.getState().lastSpeedError ?? (await loadLastSpeedError().catch(() => null));
  const complete: ExportInput = {
    ...input,
    anomalies: input.anomalies ?? useTrafficStore.getState().anomalies,
    findings: input.findings ?? useNetworkStore.getState().findings,
    lastSpeedError: input.lastSpeedError !== undefined ? input.lastSpeedError : storedError,
  };
  await Share.share(
    { title: 'SignalTrace log', message: buildExportText(complete) },
    { dialogTitle: 'Share / Export SignalTrace log' },
  );
}
