import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Card, Meter, Pill } from '@/components/ui/Primitives';
import { colors, fmt, formatTime, qualityColor, radius, space, tnum, type } from '@/theme';
import { ScanSnapshot } from '@/types';
import { classifySignalQuality } from '@/utils/signalQuality';

interface SignalSummaryCardProps {
  latest?: ScanSnapshot;
  isScanning?: boolean;
  downgradeActive?: boolean;
  backgroundWatchActive?: boolean;
}

export function SignalSummaryCard({
  latest,
  isScanning = false,
  downgradeActive = false,
  backgroundWatchActive = false,
}: SignalSummaryCardProps): React.JSX.Element {
  const reading = latest?.reading;
  const quality = reading
    ? classifySignalQuality(reading)
    : { level: 'unknown', label: 'No reading', bars: 0 };

  const primaryDbm = reading?.rsrp ?? reading?.rssi;
  const primaryMetric = reading?.rsrp != null ? 'RSRP' : reading?.rssi != null ? 'RSSI' : null;
  const qColor = qualityColor(quality.level);

  const ageMs = reading ? Date.now() - reading.timestamp : 0;
  const isStale = Boolean(reading && ageMs > 30_000);

  const tacOrLac = reading?.tac ?? reading?.lac;
  const operator =
    reading?.mcc != null && reading?.mnc != null
      ? `${reading.mcc}-${String(reading.mnc).padStart(2, '0')}`
      : '—';

  const ghost = latest?.ghostAssessment;
  const suspicious = Boolean(ghost?.isLikelyGhost);

  return (
    <Card hero style={styles.card}>
      <View style={styles.topRow}>
        <View style={styles.eyebrowGroup}>
          <Text style={type.sectionLabel}>SERVING CELL</Text>
          {reading ? (
            <Pill label={reading.radioType} tone="accent" />
          ) : (
            <Pill
              label={isScanning ? 'Scanning' : 'No reading'}
              tone={isScanning ? 'accent' : 'neutral'}
              pulsing={isScanning}
            />
          )}
          {reading?.arfcn != null ? (
            <Pill label={`ARFCN ${reading.arfcn}`} tone="neutral" />
          ) : null}
        </View>
        {isStale ? <Pill label="Stale" tone="neutral" /> : null}
      </View>

      <View style={styles.heroRow}>
        <View style={styles.dbmBlock}>
          <View style={styles.dbmLine}>
            <Text style={type.display}>{fmt(primaryDbm)}</Text>
            <View style={styles.unitCol}>
              <Text style={styles.unitText}>dBm</Text>
              {primaryMetric ? <Text style={styles.metricTag}>· {primaryMetric}</Text> : null}
            </View>
          </View>
          <View style={styles.qualityMeta}>
            <Text style={[type.pill, { color: qColor }]}>{quality.label}</Text>
            {reading ? (
              <Text style={[type.rowMeta, tnum]}>Updated {formatTime(reading.timestamp)}</Text>
            ) : (
              <Text style={type.rowMeta}>
                {isScanning
                  ? 'Waiting for the first real reading…'
                  : 'Tap Start Scan to read live tower telemetry'}
              </Text>
            )}
          </View>
        </View>
        <Meter bars={quality.bars} color={qColor} />
      </View>

      <View style={styles.track}>
        <View
          style={[
            styles.trackFill,
            { width: `${Math.max(0, Math.min(100, quality.bars))}%`, backgroundColor: qColor },
          ]}
        />
      </View>

      <View style={styles.chipsRow}>
        <Pill
          label={downgradeActive ? '2G Guard · Downgraded' : '2G Guard · On watch'}
          tone={downgradeActive ? 'bad' : 'good'}
          dot
        />
        {backgroundWatchActive ? (
          <Pill label="Background Watch · Active" tone="accent" dot pulsing />
        ) : null}
        {ghost ? (
          <Pill
            label={
              suspicious
                ? `Suspicious pattern (${ghost.score})`
                : `Pattern: no flags (${ghost.score})`
            }
            tone={suspicious ? 'warn' : 'neutral'}
            dot={suspicious}
          />
        ) : null}
      </View>

      <View style={styles.kvGrid}>
        <View style={styles.kvCell}>
          <Text style={type.rowMeta}>CID</Text>
          <Text style={type.mono} numberOfLines={1}>
            {fmt(reading?.cid)}
          </Text>
        </View>
        <View style={styles.kvCell}>
          <Text style={type.rowMeta}>PCI</Text>
          <Text style={type.mono} numberOfLines={1}>
            {fmt(reading?.pci)}
          </Text>
        </View>
        <View style={styles.kvCell}>
          <Text style={type.rowMeta}>{reading?.tac != null ? 'TAC' : 'LAC'}</Text>
          <Text style={type.mono} numberOfLines={1}>
            {fmt(tacOrLac)}
          </Text>
        </View>
        <View style={styles.kvCell}>
          <Text style={type.rowMeta}>Operator</Text>
          <Text style={type.mono} numberOfLines={1}>
            {operator}
          </Text>
        </View>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.md },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  eyebrowGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 12,
  },
  dbmBlock: {
    flex: 1,
    gap: 4,
  },
  dbmLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  unitCol: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 4,
  },
  unitText: {
    color: colors.textSecondary,
    fontSize: 16,
    fontWeight: '700',
  },
  metricTag: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '600',
  },
  qualityMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexWrap: 'wrap',
  },
  track: {
    height: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.track,
    overflow: 'hidden',
  },
  trackFill: {
    height: 4,
    borderRadius: radius.pill,
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  kvGrid: {
    flexDirection: 'row',
    backgroundColor: colors.inset,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.lg,
    paddingVertical: 10,
    paddingHorizontal: 10,
    gap: 8,
  },
  kvCell: {
    flex: 1,
    gap: 2,
  },
});
