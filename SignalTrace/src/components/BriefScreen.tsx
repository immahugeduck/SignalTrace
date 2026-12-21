import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { appConfig } from '@/config';
import { localBrief, sanitizeBriefInput } from '@/services/sanitizeBrief';
import { useBleStore } from '@/store/useBleStore';
import { useNetworkStore } from '@/store/useNetworkStore';
import { useSignalStore } from '@/store/useSignalStore';
import { useTrafficStore } from '@/store/useTrafficStore';
import { useWifiStore } from '@/store/useWifiStore';

const REMOTE_BRIEF_TIMEOUT_MS = 8000;

export function BriefScreen(): React.JSX.Element {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [source, setSource] = useState<'local' | 'remote' | null>(null);

  const run = async () => {
    setBusy(true);
    try {
      const snapshots = useSignalStore.getState().snapshots;
      const netState = useNetworkStore.getState();
      const payload = sanitizeBriefInput({
        cells: snapshots.map((s) => s.reading),
        ghostFlagCount: snapshots.filter((s) => s.ghostAssessment.isLikelyGhost).length,
        wifi: useWifiStore.getState().accessPoints,
        ble: useBleStore.getState().devices,
        anomalies: useTrafficStore.getState().anomalies,
        network: netState.network,
        ping: netState.ping,
        findings: netState.findings,
        speedRuns: netState.speedRuns,
        detectionEvents: useSignalStore.getState().events,
        baseline: useSignalStore.getState().baseline,
      });
      const fallback = localBrief(payload);
      const base = appConfig.signalTraceApiBaseUrl.replace(/\/$/, '');
      if (base) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), REMOTE_BRIEF_TIMEOUT_MS);
        try {
          const res = await fetch(`${base}/api/brief`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
            signal: controller.signal,
          });
          if (res.ok) {
            const json = (await res.json()) as { brief?: string };
            setText(json.brief?.trim() || fallback);
            setSource('remote');
            return;
          }
        } catch {
          /* local fallback */
        } finally {
          clearTimeout(timer);
        }
      }
      setText(fallback);
      setSource('local');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.wrap}>
      <Text style={styles.lede}>
        Combined privacy-minimized brief across Cellular, Wi-Fi, Bluetooth, Traffic, and
        Network/Speed. Only counts, radio types, security classes, speeds, and heuristic
        flags are used. No BSSID, MAC, cell ID, IP, or device name leaves the phone.
      </Text>
      <Pressable
        style={[styles.btn, busy ? styles.btnDisabled : undefined]}
        onPress={() => void run()}
        disabled={busy}
        accessibilityRole="button"
      >
        {busy ? (
          <View style={styles.btnContent}>
            <ActivityIndicator size="small" color="#f8fafc" />
            <Text style={styles.btnLabel}>Building…</Text>
          </View>
        ) : (
          <Text style={styles.btnLabel}>Generate Brief</Text>
        )}
      </Pressable>
      {source ? (
        <Text style={styles.meta}>Source: {source === 'remote' ? 'API' : 'on-device'}</Text>
      ) : null}
      {text ? (
        <View style={styles.bodyCard}>
          <Text style={styles.body}>{text}</Text>
        </View>
      ) : (
        <View style={styles.empty}>
          <Text style={styles.meta}>
            Run scans in Cellular, Wi-Fi, BLE, or Network first, then tap Generate Brief to build
            an on-device summary.
          </Text>
        </View>
      )}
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
  meta: { color: '#94a3b8', fontSize: 12 },
  empty: { backgroundColor: '#0f1b2a', borderRadius: 10, padding: 14 },
  bodyCard: { backgroundColor: '#0f1b2a', borderRadius: 12, padding: 14 },
  body: { color: '#e2e8f0', fontSize: 14, lineHeight: 20 },
});
