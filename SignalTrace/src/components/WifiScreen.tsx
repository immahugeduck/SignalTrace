import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useWifiStore } from '@/store/useWifiStore';

export function WifiScreen(): React.JSX.Element {
  const { accessPoints, scanning, error, lastScanAt, scan } = useWifiStore();
  return (
    <View style={styles.wrap}>
      <Text style={styles.lede}>
        Nearby access points from this phone&apos;s Wi-Fi radio. RSSI is not distance.
        Open / WEP / TKIP are weak-encryption leads, not proof of anything.
      </Text>
      <Pressable
        style={[styles.btn, scanning ? styles.btnDisabled : undefined]}
        onPress={() => void scan()}
        disabled={scanning}
        accessibilityRole="button"
        accessibilityLabel="Scan nearby Wi-Fi networks"
      >
        {scanning ? (
          <View style={styles.btnContent}>
            <ActivityIndicator size="small" color="#f8fafc" />
            <Text style={styles.btnLabel}>Scanning…</Text>
          </View>
        ) : (
          <Text style={styles.btnLabel}>Scan Wi-Fi</Text>
        )}
      </Pressable>
      {error ? (
        <Text style={styles.err} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      {lastScanAt ? (
        <Text style={styles.meta}>
          {accessPoints.length} APs · {new Date(lastScanAt).toLocaleTimeString()}
        </Text>
      ) : null}
      {accessPoints.length === 0 && !scanning ? (
        <View style={styles.empty}>
          <Text style={styles.meta}>
            {lastScanAt
              ? 'No Wi-Fi access points were returned. Ensure Wi-Fi and Location are turned on and try again.'
              : 'Tap Scan Wi-Fi to read nearby access points from this phone.'}
          </Text>
        </View>
      ) : null}
      {accessPoints.map((ap) => (
        <View key={ap.bssid} style={styles.row}>
          <Text style={styles.ssid}>{ap.ssid}</Text>
          <Text style={styles.meta}>
            {ap.rssi} dBm · {ap.band} · {ap.security}
          </Text>
          <Text style={styles.hint}>
            BSSID last-2 {ap.bssidTail} · {ap.capabilities}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  lede: { color: '#94a3b8', fontSize: 13, lineHeight: 18 },
  btn: { backgroundColor: '#2563eb', borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
  btnDisabled: { opacity: 0.7 },
  btnContent: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  btnLabel: { color: '#f8fafc', fontWeight: '700' },
  err: { color: '#f87171', fontSize: 13 },
  empty: { backgroundColor: '#0f1b2a', borderRadius: 10, padding: 14 },
  row: { backgroundColor: '#0f1b2a', borderRadius: 10, padding: 12, gap: 4 },
  ssid: { color: '#f8fafc', fontWeight: '700', fontSize: 16 },
  meta: { color: '#94a3b8', fontSize: 13 },
  hint: { color: '#64748b', fontSize: 11 },
});
