import { BaselineTowerEntry, DetectionEvent, ScanSnapshot, TowerRecord } from '@/types';
import { cellIdentityKey, distinctCellSnapshots, isUsableCellReading } from '@/services/cellIdentity';
import type { TowerMapStatus } from '@/theme/mapTheme';

/**
 * Pure builder for the interactive tower map.
 *
 * Real data only: a tower is plotted only when a real lookup (OpenCellID /
 * WiGLE) or a real device-reported coordinate exists for that cell. Nothing is
 * estimated or synthesized. The local baseline stores cell identities, not
 * coordinates, so baseline membership is used for classification (trusted vs
 * unfamiliar), never as a position.
 */

export interface MapUserLocation {
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  timestamp?: number;
}

export type TowerMapSource = 'OpenCellID' | 'WiGLE' | 'Local';

export interface TowerMapFeature {
  id: string;
  latitude: number;
  longitude: number;
  cid?: number;
  /** LTE eNodeB (CID >> 8) — LTE only. */
  enodeb?: number;
  /** LTE sector (CID & 0xFF) — LTE only. */
  sector?: number;
  mcc?: number;
  mnc?: number;
  area?: number;
  radio: string;
  operator: string;
  rsrp?: number;
  pci?: number;
  registered: boolean;
  serving: boolean;
  status: TowerMapStatus;
  source: TowerMapSource;
  rangeMeters?: number;
  distanceMeters?: number;
  lastSeenAt: number;
  /** True when the user can add this tower to the local baseline. */
  canTrust: boolean;
  /** Baseline seen count when this cell is in the local baseline. */
  baselineSeenCount?: number;
  /** Real ghost-assessment reasons (flagged towers only). */
  flagReasons?: string[];
}

export interface TowerMapModel {
  features: TowerMapFeature[];
  user: MapUserLocation | null;
  /** Distinct cells seen (with or without coordinates). */
  distinctCells: number;
  /** Distinct cells that have no resolved coordinates (cannot be plotted). */
  unresolvedCells: number;
}

export interface BuildTowerMapInput {
  snapshots: ScanSnapshot[];
  baselineTowers: BaselineTowerEntry[];
  events: DetectionEvent[];
  user: MapUserLocation | null;
}

export function isValidCoordinate(lat: unknown, lon: unknown): lat is number {
  return (
    typeof lat === 'number' &&
    typeof lon === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lon) <= 180 &&
    !(lat === 0 && lon === 0)
  );
}

export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

function sameOperator(aMcc?: number, aMnc?: number, bMcc?: number, bMnc?: number): boolean {
  if (aMcc != null && bMcc != null && aMcc !== bMcc) return false;
  if (aMnc != null && bMnc != null && aMnc !== bMnc) return false;
  return true;
}

export function isInBaseline(
  cell: { cid?: number; mcc?: number; mnc?: number },
  baselineTowers: BaselineTowerEntry[],
): boolean {
  if (cell.cid == null) return false;
  return baselineTowers.some(
    (t) => t.cid === cell.cid && sameOperator(t.mcc, t.mnc, cell.mcc, cell.mnc),
  );
}

function baselineSeenCount(
  cell: { cid?: number; mcc?: number; mnc?: number },
  baselineTowers: BaselineTowerEntry[],
): number | undefined {
  if (cell.cid == null) return undefined;
  const hit = baselineTowers.find(
    (t) => t.cid === cell.cid && sameOperator(t.mcc, t.mnc, cell.mcc, cell.mnc),
  );
  return hit && Number.isFinite(hit.seenCount) ? hit.seenCount : undefined;
}

/** CIDs flagged by a new_tower alert that the user has not trusted. */
export function untrustedNewTowerEvents(events: DetectionEvent[]): DetectionEvent[] {
  return events.filter((e) => e.kind === 'new_tower' && !e.trusted && e.cell?.cid != null);
}

function flaggedByEvent(
  cell: { cid?: number; mcc?: number; mnc?: number },
  events: DetectionEvent[],
): boolean {
  if (cell.cid == null) return false;
  return untrustedNewTowerEvents(events).some(
    (e) => e.cell!.cid === cell.cid && sameOperator(e.cell!.mcc, e.cell!.mnc, cell.mcc, cell.mnc),
  );
}

export function classifyTower(
  snapshot: ScanSnapshot,
  baselineTowers: BaselineTowerEntry[],
  events: DetectionEvent[],
): TowerMapStatus {
  if (snapshot.ghostAssessment?.isLikelyGhost) {
    return 'ghost';
  }
  const cell = { cid: snapshot.reading.cid, mcc: snapshot.reading.mcc, mnc: snapshot.reading.mnc };
  if (isInBaseline(cell, baselineTowers)) {
    return 'trusted';
  }
  if (flaggedByEvent(cell, events)) {
    return 'unfamiliar';
  }
  return 'observed';
}

