import { CellReading, GhostAssessment, TowerLookupStatus, TowerRecord } from '@/types';
import { lteSiteId } from '@/services/cellSite';
import { normalizeScore } from '@/utils/math';

const SIGNAL_SPIKE_THRESHOLD_DB = 25;
const RAPID_CHURN_WINDOW_MS = 10 * 60 * 1000;
const RAPID_CHURN_TOWER_COUNT = 4;

export function assessGhostTower(
  reading: CellReading,
  recentReadings: CellReading[],
  tower?: TowerRecord,
  towerLookupStatus: TowerLookupStatus = tower ? 'resolved' : 'not_configured',
): GhostAssessment {
  let score = 0;
  const reasons: string[] = [];

  // Only penalize missing-from-dataset when a real OpenCellID or WiGLE lookup
  // actually ran and confirmed no match — never when API keys are unconfigured
  // or when the network/API request failed.
  if (!tower && towerLookupStatus === 'not_found') {
    score += 35;
    reasons.push('Tower ID not found in trusted tower datasets.');
  }

  // Compare like with like: the history also holds neighbor cells, whose power is
  // unrelated to this cell's, so only the same cell's previous reading counts.
  const last =
    reading.cid != null
      ? recentReadings.filter((item) => item.cid === reading.cid && item.mnc === reading.mnc).at(-1)
      : undefined;
  if (
    last?.rsrp != null &&
    reading.rsrp != null &&
    Math.abs(reading.rsrp - last.rsrp) >= SIGNAL_SPIKE_THRESHOLD_DB
  ) {
    score += 25;
    reasons.push('Signal power changed too abruptly for normal mobility.');
  }

  const now = reading.timestamp;
  // Count distinct sites the phone was actually served by. Sectors of one site and
  // passive neighbors are normal and are not churn.
  const siteOf = (item: CellReading): string | undefined => {
    const site = lteSiteId(item.radioType, item.cid);
    return site != null ? `site:${site}` : item.cid != null ? `cid:${item.cid}` : undefined;
  };
  const recentSites = new Set(
    recentReadings
      .filter((item) => item.registered !== false && now - item.timestamp <= RAPID_CHURN_WINDOW_MS)
      .map(siteOf)
      .filter((value): value is string => value != null),
  );

  const currentSite = siteOf(reading);
  if (currentSite) {
    recentSites.add(currentSite);
  }

  if (reading.registered !== false && recentSites.size >= RAPID_CHURN_TOWER_COUNT) {
    score += 20;
    reasons.push('Rapid cell-site churn (normal while driving, unusual when standing still).');
  }

  if ((reading.neighboringCellCount ?? 0) === 0 && (reading.rsrp ?? -140) > -80) {
    score += 20;
    reasons.push('Strong serving signal with no neighboring cells detected.');
  }

  const historicalForCid = recentReadings.filter(
    (item) => item.cid != null && item.cid === reading.cid,
  );
  const mncMismatch = historicalForCid.some(
    (item) => item.mnc != null && reading.mnc != null && item.mnc !== reading.mnc,
  );
  if (mncMismatch) {
    score += 25;
    reasons.push('Same cell ID observed under a different operator (MNC) — spoofing indicator.');
  }

  if (reading.radioType === 'GSM') {
    const hasSeenModern = recentReadings.some(
      (item) => item.radioType === 'LTE' || item.radioType === 'NR' || item.radioType === 'WCDMA',
    );
    if (hasSeenModern) {
      score += 20;
      reasons.push('Unexpected downgrade to 2G/GSM after using LTE/5G — possible downgrade attack.');
    }
  }

  const normalized = normalizeScore(score);
  return {
    score: normalized,
    isLikelyGhost: normalized >= 60,
    reasons,
  };
}
