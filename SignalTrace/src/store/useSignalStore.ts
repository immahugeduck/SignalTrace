import { create } from 'zustand';
import { BaselineStats, DetectionEvent, ScanSnapshot } from '@/types';
import { assessGhostTower } from '@/services/ghostDetector';
import { resolveTower } from '@/services/towerResolver';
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
  makeEvent,
  resetBaseline,
  resolveAreaBucket,
} from '@/services/towerBaseline';
import { normalizeScore } from '@/utils/math';
import { consumeBackgroundEvents, syncWatchBaseline } from '@/services/backgroundWatch';

interface SignalStoreState {
  snapshots: ScanSnapshot[];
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
      const currentReadings = await scanCellReadings();
      const serving = pickServingCell(currentReadings);

      let baselineReasons: string[] = [];
      let baselineScore = 0;
      if (serving && serving.registered !== false && serving.cid != null) {
        const area = await resolveAreaBucket(serving);
        const assessment = await assessAndRecordBaseline(serving, area);
        baselineReasons = assessment.reasons;
        if (assessment.newTower) {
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
              'warning',
              'Never-before-seen cell ID',
              `CID ${serving.cid} (${serving.radioType}) is not in your local baseline for this area. ${assessment.reasons[0] ?? ''}`.trim(),
              serving.timestamp,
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
          const lookup = await resolveTower(reading);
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
