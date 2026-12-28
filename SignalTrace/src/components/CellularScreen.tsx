import React, { useEffect, useMemo, useState } from 'react';
import { Alert, AppState, Linking, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { DataAnomalyList } from '@/components/DataAnomalyList';
import { DataUsageCard } from '@/components/DataUsageCard';
import { SignalSummaryCard } from '@/components/SignalSummaryCard';
import { TowerList } from '@/components/TowerList';
import { TowerMap } from '@/components/TowerMap';
import {
  Button,
  Card,
  EmptyState,
  Pill,
  SectionHeader,
  SegmentedControl,
  SegmentOption,
  SparkBars,
  StatTile,
} from '@/components/ui/Primitives';
import { hasAnyTowerApiKey, useApiKeyStore } from '@/services/apiKeys';
import { deviceInfoModule } from '@/native/SignalTraceNative';
import {
  ensureNotificationPermission,
  isBackgroundWatchSupported,
  resumeWatchIfInterrupted,
  startBackgroundWatch,
  waitForWatch,
  stopBackgroundWatch,
} from '@/services/backgroundWatch';
import { shareLog } from '@/services/exportLog';
import { ensureAndroidSignalPermissions } from '@/services/permissions';
import { useSignalStore } from '@/store/useSignalStore';
import { useTrafficStore } from '@/store/useTrafficStore';
import { useNetworkStore } from '@/store/useNetworkStore';
import { parseCellFromDetail } from '@/store/useSignalStore';
import { colors, formatTime, primitives, radius, space, tnum, type } from '@/theme';
import { DetectionEvent } from '@/types';

type CellularSegment = 'live' | 'towers' | 'alerts' | 'data';

const EVENT_COLORS: Record<DetectionEvent['severity'], string> = {
  info: colors.accent,
  warning: colors.warn,
  critical: colors.bad,
};

export function CellularScreen(): React.JSX.Element {
  const snapshots = useSignalStore((state) => state.snapshots);
  const isScanning = useSignalStore((state) => state.isScanning);
  const startScan = useSignalStore((state) => state.startScan);
  const stopScan = useSignalStore((state) => state.stopScan);
  const lastError = useSignalStore((state) => state.lastError);
  const events = useSignalStore((state) => state.events);
  const baseline = useSignalStore((state) => state.baseline);
  const downgradeActive = useSignalStore((state) => state.downgradeActive);
  const loadPersisted = useSignalStore((state) => state.loadPersisted);
  const resetTowerBaseline = useSignalStore((state) => state.resetTowerBaseline);
  const clearEvents = useSignalStore((state) => state.clearEvents);
  const mergeBackgroundEvents = useSignalStore((state) => state.mergeBackgroundEvents);
  const trustTowerFromEvent = useSignalStore((state) => state.trustTowerFromEvent);

  const trafficLatest = useTrafficStore((state) => state.latest);
  const trafficSupported = useTrafficStore((state) => state.supported);
  const usageAccessGranted = useTrafficStore((state) => state.usageAccessGranted);
  const anomalies = useTrafficStore((state) => state.anomalies);
  const startMonitoring = useTrafficStore((state) => state.startMonitoring);
  const stopMonitoring = useTrafficStore((state) => state.stopMonitoring);
  const refreshUsageAccess = useTrafficStore((state) => state.refreshUsageAccess);
  const openUsageAccessSettings = useTrafficStore((state) => state.openUsageAccessSettings);
  const trafficError = useTrafficStore((state) => state.lastError);
  const savedApiKeys = useApiKeyStore((state) => state.saved);
  const loadApiKeys = useApiKeyStore((state) => state.load);
  const towerApisConfigured = hasAnyTowerApiKey(savedApiKeys);

  const [segment, setSegment] = useState<CellularSegment>('live');
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const [watchActive, setWatchActive] = useState(false);
  const [lastCheckAt, setLastCheckAt] = useState<number | null>(null);
  const [trustingId, setTrustingId] = useState<string | null>(null);
  const [watchBusy, setWatchBusy] = useState(false);
  const [watchNotice, setWatchNotice] = useState<string | null>(null);
  const [notificationsBlocked, setNotificationsBlocked] = useState(false);
  const watchSupported = isBackgroundWatchSupported();

  // Prefer the most recent registered serving cell over trailing neighbor cells.
  const latest = useMemo(() => {
    for (let i = snapshots.length - 1; i >= 0; i--) {
      if (snapshots[i].reading.registered === true) {
        return snapshots[i];
      }
    }
    return snapshots.at(-1);
  }, [snapshots]);

  // Extract last ~60s of RSRP/RSSI samples for the live sparkbar chart.
  const rsrpHistory = useMemo(() => {
    const cutoff = Date.now() - 60_000;
    const recent = snapshots
      .filter((s) => s.reading.registered !== false && s.reading.timestamp >= cutoff)
      .map((s) => s.reading.rsrp ?? s.reading.rssi)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    if (recent.length > 0) {
      return recent.slice(-24);
    }
    return snapshots
      .filter((s) => s.reading.registered !== false)
      .map((s) => s.reading.rsrp ?? s.reading.rssi)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
      .slice(-24);
  }, [snapshots]);

  const hasCriticalAlert = useMemo(
    () =>
      downgradeActive ||
      events.some((e) => e.severity === 'critical') ||
      anomalies.some((a) => a.severity === 'critical'),
    [downgradeActive, events, anomalies],
  );

  const segmentOptions: SegmentOption<CellularSegment>[] = useMemo(
    () => [
      { key: 'live', label: 'Live' },
      { key: 'towers', label: 'Towers' },
      { key: 'alerts', label: 'Alerts', badgeDot: hasCriticalAlert },
      { key: 'data', label: 'Data' },
    ],
    [hasCriticalAlert],
  );

  useEffect(() => {
    void loadPersisted();
    void refreshUsageAccess();
    void loadApiKeys();
    void resumeWatchIfInterrupted().then((status) => {
      setWatchActive(status.watching);
      setLastCheckAt(status.lastCheckAt ?? null);
      if (status.watching && !status.notificationsAllowed) {
        setNotificationsBlocked(true);
      }
    });
  }, [loadPersisted, refreshUsageAccess, loadApiKeys]);

  // Refresh Usage Access state when returning from Android Settings.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void refreshUsageAccess();
        void mergeBackgroundEvents();
        void resumeWatchIfInterrupted().then((status) => {
          setWatchActive(status.watching);
          setLastCheckAt(status.lastCheckAt ?? null);
        });
      }
    });
    return () => {
      sub.remove();
    };
  }, [refreshUsageAccess, mergeBackgroundEvents]);

  // While the app is open, pull background-detected events into the log periodically.
  useEffect(() => {
    if (!watchActive) {
      return undefined;
    }
    const timer = setInterval(() => {
      void mergeBackgroundEvents();
    }, 20_000);
    return () => clearInterval(timer);
  }, [watchActive, mergeBackgroundEvents]);

  async function handleToggleWatch(): Promise<void> {
    setWatchNotice(null);
    setWatchBusy(true);
    try {
      if (watchActive) {
        await stopBackgroundWatch();
        setWatchActive(false);
        setNotificationsBlocked(false);
        return;
      }
      const granted = await ensureAndroidSignalPermissions();
      if (!granted) {
        setWatchNotice(
          'Location permission is required for Background Watch to read the real serving cell. Grant it in App Settings.',
        );
        setNotificationsBlocked(true);
        return;
      }
      const notificationsOk = await ensureNotificationPermission();
      await startBackgroundWatch();
      const status = await waitForWatch();
      setWatchActive(status.watching);
      if (!status.watching) {
        setWatchNotice('Android did not start Background Watch. Try again with SignalTrace open.');
        return;
      }
      setNotificationsBlocked(!notificationsOk || !status.notificationsAllowed);
      if (!notificationsOk) {
        setWatchNotice(
          'Background Watch is on, but notifications are blocked, so alerts will not appear. Allow notifications in App Settings. Detected events are still saved to the log below.',
        );
      }
    } catch (error) {
      setWatchActive(false);
      setWatchNotice(
        error instanceof Error ? `Could not start Background Watch: ${error.message}` : 'Could not start Background Watch.',
      );
    } finally {
      setWatchBusy(false);
    }
  }

  async function handleTrustTower(event: DetectionEvent): Promise<void> {
    setTrustingId(event.id);
    try {
      const ok = await trustTowerFromEvent(event.id);
      if (!ok) {
        setWatchNotice('Could not trust this tower: the alert does not include a real cell ID.');
      }
    } finally {
      setTrustingId(null);
    }
  }

  async function handleExportLog(): Promise<void> {
    try {
      await mergeBackgroundEvents();
      const signal = useSignalStore.getState();
      await shareLog({
        events: signal.events,
        baseline: signal.baseline,
        anomalies: useTrafficStore.getState().anomalies,
        findings: useNetworkStore.getState().findings,
      });
    } catch {
      setWatchNotice('Could not open the share sheet.');
    }
  }

  async function handleStartScan(): Promise<void> {
    setPermissionError(null);
    const granted = await ensureAndroidSignalPermissions();
    if (!granted) {
      setPermissionError(
        'Location and Phone State permissions are required to read real cellular towers. Grant them in App Settings and try again.',
      );
      return;
    }
    await Promise.all([startScan(), startMonitoring()]);
  }

  function handleStopScan(): void {
    stopScan();
    stopMonitoring();
  }

  async function openMobileSettings(): Promise<void> {
    setSettingsError(null);
    if (!deviceInfoModule) {
      setSettingsError('Settings shortcut is not available in this build.');
      return;
    }
    try {
      await deviceInfoModule.openMobileNetworkSettings();
    } catch {
      setSettingsError('Could not open Mobile network settings.');
    }
  }

  function confirmResetBaseline(): void {
    Alert.alert(
      'Reset tower baseline?',
      'This clears the on-device list of towers and LAC/TAC values your phone has learned.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Reset', style: 'destructive', onPress: () => void resetTowerBaseline() },
      ],
    );
  }

  return (
    <ScrollView
      style={primitives.screen}
      contentContainerStyle={primitives.screenContent}
      keyboardShouldPersistTaps="handled"
    >
      {downgradeActive ? (
        <Card style={styles.alertBanner}>
          <View style={primitives.rowBetween}>
            <Text style={styles.alertTitle}>Downgraded to 2G/3G after 5G/LTE</Text>
            <Pill label="ALERT" tone="bad" />
          </View>
          <Text style={styles.alertText}>
            Your phone dropped to an older radio generation after using 5G/LTE. Turning off
            &quot;Allow 2G&quot; in Mobile network settings blocks forced 2G downgrades on Android
            12+.
          </Text>
          <Button
            label="Open Mobile Network Settings"
            variant="danger"
            onPress={() => void openMobileSettings()}
          />
        </Card>
      ) : null}

      <SignalSummaryCard
        latest={latest}
        isScanning={isScanning}
        downgradeActive={downgradeActive}
        backgroundWatchActive={watchActive}
      />

      {permissionError ? (
        <EmptyState
          icon="lock"
          tone="bad"
          title="Cellular permissions needed"
          body={permissionError}
          actionLabel="Open App Settings"
          onAction={() => void Linking.openSettings()}
        />
      ) : null}

      {lastError ? (
        <View style={styles.errorBanner} accessibilityRole="alert">
          <Text style={styles.errorText}>{lastError}</Text>
        </View>
      ) : null}

      {trafficError ? (
        <View style={styles.errorBanner} accessibilityRole="alert">
          <Text style={styles.errorText}>{trafficError}</Text>
        </View>
      ) : null}

      <SegmentedControl options={segmentOptions} value={segment} onChange={setSegment} />

      {segment === 'live' ? (
        <View style={styles.sectionStack}>
          {snapshots.length === 0 && !isScanning ? (
            <EmptyState
              icon="cellular"
              title="Ready to scan cellular radios"
              body="Start a live scan to inspect your serving tower, RSRP history, local baseline, and 2G downgrade watch."
              actionLabel="Start Scan"
              onAction={() => void handleStartScan()}
            />
          ) : (
            <>
              <Button
                label={isScanning ? 'Stop Scan' : 'Start Scan'}
                variant={isScanning ? 'secondary' : 'primary'}
                onPress={isScanning ? handleStopScan : () => void handleStartScan()}
                accessibilityLabel={isScanning ? 'Stop cellular scan' : 'Start cellular scan'}
              />

              <Card style={styles.cardGap}>
                <SectionHeader
                  title="SIGNAL HISTORY (60S)"
                  right={
                    <Text style={[type.rowMeta, tnum]}>
                      {rsrpHistory.length > 0 ? `${rsrpHistory.length} samples` : '—'}
                    </Text>
                  }
                />
                {rsrpHistory.length > 0 ? (
                  <SparkBars values={rsrpHistory} min={-130} max={-50} height={60} />
                ) : (
                  <Text style={type.body}>
                    {isScanning
                      ? 'Waiting for the first real reading…'
                      : 'No signal samples in the current session.'}
                  </Text>
                )}
              </Card>

              <TowerList snapshots={snapshots} maxRows={5} title="RECENT CELLS" />
            </>
          )}
        </View>
      ) : null}

      {segment === 'towers' ? (
        <View style={styles.sectionStack}>
          <TowerMap snapshots={snapshots} />

          {!towerApisConfigured ? (
            <Card style={styles.cardGap}>
              <SectionHeader title="TOWER LOOKUPS" right={<Pill label="Not configured" tone="neutral" />} />
              <Text style={type.body}>
                Live tower geolocation requires an OpenCellID or WiGLE lookup key. Add one on the
                Device tab under API Keys (saved on this phone only). Local baseline and signal telemetry still work offline.
              </Text>
            </Card>
          ) : null}

          <TowerList snapshots={snapshots} maxRows={30} title="ALL RECORDED CELLS" />
        </View>
      ) : null}

      {segment === 'alerts' ? (
        <View style={styles.sectionStack}>
          {Platform.OS === 'android' ? (
            <Card style={styles.cardGap}>
              <SectionHeader
                title="BACKGROUND WATCH"
                right={
                  <Pill
                    label={watchActive ? 'Active' : 'Off'}
                    tone={watchActive ? 'accent' : 'neutral'}
                    dot
                    pulsing={watchActive}
                  />
                }
              />
              <Text style={type.body}>
                Keeps checking the real serving cell about every 15 seconds while SignalTrace is
                closed or the screen is off. It posts a local alert for 2G/3G downgrades after
                4G/5G, unfamiliar sites, and unexpected LAC/TAC changes. Each new cell alerts
                once; new sectors on a site you already know are logged without a notification. Events are merged into the detection log below. Unfamiliar-tower
                alerts wait until your baseline is mature (at least 10 readings and 2 distinct
                towers); 2G/3G downgrade alerts are active right away.
              </Text>
              <Button
                label={
                  watchBusy
                    ? 'Working…'
                    : watchActive
                      ? 'Turn Off Background Watch'
                      : 'Turn On Background Watch'
                }
                variant={watchActive ? 'secondary' : 'primary'}
                loading={watchBusy}
                disabled={!watchSupported || watchBusy}
                onPress={() => void handleToggleWatch()}
              />
              {lastCheckAt ? (
                <Text style={[type.rowMeta, tnum]}>
                  Last background check as of opening this screen: {new Date(lastCheckAt).toLocaleString()}
                </Text>
              ) : null}
              {!watchSupported ? (
                <Text style={type.rowMeta}>Background Watch is not available in this build.</Text>
              ) : null}
              {watchNotice ? <Text style={styles.errorText}>{watchNotice}</Text> : null}
              {notificationsBlocked ? (
                <Button
                  label="Open App Settings"
                  variant="secondary"
                  onPress={() => void Linking.openSettings()}
                />
              ) : null}
            </Card>
          ) : null}

          <Card style={styles.cardGap}>
            <SectionHeader
              title="2G DOWNGRADE GUARD"
              right={
                <Pill
                  label={downgradeActive ? 'Downgraded' : 'On watch'}
                  tone={downgradeActive ? 'bad' : 'good'}
                  dot
                />
              }
            />
            <Text style={type.body}>
              Android 12+ lets you disable &quot;Allow 2G&quot; per SIM in Mobile network settings.
              SignalTrace alerts on any drop from 5G/LTE to 2G or 3G.
            </Text>
            <Button
              label="Open Mobile Network Settings"
              variant="secondary"
              onPress={() => void openMobileSettings()}
            />
            {settingsError ? <Text style={styles.errorText}>{settingsError}</Text> : null}
          </Card>

          <Card style={styles.cardGap}>
            <SectionHeader
              title="LOCAL TOWER BASELINE"
              right={
                <Pill
                  label={baseline.totalReadings >= 3 ? 'Active' : 'Learning'}
                  tone={baseline.totalReadings >= 3 ? 'good' : 'neutral'}
                />
              }
            />
            <View style={styles.statsRow}>
              <StatTile label="Known cells" value={String(baseline.knownTowers)} />
              <StatTile label="Groups" value={String(baseline.groups)} />
              <StatTile label="Readings" value={String(baseline.totalReadings)} />
            </View>
            <Text style={type.body}>
              {baseline.totalReadings >= 10 && baseline.knownTowers >= 2
                ? 'Baseline is mature. Never-before-seen cell IDs or LAC/TAC shifts in familiar areas are logged below.'
                : 'Learning your normal towers. Unfamiliar-tower alerts start once the baseline is mature: at least 10 readings and 2 distinct towers. Phones normally hop between nearby sectors, so early alerts would be noise. 2G/3G downgrade alerts are active during learning.'}
            </Text>
            {baseline.updatedAt ? (
              <Text style={[type.rowMeta, tnum]}>
                Last updated {new Date(baseline.updatedAt).toLocaleString()}
              </Text>
            ) : null}
            <Button label="Reset Baseline" variant="danger" onPress={confirmResetBaseline} />
          </Card>

          <Card style={styles.cardGap}>
            <SectionHeader
              title={`DETECTION EVENT LOG (${events.length})`}
              actionLabel={events.length > 0 ? 'Clear' : undefined}
              actionTone="bad"
              onAction={events.length > 0 ? () => void clearEvents() : undefined}
            />
            <Button
              label="Share / Export Log"
              variant="secondary"
              onPress={() => void handleExportLog()}
            />
            {events.length === 0 ? (
              <Text style={type.body}>
                No new-tower, downgrade, handoff-latency, LAC/TAC, or signal-drop events logged.
              </Text>
            ) : (
              <View>
                {events.slice(0, 25).map((event, index) => (
                  <View
                    key={event.id}
                    style={[styles.eventRow, index === 0 ? styles.eventRowFirst : undefined]}
                  >
                    <View
                      style={[
                        styles.eventDot,
                        {
                          backgroundColor: event.trusted
                            ? colors.accent
                            : EVENT_COLORS[event.severity],
                        },
                      ]}
                    />
                    <View style={styles.eventMain}>
                      <View style={primitives.rowBetween}>
                        <Text style={type.rowTitle} numberOfLines={1}>
                          {event.title}
                        </Text>
                        <Text style={[type.rowMeta, tnum]}>{formatTime(event.timestamp)}</Text>
                      </View>
                      <Text style={type.body}>{event.detail}</Text>
                      {event.kind === 'new_tower' ? (
                        event.trusted ? (
                          <Text style={styles.trustedText}>Trusted · saved to your local baseline</Text>
                        ) : (event.cell?.cid ?? parseCellFromDetail(event.detail)?.cid) != null ? (
                          <Button
                            label={trustingId === event.id ? 'Saving…' : 'Trust tower'}
                            variant="secondary"
                            loading={trustingId === event.id}
                            disabled={trustingId != null}
                            onPress={() => void handleTrustTower(event)}
                            accessibilityLabel="Trust this tower and add it to the local baseline"
                          />
                        ) : null
                      ) : null}
                    </View>
                  </View>
                ))}
              </View>
            )}
          </Card>

          <DataAnomalyList anomalies={anomalies} />
        </View>
      ) : null}

      {segment === 'data' ? (
        <View style={styles.sectionStack}>
          <DataUsageCard
            latest={trafficLatest}
            supported={trafficSupported}
            usageAccessGranted={usageAccessGranted}
            onRequestUsageAccess={openUsageAccessSettings}
          />
          <DataAnomalyList anomalies={anomalies} />
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  sectionStack: { gap: space.md },
  cardGap: { gap: space.md },
  statsRow: { flexDirection: 'row', gap: 8 },
  alertBanner: {
    backgroundColor: colors.badSoft,
    borderColor: colors.badLine,
    gap: space.sm,
  },
  alertTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
    flex: 1,
    paddingRight: 8,
  },
  alertText: {
    ...type.body,
    color: colors.text,
  },
  errorBanner: {
    backgroundColor: colors.badSoft,
    borderWidth: 1,
    borderColor: colors.badLine,
    borderRadius: radius.md,
    padding: 12,
  },
  errorText: {
    color: colors.bad,
    fontSize: 13,
    lineHeight: 18,
  },
  eventRow: {
    flexDirection: 'row',
    gap: 10,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  eventRowFirst: {
    borderTopWidth: 0,
    paddingTop: 4,
  },
  eventDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginTop: 6,
  },
  eventMain: {
    flex: 1,
    gap: 3,
  },
  trustedText: {
    color: colors.accentText,
    fontSize: 12,
    fontWeight: '600',
  },
});
