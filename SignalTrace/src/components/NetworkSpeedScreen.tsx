import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { dnsLookup, probeHost } from '@/services/netcheck';
import { overallNetworkLevel } from '@/services/networkAssessment';
import { summarizeSpeedRuns } from '@/services/speedHistory';
import { useNetworkStore } from '@/store/useNetworkStore';
import { DnsResult, ProbeResult, StatusLevel } from '@/types';

function levelColor(level: StatusLevel): string {
  switch (level) {
    case 'secure':
      return '#22c55e';
    case 'caution':
      return '#f59e0b';
    case 'risk':
      return '#ef4444';
    default:
      return '#64748b';
  }
}

export function NetworkSpeedScreen(): React.JSX.Element {
  const {
    network,
    publicIp,
    publicIpError,
    diagnosticsError,
    ping,
    findings,
    loadingDiagnostics,
    speedProgress,
    speedRuns,
    refreshDiagnostics,
    loadHistory,
    startSpeedTest,
    cancelSpeedTest,
    clearHistory,
  } = useNetworkStore();

  const [dnsHost, setDnsHost] = useState('cloudflare.com');
  const [dnsBusy, setDnsBusy] = useState(false);
  const [dnsResult, setDnsResult] = useState<DnsResult | null>(null);
  const [dnsError, setDnsError] = useState<string | null>(null);

  const [probeTarget, setProbeTarget] = useState('google.com');
  const [probeBusy, setProbeBusy] = useState(false);
  const [probeResult, setProbeResult] = useState<ProbeResult | null>(null);

  useEffect(() => {
    void loadHistory();
    void refreshDiagnostics();
  }, [loadHistory, refreshDiagnostics]);

  const isSpeedRunning =
    speedProgress.phase === 'latency' ||
    speedProgress.phase === 'download' ||
    speedProgress.phase === 'upload';

  const summary = summarizeSpeedRuns(speedRuns);
  const overall = overallNetworkLevel(findings);

  async function handleDns(): Promise<void> {
    if (!dnsHost.trim()) {
      return;
    }
    setDnsBusy(true);
    setDnsError(null);
    try {
      const res = await dnsLookup(dnsHost);
      setDnsResult(res);
    } catch (err) {
      setDnsError(err instanceof Error ? err.message : 'DNS lookup failed');
    } finally {
      setDnsBusy(false);
    }
  }

  async function handleProbe(): Promise<void> {
    if (!probeTarget.trim()) {
      return;
    }
    setProbeBusy(true);
    try {
      const res = await probeHost(probeTarget);
      setProbeResult(res);
    } finally {
      setProbeBusy(false);
    }
  }

  return (
    <View style={styles.wrap}>
      {/* Connection Health */}
      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <Text style={styles.cardTitle}>Connection Health</Text>
          <View style={[styles.pill, { backgroundColor: levelColor(overall) }]}>
            <Text style={styles.pillText}>{network.type.toUpperCase()}</Text>
          </View>
        </View>
        <View style={styles.statsRow}>
          <View style={styles.statBox}>
            <Text style={styles.statVal}>{ping ? `${ping.latencyMs} ms` : '—'}</Text>
            <Text style={styles.statLabel}>Ping</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.statVal}>{ping ? `${ping.jitterMs} ms` : '—'}</Text>
            <Text style={styles.statLabel}>Jitter</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.statVal}>{network.isVpn ? 'ON' : 'OFF'}</Text>
            <Text style={styles.statLabel}>VPN</Text>
          </View>
        </View>
        {diagnosticsError ? (
          <Text style={styles.err} accessibilityRole="alert">
            {diagnosticsError}
          </Text>
        ) : null}
        {findings.map((f) => (
          <View key={f.id} style={styles.findingRow}>
            <View style={[styles.dot, { backgroundColor: levelColor(f.level) }]} />
            <View style={styles.flex}>
              <Text style={styles.findingTitle}>{f.title}</Text>
              <Text style={styles.meta}>{f.detail}</Text>
            </View>
          </View>
        ))}
        <Pressable
          style={styles.secondaryBtn}
          onPress={() => void refreshDiagnostics()}
          disabled={loadingDiagnostics}
        >
          <Text style={styles.btnText}>
            {loadingDiagnostics ? 'Refreshing…' : 'Refresh Diagnostics'}
          </Text>
        </Pressable>
      </View>

      {/* Cloudflare Speed Test */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Cloudflare Speed Test</Text>
        <Text style={styles.meta}>
          Real throughput measured against speed.cloudflare.com (no simulated values).
        </Text>
        <View style={styles.statsRow}>
          <View style={styles.statBox}>
            <Text style={styles.statVal}>
              {speedProgress.downloadMbps != null
                ? `${speedProgress.downloadMbps.toFixed(1)}`
                : '—'}
            </Text>
            <Text style={styles.statLabel}>Down (Mbps)</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.statVal}>
              {speedProgress.uploadMbps != null ? `${speedProgress.uploadMbps.toFixed(1)}` : '—'}
            </Text>
            <Text style={styles.statLabel}>Up (Mbps)</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.statVal}>
              {speedProgress.latencyMs != null ? `${speedProgress.latencyMs} ms` : '—'}
            </Text>
            <Text style={styles.statLabel}>Ping</Text>
          </View>
        </View>

        {isSpeedRunning ? (
          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressFill,
                { width: `${Math.round(speedProgress.fraction * 100)}%` },
              ]}
            />
          </View>
        ) : null}

        <Text style={styles.meta}>Phase: {speedProgress.phase}</Text>
        {speedProgress.error ? <Text style={styles.err}>{speedProgress.error}</Text> : null}

        <Pressable
          style={isSpeedRunning ? styles.dangerBtn : styles.primaryBtn}
          onPress={isSpeedRunning ? cancelSpeedTest : () => void startSpeedTest()}
        >
          <Text style={styles.btnText}>
            {isSpeedRunning ? 'Cancel Test' : 'Run Speed Test'}
          </Text>
        </Pressable>
      </View>

      {/* Saved Speed History */}
      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <Text style={styles.cardTitle}>Speed History ({speedRuns.length})</Text>
          {speedRuns.length > 0 ? (
            <Pressable onPress={() => void clearHistory()}>
              <Text style={styles.clearLink}>Clear</Text>
            </Pressable>
          ) : null}
        </View>
        {summary ? (
          <Text style={styles.meta}>
            Avg: {summary.avgDownload} Mbps down · {summary.avgUpload} Mbps up · {summary.avgPing}{' '}
            ms ping
          </Text>
        ) : (
          <Text style={styles.meta}>No saved speed tests yet.</Text>
        )}
        {speedRuns.slice(0, 8).map((run) => (
          <View key={run.id} style={styles.historyRow}>
            <Text style={styles.findingTitle}>
              {run.downloadMbps.toFixed(1)} ↓ / {run.uploadMbps.toFixed(1)} ↑ Mbps · {run.pingMs} ms
            </Text>
            <Text style={styles.meta}>
              {new Date(run.timestamp).toLocaleString()} · {run.connectionType}
              {run.isp ? ` · ${run.isp}` : ''}
            </Text>
          </View>
        ))}
      </View>

      {/* Public IP / ISP / ASN */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Public IP & ISP (ipwho.is)</Text>
        {publicIpError ? <Text style={styles.err}>{publicIpError}</Text> : null}
        {publicIp ? (
          <View style={styles.kvList}>
            <Text style={styles.kv}>Public IP: {publicIp.ip} ({publicIp.type})</Text>
            <Text style={styles.kv}>ISP: {publicIp.isp}</Text>
            <Text style={styles.kv}>Org: {publicIp.org}</Text>
            <Text style={styles.kv}>ASN: {publicIp.asn}</Text>
            <Text style={styles.kv}>
              Location: {publicIp.city}, {publicIp.region}, {publicIp.country}
            </Text>
            <Text style={styles.kv}>Timezone: {publicIp.timezone}</Text>
          </View>
        ) : !publicIpError ? (
          <Text style={styles.meta}>Loading public IP…</Text>
        ) : null}
      </View>

      {/* DNS Lookup */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>DNS Lookup (dns.google)</Text>
        <TextInput
          style={styles.input}
          value={dnsHost}
          onChangeText={setDnsHost}
          placeholder="example.com"
          placeholderTextColor="#64748b"
          autoCapitalize="none"
          autoCorrect={false}
        />
        <Pressable style={styles.primaryBtn} onPress={() => void handleDns()} disabled={dnsBusy}>
          <Text style={styles.btnText}>{dnsBusy ? 'Resolving…' : 'Resolve A / AAAA'}</Text>
        </Pressable>
        {dnsError ? <Text style={styles.err}>{dnsError}</Text> : null}
        {dnsResult ? (
          <View style={styles.resultBox}>
            <Text style={styles.meta}>
              {dnsResult.host} · {dnsResult.ms} ms ·{' '}
              {dnsResult.resolved ? `${dnsResult.records.length} record(s)` : 'No records'}
            </Text>
            {dnsResult.records.map((rec, i) => (
              <Text key={`${rec.type}-${rec.data}-${i}`} style={styles.mono}>
                {rec.type}  {rec.data}  (TTL {rec.ttl}s)
              </Text>
            ))}
          </View>
        ) : null}
      </View>

      {/* Host Reachability */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Host Reachability Check</Text>
        <TextInput
          style={styles.input}
          value={probeTarget}
          onChangeText={setProbeTarget}
          placeholder="google.com"
          placeholderTextColor="#64748b"
          autoCapitalize="none"
          autoCorrect={false}
        />
        <Pressable
          style={styles.primaryBtn}
          onPress={() => void handleProbe()}
          disabled={probeBusy}
        >
          <Text style={styles.btnText}>{probeBusy ? 'Checking…' : 'Check Reachability'}</Text>
        </Pressable>
        {probeResult ? (
          <View style={styles.resultBox}>
            <Text style={styles.findingTitle}>
              {probeResult.host}: {probeResult.reachable ? 'Reachable' : 'Unreachable'}
            </Text>
            <Text style={styles.meta}>
              {probeResult.ms != null ? `${probeResult.ms} ms` : 'No timing'}
              {probeResult.status ? ` · HTTP ${probeResult.status}` : ''}
              {probeResult.error ? ` · ${probeResult.error}` : ''}
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 14 },
  card: {
    backgroundColor: '#0f1b2a',
    borderRadius: 14,
    padding: 14,
    gap: 10,
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  cardTitle: { color: '#f8fafc', fontSize: 16, fontWeight: '700' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  pill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  pillText: { color: '#020617', fontWeight: '800', fontSize: 11 },
  statsRow: { flexDirection: 'row', gap: 8 },
  statBox: {
    flex: 1,
    backgroundColor: '#020617',
    borderRadius: 10,
    padding: 10,
    alignItems: 'center',
  },
  statVal: { color: '#f8fafc', fontSize: 16, fontWeight: '800' },
  statLabel: { color: '#94a3b8', fontSize: 11, marginTop: 2 },
  findingRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 5 },
  flex: { flex: 1 },
  findingTitle: { color: '#e2e8f0', fontSize: 13, fontWeight: '600' },
  meta: { color: '#94a3b8', fontSize: 12 },
  err: { color: '#fca5a5', fontSize: 12 },
  primaryBtn: {
    backgroundColor: '#2563eb',
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
  },
  secondaryBtn: {
    backgroundColor: '#1e293b',
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  dangerBtn: {
    backgroundColor: '#b91c1c',
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
  },
  btnText: { color: '#f8fafc', fontWeight: '700', fontSize: 13 },
  progressTrack: {
    height: 8,
    backgroundColor: '#1e293b',
    borderRadius: 999,
    overflow: 'hidden',
  },
  progressFill: { height: 8, backgroundColor: '#38bdf8' },
  clearLink: { color: '#f87171', fontSize: 12, fontWeight: '700' },
  historyRow: {
    backgroundColor: '#020617',
    borderRadius: 8,
    padding: 8,
    gap: 2,
  },
  kvList: { gap: 4 },
  kv: { color: '#cbd5e1', fontSize: 13 },
  input: {
    backgroundColor: '#020617',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: '#f8fafc',
    fontSize: 14,
  },
  resultBox: {
    backgroundColor: '#020617',
    borderRadius: 10,
    padding: 10,
    gap: 4,
  },
  mono: { color: '#93c5fd', fontSize: 12, fontFamily: 'monospace' },
});
