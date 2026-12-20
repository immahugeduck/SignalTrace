import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { deviceInfoModule } from '@/native/SignalTraceNative';
import { DeviceInfo } from '@/types';
import { formatBytes } from '@/utils/format';

export function DeviceScreen(): React.JSX.Element {
  const [info, setInfo] = useState<DeviceInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!deviceInfoModule) {
      setError('Device info native module is not available in this build.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await deviceInfoModule.getDeviceInfo();
      setInfo(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to read device info.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const usedFraction =
    info && info.totalStorageBytes > 0 ? info.usedStorageBytes / info.totalStorageBytes : 0;
  const usedPct = Math.round(usedFraction * 100);
  const barColor = usedPct >= 90 ? '#ef4444' : usedPct >= 75 ? '#f59e0b' : '#22c55e';

  return (
    <View style={styles.wrap}>
      <Text style={styles.lede}>
        Real hardware, OS, memory, and storage telemetry reported directly by Android.
      </Text>

      {error ? (
        <Text style={styles.err} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}

      {info ? (
        <>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Hardware &amp; OS</Text>
            <Text style={styles.row}>Manufacturer: {info.manufacturer}</Text>
            <Text style={styles.row}>Brand: {info.brand}</Text>
            <Text style={styles.row}>Model: {info.model} ({info.device})</Text>
            <Text style={styles.row}>
              OS: {info.osName} {info.osVersion} (API {info.apiLevel})
            </Text>
            <Text style={styles.row}>Security Patch: {info.securityPatch}</Text>
            <Text style={styles.row}>
              Environment: {info.isPhysicalDevice ? 'Physical Device' : 'Emulator'}
            </Text>
            <Text style={styles.row}>
              Airplane Mode: {info.isAirplaneMode ? 'Enabled' : 'Off'}
            </Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Internal Storage ({usedPct}% used)</Text>
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${usedPct}%`, backgroundColor: barColor }]} />
            </View>
            <Text style={styles.row}>Used: {formatBytes(info.usedStorageBytes)}</Text>
            <Text style={styles.row}>Free: {formatBytes(info.freeStorageBytes)}</Text>
            <Text style={styles.row}>Total: {formatBytes(info.totalStorageBytes)}</Text>
          </View>

          {info.totalRamBytes != null && info.availRamBytes != null ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Memory (RAM)</Text>
              <Text style={styles.row}>Available: {formatBytes(info.availRamBytes)}</Text>
              <Text style={styles.row}>Total: {formatBytes(info.totalRamBytes)}</Text>
            </View>
          ) : null}
        </>
      ) : loading ? (
        <View style={styles.loadingRow}>
          <ActivityIndicator size="small" color="#38bdf8" />
          <Text style={styles.lede}>Reading device info…</Text>
        </View>
      ) : null}

      <Pressable
        style={[styles.btn, loading ? styles.btnDisabled : undefined]}
        onPress={() => void load()}
        disabled={loading}
        accessibilityRole="button"
      >
        <Text style={styles.btnLabel}>{loading ? 'Refreshing…' : 'Refresh Device Info'}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  lede: { color: '#94a3b8', fontSize: 13 },
  err: { color: '#fca5a5', fontSize: 13 },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  card: {
    backgroundColor: '#0f1b2a',
    borderRadius: 14,
    padding: 14,
    gap: 6,
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  cardTitle: { color: '#f8fafc', fontSize: 16, fontWeight: '700', marginBottom: 4 },
  row: { color: '#cbd5e1', fontSize: 13 },
  track: {
    height: 10,
    backgroundColor: '#1e293b',
    borderRadius: 999,
    overflow: 'hidden',
    marginVertical: 4,
  },
  fill: { height: 10 },
  btn: {
    backgroundColor: '#2563eb',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  btnDisabled: { opacity: 0.7 },
  btnLabel: { color: '#f8fafc', fontWeight: '700' },
});
