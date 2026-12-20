import NetInfo from '@react-native-community/netinfo';
import { quickPing } from '@/services/netcheck';
import { makeEvent } from '@/services/towerBaseline';
import { CellReading, DetectionEvent, RadioType } from '@/types';

const SIGNAL_DROP_DB = 20;
const GOOD_SIGNAL_DBM = -100;
const HANDOFF_SPIKE_FACTOR = 2;
const HANDOFF_SPIKE_MIN_MS = 180;
const PING_BASELINE_MIN_SAMPLES = 3;
const PING_BASELINE_MAX_SAMPLES = 20;
const BASELINE_PING_INTERVAL_MS = 30 * 1000;

interface ServingState {
  timestamp: number;
  cid?: number;
  radioType: RadioType;
  signalDbm?: number;
  hadService: boolean;
}

let previous: ServingState | undefined;
let sawModernRadio = false;
let pingBaseline: number[] = [];
let lastBaselinePingAt = 0;
let pingInFlight = false;

export function resetDetectionMonitor(): void {
  previous = undefined;
  sawModernRadio = false;
}

export function getPingBaselineMs(): number | undefined {
  if (pingBaseline.length < PING_BASELINE_MIN_SAMPLES) {
    return undefined;
  }
  const sorted = [...pingBaseline].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function signalOf(r: CellReading): number | undefined {
  return r.rsrp ?? r.rssi;
}

function isModern(r: RadioType): boolean {
  return r === 'LTE' || r === 'NR';
}

function isLegacy(r: RadioType): boolean {
  return r === 'GSM' || r === 'WCDMA';
}

function radioLabel(r: RadioType): string {
  switch (r) {
    case 'GSM':
      return '2G/GSM';
    case 'WCDMA':
      return '3G/WCDMA';
    case 'CDMA':
      return 'CDMA';
    case 'LTE':
      return 'LTE';
    case 'NR':
      return '5G/NR';
    default:
      return 'unknown';
  }
}

export function pickServingCell(readings: CellReading[]): CellReading | undefined {
  return readings.find((r) => r.registered === true) ?? readings[0];
}

function recordPingSample(ms: number): void {
  pingBaseline = [...pingBaseline, ms].slice(-PING_BASELINE_MAX_SAMPLES);
}

async function isOnline(): Promise<boolean> {
  try {
    const state = await NetInfo.fetch();
    return state.isConnected === true && state.isInternetReachable !== false;
  } catch {
    return false;
  }
}

export interface MonitorResult {
  events: DetectionEvent[];
  /** Extra ghost-score reasons contributed by these detections, keyed for the serving cell. */
  ghostReasons: { reason: string; score: number }[];
  serving?: CellReading;
  downgradeActive: boolean;
}

/**
 * Compares the current serving cell with the previous scan and produces real
 * detection events: 5G/LTE -> 2G/3G downgrades, abrupt signal drops, service
 * loss, and (async) handoff latency spikes measured with a real ping.
 */
export async function monitorServingCell(readings: CellReading[]): Promise<MonitorResult> {
  const events: DetectionEvent[] = [];
  const ghostReasons: { reason: string; score: number }[] = [];
  const serving = pickServingCell(readings);
  const now = Date.now();

  if (!serving) {
    return { events, ghostReasons, downgradeActive: false };
  }

  const signal = signalOf(serving);
  const hadService = serving.cid != null || (serving.radioType !== 'UNKNOWN' && signal != null);
  const current: ServingState = {
    timestamp: serving.timestamp || now,
    cid: serving.cid,
    radioType: serving.radioType,
    signalDbm: signal,
    hadService,
  };

  const prev = previous;
  let handoff = false;

  if (prev) {
    // 2G / 3G downgrade after modern (5G/LTE) service
    if (
      (serving.radioType === 'GSM' || serving.radioType === 'WCDMA') &&
      sawModernRadio &&
      prev.radioType !== serving.radioType &&
      !isLegacy(prev.radioType)
    ) {
      const target = radioLabel(serving.radioType);
      events.push(
        makeEvent(
          'downgrade',
          serving.radioType === 'GSM' ? 'critical' : 'warning',
          `Downgrade to ${target}`,
          `Serving radio changed from ${radioLabel(prev.radioType)} to ${target} after 5G/LTE service. Consider turning off "Allow 2G" in Mobile network settings.`,
          current.timestamp,
        ),
      );
      if (serving.radioType === 'WCDMA') {
        // ghostDetector already scores LTE/5G -> GSM downgrades.
        ghostReasons.push({ reason: `Downgrade to ${target} after 5G/LTE service.`, score: 15 });
      }
    }

    // Abrupt signal drop
    if (prev.signalDbm != null && signal != null && prev.signalDbm - signal >= SIGNAL_DROP_DB) {
      events.push(
        makeEvent(
          'signal_drop',
          'warning',
          'Abrupt signal drop',
          `Serving signal fell ${Math.round(prev.signalDbm - signal)} dB (${prev.signalDbm} -> ${signal} dBm) between consecutive scans.`,
          current.timestamp,
        ),
      );
    }

    // Good signal -> no / unknown service
    if (
      prev.hadService &&
      prev.signalDbm != null &&
      prev.signalDbm >= GOOD_SIGNAL_DBM &&
      !hadService
    ) {
      events.push(
        makeEvent(
          'service_loss',
          'warning',
          'Service lost after good signal',
          `Previous scan had ${prev.signalDbm} dBm on ${radioLabel(prev.radioType)}; this scan reports no or unknown cellular service.`,
          current.timestamp,
        ),
      );
    }

    handoff = prev.cid != null && serving.cid != null && prev.cid !== serving.cid;
  }

  if (isModern(serving.radioType)) {
    sawModernRadio = true;
  }
  previous = current;

  const downgradeActive =
    (serving.radioType === 'GSM' || serving.radioType === 'WCDMA') && sawModernRadio;

  // Latency checks (real Cloudflare ping). Never block the scan loop on failure.
  if (!pingInFlight && hadService && (await isOnline())) {
    if (handoff) {
      pingInFlight = true;
      try {
        const ping = await quickPing(3);
        if (ping) {
          const baseline = getPingBaselineMs();
          if (
            baseline != null &&
            ping.latencyMs > baseline * HANDOFF_SPIKE_FACTOR &&
            ping.latencyMs > HANDOFF_SPIKE_MIN_MS
          ) {
            const ev = makeEvent(
              'handoff_latency',
              'warning',
              'Latency spike after tower handoff',
              `Cell ID changed and ping measured ${ping.latencyMs} ms vs rolling baseline ${baseline} ms (> 2x and > ${HANDOFF_SPIKE_MIN_MS} ms).`,
            );
            await onAsyncEvents?.([ev]);
          } else if (baseline == null || ping.latencyMs <= baseline * HANDOFF_SPIKE_FACTOR) {
            recordPingSample(ping.latencyMs);
          }
        }
      } finally {
        pingInFlight = false;
      }
    } else if (now - lastBaselinePingAt >= BASELINE_PING_INTERVAL_MS) {
      lastBaselinePingAt = now;
      pingInFlight = true;
      try {
        const ping = await quickPing(3);
        if (ping) {
          recordPingSample(ping.latencyMs);
        }
      } finally {
        pingInFlight = false;
      }
    }
  }

  return { events, ghostReasons, serving, downgradeActive };
}

let onAsyncEvents: ((events: DetectionEvent[]) => Promise<void>) | undefined;

export function setAsyncEventHandler(handler: (events: DetectionEvent[]) => Promise<void>): void {
  onAsyncEvents = handler;
}
