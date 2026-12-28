import { create } from 'zustand';
import { BaselineStats, DetectionEvent, ScanSnapshot } from '@/types';
import { assessGhostTower } from '@/services/ghostDetector';
import { resolveTower, withLookupBudget } from '@/services/towerResolver';
import { scanCellReadings } from '@/services/deviceScanner';
import {
  monitorServingCell,
  pickServingCell,
  resetDetectionMonitor,
  setAsyncEventHandler,
} from '@/services/detectionMonitor';
import {
  appendDetectionEvents,
  assessAndRecordBaseline,
  baselineStats,
  clearDetectionEvents,
  loadBaseline,
  loadDetectionEvents,
  cellMetadata,
  makeEvent,
  trustTower,
  updateDetectionEvent,
  resetBaseline,
  resolveAreaBucket,
} from '@/services/towerBaseline';
import { normalizeScore } from '@/utils/math';
import { consumeBackgroundEvents, syncWatchBaseline } from '@/services/backgroundWatch';
import { isUsableCellReading } from '@/services/cellIdentity';

interface SignalStoreState {
  snapshots: ScanSnapshot[];
  /** Usable cell readings from the most recent scan only (serving + neighbors). */
  latestScan: ScanSnapshot[];
  isScanning: boolean;
  lastError?: string;
  events: DetectionEvent[];
  baseline: BaselineStats;
  downgradeActive: boolean;
  startScan: () => Promise<void>;
  stopScan: () => void;
  loadPersisted: () => Promise<void>;
  resetTowerBaseline: () => Promise<void>;
  clearEvents: () => Promise<void>;
  /** One-tap Trust tower: records the real cell from a new_tower event into the local baseline. */
  trustTowerFromEvent: (eventId: string) => Promise<boolean>;
  /** Trust tower from the map detail card: records the real cell into the local baseline. */
  trustTowerCell: (cell: NonNullable<DetectionEvent['cell']>) => Promise<boolean>;
  /** Merge real events detected by the native Background Watch service into the log. */
  mergeBackgroundEvents: () => Promise<number>;
}

let scanTimer: ReturnType<typeof setInterval> | undefined;
let scanInFlight = false;

