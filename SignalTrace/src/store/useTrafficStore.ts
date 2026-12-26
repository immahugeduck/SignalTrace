import { create } from 'zustand';
import { TrafficAnomaly, TrafficSample, TrafficSnapshot } from '@/types';
import {
  computeTrafficSnapshot,
  hasUsageAccess,
  requestUsageAccess,
  sampleAppTraffic,
  sampleDeviceTraffic,
} from '@/services/trafficMonitor';
import { detectAppAnomalies, detectDeviceAnomalies } from '@/services/anomalyDetector';
import { consumeBaselineReset, isTrafficSuppressed } from '@/services/speedTestSuppression';

const SAMPLE_INTERVAL_MS = 3000;
const MAX_SNAPSHOTS = 120;
const MAX_ANOMALIES = 50;

interface TrafficStoreState {
  snapshots: TrafficSnapshot[];
  anomalies: TrafficAnomaly[];
  latest?: TrafficSnapshot;
  isMonitoring: boolean;
  usageAccessGranted: boolean;
  supported: boolean;
  lastError?: string;
  startMonitoring: () => Promise<void>;
  stopMonitoring: () => void;
  refreshUsageAccess: () => Promise<void>;
  openUsageAccessSettings: () => Promise<void>;
}

let monitorTimer: ReturnType<typeof setInterval> | undefined;
let sampleInFlight = false;

export const useTrafficStore = create<TrafficStoreState>((set, get) => {
  let previousSample: TrafficSample | undefined;
  let baseline: { rx: number; tx: number } | undefined;
  let windowStart = Date.now();

  function pushAnomalies(next: TrafficAnomaly[]): void {
    if (next.length === 0) {
      return;
    }
    set((state) => ({
      anomalies: [...next, ...state.anomalies].slice(0, MAX_ANOMALIES),
    }));
  }

  async function sampleOnce(): Promise<void> {
    if (sampleInFlight) {
      return;
    }
    sampleInFlight = true;
    try {
      const current = await sampleDeviceTraffic();
      if (!current) {
        set({ supported: false });
        return;
      }

      if (!baseline) {
        baseline = { rx: current.rxBytes, tx: current.txBytes };
      }

      // The in-app speed test just finished its cooldown: make this fresh sample the new
      // reference so the next delta never includes bytes moved by the speed test itself.
      if (consumeBaselineReset()) {
        previousSample = current;
        windowStart = current.timestamp;
        set({ supported: true });
        return;
      }

      if (previousSample) {
        const snapshot = computeTrafficSnapshot(previousSample, current, baseline);
        set((state) => ({
          snapshots: [...state.snapshots, snapshot].slice(-MAX_SNAPSHOTS),
          latest: snapshot,
          supported: true,
          lastError: undefined,
        }));

        // Don't flag SignalTrace's own speed-test upload/download as an anomaly.
        const suppressed = isTrafficSuppressed();

        if (!suppressed) {
          pushAnomalies(detectDeviceAnomalies(snapshot));
        }

        // Attribute anomalies to apps over the elapsed window when we have
        // usage-access permission. This is best-effort and silently no-ops
        // otherwise.
        if (!suppressed && get().usageAccessGranted) {
          const apps = await sampleAppTraffic(windowStart, current.timestamp);
          // Re-check: a speed test may have started while the app query ran.
          if (!isTrafficSuppressed()) {
            pushAnomalies(detectAppAnomalies(apps));
          }
        }
      }

      previousSample = current;
      windowStart = current.timestamp;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to sample network traffic.';
      set({ lastError: message });
    } finally {
      sampleInFlight = false;
    }
  }

  return {
    snapshots: [],
    anomalies: [],
    latest: undefined,
    isMonitoring: false,
    usageAccessGranted: false,
    supported: true,
    lastError: undefined,
    startMonitoring: async () => {
      if (get().isMonitoring) {
        return;
      }
      set({ isMonitoring: true, lastError: undefined });
      const granted = await hasUsageAccess();
      if (!get().isMonitoring) {
        return;
      }
      set({ usageAccessGranted: granted });
      previousSample = undefined;
      baseline = undefined;
      windowStart = Date.now();
      await sampleOnce();
      if (!get().isMonitoring) {
        return;
      }
      if (monitorTimer) {
        clearInterval(monitorTimer);
      }
      monitorTimer = setInterval(() => {
        void sampleOnce();
      }, SAMPLE_INTERVAL_MS);
    },
    stopMonitoring: () => {
      if (monitorTimer) {
        clearInterval(monitorTimer);
        monitorTimer = undefined;
      }
      set({ isMonitoring: false });
    },
    refreshUsageAccess: async () => {
      set({ usageAccessGranted: await hasUsageAccess() });
    },
    openUsageAccessSettings: async () => {
      await requestUsageAccess();
    },
  };
});
