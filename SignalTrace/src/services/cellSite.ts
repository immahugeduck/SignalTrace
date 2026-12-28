import { RadioType } from '@/types';

/**
 * An LTE cell ID is (site number * 256 + sector number), so many "different"
 * cell IDs are just sectors of one physical site. 5G/NR splits its ID at a
 * carrier-chosen point and 2G/3G has no such rule, so those return undefined.
 */
export function lteSiteId(radio: RadioType | undefined, cid: number | undefined): number | undefined {
  return radio === 'LTE' && cid != null ? Math.floor(cid / 256) : undefined;
}
