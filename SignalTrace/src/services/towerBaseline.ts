import { deviceInfoModule } from '@/native/SignalTraceNative';
import {
  BaselineAssessment,
  BaselineStats,
  CellReading,
  DetectionEvent,
  TowerBaseline,
} from '@/types';

const BASELINE_KEY = 'signaltrace.towerBaseline.v1';
const EVENTS_KEY = 'signaltrace.detectionEvents.v1';
const MAX_EVENTS = 200;
const BASELINE_MIN_READINGS = 3;
const LOCATION_MAX_AGE_MS = 30 * 60 * 1000;
// ~0.1 degree (~11 km lat) coarse area bucket.
const AREA_DECIMALS = 1;

let memoryBaseline: TowerBaseline | null = null;
let memoryEvents: DetectionEvent[] = [];

function emptyBaseline(): TowerBaseline {
  const now = Date.now();
  return { version: 1, towers: {}, groups: {}, totalReadings: 0, createdAt: now, updatedAt: now };
}

async function readJson<T>(key: string): Promise<T | null> {
  if (!deviceInfoModule) {
    return null;
  }
  try {
    const raw = await deviceInfoModule.getStorageItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

async function writeJson(key: string, value: unknown): Promise<void> {
  if (!deviceInfoModule) {
    return;
  }
  try {
    await deviceInfoModule.setStorageItem(key, JSON.stringify(value));
  } catch {
    // Persistence is best-effort; in-memory copy still serves this session.
  }
}

export async function loadBaseline(): Promise<TowerBaseline> {
  if (memoryBaseline) {
    return memoryBaseline;
  }
  const stored = await readJson<TowerBaseline>(BASELINE_KEY);
  memoryBaseline = stored && stored.version === 1 ? stored : emptyBaseline();
  return memoryBaseline;
}

export async function resetBaseline(): Promise<BaselineStats> {
  memoryBaseline = emptyBaseline();
  if (deviceInfoModule) {
    try {
      await deviceInfoModule.removeStorageItem(BASELINE_KEY);
    } catch {
      // ignore
    }
  }
  return baselineStats(memoryBaseline);
}

export function baselineStats(b: TowerBaseline): BaselineStats {
  return {
    knownTowers: Object.keys(b.towers).length,
    groups: Object.keys(b.groups).length,
    totalReadings: b.totalReadings,
    updatedAt: b.totalReadings > 0 ? b.updatedAt : undefined,
  };
}

export async function loadDetectionEvents(): Promise<DetectionEvent[]> {
  const stored = await readJson<DetectionEvent[]>(EVENTS_KEY);
  memoryEvents = Array.isArray(stored) ? stored : memoryEvents;
  return memoryEvents;
}

export async function appendDetectionEvents(events: DetectionEvent[]): Promise<DetectionEvent[]> {
  if (events.length === 0) {
    return memoryEvents;
  }
  const existing = await loadDetectionEvents();
  memoryEvents = [...events, ...existing].slice(0, MAX_EVENTS);
  await writeJson(EVENTS_KEY, memoryEvents);
  return memoryEvents;
}

export async function clearDetectionEvents(): Promise<void> {
  memoryEvents = [];
  if (deviceInfoModule) {
    try {
      await deviceInfoModule.removeStorageItem(EVENTS_KEY);
    } catch {
      // ignore
    }
  }
}

export function makeEvent(
  kind: DetectionEvent['kind'],
  severity: DetectionEvent['severity'],
  title: string,
  detail: string,
  timestamp = Date.now(),
): DetectionEvent {
  return {
    id: `${timestamp}-${kind}-${Math.random().toString(36).slice(2, 8)}`,
    timestamp,
    kind,
    severity,
    title,
    detail,
  };
}

/** Coarse area bucket from the cached device location, or a LAC/TAC bucket, or 'unknown'. */
export async function resolveAreaBucket(reading: CellReading): Promise<string> {
  if (deviceInfoModule) {
    try {
      const loc = await deviceInfoModule.getLastKnownLocation();
      if (loc && Date.now() - loc.timestamp <= LOCATION_MAX_AGE_MS) {
        return `geo:${loc.latitude.toFixed(AREA_DECIMALS)},${loc.longitude.toFixed(AREA_DECIMALS)}`;
      }
    } catch {
      // fall through to LAC bucket
    }
  }
  const lac = reading.lac ?? reading.tac;
  return lac != null ? `lac:${lac}` : 'unknown';
}

function operatorKey(reading: CellReading, area: string): string {
  return `${area}|${reading.mcc}|${reading.mnc}`;
}

function towerKey(reading: CellReading, area: string): string {
  return `${operatorKey(reading, area)}|${reading.cid}`;
}

/**
 * Compares the serving cell against the on-device baseline BEFORE recording it,
 * then records the observation. Flags:
 *  - newTower: baseline for this area+operator has >= 3 readings and this CID
 *    was never seen before anywhere in the baseline.
 *  - lacMismatch: baseline for this area+operator has >= 3 readings, the CID is
 *    known, but it now reports a LAC/TAC never recorded for that area+operator.
 */
export async function assessAndRecordBaseline(
  reading: CellReading,
  area: string,
): Promise<BaselineAssessment> {
  const result: BaselineAssessment = {
    area,
    baselineReady: false,
    newTower: false,
    lacMismatch: false,
    reasons: [],
  };

  if (reading.mcc == null || reading.mnc == null || reading.cid == null) {
    return result;
  }

  const baseline = await loadBaseline();
  const gKey = operatorKey(reading, area);
  const tKey = towerKey(reading, area);
  const group = baseline.groups[gKey];
  const lac = reading.lac ?? reading.tac;
  const knownAnywhere = Object.values(baseline.towers).some(
    (t) => t.mcc === reading.mcc && t.mnc === reading.mnc && t.cid === reading.cid,
  );

  if (group && group.seenCount >= BASELINE_MIN_READINGS) {
    result.baselineReady = true;
    if (!knownAnywhere) {
      result.newTower = true;
      result.reasons.push(
        `New cell ID never seen in your local baseline for this area/operator (${group.seenCount} baseline readings).`,
      );
    } else if (lac != null && Object.keys(group.lacs).length > 0 && !(String(lac) in group.lacs)) {
      result.lacMismatch = true;
      result.reasons.push(
        `Known cell ID reported an unexpected LAC/TAC (${lac}) for this area/operator.`,
      );
    }
  }

  const now = reading.timestamp || Date.now();
  const existing = baseline.towers[tKey];
  baseline.towers[tKey] = existing
    ? { ...existing, lastSeenAt: now, seenCount: existing.seenCount + 1, lac: lac ?? existing.lac }
    : {
        key: tKey,
        mcc: reading.mcc,
        mnc: reading.mnc,
        area,
        lac,
        cid: reading.cid,
        firstSeenAt: now,
        lastSeenAt: now,
        seenCount: 1,
      };

  const g: BaselineGroup = group ?? {
    area,
    mcc: reading.mcc,
    mnc: reading.mnc,
    seenCount: 0,
    lacs: {},
  };
  g.seenCount += 1;
  if (lac != null) {
    g.lacs[String(lac)] = (g.lacs[String(lac)] ?? 0) + 1;
  }
  baseline.groups[gKey] = g;
  baseline.totalReadings += 1;
  baseline.updatedAt = now;
  await writeJson(BASELINE_KEY, baseline);

  return result;
}

type BaselineGroup = TowerBaseline['groups'][string];