export const useSignalStore = create<SignalStoreState>((set, get) => {
  async function scanOnce(): Promise<void> {
    if (scanInFlight) {
      return;
    }
    scanInFlight = true;
    try {
      const currentReadings = (await scanCellReadings()).filter(isUsableCellReading);
      const serving = pickServingCell(currentReadings);

      let baselineReasons: string[] = [];
      let baselineScore = 0;
      if (serving && serving.registered !== false && serving.cid != null) {
        const area = await resolveAreaBucket(serving);
        const assessment = await assessAndRecordBaseline(serving, area);
        baselineReasons = assessment.reasons;
        if (assessment.newTower && assessment.newTowerSeverity !== 'info') {
          baselineScore += 25;
        }
        if (assessment.lacMismatch) {
          baselineScore += 20;
        }
        const newEvents: DetectionEvent[] = [];
        if (assessment.newTower) {
          newEvents.push(
            makeEvent(
              'new_tower',
              assessment.newTowerSeverity ?? 'warning',
              assessment.newTowerSeverity === 'info' ? 'New sector on a known site' : 'Never-before-seen cell ID',
              `CID ${serving.cid} (${serving.radioType}) is not in your local baseline for this area. ${assessment.reasons[0] ?? ''}`.trim(),
              serving.timestamp,
              cellMetadata(serving),
            ),
          );
        }
        if (assessment.lacMismatch) {
          newEvents.push(
            makeEvent(
              'lac_mismatch',
              'warning',
              'Unexpected LAC/TAC',
              `CID ${serving.cid}: ${assessment.reasons.find((r) => r.includes('LAC/TAC')) ?? 'LAC/TAC mismatch'}`,
              serving.timestamp,
            cellMetadata(serving),
            ),
          );
        }
        if (newEvents.length) {
          const events = await appendDetectionEvents(newEvents);
          set({ events });
        }
      }

      const monitor = await monitorServingCell(currentReadings);
      if (monitor.events.length) {
        const events = await appendDetectionEvents(monitor.events);
        set({ events });
      }

      const history = get().snapshots.map((item) => item.reading);
      const enriched = await Promise.all(
        currentReadings.map(async (reading) => {
          const lookup = await withLookupBudget(resolveTower(reading));
          const ghostAssessment = assessGhostTower(reading, history, lookup.tower, lookup.status);
          const isServing = serving != null && reading === serving;
          if (isServing) {
            const extra = [
              ...baselineReasons,
              ...monitor.ghostReasons.map((g) => g.reason),
            ];
            if (extra.length) {
              const add =
                baselineScore + monitor.ghostReasons.reduce((sum, g) => sum + g.score, 0);
              const score = normalizeScore(ghostAssessment.score + add);
              return {
                reading,
                tower: lookup.tower,
                towerLookupStatus: lookup.status,
                ghostAssessment: {
                  score,
                  isLikelyGhost: score >= 60,
                  reasons: [...ghostAssessment.reasons, ...extra],
                },
              };
            }
          }
          return {
            reading,
            tower: lookup.tower,
            towerLookupStatus: lookup.status,
            ghostAssessment,
          };
        }),
      );

      const stats = baselineStats(await loadBaseline());
      set((state) => ({
        snapshots: [...state.snapshots, ...enriched].slice(-250),
        latestScan: enriched,
        lastError: undefined,
        baseline: stats,
        downgradeActive: monitor.downgradeActive,
      }));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to scan signal data.';
      set({ lastError: message });
    } finally {
      scanInFlight = false;
    }
  }

  setAsyncEventHandler(async (events) => {
    const all = await appendDetectionEvents(events);
    set({ events: all });
  });

  return {
    snapshots: [],
    latestScan: [],
    isScanning: false,
    events: [],
    baseline: { knownTowers: 0, groups: 0, totalReadings: 0 },
    downgradeActive: false,
    startScan: async () => {
      if (get().isScanning) {
        return;
      }
      set({ isScanning: true, lastError: undefined });
      await scanOnce();
      // Guard against stopScan() being called while the initial scanOnce() was in flight.
      if (!get().isScanning) {
        return;
      }
      if (scanTimer) {
        clearInterval(scanTimer);
      }
      scanTimer = setInterval(() => {
        void scanOnce();
      }, 5000);
    },
    stopScan: () => {
      if (scanTimer) {
        clearInterval(scanTimer);
        scanTimer = undefined;
      }
      set({ isScanning: false });
    },
    loadPersisted: async () => {
      const [events, baseline] = await Promise.all([loadDetectionEvents(), loadBaseline()]);
      set({ events, baseline: baselineStats(baseline) });
      await get().mergeBackgroundEvents();
    },
    mergeBackgroundEvents: async () => {
      const incoming = await consumeBackgroundEvents();
      if (incoming.length === 0) {
        return 0;
      }
      const existing = await loadDetectionEvents();
      const seen = new Set(existing.map((e) => e.id));
      const fresh = incoming.filter((e) => !seen.has(e.id));
      if (fresh.length === 0) {
        return 0;
      }
      const all = await appendDetectionEvents(fresh);
      set({ events: all });
      return fresh.length;
    },
    trustTowerFromEvent: async (eventId) => {
    await get().mergeBackgroundEvents();
    const events = await loadDetectionEvents();
    const event = events.find((e) => e.id === eventId);
    if (!event || event.kind !== 'new_tower') {
      return false;
    }
    const cell = event.cell ?? parseCellFromDetail(event.detail);
    if (!cell || cell.cid == null) {
      return false;
    }
    const stats = await trustTower(cell);
    const updated = await updateDetectionEvent(eventId, {
      trusted: true,
      severity: 'info',
      cell,
    });
    set({ events: updated, baseline: stats });
    await syncWatchBaseline();
    return true;
  },
  trustTowerCell: async (cell) => {
    if (!cell || cell.cid == null) {
      return false;
    }
    const stats = await trustTower(cell);
    await get().mergeBackgroundEvents();
    let events = await loadDetectionEvents();
    const matching = events.filter((e) => {
      if (e.kind !== 'new_tower' || e.trusted) return false;
      const c = e.cell ?? parseCellFromDetail(e.detail);
      if (!c || c.cid !== cell.cid) return false;
      if (c.mcc != null && cell.mcc != null && c.mcc !== cell.mcc) return false;
      if (c.mnc != null && cell.mnc != null && c.mnc !== cell.mnc) return false;
      return true;
    });
    for (const e of matching) {
      events = await updateDetectionEvent(e.id, { trusted: true, severity: 'info' });
    }
    set({ events, baseline: stats });
    await syncWatchBaseline();
    return true;
  },
  resetTowerBaseline: async () => {
      const stats = await resetBaseline();
      set({ baseline: stats });
      await syncWatchBaseline();
    },
    clearEvents: async () => {
      await clearDetectionEvents();
      set({ events: [] });
    },
  };
});

export { resetDetectionMonitor };

/**
 * Fallback for events logged before cell metadata was stored: recover the real
 * CID / radio / operator from the event detail text. Returns undefined when the
 * text has no cell ID (never guesses values).
 */
export function parseCellFromDetail(detail: string): DetectionEvent['cell'] | undefined {
  const cidMatch = /(?:Serving cell ID|CID)\s+(\d+)/i.exec(detail);
  if (!cidMatch) {
    return undefined;
  }
  const cell: NonNullable<DetectionEvent['cell']> = { cid: Number(cidMatch[1]) };
  const radio = /\((2G\/GSM|3G\/WCDMA|3G\/CDMA|5G\/NR|GSM|CDMA|WCDMA|LTE|NR)\b/.exec(detail);
  if (radio) {
    const label = radio[1];
    cell.radio =
      label === '2G/GSM' ? 'GSM' : label === '3G/WCDMA' ? 'WCDMA' : label === '3G/CDMA' ? 'CDMA' : label === '5G/NR' ? 'NR' : label;
  }
  const op = /operator\s+(\d{3})-(\d{2,3})/.exec(detail);
  if (op) {
    cell.mcc = Number(op[1]);
    cell.mnc = Number(op[2]);
  }
  const area = /LAC\/TAC\s+(\d+)/.exec(detail);
  if (area) {
    cell.area = Number(area[1]);
  }
  return cell;
}
