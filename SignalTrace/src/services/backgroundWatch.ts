import { PermissionsAndroid, Platform } from 'react-native';
import { signalWatchModule } from '@/native/SignalTraceNative';
import { DetectionEvent, DetectionEventKind, DetectionSeverity } from '@/types';

export interface WatchStatus {
  supported: boolean;
  watching: boolean;
  enabled: boolean;
  notificationsAllowed: boolean;
  lastCheckAt?: number;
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

/** Waits briefly for the service to come up and reports its real state, not just the saved setting. */
export async function waitForWatch(timeoutMs = 3000): Promise<WatchStatus> {
  const deadline = Date.now() + timeoutMs;
  let status = await getWatchStatus();
  while (!status.watching && status.enabled && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 200));
    status = await getWatchStatus();
  }
  return status;
}

/**
 * Android can kill the service (low memory, reboot, app update) and does not let a
 * location service restart itself from the background. If the user left the watch
 * on, start it again now. Call only while the app is on screen.
 */
export async function resumeWatchIfInterrupted(): Promise<WatchStatus> {
  const status = await getWatchStatus();
  if (!status.enabled || status.watching) {
    return status;
  }
  try {
    await startBackgroundWatch();
  } catch {
    return getWatchStatus();
  }
  return waitForWatch();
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

const num = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined;

/** Keeps only real numeric cell identity fields written by the native watch. */
function parseCell(raw: unknown): DetectionEvent['cell'] | undefined {
  if (typeof raw !== 'object' || raw === null) {
    return undefined;
  }
  const c = raw as Record<string, unknown>;
  const cell: NonNullable<DetectionEvent['cell']> = {};
  for (const key of ['cid', 'mcc', 'mnc', 'area', 'lac', 'tac'] as const) {
    const v = num(c[key]);
    if (v != null) {
      cell[key] = v;
    }
  }
  if (typeof c.radio === 'string' && c.radio.length > 0) {
    cell.radio = c.radio;
  }
  return cell.cid != null ? cell : undefined;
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
      .map((e) => {
        const event: DetectionEvent = {
          id: e.id as string,
          timestamp: e.timestamp as number,
          kind: e.kind as DetectionEventKind,
          severity: e.severity as DetectionSeverity,
          title: typeof e.title === 'string' ? e.title : 'Background watch event',
          detail: typeof e.detail === 'string' ? e.detail : '',
        };
        const cell = parseCell(e.cell);
        if (cell) {
          event.cell = cell;
        }
        return event;
      });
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
