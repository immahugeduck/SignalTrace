import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { BleSignalChart } from '@/components/BleSignalChart';
import { Pill, PillTone, StatTile } from '@/components/ui/Primitives';
import { colors, rssiColor, space, tnum, type } from '@/theme';
import { BearingEstimate, BleSignalSample } from '@/types';
import { clamp } from '@/utils/math';

interface BleRadarProps {
  deviceLabel: string;
  rssi?: number;
  heading: number;
  estimate: BearingEstimate;
  history?: BleSignalSample[];
  /** Seconds since the last real advertisement when the signal is paused, else null. */
  pausedSeconds?: number | null;
}

const SIZE = 264;
const CENTER = SIZE / 2;
const RING_INSET = 22;
const RADIUS = CENTER - RING_INSET;
const MAX_DISTANCE_M = 40;
const TICKS = Array.from({ length: 36 }, (_, i) => i * 10);

/** Normalize angle to (-180, 180]. */
function normalizeDelta(deg: number): number {
  let a = ((deg + 180) % 360 + 360) % 360 - 180;
  if (a <= -180) a += 360;
  return a;
}

/** Polar (degrees clockwise from top) -> absolute {left, top} for a dot. */
function polarToOffset(
  angleDeg: number,
  radiusPx: number,
  dotSize: number,
): { left: number; top: number } {
  const rad = (angleDeg * Math.PI) / 180;
  const x = Math.sin(rad) * radiusPx;
  const y = -Math.cos(rad) * radiusPx;
  return { left: CENTER + x - dotSize / 2, top: CENTER + y - dotSize / 2 };
}

function rssiQuality(rssi?: number): { label: string; tone: PillTone } {
  if (rssi == null) return { label: 'No signal', tone: 'neutral' };
  if (rssi >= -60) return { label: 'Strong signal', tone: 'good' };
  if (rssi >= -75) return { label: 'Fair signal', tone: 'warn' };
  return { label: 'Weak signal', tone: 'bad' };
}

/**
 * AR-relative direction finder. The device blip is drawn at (bearing - heading)
 * so rotating the phone to face the device brings the blip to the top.
 */
export function BleRadar({
  deviceLabel,
  rssi,
  heading,
  estimate,
  history = [],
  pausedSeconds = null,
}: BleRadarProps): React.JSX.Element {
  const northOffset = polarToOffset(-heading, RADIUS + 11, 16);

  const hasBearing = estimate.bearing != null;
  const relativeAngle = hasBearing ? normalizeDelta((estimate.bearing as number) - heading) : 0;
  const distanceRadius = clamp(estimate.distanceMeters / MAX_DISTANCE_M, 0.14, 1) * RADIUS;
  const blipOffset = polarToOffset(relativeAngle, distanceRadius, 20);
  const haloOffset = polarToOffset(relativeAngle, distanceRadius, 36);

  const sig = rssiQuality(rssi);
  const confPct = Math.round(estimate.confidence * 100);
  const absRel = Math.round(Math.abs(relativeAngle));

  const guidance = !hasBearing
    ? 'Sampling data, please move your device slowly in a circle…'
    : absRel <= 8
      ? 'Facing the device — walk forward slowly'
      : relativeAngle > 0
        ? `Turn right ${absRel}° to face the device`
        : `Turn left ${absRel}° to face the device`;

  const relativeLabel = !hasBearing
    ? '—'
    : absRel <= 3
      ? '0° ahead'
      : relativeAngle > 0
        ? `${absRel}° R`
        : `${absRel}° L`;

  return (
    <View style={styles.container}>
      <View style={styles.pillRow}>
        <Pill label={sig.label} tone={sig.tone} dot />
        <Pill
          label={`Confidence ${confPct}%`}
          tone={confPct >= 60 ? 'accent' : 'neutral'}
        />
      </View>

      {pausedSeconds != null ? (
        <Text style={styles.paused}>
          Signal paused · {pausedSeconds} s ago
          {hasBearing ? ' · Holding last bearing' : ' · Holding last reading'}
        </Text>
      ) : null}

      <Text style={styles.guidance}>{guidance}</Text>

      <View style={styles.radarWrap}>
        <Text style={styles.frontLabel}>FRONT</Text>
        <View style={styles.radar}>
          {/* Concentric rings at 33 / 66 / 100% */}
          <View style={[styles.ring, styles.ringOuter]} />
          <View style={[styles.ring, styles.ringMid]} />
          <View style={[styles.ring, styles.ringInner]} />
          <View style={styles.crosshairV} />
          <View style={styles.crosshairH} />

          {/* 36 compass ticks every 10° */}
          {TICKS.map((deg) => {
            const major = deg % 90 === 0;
            const len = major ? 8 : 4;
            return (
              <View
                key={deg}
                style={[
                  styles.tickAnchor,
                  {
                    transform: [{ rotate: `${deg}deg` }, { translateY: -(RADIUS - len / 2) }],
                  },
                ]}
              >
                <View
                  style={{
                    width: major ? 2 : 1,
                    height: len,
                    backgroundColor: major ? colors.textMuted : colors.line,
                  }}
                />
              </View>
            );
          })}

          {/* Translucent bearing cone (+/-22°) & bearing line */}
          {hasBearing ? (
            <>
              <View
                pointerEvents="none"
                style={[
                  styles.conePivot,
                  { transform: [{ rotate: `${relativeAngle}deg` }] },
                ]}
              >
                <View style={styles.coneTriangle} />
                <View style={[styles.bearingLine, { height: distanceRadius }]} />
              </View>

              <View
                style={[
                  styles.blipHalo,
                  {
                    left: haloOffset.left,
                    top: haloOffset.top,
                    opacity: 0.25 + estimate.confidence * 0.45,
                  },
                ]}
              />
              <View
                style={[
                  styles.blip,
                  {
                    left: blipOffset.left,
                    top: blipOffset.top,
                    opacity: 0.45 + estimate.confidence * 0.55,
                  },
                ]}
              />
            </>
          ) : null}

          {/* Phone marker at center with front-facing caret */}
          <View style={styles.selfCaret} />
          <View style={styles.self} />

          {/* Magnetic North tick */}
          <View style={[styles.north, { left: northOffset.left, top: northOffset.top }]}>
            <Text style={styles.northText}>N</Text>
          </View>
        </View>
        <Text style={[type.rowMeta, tnum]}>
          {deviceLabel} · rings 13 · 26 · 40 m
        </Text>
      </View>

      <View style={styles.statsRow}>
        <StatTile
          label="Signal"
          value={rssi != null ? String(Math.round(rssi)) : '—'}
          unit={rssi != null ? 'dBm' : undefined}
          valueColor={rssi != null ? rssiColor(rssi) : undefined}
        />
        <StatTile
          label="Distance est."
          value={Number.isFinite(estimate.distanceMeters) ? String(estimate.distanceMeters) : '—'}
          unit="m"
        />
        <StatTile label="Bearing" value={relativeLabel} />
      </View>

      {history.length > 0 ? (
        <View style={styles.chartBlock}>
          <Text style={type.sectionLabel}>SIGNAL HISTORY</Text>
          <BleSignalChart history={history} window={40} compact />
        </View>
      ) : null}
    </View>
  );
}

