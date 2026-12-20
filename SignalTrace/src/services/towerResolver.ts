import { CellReading, TowerLookupResult } from '@/types';
import { fetchTowerFromOpenCellId } from './openCellIdService';
import { fetchTowerFromWigle } from './wigleService';

export async function resolveTower(reading: CellReading): Promise<TowerLookupResult> {
  const openCellResult = await fetchTowerFromOpenCellId(reading);
  if (openCellResult.status === 'resolved') {
    return openCellResult;
  }

  const wigleResult = await fetchTowerFromWigle(reading);
  if (wigleResult.status === 'resolved') {
    return wigleResult;
  }

  // Only report 'not_found' if at least one configured dataset actually ran
  // cleanly and confirmed the tower is absent (and the other didn't error out
  // as the sole provider).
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
