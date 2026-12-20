import { deviceInfoModule } from '@/native/SignalTraceNative';
import { SpeedRun } from '@/types';

const STORAGE_KEY = 'signaltrace.speedruns.v1';
const MAX_RUNS = 50;

let memoryFallback: SpeedRun[] = [];

export async function loadSpeedRuns(): Promise<SpeedRun[]> {
  if (!deviceInfoModule) {
    return memoryFallback;
  }
  try {
    const raw = await deviceInfoModule.getStorageItem(STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SpeedRun[]) : [];
  } catch {
    return [];
  }
}

export async function saveSpeedRun(
  run: Omit<SpeedRun, 'id' | 'timestamp'>,
): Promise<SpeedRun[]> {
  const record: SpeedRun = {
    ...run,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    timestamp: Date.now(),
  };
  const existing = await loadSpeedRuns();
  const next = [record, ...existing].slice(0, MAX_RUNS);
  memoryFallback = next;
  if (deviceInfoModule) {
    try {
      await deviceInfoModule.setStorageItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Non-fatal persistence failure.
    }
  }
  return next;
}

export async function clearSpeedRuns(): Promise<void> {
  memoryFallback = [];
  if (deviceInfoModule) {
    try {
      await deviceInfoModule.removeStorageItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }
}

export interface SpeedRunSummary {
  count: number;
  avgDownload: number;
  avgUpload: number;
  avgPing: number;
  avgJitter: number;
  bestDownload: number;
  worstDownload: number;
  latest: SpeedRun;
}

export function summarizeSpeedRuns(runs: SpeedRun[]): SpeedRunSummary | null {
  if (runs.length === 0) {
    return null;
  }
  const avg = (nums: number[]) => nums.reduce((a, b) => a + b, 0) / nums.length;
  return {
    count: runs.length,
    avgDownload: Number(avg(runs.map((r) => r.downloadMbps)).toFixed(1)),
    avgUpload: Number(avg(runs.map((r) => r.uploadMbps)).toFixed(1)),
    avgPing: Math.round(avg(runs.map((r) => r.pingMs))),
    avgJitter: Math.round(avg(runs.map((r) => r.jitterMs))),
    bestDownload: Number(Math.max(...runs.map((r) => r.downloadMbps)).toFixed(1)),
    worstDownload: Number(Math.min(...runs.map((r) => r.downloadMbps)).toFixed(1)),
    latest: runs[0],
  };
}