function sourceOf(tower: TowerRecord): TowerMapSource {
  return tower.source === 'Internal' ? 'Local' : tower.source;
}

function operatorLabel(mcc?: number, mnc?: number): string {
  if (mcc == null || mnc == null) return '—';
  return `${mcc}-${String(mnc).padStart(mnc < 100 ? 2 : 3, '0')}`;
}

export function buildTowerMapModel(input: BuildTowerMapInput): TowerMapModel {
  const distinct = distinctCellSnapshots(input.snapshots);
  // A newer reading of the same cell may lack a resolved tower (lookup error / not configured
  // this time). Carry forward the newest REAL resolved coordinates seen for that same cell.
  const resolvedByKey = new Map<string, TowerRecord>();
  for (const s of input.snapshots) {
    if (!s.tower || !isUsableCellReading(s.reading) || !isValidCoordinate(s.tower.latitude, s.tower.longitude)) {
      continue;
    }
    const key = cellIdentityKey(s.reading);
    const prev = resolvedByKey.get(key);
    if (!prev || s.reading.timestamp >= prev.lastSeenAt) {
      resolvedByKey.set(key, s.tower);
    }
  }
  const user = input.user && isValidCoordinate(input.user.latitude, input.user.longitude) ? input.user : null;

  // Serving cell = newest registered reading in the session.
  let servingKey: string | null = null;
  let servingTs = -Infinity;
  for (const s of input.snapshots) {
    if (s.reading.registered === true && s.reading.timestamp >= servingTs) {
      servingTs = s.reading.timestamp;
      servingKey = cellIdentityKey(s.reading);
    }
  }

  const features: TowerMapFeature[] = [];
  let unresolved = 0;
  for (const snap of distinct) {
    const r = snap.reading;
    const tower =
      snap.tower && isValidCoordinate(snap.tower.latitude, snap.tower.longitude)
        ? snap.tower
        : resolvedByKey.get(cellIdentityKey(r));
    let lat: number | undefined;
    let lon: number | undefined;
    let source: TowerMapSource = 'Local';
    let rangeMeters: number | undefined;
    if (tower && isValidCoordinate(tower.latitude, tower.longitude)) {
      lat = tower.latitude;
      lon = tower.longitude;
      source = sourceOf(tower);
      rangeMeters = tower.rangeMeters;
    } else if (isValidCoordinate(r.latitude, r.longitude)) {
      // Device-reported cell coordinates (rare on Android; only used if present).
      lat = r.latitude;
      lon = r.longitude;
      source = 'Local';
    }
    if (lat == null || lon == null) {
      unresolved += 1;
      continue;
    }
    const status = classifyTower(snap, input.baselineTowers, input.events);
    const serving = servingKey != null && cellIdentityKey(r) === servingKey;
    const lte = r.radioType === 'LTE' && r.cid != null;
    features.push({
      id: cellIdentityKey(r),
      latitude: lat,
      longitude: lon,
      cid: r.cid,
      enodeb: lte ? Math.floor((r.cid as number) / 256) : undefined,
      sector: lte ? (r.cid as number) % 256 : undefined,
      mcc: r.mcc,
      mnc: r.mnc,
      area: r.tac ?? r.lac,
      radio: r.radioType,
      operator: operatorLabel(r.mcc, r.mnc),
      rsrp: r.rsrp ?? r.rssi,
      pci: r.pci,
      registered: r.registered === true,
      serving,
      status,
      source,
      rangeMeters: rangeMeters != null && Number.isFinite(rangeMeters) && rangeMeters > 0 ? rangeMeters : undefined,
      distanceMeters: user ? Math.round(haversineMeters(user.latitude, user.longitude, lat, lon)) : undefined,
      lastSeenAt: r.timestamp,
      canTrust: r.cid != null && status !== 'trusted' && !isInBaseline(r, input.baselineTowers),
      baselineSeenCount: baselineSeenCount(r, input.baselineTowers),
      flagReasons:
        status === 'ghost' && snap.ghostAssessment?.reasons?.length
          ? snap.ghostAssessment.reasons.slice(0, 3)
          : undefined,
    });
  }

  // Serving tower drawn last (on top).
  features.sort((a, b) => Number(a.serving) - Number(b.serving) || a.lastSeenAt - b.lastSeenAt);

  return { features, user, distinctCells: distinct.length, unresolvedCells: unresolved };
}

export function formatDistance(meters: number | undefined): string {
  if (meters == null || !Number.isFinite(meters)) return '—';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(meters < 10000 ? 2 : 1)} km`;
}
