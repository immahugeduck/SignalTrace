import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors, radius, tnum, type } from '@/theme';
import { BleSignalSample } from '@/types';
import { clamp } from '@/utils/math';

interface BleSignalChartProps {
  history: BleSignalSample[];
  /** Number of most-recent samples to render. */
  window?: number;
  compact?: boolean;
}

const TOP_DBM = 0;
const BOTTOM_DBM = -100;
const GRID = [0, -25, -50, -75, -100];

function toFraction(rssi: number): number {
  return clamp((rssi - BOTTOM_DBM) / (TOP_DBM - BOTTOM_DBM), 0, 1);
}

/**
 * Lightweight, dependency-free signal-strength-over-time chart.
 */
export function BleSignalChart({
  history,
  window = 60,
  compact = false,
}: BleSignalChartProps): React.JSX.Element {
  const samples = history.slice(-window);
  const latest = samples.length > 0 ? samples[samples.length - 1].rssi : undefined;

  return (
    <View style={styles.wrapper}>
      {!compact ? (
        <Text style={styles.current}>{latest != null ? `${latest} dBm` : '—'}</Text>
      ) : null}
      <View style={[styles.plotRow, { height: compact ? 84 : 150 }]}>
        <View style={styles.axis}>
          {GRID.map((value) => (
            <Text key={value} style={[styles.axisLabel, tnum]}>
              {value}
            </Text>
          ))}
        </View>

        <View style={styles.plot}>
          {GRID.map((value) => (
            <View
              key={value}
              style={[styles.gridLine, { bottom: `${toFraction(value) * 100}%` }]}
            />
          ))}

          <View style={styles.bars}>
            {samples.map((sample, index) => (
              <View key={`${sample.timestamp}-${index}`} style={styles.barColumn}>
                <View
                  style={[
                    styles.bar,
                    {
                      height: `${toFraction(sample.rssi) * 100}%`,
                      opacity: index === samples.length - 1 ? 1 : 0.72,
                    },
                  ]}
                />
              </View>
            ))}
          </View>
        </View>
      </View>
      {!compact ? (
        <Text style={type.rowMeta}>
          Reflects the real Bluetooth LE scan refresh rate.
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    gap: 6,
  },
  current: {
    ...type.metric,
    textAlign: 'center',
  },
  plotRow: {
    flexDirection: 'row',
  },
  axis: {
    width: 34,
    justifyContent: 'space-between',
    paddingVertical: 2,
  },
  axisLabel: {
    color: colors.textMuted,
    fontSize: 10,
  },
  plot: {
    flex: 1,
    position: 'relative',
    backgroundColor: colors.inset,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.line,
    overflow: 'hidden',
  },
  gridLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: colors.line,
  },
  bars: {
    ...StyleSheet.absoluteFillObject,
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: 2,
    gap: 1,
  },
  barColumn: {
    flex: 1,
    height: '100%',
    justifyContent: 'flex-end',
  },
  bar: {
    backgroundColor: colors.accent,
    width: '100%',
    minHeight: 2,
    borderTopLeftRadius: 2,
    borderTopRightRadius: 2,
  },
});
