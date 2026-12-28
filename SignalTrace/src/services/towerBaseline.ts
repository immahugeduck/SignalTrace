import { deviceInfoModule } from '@/native/SignalTraceNative';
import { lteSiteId } from '@/services/cellSite';
import {
  BaselineAssessment,
  BaselineStats,
  CellReading,
  DetectionEvent,
  TowerBaseline,
} from '@/types';

const BASELINE_KEY = 'signaltrace.towerBaseline.v1';
/**
 * Cells recorded by the native Background Watch, keyed "mcc|mnc|cid". Only the service
 * writes it and JS only reads (or clears) it, so the two never overwrite each other.
 */
const BACKGROUND_SEEN_KEY = 'signaltrace.backgroundSeen.v1';
const EVENTS_KEY = 'signaltrace.detectionEvents.v1';
const MAX_EVENTS = 200;
const BASELINE_MIN_READINGS = 3;
/**
 * Baseline maturity required before a never-before-seen serving cell is logged
 * as a new_tower warning (foreground scans and Background Watch use the same
 * rule). Phones normally hop between several sectors/cells of nearby towers, so
 * a baseline must hold at least this many readings AND this many distinct
 * towers. 2G/3G downgrade alerts are NOT gated by this.
 */
export const BASELINE_MATURE_READINGS = 10;
export const BASELINE_MATURE_TOWERS = 2;
const LOCATION_MAX_AGE_MS = 30 * 60 * 1000;
// ~0.1 degree (~11 km lat) coarse area bucket.
const AREA_DECIMALS = 1;

let memoryBaseline: TowerBaseline | null = null;
let memoryEvents: DetectionEvent[] = [];

/**
 * Serializes read-modify-write access to the persisted baseline and event log.
 * Foreground scans, background-event merges, Trust tower, Clear, and Reset can
 * overlap; without this, two interleaved updates could overwrite each other
 * (lost events or lost trusted towers).
 */
let storageQueue: Promise<unknown> = Promise.resolve();
function serialized<T>(task: () => Promise<T>): Promise<T> {
  const run = storageQueue.then(task, task);
  storageQueue = run.catch(() => undefined);
  return run;
}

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

async function loadBaselineUnlocked(): Promise<TowerBaseline> {
  if (memoryBaseline) {
    return memoryBaseline;
  }
  const stored = await readJson<TowerBaseline>(BASELINE_KEY);
  memoryBaseline = stored && stored.version === 1 ? stored : emptyBaseline();
  return memoryBaseline;
}

export function loadBaseline(): Promise<TowerBaseline> {
  return serialized(loadBaselineUnlocked);
}

export function resetBaseline(): Promise<BaselineStats> {
  return serialized(async () => {
  memoryBaseline = emptyBaseline();
  if (deviceInfoModule) {
    try {
      await deviceInfoModule.removeStorageItem(BASELINE_KEY);
      await deviceInfoModule.removeStorageItem(BACKGROUND_SEEN_KEY);
    } catch {
      // ignore
    }
  }
    return baselineStats(memoryBaseline);
  });
}

export function baselineStats(b: TowerBaseline): BaselineStats {
  return {
    knownTowers: Object.keys(b.towers).length,
    groups: Object.keys(b.groups).length,
    totalReadings: b.totalReadings,
    updatedAt: b.totalReadings > 0 ? b.updatedAt : undefined,
  };
}

async function loadDetectionEventsUnlocked(): Promise<DetectionEvent[]> {
  const stored = await readJson<DetectionEvent[]>(EVENTS_KEY);
  memoryEvents = Array.isArray(stored) ? stored : memoryEvents;
  return memoryEvents;
}

export function loadDetectionEvents(): Promise<DetectionEvent[]> {
  return serialized(loadDetectionEventsUnlocked);
}

/** Keeps the newest MAX_EVENTS, dropping the oldest new_tower entries before anything more serious. */
function capEvents(sorted: DetectionEvent[]): DetectionEvent[] {
  let excess = sorted.length - MAX_EVENTS;
  if (excess <= 0) {
    return sorted;
  }
  const kept: DetectionEvent[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    if (excess > 0 && sorted[i].kind === 'new_tower') {
      excess -= 1;
    } else {
      kept.push(sorted[i]);
    }
  }
  return kept.reverse().slice(0, MAX_EVENTS);
}

