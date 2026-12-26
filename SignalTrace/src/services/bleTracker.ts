import { BleDevice, BleDeviceType, BleSignalSample } from '@/types';
import { NativeBleDevice } from '@/native/SignalTraceNative';
import { rssiToDistanceMeters } from '@/utils/distance';

const MAX_HISTORY = 90;

/** EMA weight for each new advertisement (higher = follows changes faster). */
const EMA_ALPHA = 0.3;
/** A single packet this far (dB) from the smoothed level is treated as a spike unless repeated. */
const OUTLIER_DB = 18;
/** Max dB a rejected spike may still nudge the smoothed level. */
const OUTLIER_CLAMP_DB = 6;

function parseType(value?: string): BleDeviceType {
  switch (value) {
    case 'BR/EDR':
    case 'LE':
    case 'BR/EDR/LE':
      return value;
    default:
      return 'UNKNOWN';
  }
}

/**
 * Real-data RSSI smoothing: exponential moving average plus outlier clamping.
 * A single packet more than 18 dB away from the smoothed level is clamped (it barely
 * moves the average) unless the previous raw packet was already on the same side by
 * more than 18 dB, in which case the change is sustained and accepted.
 */
export function smoothRssi(
  previousSmoothed: number | undefined,
  previousRaw: number | undefined,
  raw: number,
): number {
  if (previousSmoothed == null || !Number.isFinite(previousSmoothed)) {
    return raw;
  }
  const delta = raw - previousSmoothed;
  let effective = raw;
  if (Math.abs(delta) > OUTLIER_DB) {
    const prevDelta = previousRaw != null ? previousRaw - previousSmoothed : 0;
    const sustained = Math.abs(prevDelta) > OUTLIER_DB && Math.sign(prevDelta) === Math.sign(delta);
    if (!sustained) {
      effective = previousSmoothed + Math.sign(delta) * OUTLIER_CLAMP_DB;
    }
  }
  return previousSmoothed + EMA_ALPHA * (effective - previousSmoothed);
}

/**
 * Folds a freshly received advertisement into the existing device record (or
 * creates one), appending to the bounded RSSI history and recomputing the
 * smoothed signal and distance estimate. Pure: returns a new object, never mutates `existing`.
 */
export function mergeAdvertisement(
  existing: BleDevice | undefined,
  raw: NativeBleDevice,
): BleDevice {
  const sample: BleSignalSample = { timestamp: raw.timestamp, rssi: raw.rssi };
  const history = [...(existing?.history ?? []), sample].slice(-MAX_HISTORY);
  const smoothedRssi = smoothRssi(existing?.smoothedRssi, existing?.rssi, raw.rssi);

  return {
    address: raw.address,
    // Keep a previously learned name if this advertisement omitted it.
    name: raw.name ?? existing?.name,
    rssi: raw.rssi,
    smoothedRssi: Math.round(smoothedRssi * 10) / 10,
    txPower: raw.txPower ?? existing?.txPower,
    type: parseType(raw.type),
    bondState: raw.bondState ?? existing?.bondState ?? 'Unbound',
    connectable: raw.connectable ?? existing?.connectable ?? true,
    manufacturerId: raw.manufacturerId ?? existing?.manufacturerId,
    manufacturerData: raw.manufacturerData ?? existing?.manufacturerData,
    firstSeenAt: existing?.firstSeenAt ?? raw.timestamp,
    lastSeenAt: raw.timestamp,
    distanceMeters: rssiToDistanceMeters(smoothedRssi, raw.txPower ?? existing?.txPower),
    history,
  };
}

/** Smoothed signal used for display, sorting, and distance. */
export function displayRssi(device: BleDevice): number {
  return device.smoothedRssi ?? device.rssi;
}

/** Sorts devices strongest-signal-first for the nearby list. */
export function sortByStrength(devices: BleDevice[]): BleDevice[] {
  return [...devices].sort((a, b) => displayRssi(b) - displayRssi(a));
}

/**
 * Drops devices not seen within `staleMs` so the live list self-prunes.
 * Addresses in `keep` (selected / pinned / locked devices) are retained so a brief
 * advertisement dropout never makes the device you are looking at disappear.
 */
export function pruneStale(
  devices: BleDevice[],
  now: number,
  staleMs: number,
  keep?: ReadonlySet<string>,
): BleDevice[] {
  return devices.filter(
    (device) => now - device.lastSeenAt <= staleMs || (keep?.has(device.address) ?? false),
  );
}

/** Circular mean of angles in degrees, result in [0, 360). */
export function circularMeanDeg(angles: number[]): number | null {
  if (angles.length === 0) {
    return null;
  }
  let x = 0;
  let y = 0;
  for (const a of angles) {
    const r = (a * Math.PI) / 180;
    x += Math.cos(r);
    y += Math.sin(r);
  }
  if (Math.abs(x) < 1e-9 && Math.abs(y) < 1e-9) {
    return null;
  }
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** Signed smallest difference a - b in (-180, 180]. */
export function angleDeltaDeg(a: number, b: number): number {
  let d = ((a - b + 540) % 360) - 180;
  if (d <= -180) {
    d += 360;
  }
  return d;
}

/** Moves `from` toward `to` by fraction `alpha` along the shortest arc. */
export function circularLerpDeg(from: number, to: number, alpha: number): number {
  return (from + angleDeltaDeg(to, from) * alpha + 360) % 360;
}
