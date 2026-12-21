import { CellReading, TowerLookupResult } from '@/types';
import { fetchTowerFromOpenCellId } from './openCellIdService';
import { fetchTowerFromWigle } from './wigleService';

const RESOLVED_TTL_MS = 30 * 60 * 1000;
const NOT_FOUND_TTL_MS = 5 * 60 * 1000;
const ERROR_TTL_MS = 60 * 1000;
const MAX_CACHE_ENTRIES = 500;

interface CacheEntry {
  result: TowerLookupResult;
  expiresAt: number;
}

const lookupCache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<TowerLookupResult>>();

function cacheKey(reading: CellReading): string | null {
  const lac = reading.lac ?? reading.tac;
  if (reading.mcc == null || reading.mnc == null || lac == null || reading.cid == null) {
    return null;
  }
  return `${reading.mcc}:${reading.mnc}:${lac}:${reading.cid}`;
}

function ttlFor(result: TowerLookupResult): number {
  switch (result.status) {
    case 'resolved':
      return RESOLVED_TTL_MS;
    case 'not_found':
      return NOT_FOUND_TTL_MS;
    case 'error':
      return ERROR_TTL_MS;
    default:
      return 0;
  }
}

function trimCache(): void {
  if (lookupCache.size <= MAX_CACHE_ENTRIES) {
    return;
  }
  const oldestKey = lookupCache.keys().next().value;
  if (oldestKey !== undefined) {
    lookupCache.delete(oldestKey);
  }
}

async function resolveUncached(reading: CellReading): Promise<TowerLookupResult> {
  const openCellResult = await fetchTowerFromOpenCellId(reading);
  if (openCellResult.status === 'resolved') {
    return openCellResult;
  }

  const wigleResult = await fetchTowerFromWigle(reading);
  if (wigleResult.status === 'resolved') {
    return wigleResult;
  }

  // Only report 'not_found' if at least one configured dataset actually ran
  // cleanly and confirmed the tower is absent.
  if (openCellResult.status === 'not_found' || wigleResult.status === 'not_found') {
    return { status: 'not_found' };
  }

  if (openCellResult.status === 'not_configured' && wigleResult.status === 'not_configured') {
    return { status: 'not_configured' };
  }

  return {
    status: 'error',
    error: wigleResult.error ?? openCellResult.error ?? 'Tower lookup failed',
  };
}

export function clearTowerResolverCache(): void {
  lookupCache.clear();
  inFlight.clear();
}

export async function resolveTower(reading: CellReading): Promise<TowerLookupResult> {
  const key = cacheKey(reading);
  if (!key) {
    return resolveUncached(reading);
  }

  const now = Date.now();
  const cached = lookupCache.get(key);
  if (cached && cached.expiresAt > now) {
    return cached.result;
  }

  const existing = inFlight.get(key);
  if (existing) {
    return existing;
  }

  const promise = resolveUncached(reading)
    .then((result) => {
      const ttl = ttlFor(result);
      if (ttl > 0) {
        lookupCache.set(key, { result, expiresAt: Date.now() + ttl });
        trimCache();
      }
      return result;
    })
    .finally(() => {
      inFlight.delete(key);
    });

  inFlight.set(key, promise);
  return promise;
}
