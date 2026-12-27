// src/theme/mapTheme.ts — Night Neon tower-map tokens (Dez · Design Professional spec).
//
// Single source of truth for every color / opacity used by the interactive
// tower map (native overlays AND the Leaflet WebView). To restyle the map,
// change values here only; the WebView receives these tokens as JSON.

export const mapTheme = {
  /** Map canvas behind tiles (also the offline / tile-error fallback) = land. */
  canvas: '#060914',
  land: '#060914',
  water: '#0B1224',
  minorRoad: '#131D36',
  majorRoad: '#1E2E52',
  label: '#4E6085',
  /** Fallback grid lines drawn when no tiles can load (minor / major roads). */
  gridLine: '#131D36',
  gridLineMajor: '#1E2E52',
  /** Frame around the map. */
  frameBorder: '#1B2440',
  card: '#0C1222',
  hairline: '#1B2440',
  /** Tile opacity (lets the dark canvas tint bright tiles slightly). */
  tileOpacity: 1,
  /** Optional CSS filter applied to free dark tiles ('' = none). */
  darkTileFilter: '',
  /** CSS filter applied to OSM fallback tiles to darken them. */
  osmFallbackFilter: 'invert(1) hue-rotate(180deg) brightness(0.82) contrast(0.9) saturate(0.6)',

  // User GPS dot: 12px #38E8FF core + 2px #F2F6FB ring + 28px accuracy halo
  userDot: '#38E8FF',
  userDotRing: '#F2F6FB',
  userAccuracyFill: 'rgba(56, 232, 255, 0.18)',
  userAccuracyLine: 'rgba(56, 232, 255, 0.45)',

  // Active serving tower
  serving: '#8CFF40',
  servingFill: '#0C1222',
  servingHalo: 'rgba(140, 255, 64, 0.22)',
  servingGlow: 'rgba(140, 255, 64, 0.22)',

  // Serving beam (under-glow + dashed core)
  beamGlowOpacity: 0.18,
  beamGlowWidth: 8,
  beamCoreOpacity: 0.9,
  beamCoreWidth: 2,
  beamDash: '6, 6',

  // Signal-range rings around the serving tower
  rangeInnerFill: 'rgba(140, 255, 64, 0.08)',
  rangeInnerLine: 'rgba(140, 255, 64, 0.35)',
  rangeOuterFill: 'rgba(140, 255, 64, 0.03)',
  rangeOuterLine: 'rgba(140, 255, 64, 0.18)',
  rangeOuterDash: '4, 6',
  rangeInnerFillWarn: 'rgba(255, 176, 32, 0.08)',
  rangeInnerLineWarn: 'rgba(255, 176, 32, 0.35)',
  rangeOuterFillWarn: 'rgba(255, 176, 32, 0.03)',
  rangeOuterLineWarn: 'rgba(255, 176, 32, 0.18)',
  rangeInnerFillBad: 'rgba(255, 77, 94, 0.08)',
  rangeInnerLineBad: 'rgba(255, 77, 94, 0.35)',
  rangeOuterFillBad: 'rgba(255, 77, 94, 0.03)',
  rangeOuterLineBad: 'rgba(255, 77, 94, 0.18)',

  // Distance chip at beam midpoint
  chipBg: 'rgba(12, 18, 34, 0.90)',
  chipBorder: '#1B2440',

  // Trusted baseline towers
  trusted: '#45C49E',
  trustedRing: 'rgba(69, 196, 158, 0.80)',
  trustedFill: 'rgba(12, 18, 34, 0.90)',
  trustedHalo: 'rgba(69, 196, 158, 0.14)',

  // Unfamiliar / warning towers
  unfamiliar: '#FFB020',
  unfamiliarFill: '#0C1222',
  unfamiliarHalo: 'rgba(255, 176, 32, 0.22)',

  // Ghost / flagged towers
  ghost: '#FF4D5E',
  ghostFill: '#1A0B12',
  ghostHalo: 'rgba(255, 77, 94, 0.28)',
  ghostHaloRing: 'rgba(255, 77, 94, 0.65)',

  // Observed towers not yet in the baseline (baseline still learning)
  observed: '#9AA8C4',
  observedFill: 'rgba(12, 18, 34, 0.90)',
  observedHalo: 'rgba(154, 168, 196, 0.12)',

  // Selection ring around the tapped marker
  selection: '#F2F6FB',

  // Floating controls / legend / overlay card
  overlayBg: 'rgba(12, 18, 34, 0.88)',
  overlayCardBg: 'rgba(12, 18, 34, 0.94)',
  overlayBorder: '#1B2440',
  overlayBorderWarn: 'rgba(255, 176, 32, 0.40)',
  overlayBorderBad: 'rgba(255, 77, 94, 0.45)',
  overlayActiveBorder: 'rgba(140, 255, 64, 0.38)',
  overlayText: '#F2F6FB',
  overlayMuted: '#9AA8C4',
  overlayDim: '#6A7896',
  overlayActive: '#8CFF40',
  statStripBg: '#080D1A',

  // Attribution text inside the map
  attributionText: '#4E6085',
  attributionBg: 'rgba(6, 9, 20, 0.75)',
} as const;

export type MapTheme = typeof mapTheme;

export type TowerMapStatus = 'trusted' | 'unfamiliar' | 'ghost' | 'observed';

export function statusColor(status: TowerMapStatus): string {
  switch (status) {
    case 'trusted':
      return mapTheme.trusted;
    case 'unfamiliar':
      return mapTheme.unfamiliar;
    case 'ghost':
      return mapTheme.ghost;
    default:
      return mapTheme.observed;
  }
}
