import { EmitterSubscription } from 'react-native';
import { create } from 'zustand';
import { BearingEstimate, BearingSample, BleDevice } from '@/types';
import {
  BLE_DEVICE_EVENT,
  BLE_SCAN_FAILED_EVENT,
  HEADING_EVENT,
  NativeBleDevice,
  bleScannerModule,
  createBleEmitter,
  createOrientationEmitter,
  deviceInfoModule,
  orientationModule,
} from '@/native/SignalTraceNative';
import {
  circularLerpDeg,
  mergeAdvertisement,
  pruneStale,
  sortByStrength,
} from '@/services/bleTracker';
import { estimateBearing } from '@/services/bearingEstimator';

const STALE_MS = 15000;
/** Selected / pinned devices are kept this long after their last advertisement. */
const LOCKED_KEEP_MS = 10 * 60 * 1000;
const PRUNE_INTERVAL_MS = 3000;
const MAX_BEARING_SAMPLES = 240;
/** Advertisements arrive by the hundred per second; the screen only needs a few updates. */
const FLUSH_INTERVAL_MS = 300;
const HEADING_SMOOTH_ALPHA = 0.25;
const BEARING_SMOOTH_ALPHA = 0.35;

const LABELS_KEY = 'signaltrace.bleLabels.v1';
const PINS_KEY = 'signaltrace.blePins.v1';
export const MAX_LABEL_LENGTH = 40;

interface BleStoreState {
  devices: BleDevice[];
  isScanning: boolean;
  realtime: boolean;
  supported: boolean;
  lastError?: string;

  selectedAddress?: string;
  /** Last real record of the selected device, kept while it is briefly not advertising. */
  selectedSnapshot?: BleDevice;

  /** Radar direction-finding state. */
  samplingAddress?: string;
  heading: number;
  bearingSamples: BearingSample[];
  bearingEstimate: BearingEstimate;
  /** Circular-smoothed bearing (degrees from magnetic north), or null. */
  smoothedBearing: number | null;

  /** Custom user labels keyed by device address (persisted on this phone). */
  labels: Record<string, string>;
  /** Pinned device addresses (persisted on this phone). */
  pinned: string[];
  prefsLoaded: boolean;

  startScan: () => Promise<void>;
  stopScan: () => Promise<void>;
  setRealtime: (value: boolean) => void;
  selectDevice: (address?: string) => void;
  startBearingSampling: (address: string) => Promise<void>;
  stopBearingSampling: () => Promise<void>;
  loadPrefs: () => Promise<void>;
  setLabel: (address: string, label: string) => Promise<void>;
  togglePin: (address: string) => Promise<void>;
}

const EMPTY_ESTIMATE: BearingEstimate = {
  bearing: null,
  confidence: 0,
  distanceMeters: 0,
  sampleCount: 0,
};

let deviceSub: EmitterSubscription | undefined;
let failSub: EmitterSubscription | undefined;
let headingSub: EmitterSubscription | undefined;
let pruneTimer: ReturnType<typeof setInterval> | undefined;
let flushTimer: ReturnType<typeof setTimeout> | undefined;
let pending: { raw: NativeBleDevice; heading: number }[] = [];
let startingScan = false;
let prefsPromise: Promise<void> | null = null;
let headingInitialized = false;
// Serialize persisted writes so quick edits can never land out of order.
let writeChain: Promise<void> = Promise.resolve();

function persist(key: string, value: string): Promise<void> {
  writeChain = writeChain
    .then(async () => {
      await deviceInfoModule?.setStorageItem(key, value);
    })
    .catch(() => undefined);
  return writeChain;
}

function cleanupScanResources(): void {
  deviceSub?.remove();
  failSub?.remove();
  deviceSub = undefined;
  failSub = undefined;
  if (pruneTimer) {
    clearInterval(pruneTimer);
    pruneTimer = undefined;
  }
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = undefined;
  }
  pending = [];
}

