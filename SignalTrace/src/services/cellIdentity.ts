import { CellReading, RadioType, ScanSnapshot } from '@/types';

/**
 * Helpers that turn raw/accumulated cell readings into the distinct real cells
 * a phone currently sees. Android's allCellInfo (and the NetInfo fallback in
 * deviceScanner) can include identity-less placeholder entries, and the store
 * keeps a rolling history of every 5 s scan, so counts must be deduplicated.
 */

function hasSignal(r: CellReading): boolean {
  return r.rsrp != null || r.rssi != null || r.rsrq != null || r.sinr != null;
}

function hasIdentity(r: CellReading): boolean {
  return r.cid != null || r.pci != null || r.arfcn != null || r.lac != null || r.tac != null;
}

/**
 * A reading is usable when it identifies a real cell (CID / PCI / ARFCN /
 * LAC/TAC) or at least reports a real radio with a measured signal. Entries
 * with no identity and no signal (e.g. the UNKNOWN fallback placeholder, or
 * unavailable sentinel CellInfo rows) are dropped.
 */
export function isUsableCellReading(r: CellReading): boolean {
  if (hasIdentity(r)) {
    return true;
  }
  return r.radioType !== 'UNKNOWN' && hasSignal(r);
}

/** Stable identity for a cell/sector: operator + CID, else radio + PCI/ARFCN/area. */
export function cellIdentityKey(r: CellReading): string {
  const op = `${r.mcc ?? '?'}-${r.mnc ?? '?'}`;
  if (r.cid != null) {
    return `${op}|cid:${r.cid}`;
  }
  const area = r.tac ?? r.lac ?? '?';
  return `${op}|${r.radioType}|pci:${r.pci ?? '?'}|arfcn:${r.arfcn ?? '?'}|area:${area}|${r.registered ? 's' : 'n'}`;
}

/** Filters unusable readings and keeps the newest reading per distinct cell. */
export function distinctCellReadings(readings: CellReading[]): CellReading[] {
  const byKey = new Map<string, CellReading>();
  for (const r of readings) {
    if (!isUsableCellReading(r)) {
      continue;
    }
    const key = cellIdentityKey(r);
    const prev = byKey.get(key);
    if (!prev || r.timestamp >= prev.timestamp) {
      byKey.set(key, r);
    }
  }
  return [...byKey.values()];
}

/** Same as distinctCellReadings but keeps the snapshot (tower lookup + ghost assessment). */
export function distinctCellSnapshots(snapshots: ScanSnapshot[]): ScanSnapshot[] {
  const byKey = new Map<string, ScanSnapshot>();
  for (const s of snapshots) {
    const r = s.reading;
    if (!isUsableCellReading(r)) {
      continue;
    }
    const key = cellIdentityKey(r);
    const prev = byKey.get(key);
    if (!prev || r.timestamp >= prev.reading.timestamp) {
      byKey.set(key, s);
    }
  }
  return [...byKey.values()];
}

/** Radio types present, keeping UNKNOWN only if a usable reading genuinely has an unknown RAT. */
export function distinctRadios(readings: CellReading[]): RadioType[] {
  return [...new Set(readings.filter(isUsableCellReading).map((r) => r.radioType))];
}
