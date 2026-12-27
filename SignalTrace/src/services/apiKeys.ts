import { create } from 'zustand';
import { appConfig } from '@/config';
import { deviceInfoModule } from '@/native/SignalTraceNative';

/**
 * On-device API keys for tower lookups (OpenCellID, WiGLE) and the optional
 * Mapbox public token (pk.) for the tower map basemap.
 *
 * Stored only in this app's private SharedPreferences on the phone (the same native
 * storage used for the baseline, BLE labels and speed history; allowBackup=false).
 * They are never compiled into the APK and never included in SignalTrace exports.
 *
 * Resolution order at lookup time: saved on-device key first, then the build-time
 * BuildConfig value (empty in public CI builds).
 */

export type ApiKeyName = 'opencellid' | 'wigle' | 'mapbox';

const STORAGE_KEYS: Record<ApiKeyName, string> = {
  opencellid: 'signaltrace.apiKey.opencellid.v1',
  wigle: 'signaltrace.apiKey.wigle.v1',
  mapbox: 'signaltrace.apiKey.mapbox.v1',
};

interface ApiKeyState {
  loaded: boolean;
  /** Keys saved on this phone (empty string = not saved). */
  saved: Record<ApiKeyName, string>;
  load: () => Promise<void>;
  saveKey: (name: ApiKeyName, value: string) => Promise<void>;
  clearKey: (name: ApiKeyName) => Promise<void>;
}

const memoryFallback: Record<ApiKeyName, string> = { opencellid: '', wigle: '', mapbox: '' };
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
  saved: { opencellid: '', wigle: '', mapbox: '' },

  load: async () => {
    if (get().loaded) {
      return;
    }
    if (!loadPromise) {
      loadPromise = (async () => {
        const [opencellid, wigle, mapbox] = await Promise.all([
          readStored('opencellid'),
          readStored('wigle'),
          readStored('mapbox'),
        ]);
        set({ saved: { opencellid, wigle, mapbox }, loaded: true });
      })().finally(() => {
        loadPromise = null;
      });
    }
    await loadPromise;
  },

  saveKey: async (name, value) => {
    const trimmed = value.trim();
    if (name === 'mapbox' && trimmed) {
      const check = validateMapboxPublicToken(trimmed);
      if (!check.ok) {
        throw new Error(check.error);
      }
    }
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
  if (name === 'opencellid') return appConfig.openCellIdApiKey.trim();
  if (name === 'wigle') return appConfig.wigleApiToken.trim();
  return ''; // Mapbox token is on-device only; never built in.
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

export const MAPBOX_SECRET_TOKEN_MESSAGE = 'Use a public `pk.` token, not a secret `sk.` token.';

export type MapboxTokenValidation =
  | { ok: true; token: string }
  | { ok: false; error: string };

/**
 * Validates a user-entered Mapbox token. Only public pk. tokens are accepted;
 * secret sk. tokens are rejected so they can never be stored or sent to the map.
 */
export function validateMapboxPublicToken(raw: string): MapboxTokenValidation {
  const token = raw.trim();
  if (!token) {
    return { ok: false, error: 'Enter a Mapbox public token before saving.' };
  }
  if (/^sk\./i.test(token)) {
    return { ok: false, error: MAPBOX_SECRET_TOKEN_MESSAGE };
  }
  if (!/^pk\.[A-Za-z0-9._-]{10,}$/.test(token)) {
    return { ok: false, error: 'That does not look like a Mapbox public token. It should start with pk.' };
  }
  return { ok: true, token };
}

/** Saved Mapbox public token, or '' when none / invalid. */
export function getMapboxPublicToken(): Promise<string> {
  return getKey('mapbox').then((t) => (validateMapboxPublicToken(t).ok ? t.trim() : ''));
}