export const useBleStore = create<BleStoreState>((set, get) => {
  /** Queues an advertisement with the heading at the moment it arrived, which the radar needs. */
  function onDevice(raw: NativeBleDevice): void {
    pending.push({ raw, heading: get().heading });
    if (!flushTimer) {
      flushTimer = setTimeout(flush, FLUSH_INTERVAL_MS);
    }
  }

  /** Folds every queued advertisement in order, then updates the screen once. */
  function flush(): void {
    flushTimer = undefined;
    const batch = pending;
    pending = [];
    const state = get();
    const byAddress = new Map(state.devices.map((device) => [device.address, device]));
    let { selectedSnapshot, bearingSamples, bearingEstimate, smoothedBearing } = state;
    let devicesChanged = false;
    let bearingChanged = false;

    for (const { raw, heading } of batch) {
      const isSelected = state.selectedAddress === raw.address;
      // When live updates are paused, freeze the list (but still feed the radar
      // if a direction-finding session is active for this device).
      if (state.realtime || isSelected) {
        const existing =
          byAddress.get(raw.address) ??
          (isSelected && selectedSnapshot?.address === raw.address ? selectedSnapshot : undefined);
        const merged = mergeAdvertisement(existing, raw);
        byAddress.set(raw.address, merged);
        devicesChanged = true;
        if (isSelected) {
          selectedSnapshot = merged;
        }
      }

      if (state.samplingAddress === raw.address) {
        bearingChanged = true;
        bearingSamples = [...bearingSamples, { heading, rssi: raw.rssi, timestamp: raw.timestamp }].slice(
          -MAX_BEARING_SAMPLES,
        );
        bearingEstimate = estimateBearing(bearingSamples);
        if (bearingEstimate.bearing == null) {
          smoothedBearing = null;
        } else if (smoothedBearing == null) {
          smoothedBearing = bearingEstimate.bearing;
        } else {
          smoothedBearing =
            Math.round(circularLerpDeg(smoothedBearing, bearingEstimate.bearing, BEARING_SMOOTH_ALPHA) * 10) /
            10;
        }
      }
    }

    set({
      // Order is decided by the list UI (stable ordering); keep strongest-first as a base.
      ...(devicesChanged ? { devices: sortByStrength([...byAddress.values()]), selectedSnapshot } : {}),
      ...(bearingChanged ? { bearingSamples, bearingEstimate, smoothedBearing } : {}),
    });
  }

  return {
    devices: [],
    isScanning: false,
    realtime: true,
    supported: true,
    lastError: undefined,
    selectedAddress: undefined,
    selectedSnapshot: undefined,
    samplingAddress: undefined,
    heading: 0,
    bearingSamples: [],
    bearingEstimate: EMPTY_ESTIMATE,
    smoothedBearing: null,
    labels: {},
    pinned: [],
    prefsLoaded: false,

    loadPrefs: () => {
      if (prefsPromise) {
        return prefsPromise;
      }
      prefsPromise = (async () => {
        if (!deviceInfoModule) {
          set({ prefsLoaded: true });
          return;
        }
        try {
          const [rawLabels, rawPins] = await Promise.all([
            deviceInfoModule.getStorageItem(LABELS_KEY),
            deviceInfoModule.getStorageItem(PINS_KEY),
          ]);
          const labels: Record<string, string> = {};
          if (rawLabels) {
            const parsed = JSON.parse(rawLabels) as unknown;
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
                if (typeof v === 'string' && v.trim()) {
                  labels[k] = v;
                }
              }
            }
          }
          let pinned: string[] = [];
          if (rawPins) {
            const parsed = JSON.parse(rawPins) as unknown;
            if (Array.isArray(parsed)) {
              pinned = parsed.filter((v): v is string => typeof v === 'string');
            }
          }
          set({ labels, pinned, prefsLoaded: true });
        } catch {
          set({ prefsLoaded: true });
        }
      })();
      return prefsPromise;
    },

    setLabel: async (address: string, label: string) => {
      const trimmed = label.trim().slice(0, MAX_LABEL_LENGTH);
      const labels = { ...get().labels };
      if (trimmed) {
        labels[address] = trimmed;
      } else {
        delete labels[address];
      }
      set({ labels });
      await persist(LABELS_KEY, JSON.stringify(labels));
    },

    togglePin: async (address: string) => {
      const current = get().pinned;
      const pinned = current.includes(address)
        ? current.filter((a) => a !== address)
        : [address, ...current];
      set({ pinned });
      await persist(PINS_KEY, JSON.stringify(pinned));
    },

    startScan: async () => {
      if (get().isScanning || startingScan) {
        return;
      }
      if (!bleScannerModule) {
        set({ supported: false, lastError: 'Bluetooth scanning is unavailable in this build.' });
        return;
      }
      void get().loadPrefs();

      startingScan = true;
      try {
        const supported = await bleScannerModule.isSupported();
        if (!supported) {
          set({ supported: false, lastError: 'This device has no Bluetooth LE hardware.' });
          return;
        }

        cleanupScanResources();
        const emitter = createBleEmitter();
        deviceSub = emitter?.addListener(BLE_DEVICE_EVENT, onDevice);
        failSub = emitter?.addListener(BLE_SCAN_FAILED_EVENT, (payload: { errorCode: number }) => {
          cleanupScanResources();
          set({
            isScanning: false,
            lastError: `Bluetooth scan failed (code ${payload.errorCode}).`,
          });
        });

        await bleScannerModule.startScan();
        set({ isScanning: true, supported: true, lastError: undefined });

        pruneTimer = setInterval(() => {
          set((s) => {
            const now = Date.now();
            const keep = new Set<string>(s.pinned);
            if (s.selectedAddress) {
              keep.add(s.selectedAddress);
            }
            if (s.samplingAddress) {
              keep.add(s.samplingAddress);
            }
            const recent = pruneStale(s.devices, now, STALE_MS);
            const kept = s.devices.filter(
              (d) => keep.has(d.address) && now - d.lastSeenAt <= LOCKED_KEEP_MS,
            );
            const merged = [...recent];
            for (const d of kept) {
              if (!merged.some((m) => m.address === d.address)) {
                merged.push(d);
              }
            }
            return { devices: merged };
          });
        }, PRUNE_INTERVAL_MS);
      } catch (error) {
        cleanupScanResources();
        const message = error instanceof Error ? error.message : 'Failed to start Bluetooth scan.';
        set({ isScanning: false, lastError: message });
      } finally {
        startingScan = false;
      }
    },

    stopScan: async () => {
      cleanupScanResources();
      await get().stopBearingSampling();
      try {
        await bleScannerModule?.stopScan();
      } catch {
        // Best-effort; the subscription is already gone.
      }
      set({ isScanning: false });
    },

    setRealtime: (value: boolean) => set({ realtime: value }),

    selectDevice: (address?: string) => {
      if (!address) {
        set({ selectedAddress: undefined, selectedSnapshot: undefined });
        return;
      }
      const device = get().devices.find((d) => d.address === address);
      set({ selectedAddress: address, selectedSnapshot: device ?? get().selectedSnapshot });
    },

    startBearingSampling: async (address: string) => {
      headingSub?.remove();
      headingSub = undefined;
      headingInitialized = false;
      set({
        samplingAddress: address,
        bearingSamples: [],
        bearingEstimate: EMPTY_ESTIMATE,
        smoothedBearing: null,
      });
      if (orientationModule) {
        const emitter = createOrientationEmitter();
        headingSub = emitter?.addListener(HEADING_EVENT, (payload: { heading: number }) => {
          if (typeof payload?.heading !== 'number' || !Number.isFinite(payload.heading)) {
            return;
          }
          const raw = ((payload.heading % 360) + 360) % 360;
          const prev = get().heading;
          // Circular smoothing across the 0°/360° wrap so the compass doesn't jitter.
          const next = headingInitialized ? circularLerpDeg(prev, raw, HEADING_SMOOTH_ALPHA) : raw;
          headingInitialized = true;
          set({ heading: Math.round(next * 10) / 10 });
        });
        try {
          await orientationModule.start();
        } catch {
          headingSub?.remove();
          headingSub = undefined;
          // Heading sensor is optional; the radar still shows signal/distance.
        }
      }
    },

    stopBearingSampling: async () => {
      headingSub?.remove();
      headingSub = undefined;
      try {
        await orientationModule?.stop();
      } catch {
        // ignore
      }
      set({ samplingAddress: undefined });
    },
  };
});
