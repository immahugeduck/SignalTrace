import { PermissionsAndroid, Platform } from 'react-native';
import { signalWatchModule } from '@/native/SignalTraceNative';
import { DetectionEvent, DetectionEventKind, DetectionSeverity } from '@/types';

export interface WatchStatus {
  supported: boolean;
  watching: boolean;
  enabled: boolean;
  notificationsAllowed: boolean;
}

const KINDS: DetectionEventKind[] = [
  'new_tower',
  'downgrade',
  'handoff_latency',
  'lac_mismatch',
  'signal_drop',
  'service_loss',
];
const SEVERITIES: DetectionSeverity[] = ['info', 'warning', 'critical'];

export function isBackgroundWatchSupported(): boolean {
  return Platform.OS === 'android' && signalWatchModule != null;
}

export async function getWatchStatus(): Promise<WatchStatus> {
  if (!isBackgroundWatchSupported() || !signalWatchModule) {
    return { supported: false, watching: false, enabled: false, notificationsAllowed: false };
  }
  try {
    const status = await signalWatchModule.isWatching();
    return { supported: true, ...status };
  } catch {
    return { supported: true, watching: false, enabled: false, notificationsAllowed: false };
  }
}

/**
 * Android 13+ (API 33) requires the runtime POST_NOTIFICATIONS permission for
 * the watch status and alert notifications to be visible.
 * Returns true when notifications can be shown (or the OS has no such prompt).
 */
export async function ensureNotificationPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    return false;
  }
  const api = typeof Platform.Version === 'number' ? Platform.Version : 0;
  if (api < 33) {
    return true;
  }
  try {
    const permission = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
    if (await PermissionsAndroid.check(permission)) {
      return true;
    }
    const result = await PermissionsAndroid.request(permission);
    return result === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
}

export async function startBackgroundWatch(): Promise<void> {
  if (!signalWatchModule) {
    throw new Error('Background Watch is not available in this build.');
  }
  await signalWatchModule.syncBaseline();
  await signalWatchModule.startWatch();
}

export async function stopBackgroundWatch(): Promise<void> {
  if (!signalWatchModule) {
    return;
  }
  await signalWatchModule.stopWatch();
}

export async function syncWatchBaseline(): Promise<void> {
  if (!signalWatchModule) {
    return;
  }
  try {
    await signalWatchModule.syncBaseline();
  } catch {
    // Best effort; the service reads the same persisted baseline directly.
  }
}

function parseEvents(raw: string): DetectionEvent[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed
      .filter((e): e is Record<string, unknown> => typeof e === 'object' && e !== null)
      .filter(
        (e) =>
          typeof e.id === 'string' &&
          typeof e.timestamp === 'number' &&
          KINDS.includes(e.kind as DetectionEventKind) &&
          SEVERITIES.includes(e.severity as DetectionSeverity),
      )
      .map((e) => ({
        id: e.id as string,
        timestamp: e.timestamp as number,
        kind: e.kind as DetectionEventKind,
        severity: e.severity as DetectionSeverity,
        title: typeof e.title === 'string' ? e.title : 'Background watch event',
        detail: typeof e.detail === 'string' ? e.detail : '',
      }));
  } catch {
    return [];
  }
}

/** Reads and clears real events detected by the native background service. */
export async function consumeBackgroundEvents(): Promise<DetectionEvent[]> {
  if (!signalWatchModule) {
    return [];
  }
  try {
    return parseEvents(await signalWatchModule.consumeBackgroundEvents());
  } catch {
    return [];
  }
}
