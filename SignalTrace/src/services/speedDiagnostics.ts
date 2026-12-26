import { deviceInfoModule } from '@/native/SignalTraceNative';

const STORAGE_KEY = 'signaltrace.lastSpeedError.v1';

let memoryFallback: string | null = null;

/** Last speed-test failure message, persisted on this phone so an export can show it later. */
export async function loadLastSpeedError(): Promise<string | null> {
  if (!deviceInfoModule) {
    return memoryFallback;
  }
  try {
    const raw = await deviceInfoModule.getStorageItem(STORAGE_KEY);
    return raw && raw.length > 0 ? raw : null;
  } catch {
    return memoryFallback;
  }
}

export async function saveLastSpeedError(message: string | null): Promise<void> {
  memoryFallback = message;
  if (!deviceInfoModule) {
    return;
  }
  try {
    if (message == null) {
      await deviceInfoModule.removeStorageItem(STORAGE_KEY);
    } else {
      await deviceInfoModule.setStorageItem(STORAGE_KEY, message);
    }
  } catch {
    // Non-fatal persistence failure.
  }
}
