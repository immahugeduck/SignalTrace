// src/theme.ts — SignalTrace design tokens (Option B · Night Neon / Dez Nav)
import { StyleSheet, TextStyle, ViewStyle } from 'react-native';

export const colors = {
  // surfaces
  bg: '#060914',
  bgSunken: '#040711', // tab bar, insets
  card: '#0C1222',
  inset: '#080D1B', // stat tiles, inputs, segmented track
  segmentOn: '#15203B',
  line: '#1B2440', // hairline borders / dividers
  track: '#16203A', // meter / progress tracks

  // text
  text: '#ECF2FA',
  textSecondary: '#9FB0CB',
  textMuted: '#6D7E9B', // labels, timestamps
  textOnAccent: '#061404',

  // accent (Option B · Night Neon lime)
  accent: '#8CFF40',
  accentText: '#A8FF6E',
  accentSoft: 'rgba(140, 255, 64, 0.12)',
  accentLine: 'rgba(140, 255, 64, 0.34)',

  // semantic status (signal quality / alerts)
  good: '#8CFF40',
  goodSoft: 'rgba(140, 255, 64, 0.12)',
  goodLine: 'rgba(140, 255, 64, 0.32)',
  warn: '#FFB020',
  warnSoft: 'rgba(255, 176, 32, 0.12)',
  warnLine: 'rgba(255, 176, 32, 0.34)',
  bad: '#FF4D5E',
  badSoft: 'rgba(255, 77, 94, 0.13)',
  badLine: 'rgba(255, 77, 94, 0.35)',
  neutral: '#6D7E9B',

  scrim: 'rgba(2, 4, 10, 0.72)',
} as const;

export const space = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 14,
  card: 20,
  sheet: 28,
  pill: 999,
} as const;

export const layout = {
  screenPadding: 16,
  cardPadding: 16,
  appBarHeight: 56,
  tabBarHeight: 64,
  minTouch: 48,
  hairline: 1,
} as const;

export const tnum: TextStyle = { fontVariant: ['tabular-nums'] };

export const type = {
  display: {
    fontSize: 52,
    lineHeight: 56,
    fontWeight: '700',
    letterSpacing: -1.4,
    color: colors.text,
    ...tnum,
  },
  metric: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '700',
    color: colors.text,
    ...tnum,
  },
  metricUnit: { fontSize: 13, fontWeight: '600', color: colors.textSecondary },
  title: { fontSize: 19, lineHeight: 24, fontWeight: '700', color: colors.text },
  sectionLabel: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '700',
    letterSpacing: 1.4,
    textTransform: 'uppercase',
    color: colors.textMuted,
  },
  body: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  rowTitle: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: colors.text },
  rowMeta: { fontSize: 12.5, lineHeight: 17, color: colors.textMuted },
  kvValue: { fontSize: 15, fontWeight: '600', color: colors.text, ...tnum },
  mono: { fontFamily: 'monospace', fontSize: 13, color: colors.text, ...tnum },
  pill: { fontSize: 12, fontWeight: '700', letterSpacing: 0.3 },
  tabLabel: { fontSize: 11.5, fontWeight: '600' },
  button: { fontSize: 15, fontWeight: '700' },
} satisfies Record<string, TextStyle>;

export const primitives = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  screenContent: {
    paddingHorizontal: layout.screenPadding,
    paddingTop: space.xs,
    paddingBottom: space.xxl,
    gap: space.md,
  },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.line,
    padding: layout.cardPadding,
  },
  heroAccentLine: {
    position: 'absolute',
    top: 0,
    left: 24,
    right: 24,
    height: 2,
    backgroundColor: colors.accent,
    opacity: 0.8,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
  },
  divider: { height: 1, backgroundColor: colors.line },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },

  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderWidth: 1,
  },
  pillAccent: { backgroundColor: colors.accentSoft, borderColor: colors.accentLine },
  pillGood: { backgroundColor: colors.goodSoft, borderColor: colors.goodLine },
  pillWarn: { backgroundColor: colors.warnSoft, borderColor: colors.warnLine },
  pillBad: { backgroundColor: colors.badSoft, borderColor: colors.badLine },
  pillNeutral: { backgroundColor: colors.inset, borderColor: colors.line },

  statTile: {
    flex: 1,
    backgroundColor: colors.inset,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.lg,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },

  segmented: {
    flexDirection: 'row',
    backgroundColor: colors.inset,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.lg,
    padding: 4,
    gap: 2,
  },
  segment: {
    flex: 1,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
    flexDirection: 'row',
    gap: 5,
    paddingHorizontal: 6,
  },
  segmentOn: { backgroundColor: colors.segmentOn },

  button: {
    height: 48,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 16,
  },
  buttonPrimary: { backgroundColor: colors.accent },
  buttonSecondary: { backgroundColor: colors.inset, borderWidth: 1, borderColor: colors.line },
  buttonDanger: { backgroundColor: colors.badSoft, borderWidth: 1, borderColor: colors.badLine },

  input: {
    height: 48,
    backgroundColor: colors.inset,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    color: colors.text,
    fontSize: 14,
  },

  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  iconTile: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: colors.inset,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },

  tabBar: {
    flexDirection: 'row',
    minHeight: layout.tabBarHeight,
    backgroundColor: colors.bgSunken,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    paddingHorizontal: 6,
    paddingTop: 6,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    minHeight: layout.minTouch,
  },
  tabIndicator: {
    width: 56,
    height: 30,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabIndicatorOn: { backgroundColor: colors.accentSoft },

  sheet: {
    backgroundColor: colors.card,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    borderTopWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: 16,
  },
  sheetGrabber: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.line,
    alignSelf: 'center',
    marginTop: 10,
  },
} satisfies Record<string, ViewStyle | TextStyle>);

/** Signal quality -> color, driven by classifySignalQuality() in src/utils/signalQuality.ts */
export function qualityColor(level: string): string {
  switch (level) {
    case 'excellent':
    case 'good':
      return colors.good;
    case 'fair':
      return colors.warn;
    case 'poor':
      return colors.bad;
    default:
      return colors.neutral;
  }
}

/** RSSI -> color for Wi-Fi / BLE lists. */
export function rssiColor(rssi: number): string {
  if (rssi >= -60) return colors.good;
  if (rssi >= -75) return colors.warn;
  return colors.bad;
}

/** Missing values render as an em dash, never 0 or a placeholder. */
export function fmt(value: number | null | undefined, suffix = ''): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return `${value}${suffix}`;
}

/** Compact local timestamp, e.g. "4:12:08 PM". */
export function formatTime(timestamp?: number | null): string {
  if (timestamp == null || !Number.isFinite(timestamp)) return '—';
  return new Date(timestamp).toLocaleTimeString();
}
