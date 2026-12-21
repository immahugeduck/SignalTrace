import React, { useEffect, useMemo, useState } from 'react';
import { Alert, AppState, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { DataAnomalyList } from '@/components/DataAnomalyList';
import { DataUsageCard } from '@/components/DataUsageCard';
import { SignalSummaryCard } from '@/components/SignalSummaryCard';
import { TowerList } from '@/components/TowerList';
import { TowerMap } from '@/components/TowerMap';
import { appConfig, hasTowerApisConfigured } from '@/config';
import { deviceInfoModule } from '@/native/SignalTraceNative';
import { ensureAndroidSignalPermissions } from '@/services/permissions';
import { useSignalStore } from '@/store/useSignalStore';
import { useTrafficStore } from '@/store/useTrafficStore';
import { DetectionEvent } from '@/types';

const EVENT_COLORS: Record<DetectionEvent['severity'], string> = {
  info: '#38bdf8',
  warning: '#f59e0b',
  critical: '#ef4444',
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

  const trafficLatest = useTrafficStore((state) => state.latest);
  const trafficSupported = useTrafficStore((state) => state.supported);
  const usageAccessGranted = useTrafficStore((state) => state.usageAccessGranted);
  const anomalies = useTrafficStore((state) => state.anomalies);
  const startMonitoring = useTrafficStore((state) => state.startMonitoring);
  const stopMonitoring = useTrafficStore((state) => state.stopMonitoring);
  const refreshUsageAccess = useTrafficStore((state) => state.refreshUsageAccess);
  const openUsageAccessSettings = useTrafficStore((state) => state.openUsageAccessSettings);
  const trafficError = useTrafficStore((state) => state.lastError);

  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [permissionError, setPermissionError] = useState<string | null>(null);

  // Prefer the most recent registered serving cell over trailing neighbor cells.
  const latest = useMemo(() => {
    for (let i = snapshots.length - 1; i >= 0; i--) {
      if (snapshots[i].reading.registered === true) {
        return snapshots[i];
      }
    }
    return snapshots.at(-1);
  }, [snapshots]);

  useEffect(() => {
    void loadPersisted();
    void refreshUsageAccess();
  }, [loadPersisted, refreshUsageAccess]);

  // Refresh Usage Access state when returning from Android Settings.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void refreshUsageAccess();
      }
    });
    return () => {
      sub.remove();
    };
  }, [refreshUsageAccess]);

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
    <View style={styles.container}>
      {downgradeActive ? (
        <View style={styles.alertBanner} accessibilityRole="alert">
          <Text style={styles.alertTitle}>Downgraded to 2G/3G after 5G/LTE</Text>
          <Text style={styles.alertText}>
            Your phone is on an older radio generation after using 5G/LTE. This can be normal
            coverage, but forced downgrades are also used by interceptors. Turning off "Allow 2G"
            in Mobile network settings blocks 2G downgrades.
          </Text>
          <Pressable
            style={styles.alertButton}
            onPress={() => void openMobileSettings()}
            accessibilityRole="button"
          >
            <Text style={styles.buttonLabel}>Open Mobile Network Settings</Text>
          </Pressable>
        </View>
      ) : null}

      <SignalSummaryCard latest={latest} />
      <TowerMap snapshots={snapshots} />

      <DataUsageCard
        latest={trafficLatest}
        supported={trafficSupported}
        usageAccessGranted={usageAccessGranted}
        onRequestUsageAccess={openUsageAccessSettings}
      />

      <View style={styles.controls}>
        <Pressable
          style={[styles.button, isScanning ? styles.buttonMuted : styles.buttonPrimary]}
          onPress={isScanning ? handleStopScan : handleStartScan}
          accessibilityRole="button"
          accessibilityLabel={isScanning ? 'Stop cellular scan' : 'Start cellular scan'}
        >
          <Text style={styles.buttonLabel}>{isScanning ? 'Stop Scan' : 'Start Scan'}</Text>
        </Pressable>
      </View>

      {permissionError ? (
        <View style={styles.permissionBanner} accessibilityRole="alert">
          <Text style={styles.errorText}>{permissionError}</Text>
          <Pressable
            style={styles.buttonMutedSmall}
            onPress={() => void Linking.openSettings()}
            accessibilityRole="button"
          >
            <Text style={styles.buttonLabel}>Open App Settings</Text>
          </Pressable>
        </View>
      ) : null}

      {!hasTowerApisConfigured ? (
        <View style={styles.notice}>
          <Text style={styles.noticeText}>
            Add OPENCELLID_API_KEY and WIGLE_API_TOKEN to enable live tower geolocation.
          </Text>
        </View>
      ) : null}

      {appConfig.signalTraceApiBaseUrl ? (
        <Text style={styles.apiText}>Backend connected: {appConfig.signalTraceApiBaseUrl}</Text>
      ) : null}

      {lastError ? <Text style={styles.errorText}>{lastError}</Text> : null}
      {trafficError ? <Text style={styles.errorText}>{trafficError}</Text> : null}

      {/* 2G guard */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>2G Downgrade Guard</Text>
        <Text style={styles.meta}>
          Android 12+ lets you turn off "Allow 2G" per SIM (Mobile network / SIMs settings; the
          exact menu name varies by phone). SignalTrace flags any drop from 5G/LTE to 2G or 3G.
        </Text>
        <Pressable
          style={styles.buttonPrimarySmall}
          onPress={() => void openMobileSettings()}
          accessibilityRole="button"
        >
          <Text style={styles.buttonLabel}>Open Mobile Network Settings</Text>
        </Pressable>
        {settingsError ? <Text style={styles.errorText}>{settingsError}</Text> : null}
      </View>

      {/* Local baseline */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Local Tower Baseline</Text>
        <Text style={styles.meta}>
          Known towers: {baseline.knownTowers} · Area/operator groups: {baseline.groups} ·
          Readings: {baseline.totalReadings}
        </Text>
        <Text style={styles.meta}>
          {baseline.totalReadings >= 3
            ? 'Baseline is building from real cell readings stored only on this phone. A never-before-seen cell ID in a familiar area is flagged.'
            : 'Keep scanning in familiar areas to build a baseline (at least 3 readings per area/operator).'}
        </Text>
        {baseline.updatedAt ? (
          <Text style={styles.meta}>Last updated {new Date(baseline.updatedAt).toLocaleString()}</Text>
        ) : null}
        <Pressable
          style={styles.buttonMutedSmall}
          onPress={confirmResetBaseline}
          accessibilityRole="button"
        >
          <Text style={styles.buttonLabel}>Reset Baseline</Text>
        </Pressable>
      </View>

      {/* Detection event log */}
      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <Text style={styles.cardTitle}>Detection Event Log ({events.length})</Text>
          {events.length > 0 ? (
            <Pressable onPress={() => void clearEvents()} accessibilityRole="button">
              <Text style={styles.clearLink}>Clear</Text>
            </Pressable>
          ) : null}
        </View>
        {events.length === 0 ? (
          <Text style={styles.meta}>
            No new-tower, downgrade, handoff-latency, LAC/TAC, or signal-drop events logged.
          </Text>
        ) : (
          events.slice(0, 25).map((event) => (
            <View key={event.id} style={styles.eventRow}>
              <View style={[styles.dot, { backgroundColor: EVENT_COLORS[event.severity] }]} />
              <View style={styles.flex}>
                <Text style={styles.eventTitle}>{event.title}</Text>
                <Text style={styles.meta}>{event.detail}</Text>
                <Text style={styles.time}>{new Date(event.timestamp).toLocaleString()}</Text>
              </View>
            </View>
          ))
        )}
      </View>

      <Text style={styles.listTitle}>Network Alerts</Text>
      <DataAnomalyList anomalies={anomalies} />

      <Text style={styles.listTitle}>Recent Cells</Text>
      <TowerList snapshots={snapshots} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 14 },
  controls: { flexDirection: 'row' },
  button: { paddingHorizontal: 16, paddingVertical: 12, borderRadius: 12 },
  buttonPrimary: { backgroundColor: '#2563eb' },
  buttonPrimarySmall: {
    backgroundColor: '#2563eb',
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  buttonMuted: { backgroundColor: '#334155' },
  buttonMutedSmall: {
    backgroundColor: '#334155',
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  buttonLabel: { color: '#f8fafc', fontWeight: '700' },
  permissionBanner: {
    backgroundColor: '#1f1215',
    borderRadius: 12,
    padding: 12,
    gap: 8,
    borderWidth: 1,
    borderColor: '#7f1d1d',
  },
  notice: { backgroundColor: '#7c2d12', borderRadius: 12, padding: 12 },
  noticeText: { color: '#fed7aa' },
  apiText: { color: '#93c5fd', fontSize: 12 },
  errorText: { color: '#fca5a5', fontSize: 13 },
  listTitle: { color: '#e2e8f0', fontWeight: '700', fontSize: 16 },
  alertBanner: {
    backgroundColor: '#7f1d1d',
    borderRadius: 14,
    padding: 14,
    gap: 8,
    borderWidth: 1,
    borderColor: '#ef4444',
  },
  alertTitle: { color: '#fee2e2', fontWeight: '800', fontSize: 15 },
  alertText: { color: '#fecaca', fontSize: 13, lineHeight: 18 },
  alertButton: {
    backgroundColor: '#b91c1c',
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  card: {
    backgroundColor: '#0f1b2a',
    borderRadius: 14,
    padding: 14,
    gap: 8,
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  cardTitle: { color: '#f8fafc', fontSize: 16, fontWeight: '700' },
  meta: { color: '#94a3b8', fontSize: 12, lineHeight: 17 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  clearLink: { color: '#f87171', fontSize: 12, fontWeight: '700' },
  eventRow: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: '#020617',
    borderRadius: 10,
    padding: 10,
  },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 5 },
  flex: { flex: 1, gap: 2 },
  eventTitle: { color: '#e2e8f0', fontSize: 13, fontWeight: '600' },
  time: { color: '#64748b', fontSize: 11 },
});
