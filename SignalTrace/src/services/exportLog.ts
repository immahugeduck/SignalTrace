import { Share } from 'react-native';
import { BaselineStats, DetectionEvent } from '@/types';

export interface ExportInput {
  events: DetectionEvent[];
  baseline: BaselineStats;
  brief?: unknown;
  briefText?: string | null;
}

function formatEvent(event: DetectionEvent): string {
  return `[${new Date(event.timestamp).toLocaleString()}] ${event.severity.toUpperCase()} · ${event.title}\n  ${event.detail}`;
}

/** Builds a plain-text + JSON export of the real on-device detection log (and brief, if generated). */
export function buildExportText({ events, baseline, brief, briefText }: ExportInput): string {
  const lines: string[] = [
    'SignalTrace export',
    `Generated ${new Date().toLocaleString()}`,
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
  if (briefText) {
    lines.push('', 'Brief', briefText);
  }
  lines.push(
    '',
    'JSON',
    JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        baseline,
        events,
        ...(brief ? { brief } : {}),
      },
      null,
      2,
    ),
  );
  return lines.join('\n');
}

export async function shareLog(input: ExportInput): Promise<void> {
  await Share.share(
    { title: 'SignalTrace log', message: buildExportText(input) },
    { dialogTitle: 'Share / Export SignalTrace log' },
  );
}
