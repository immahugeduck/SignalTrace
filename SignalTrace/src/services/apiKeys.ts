import { create } from 'zustand';
import { appConfig } from '@/config';
import { deviceInfoModule } from '@/native/SignalTraceNative';

/**
 * On-device API keys for tower lookups (OpenCellID, WiGLE).
 *
 * Stored only in this app's private SharedPreferences on the phone (the same native
 * storage used for the baseline, BLE labels and speed history; allowBackup=false).
 * They are never compiled into the APK and never included in SignalTrace exports.
 *
 * Resolution order at lookup time: saved on-device key first, then the build-time
 * BuildConfig value (empty in public CI builds).
 */

export type ApiKeyName = 'opencellid' | 'wigle';

const STORAGE_KEYS: Record<ApiKeyName, string> = {
  opencellid: 'signaltrace.apiKey.opencellid.v1',
  wigle: 'signaltrace.apiKey.wigle.v1',
};

interface ApiKeyState {
  loaded: boolean;
  /** Keys saved on this phone (empty string = not saved). */
  saved: Record<ApiKeyName, string>;
  load: () => Promise<void>;
  saveKey: (name: ApiKeyName, value: string) => Promise<void>;
  clearKey: (name: ApiKeyName) => Promise<void>;
}

const memoryFallback: Record<ApiKeyName, string> = { opencellid: '', wigle: '' };
let loadPromise: Promise<void> | null = null;

async function readStored(name: ApiKeyName): Promise<string> {
  if (!deviceInfoModule) {
    return memoryFallback[name];
  }
  try {
    const raw = await deviceInfoModule.getStorageItem(STORAGE_KEYS[name]);
    return (raw ?? '').trim();
  } catch {
    return memoryFallback[name];
  }
}

export const useApiKeyStore = create<ApiKeyState>((set, get) => ({
  loaded: false,
  saved: { opencellid: '', wigle: '' },

  load: async () => {
    if (get().loaded) {
      return;
    }
    if (!loadPromise) {
      loadPromise = (async () => {
        const [opencellid, wigle] = await Promise.all([readStored('opencellid'), readStored('wigle')]);
        set({ saved: { opencellid, wigle }, loaded: true });
      })().finally(() => {
        loadPromise = null;
      });
    }
    await loadPromise;
  },

  saveKey: async (name, value) => {
    const trimmed = value.trim();
    if (!trimmed) {
      await get().clearKey(name);
      return;
    }
    memoryFallback[name] = trimmed;
    if (deviceInfoModule) {
      await deviceInfoModule.setStorageItem(STORAGE_KEYS[name], trimmed);
    }
    set((state) => ({ saved: { ...state.saved, [name]: trimmed }, loaded: true }));
  },

  clearKey: async (name) => {
    memoryFallback[name] = '';
    if (deviceInfoModule) {
      await deviceInfoModule.removeStorageItem(STORAGE_KEYS[name]);
    }
    set((state) => ({ saved: { ...state.saved, [name]: '' }, loaded: true }));
  },
}));

function buildTimeKey(name: ApiKeyName): string {
  return (name === 'opencellid' ? appConfig.openCellIdApiKey : appConfig.wigleApiToken).trim();
}

/** Pure resolution: on-device key wins, otherwise build-time key, otherwise ''. */
export function resolveApiKey(saved: string | undefined, buildTime: string | undefined): string {
  const local = (saved ?? '').trim();
  if (local) {
    return local;
  }
  return (buildTime ?? '').trim();
}

async function getKey(name: ApiKeyName): Promise<string> {
  await useApiKeyStore.getState().load();
  return resolveApiKey(useApiKeyStore.getState().saved[name], buildTimeKey(name));
}

export function getOpenCellIdApiKey(): Promise<string> {
  return getKey('opencellid');
}

export function getWigleApiToken(): Promise<string> {
  return getKey('wigle');
}

export type ApiKeySource = 'device' | 'build' | 'none';

export function keySource(name: ApiKeyName, saved: Record<ApiKeyName, string>): ApiKeySource {
  if (saved[name].trim()) {
    return 'device';
  }
  return buildTimeKey(name) ? 'build' : 'none';
}

/** Synchronous check for UI (call after load). */
export function hasAnyTowerApiKey(saved: Record<ApiKeyName, string>): boolean {
  return (
    resolveApiKey(saved.opencellid, buildTimeKey('opencellid')).length > 0 ||
    resolveApiKey(saved.wigle, buildTimeKey('wigle')).length > 0
  );
}