const CONE_HALF_WIDTH = Math.round(Math.tan((22 * Math.PI) / 180) * RADIUS);

const styles = StyleSheet.create({
  container: {
    gap: space.md,
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  paused: {
    color: colors.warn,
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
  },
  guidance: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
  },
  radarWrap: {
    alignItems: 'center',
    gap: 4,
  },
  frontLabel: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.5,
    color: colors.accentText,
  },
  radar: {
    width: SIZE,
    height: SIZE,
    position: 'relative',
  },
  ring: {
    position: 'absolute',
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: SIZE,
  },
  ringOuter: {
    left: RING_INSET,
    top: RING_INSET,
    width: RADIUS * 2,
    height: RADIUS * 2,
    backgroundColor: colors.inset,
  },
  ringMid: {
    left: CENTER - RADIUS * 0.66,
    top: CENTER - RADIUS * 0.66,
    width: RADIUS * 1.32,
    height: RADIUS * 1.32,
  },
  ringInner: {
    left: CENTER - RADIUS * 0.33,
    top: CENTER - RADIUS * 0.33,
    width: RADIUS * 0.66,
    height: RADIUS * 0.66,
  },
  crosshairV: {
    position: 'absolute',
    left: CENTER,
    top: RING_INSET,
    width: 1,
    height: RADIUS * 2,
    backgroundColor: colors.line,
    opacity: 0.7,
  },
  crosshairH: {
    position: 'absolute',
    top: CENTER,
    left: RING_INSET,
    height: 1,
    width: RADIUS * 2,
    backgroundColor: colors.line,
    opacity: 0.7,
  },
  tickAnchor: {
    position: 'absolute',
    left: CENTER - 1,
    top: CENTER - 4,
    width: 2,
    height: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  conePivot: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: SIZE,
    height: SIZE,
    alignItems: 'center',
  },
  coneTriangle: {
    position: 'absolute',
    top: RING_INSET,
    width: 0,
    height: 0,
    borderLeftWidth: CONE_HALF_WIDTH,
    borderRightWidth: CONE_HALF_WIDTH,
    borderTopWidth: RADIUS,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderTopColor: 'rgba(140, 255, 64, 0.11)',
  },
  bearingLine: {
    position: 'absolute',
    bottom: CENTER,
    width: 1.5,
    backgroundColor: colors.accentLine,
  },
  selfCaret: {
    position: 'absolute',
    left: CENTER - 5,
    top: CENTER - 13,
    width: 0,
    height: 0,
    borderLeftWidth: 5,
    borderRightWidth: 5,
    borderBottomWidth: 7,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderBottomColor: colors.accent,
  },
  self: {
    position: 'absolute',
    left: CENTER - 5,
    top: CENTER - 5,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.text,
    borderWidth: 2,
    borderColor: colors.accent,
  },
  north: {
    position: 'absolute',
    width: 16,
    height: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  northText: {
    color: colors.bad,
    fontWeight: '800',
    fontSize: 12,
  },
  blipHalo: {
    position: 'absolute',
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.accentSoft,
    borderWidth: 1,
    borderColor: colors.accentLine,
  },
  blip: {
    position: 'absolute',
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.accent,
    borderWidth: 2,
    borderColor: colors.bg,
  },
  statsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  chartBlock: {
    gap: 6,
  },
});