export function appendDetectionEvents(events: DetectionEvent[]): Promise<DetectionEvent[]> {
  return serialized(async () => {
  if (events.length === 0) {
    return loadDetectionEventsUnlocked();
  }
  const existing = await loadDetectionEventsUnlocked();
  memoryEvents = capEvents([...events, ...existing].sort((a, b) => b.timestamp - a.timestamp));
  await writeJson(EVENTS_KEY, memoryEvents);
  return memoryEvents;
  });
}

export function updateDetectionEvent(
  id: string,
  patch: Partial<DetectionEvent>,
): Promise<DetectionEvent[]> {
  return serialized(async () => {
  const existing = await loadDetectionEventsUnlocked();
  memoryEvents = existing.map((e) => (e.id === id ? { ...e, ...patch, id: e.id } : e));
  await writeJson(EVENTS_KEY, memoryEvents);
  return memoryEvents;
  });
}

export function clearDetectionEvents(): Promise<void> {
  return serialized(async () => {
  memoryEvents = [];
  if (deviceInfoModule) {
    try {
      await deviceInfoModule.removeStorageItem(EVENTS_KEY);
    } catch {
      // ignore
    }
  }
  });
}

export function makeEvent(
  kind: DetectionEvent['kind'],
  severity: DetectionEvent['severity'],
  title: string,
  detail: string,
  timestamp = Date.now(),
  cell?: DetectionEvent['cell'],
): DetectionEvent {
  const event: DetectionEvent = {
    id: `${timestamp}-${kind}-${Math.random().toString(36).slice(2, 8)}`,
    timestamp,
    kind,
    severity,
    title,
    detail,
  };
  if (cell) {
    event.cell = cell;
  }
  return event;
}

/** Captures the real identity of a serving cell for storage on a detection event. */
export function cellMetadata(reading: CellReading): NonNullable<DetectionEvent['cell']> {
  const cell: NonNullable<DetectionEvent['cell']> = { radio: reading.radioType };
  if (reading.cid != null) cell.cid = reading.cid;
  if (reading.mcc != null) cell.mcc = reading.mcc;
  if (reading.mnc != null) cell.mnc = reading.mnc;
  if (reading.lac != null) cell.lac = reading.lac;
  if (reading.tac != null) cell.tac = reading.tac;
  const area = reading.lac ?? reading.tac;
  if (area != null) cell.area = area;
  return cell;
}

export function isBaselineMature(b: TowerBaseline): boolean {
  // Count distinct cell IDs (the same CID can be stored under two area buckets), matching SignalWatchService.kt.
  const distinctCids = new Set(Object.values(b.towers).map((t) => t.cid)).size;
  return b.totalReadings >= BASELINE_MATURE_READINGS && distinctCids >= BASELINE_MATURE_TOWERS;
}

/**
 * Trust tower: records a real cell the user confirmed as known into the local
 * baseline, so neither foreground scans nor Background Watch flag it again.
 */
export function trustTower(cell: NonNullable<DetectionEvent['cell']>): Promise<BaselineStats> {
  return serialized(() => trustTowerUnlocked(cell));
}

