import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Modal,
  Pressable,
  ScrollView,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { Icon, IconName } from '@/components/ui/Icons';
import { colors, layout, primitives, radius, space, tnum, type } from '@/theme';

export type PillTone = 'accent' | 'good' | 'warn' | 'bad' | 'neutral';

export function PulsingDot({ color = colors.accent, size = 7 }: { color?: string; size?: number }): React.JSX.Element {
  const opacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0.25, duration: 750, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 1, duration: 750, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);

  return (
    <Animated.View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: color,
        opacity,
      }}
    />
  );
}

interface PillProps {
  label: string;
  tone?: PillTone;
  dot?: boolean;
  pulsing?: boolean;
  style?: StyleProp<ViewStyle>;
}

const PILL_BG: Record<PillTone, ViewStyle> = {
  accent: primitives.pillAccent,
  good: primitives.pillGood,
  warn: primitives.pillWarn,
  bad: primitives.pillBad,
  neutral: primitives.pillNeutral,
};

const PILL_TEXT_COLOR: Record<PillTone, string> = {
  accent: colors.accentText,
  good: colors.good,
  warn: colors.warn,
  bad: colors.bad,
  neutral: colors.textSecondary,
};

export function Pill({ label, tone = 'neutral', dot, pulsing, style }: PillProps): React.JSX.Element {
  const textColor = PILL_TEXT_COLOR[tone];
  return (
    <View style={[primitives.pill, PILL_BG[tone], style]}>
      {pulsing ? (
        <PulsingDot color={textColor} />
      ) : dot ? (
        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: textColor }} />
      ) : null}
      <Text style={[type.pill, { color: textColor }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

interface CardProps {
  children: React.ReactNode;
  hero?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function Card({ children, hero, style }: CardProps): React.JSX.Element {
  return (
    <View style={[primitives.card, hero ? styles.heroCard : undefined, style]}>
      {hero ? <View style={primitives.heroAccentLine} /> : null}
      {children}
    </View>
  );
}

interface SectionHeaderProps {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
  actionTone?: 'accent' | 'bad';
  right?: React.ReactNode;
}

export function SectionHeader({
  title,
  actionLabel,
  onAction,
  actionTone = 'accent',
  right,
}: SectionHeaderProps): React.JSX.Element {
  return (
    <View style={primitives.rowBetween}>
      <Text style={type.sectionLabel}>{title}</Text>
      {right ??
        (actionLabel && onAction ? (
          <Pressable onPress={onAction} hitSlop={10} accessibilityRole="button">
            <Text
              style={[
                type.pill,
                { color: actionTone === 'bad' ? colors.bad : colors.accentText },
              ]}
            >
              {actionLabel}
            </Text>
          </Pressable>
        ) : null)}
    </View>
  );
}

export interface SegmentOption<T extends string> {
  key: T;
  label: string;
  badgeDot?: boolean;
}

interface SegmentedControlProps<T extends string> {
  options: SegmentOption<T>[];
  value: T;
  onChange: (next: T) => void;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
}: SegmentedControlProps<T>): React.JSX.Element {
  return (
    <View style={primitives.segmented} accessibilityRole="tablist">
      {options.map((opt) => {
        const active = opt.key === value;
        return (
          <Pressable
            key={opt.key}
            style={[primitives.segment, active ? primitives.segmentOn : undefined]}
            onPress={() => onChange(opt.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={opt.label}
          >
            <Text
              style={[
                type.tabLabel,
                { color: active ? colors.accentText : colors.textMuted },
              ]}
              numberOfLines={1}
            >
              {opt.label}
            </Text>
            {opt.badgeDot ? (
              <View style={styles.segmentDot} />
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

interface StatTileProps {
  label: string;
  value: string;
  unit?: string;
  valueColor?: string;
}

export function StatTile({ label, value, unit, valueColor }: StatTileProps): React.JSX.Element {
  return (
    <View style={primitives.statTile}>
      <Text style={type.rowMeta} numberOfLines={1}>
        {label}
      </Text>
      <View style={styles.statValueRow}>
        <Text
          style={[type.metric, valueColor ? { color: valueColor } : undefined]}
          numberOfLines={1}
        >
          {value}
        </Text>
        {unit ? (
          <Text style={type.metricUnit} numberOfLines={1}>
            {unit}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

interface KeyValueRowProps {
  label: string;
  value?: string;
  mono?: boolean;
  first?: boolean;
  right?: React.ReactNode;
}

export function KeyValueRow({
  label,
  value,
  mono,
  first,
  right,
}: KeyValueRowProps): React.JSX.Element {
  return (
    <View style={[styles.kvRow, !first ? styles.kvRowBorder : undefined]}>
      <Text style={[type.body, styles.kvLabel]} numberOfLines={1}>
        {label}
      </Text>
      <View style={styles.kvRight}>
        {right ?? (
          <Text style={mono ? type.mono : type.kvValue} numberOfLines={1}>
            {value ?? '—'}
          </Text>
        )}
      </View>
    </View>
  );
}

interface ListRowProps {
  icon?: IconName;
  iconColor?: string;
  title: string;
  meta?: string;
  rightPrimary?: string;
  rightPrimaryColor?: string;
  rightSecondary?: string;
  rightSlot?: React.ReactNode;
  first?: boolean;
  onPress?: () => void;
  accessibilityLabel?: string;
}

export function ListRow({
  icon,
  iconColor = colors.accentText,
  title,
  meta,
  rightPrimary,
  rightPrimaryColor,
  rightSecondary,
  rightSlot,
  first,
  onPress,
  accessibilityLabel,
}: ListRowProps): React.JSX.Element {
  const content = (
    <View style={[primitives.listRow, first ? styles.listRowFirst : undefined]}>
      {icon ? (
        <View style={primitives.iconTile}>
          <Icon name={icon} color={iconColor} size={18} />
        </View>
      ) : null}
      <View style={styles.listMain}>
        <Text style={type.rowTitle} numberOfLines={1}>
          {title}
        </Text>
        {meta ? (
          <Text style={type.rowMeta} numberOfLines={2}>
            {meta}
          </Text>
        ) : null}
      </View>
      {rightSlot ?? (
        <View style={styles.listRight}>
          {rightPrimary != null ? (
            <Text
              style={[
                type.kvValue,
                rightPrimaryColor ? { color: rightPrimaryColor } : undefined,
              ]}
              numberOfLines={1}
            >
              {rightPrimary}
            </Text>
          ) : null}
          {rightSecondary != null ? (
            <Text style={[type.rowMeta, tnum]} numberOfLines={1}>
              {rightSecondary}
            </Text>
          ) : null}
        </View>
      )}
    </View>
  );

  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? title}
      >
        {content}
      </Pressable>
    );
  }
  return content;
}

/** 5-bar signal meter driven by classifySignalQuality().bars (0..100). */
export function Meter({ bars, color }: { bars: number; color: string }): React.JSX.Element {
  const lit = bars <= 0 ? 0 : Math.min(5, Math.max(1, Math.round(bars / 20)));
  const heights = [10, 15, 20, 26, 32];
  return (
    <View style={styles.meter} accessibilityLabel={`Signal meter ${lit} of 5 bars`}>
      {heights.map((h, i) => (
        <View
          key={h}
          style={[
            styles.meterBar,
            {
              height: h,
              backgroundColor: i < lit ? color : colors.track,
            },
          ]}
        />
      ))}
    </View>
  );
}

/** Compact 4-bar RSSI indicator for Wi-Fi and BLE list rows. */
export function SignalBars4({ rssi, color }: { rssi: number; color: string }): React.JSX.Element {
  const lit = rssi >= -55 ? 4 : rssi >= -67 ? 3 : rssi >= -78 ? 2 : 1;
  const heights = [5, 8, 11, 14];
  return (
    <View style={styles.bars4}>
      {heights.map((h, i) => (
        <View
          key={h}
          style={{
            width: 3,
            height: h,
            borderRadius: 1.5,
            backgroundColor: i < lit ? color : colors.track,
          }}
        />
      ))}
    </View>
  );
}

interface SparkBarsProps {
  values: number[];
  min?: number;
  max?: number;
  height?: number;
  color?: string;
}

export function SparkBars({
  values,
  min = -130,
  max = -50,
  height = 56,
  color = colors.accent,
}: SparkBarsProps): React.JSX.Element {
  const span = Math.max(1, max - min);
  return (
    <View style={[styles.sparkTrack, { height }]}>
      {values.map((v, i) => {
        const frac = Math.min(1, Math.max(0.08, (v - min) / span));
        return (
          <View key={i} style={styles.sparkCol}>
            <View
              style={[
                styles.sparkBar,
                {
                  height: `${Math.round(frac * 100)}%`,
                  backgroundColor: color,
                  opacity: i === values.length - 1 ? 1 : 0.65,
                },
              ]}
            />
          </View>
        );
      })}
    </View>
  );
}

interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger';
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  disabled,
  loading,
  style,
  accessibilityLabel,
}: ButtonProps): React.JSX.Element {
  const bgStyle =
    variant === 'primary'
      ? primitives.buttonPrimary
      : variant === 'danger'
        ? primitives.buttonDanger
        : primitives.buttonSecondary;

  const textColor =
    variant === 'primary'
      ? colors.textOnAccent
      : variant === 'danger'
        ? colors.bad
        : colors.text;

  return (
    <Pressable
      style={[primitives.button, bgStyle, disabled || loading ? styles.btnDisabled : undefined, style]}
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
    >
      {loading ? <ActivityIndicator size="small" color={textColor} /> : null}
      <Text style={[type.button, { color: textColor }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

interface CollapsibleProps {
  title: string;
  subtitle?: string;
  pill?: React.ReactNode;
  defaultOpen?: boolean;
  open?: boolean;
  onToggle?: (next: boolean) => void;
  children: React.ReactNode;
}

export function Collapsible({
  title,
  subtitle,
  pill,
  defaultOpen = false,
  open,
  onToggle,
  children,
}: CollapsibleProps): React.JSX.Element {
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const isOpen = open !== undefined ? open : internalOpen;

  function toggle(): void {
    const next = !isOpen;
    if (onToggle) {
      onToggle(next);
    } else {
      setInternalOpen(next);
    }
  }

  return (
    <Card style={styles.collapsibleCard}>
      <Pressable
        style={styles.collapsibleHeader}
        onPress={toggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: isOpen }}
        accessibilityLabel={title}
      >
        <View style={styles.listMain}>
          <Text style={type.rowTitle}>{title}</Text>
          {subtitle ? (
            <Text style={type.rowMeta} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        <View style={styles.collapsibleRight}>
          {pill}
          <Text style={styles.chevron}>{isOpen ? '▾' : '▸'}</Text>
        </View>
      </Pressable>
      {isOpen ? <View style={styles.collapsibleBody}>{children}</View> : null}
    </Card>
  );
}

interface EmptyStateProps {
  icon: IconName;
  title: string;
  body: string;
  actionLabel?: string;
  onAction?: () => void;
  tone?: 'neutral' | 'bad';
}

export function EmptyState({
  icon,
  title,
  body,
  actionLabel,
  onAction,
  tone = 'neutral',
}: EmptyStateProps): React.JSX.Element {
  const ringColor = tone === 'bad' ? colors.badLine : colors.line;
  const iconColor = tone === 'bad' ? colors.bad : colors.accentText;
  return (
    <Card style={styles.emptyCard}>
      <View style={[styles.emptyRing, { borderColor: ringColor }]}>
        <Icon name={icon} color={iconColor} size={24} />
      </View>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyBody}>{body}</Text>
      {actionLabel && onAction ? (
        <Button
          label={actionLabel}
          onPress={onAction}
          variant={tone === 'bad' ? 'secondary' : 'primary'}
          style={styles.emptyBtn}
        />
      ) : null}
    </Card>
  );
}

interface SheetProps {
  visible: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

export function Sheet({
  visible,
  title,
  subtitle,
  onClose,
  footer,
  children,
}: SheetProps): React.JSX.Element {
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.sheetBackdrop}>
        <Pressable style={styles.sheetScrimTap} onPress={onClose} accessibilityLabel="Close sheet" />
        <View style={[primitives.sheet, styles.sheetContainer]}>
          <View style={primitives.sheetGrabber} />
          <View style={styles.sheetHeader}>
            <View style={styles.listMain}>
              <Text style={type.title} numberOfLines={1}>
                {title}
              </Text>
              {subtitle ? (
                <Text style={type.rowMeta} numberOfLines={1}>
                  {subtitle}
                </Text>
              ) : null}
            </View>
            <Pressable
              style={styles.closeBtn}
              onPress={onClose}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={`Close ${title}`}
            >
              <Text style={styles.closeText}>✕</Text>
            </Pressable>
          </View>
          <ScrollView
            style={styles.sheetScroll}
            contentContainerStyle={styles.sheetScrollContent}
            keyboardShouldPersistTaps="handled"
          >
            {children}
          </ScrollView>
          {footer ? <View style={styles.sheetFooter}>{footer}</View> : null}
        </View>
      </View>
    </Modal>
  );
}

interface AppBarProps {
  screenTitle: string;
  statusPill?: React.ReactNode;
  extraAction?: React.ReactNode;
  onOpenBrief: () => void;
}

export function AppBar({
  screenTitle,
  statusPill,
  extraAction,
  onOpenBrief,
}: AppBarProps): React.JSX.Element {
  return (
    <View style={styles.appBar}>
      <View style={styles.appBarLeft}>
        <Text style={styles.brandKicker}>SIGNALTRACE</Text>
        <Text style={type.title} numberOfLines={1} accessibilityRole="header">
          {screenTitle}
        </Text>
      </View>
      <View style={styles.appBarRight}>
        {statusPill}
        {extraAction}
        <Pressable
          style={styles.briefBtn}
          onPress={onOpenBrief}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel="Open brief"
        >
          <Icon name="brief" color={colors.accentText} size={19} />
        </Pressable>
      </View>
    </View>
  );
}

export interface TabDefinition<T extends string> {
  key: T;
  label: string;
  icon: IconName;
}

interface BottomTabBarProps<T extends string> {
  tabs: TabDefinition<T>[];
  active: T;
  onSelect: (key: T) => void;
  bottomInset?: number;
}

export function BottomTabBar<T extends string>({
  tabs,
  active,
  onSelect,
  bottomInset = 0,
}: BottomTabBarProps<T>): React.JSX.Element {
  return (
    <View
      style={[primitives.tabBar, { paddingBottom: Math.max(6, bottomInset) }]}
      accessibilityRole="tablist"
    >
      {tabs.map((item) => {
        const selected = item.key === active;
        const tint = selected ? colors.accent : colors.textMuted;
        return (
          <Pressable
            key={item.key}
            style={primitives.tabItem}
            onPress={() => onSelect(item.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={`${item.label} tab`}
          >
            <View
              style={[
                primitives.tabIndicator,
                selected ? primitives.tabIndicatorOn : undefined,
              ]}
            >
              <Icon name={item.icon} color={tint} size={20} />
            </View>
            <Text
              style={[
                type.tabLabel,
                { color: selected ? colors.accentText : colors.textMuted },
              ]}
              numberOfLines={1}
            >
              {item.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  heroCard: {
    overflow: 'hidden',
  },
  segmentDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.bad,
  },
  statValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 4,
    marginTop: 4,
  },
  kvRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    gap: 12,
  },
  kvRowBorder: {
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  kvLabel: {
    flexShrink: 1,
  },
  kvRight: {
    flexShrink: 1,
    alignItems: 'flex-end',
  },
  listRowFirst: {
    borderTopWidth: 0,
    paddingTop: 4,
  },
  listMain: {
    flex: 1,
    gap: 2,
  },
  listRight: {
    alignItems: 'flex-end',
    gap: 2,
  },
  meter: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 4,
    height: 34,
  },
  meterBar: {
    width: 6,
    borderRadius: 3,
  },
  bars4: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 2,
    height: 14,
  },
  sparkTrack: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 3,
    backgroundColor: colors.inset,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.md,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  sparkCol: {
    flex: 1,
    height: '100%',
    justifyContent: 'flex-end',
  },
  sparkBar: {
    width: '100%',
    borderRadius: 2,
    minHeight: 3,
  },
  btnDisabled: {
    opacity: 0.55,
  },
  collapsibleCard: {
    paddingVertical: 12,
  },
  collapsibleHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    minHeight: 40,
  },
  collapsibleRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  chevron: {
    color: colors.textMuted,
    fontSize: 16,
    width: 16,
    textAlign: 'center',
  },
  collapsibleBody: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    gap: 10,
  },
  emptyCard: {
    alignItems: 'center',
    paddingVertical: 24,
    gap: 10,
  },
  emptyRing: {
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 1.5,
    backgroundColor: colors.inset,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  emptyBody: {
    ...type.body,
    textAlign: 'center',
    maxWidth: 300,
  },
  emptyBtn: {
    marginTop: 4,
    minWidth: 180,
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: colors.scrim,
    justifyContent: 'flex-end',
  },
  sheetScrimTap: {
    flex: 1,
  },
  sheetContainer: {
    maxHeight: '88%',
    paddingBottom: 20,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 14,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.inset,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: {
    color: colors.textSecondary,
    fontSize: 15,
    fontWeight: '700',
  },
  sheetScroll: {
    flexGrow: 0,
  },
  sheetScrollContent: {
    gap: space.md,
    paddingBottom: space.md,
  },
  sheetFooter: {
    paddingTop: space.sm,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  appBar: {
    height: layout.appBarHeight,
    paddingHorizontal: layout.screenPadding,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: colors.bg,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  appBarLeft: {
    flex: 1,
    justifyContent: 'center',
  },
  brandKicker: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.5,
    color: colors.accentText,
  },
  appBarRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  briefBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