async function trustTowerUnlocked(cell: NonNullable<DetectionEvent['cell']>): Promise<BaselineStats> {
  const baseline = await loadBaselineUnlocked();
  if (cell.cid == null) {
    return baselineStats(baseline);
  }
  const area = await resolveAreaBucket({
    timestamp: Date.now(),
    radioType: 'UNKNOWN',
    lac: cell.lac ?? (cell.tac == null ? cell.area : undefined),
    tac: cell.tac,
  });
  const mcc = cell.mcc;
  const mnc = cell.mnc;
  const already = Object.values(baseline.towers).some(
    (t) =>
      t.cid === cell.cid &&
      (mcc == null || t.mcc === mcc) &&
      (mnc == null || t.mnc === mnc),
  );
  if (!already) {
    const now = Date.now();
    const lac = cell.lac ?? cell.tac ?? cell.area;
    // Operator unknown (older events): reuse the operator of an existing group when there is exactly one.
    let opMcc = mcc;
    let opMnc = mnc;
    if (opMcc == null || opMnc == null) {
      const groups = Object.values(baseline.groups);
      const ops = new Set(groups.map((g) => `${g.mcc}|${g.mnc}`));
      if (ops.size === 1) {
        const [only] = [...ops];
        opMcc = Number(only.split('|')[0]);
        opMnc = Number(only.split('|')[1]);
      }
    }
    const gKey = `${area}|${opMcc}|${opMnc}`;
    const tKey = `${gKey}|${cell.cid}`;
    baseline.towers[tKey] = {
      key: tKey,
      mcc: opMcc ?? -1,
      mnc: opMnc ?? -1,
      area,
      lac,
      cid: cell.cid,
      firstSeenAt: now,
      lastSeenAt: now,
      seenCount: 1,
    };
    if (opMcc != null && opMnc != null) {
      const g = baseline.groups[gKey] ?? { area, mcc: opMcc, mnc: opMnc, seenCount: 0, lacs: {} };
      if (lac != null) {
        g.lacs[String(lac)] = (g.lacs[String(lac)] ?? 0) + 1;
      }
      baseline.groups[gKey] = g;
    }
    baseline.updatedAt = now;
    await writeJson(BASELINE_KEY, baseline);
  }
  return baselineStats(baseline);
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

async function loadBackgroundSeen(mcc: number, mnc: number): Promise<{ cid: number; area?: number }[]> {
  const seen = await readJson<Record<string, { area?: number }>>(BACKGROUND_SEEN_KEY);
  const prefix = `${mcc}|${mnc}|`;
  return Object.entries(seen ?? {})
    .filter(([key]) => key.startsWith(prefix))
    .map(([key, value]) => ({ cid: Number(key.slice(prefix.length)), area: value?.area }))
    .filter((t) => Number.isFinite(t.cid));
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
 *  - newTower: baseline for this area+operator has >= 3 readings and neither the
 *    app nor Background Watch has seen this CID. A new sector on a known LTE site
 *    with that site's usual TAC is 'info'; anything else is 'warning'.
 *  - lacMismatch: this same CID was recorded before with a different LAC/TAC
 *    (same rule as SignalWatchService.kt). Phones near a tracking-area border
 *    normally see several TACs, so the area as a whole is not compared.
 */
export function assessAndRecordBaseline(
  reading: CellReading,
  area: string,
): Promise<BaselineAssessment> {
  return serialized(() => assessAndRecordBaselineUnlocked(reading, area));
}

async function assessAndRecordBaselineUnlocked(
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

  const baseline = await loadBaselineUnlocked();
  const gKey = operatorKey(reading, area);
  const tKey = towerKey(reading, area);
  const group = baseline.groups[gKey];
  const lac = reading.lac ?? reading.tac;
  // mcc < 0 marks a tower trusted from an event whose operator was unknown.
  const known = [
    ...Object.values(baseline.towers)
      .filter((t) => t.mcc < 0 || (t.mcc === reading.mcc && t.mnc === reading.mnc))
      .map((t) => ({ cid: t.cid, area: t.lac })),
    ...(await loadBackgroundSeen(reading.mcc, reading.mnc)),
  ];
  const sameCell = known.filter((t) => t.cid === reading.cid);
  const knownAreas = sameCell.map((t) => t.area).filter((a): a is number => a != null);

  if (group && group.seenCount >= BASELINE_MIN_READINGS) {
    result.baselineReady = true;
    // Only warn about a new cell once the baseline is mature (>= 10 readings and >= 2 distinct towers).
    if (sameCell.length === 0 && isBaselineMature(baseline)) {
      const site = lteSiteId(reading.radioType, reading.cid);
      const knownSite =
        site != null && lac != null && known.some((t) => Math.floor(t.cid / 256) === site && t.area === lac);
      result.newTower = true;
      result.newTowerSeverity = knownSite ? 'info' : 'warning';
      result.reasons.push(
        knownSite
          ? `New sector on a site you already know (site ${site}), same TAC. Usually normal.`
          : `New cell ID never seen in your local baseline for this area/operator (${group.seenCount} baseline readings).`,
      );
    } else if (lac != null && knownAreas.length > 0 && !knownAreas.includes(lac)) {
      result.lacMismatch = true;
      result.reasons.push(
        `Known cell ID reported LAC/TAC ${lac}, but was recorded before with ${[...new Set(knownAreas)].join(', ')}.`,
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
