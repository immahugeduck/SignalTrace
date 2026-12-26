import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  Button,
  Card,
  Collapsible,
  KeyValueRow,
  Pill,
  PillTone,
  SectionHeader,
  StatTile,
} from '@/components/ui/Primitives';
import { dnsLookup, probeHost } from '@/services/netcheck';
import { overallNetworkLevel } from '@/services/networkAssessment';
import { summarizeSpeedRuns } from '@/services/speedHistory';
import { useNetworkStore } from '@/store/useNetworkStore';
import { colors, formatTime, primitives, radius, space, tnum, type } from '@/theme';
import { DnsResult, ProbeResult, SpeedPhase, StatusLevel } from '@/types';

function levelTone(level: StatusLevel): PillTone {
  switch (level) {
    case 'secure':
      return 'good';
    case 'caution':
      return 'warn';
    case 'risk':
      return 'bad';
    default:
      return 'neutral';
  }
}

function levelLabel(level: StatusLevel): string {
  switch (level) {
    case 'secure':
      return 'Healthy';
    case 'caution':
      return 'Caution';
    case 'risk':
      return 'Risk';
    default:
      return 'Checking';
  }
}

function phaseLabel(phase: SpeedPhase): string | null {
  switch (phase) {
    case 'latency':
      return 'Measuring latency…';
    case 'download':
      return 'Measuring download throughput…';
    case 'upload':
      return 'Measuring upload throughput…';
    case 'done':
      return 'Test complete';
    case 'error':
      return 'Test failed';
    default:
      return null;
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
    lastSpeedError,
    refreshDiagnostics,
    loadHistory,
    startSpeedTest,
    cancelSpeedTest,
    clearHistory,
  } = useNetworkStore();

  const [dnsOpen, setDnsOpen] = useState(false);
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
  const latestRun = speedRuns[0];

  const displayDown =
    speedProgress.downloadMbps != null
      ? speedProgress.downloadMbps.toFixed(1)
      : latestRun
        ? latestRun.downloadMbps.toFixed(1)
        : '—';

  const displayUp =
    speedProgress.uploadMbps != null
      ? speedProgress.uploadMbps.toFixed(1)
      : latestRun
        ? latestRun.uploadMbps.toFixed(1)
        : '—';

  const displayPing =
    speedProgress.latencyMs != null
      ? String(speedProgress.latencyMs)
      : ping?.latencyMs != null
        ? String(ping.latencyMs)
        : latestRun
          ? String(latestRun.pingMs)
          : '—';

  const displayJitter =
    speedProgress.jitterMs != null
      ? String(speedProgress.jitterMs)
      : ping?.jitterMs != null
        ? String(ping.jitterMs)
        : latestRun
          ? String(latestRun.jitterMs)
          : '—';

  const gaugePct = isSpeedRunning
    ? Math.max(4, Math.min(100, Math.round(speedProgress.fraction * 100)))
    : displayDown !== '—'
      ? Math.min(100, Math.max(8, Math.round((Number(displayDown) / 300) * 100)))
      : 0;

  const statusText = phaseLabel(speedProgress.phase);

  async function handleDns(): Promise<void> {
    if (!dnsHost.trim()) return;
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
    if (!probeTarget.trim()) return;
    setProbeBusy(true);
    try {
      const res = await probeHost(probeTarget);
      setProbeResult(res);
    } finally {
      setProbeBusy(false);
    }
  }

  return (
    <ScrollView
      style={primitives.screen}
      contentContainerStyle={primitives.screenContent}
      keyboardShouldPersistTaps="handled"
    >
      {/* 1. Speed Hero */}
      <Card hero style={styles.cardGap}>
        <View style={primitives.rowBetween}>
          <Text style={type.sectionLabel}>SPEED TEST · CLOUDFLARE</Text>
          <Text style={[type.rowMeta, tnum]}>
            {latestRun ? `Last run ${formatTime(latestRun.timestamp)}` : 'No run yet'}
          </Text>
        </View>

        <View style={styles.speedHeroCenter}>
          <View style={styles.speedValueRow}>
            <Text style={type.display}>{displayDown}</Text>
            <Text style={styles.speedUnit}>Mbps</Text>
          </View>
          <Text style={type.rowMeta}>
            {statusText ?? 'Download throughput · speed.cloudflare.com'}
          </Text>
        </View>

        <View style={styles.gaugeTrack}>
          <View style={[styles.gaugeFill, { width: `${gaugePct}%` }]} />
        </View>

        <View style={styles.statsRow}>
          <StatTile
            label="Upload"
            value={displayUp}
            unit={displayUp !== '—' ? 'Mbps' : undefined}
          />
          <StatTile
            label="Ping"
            value={displayPing}
            unit={displayPing !== '—' ? 'ms' : undefined}
          />
          <StatTile
            label="Jitter"
            value={displayJitter}
            unit={displayJitter !== '—' ? 'ms' : undefined}
          />
        </View>

        {speedProgress.error ? (
          <View style={styles.errorBanner} accessibilityRole="alert">
            <Text style={styles.errorText}>{speedProgress.error}</Text>
          </View>
        ) : null}

        {lastSpeedError && !speedProgress.error ? (
          <Text style={[type.rowMeta, tnum]}>Last speed test error: {lastSpeedError}</Text>
        ) : lastSpeedError && speedProgress.error && lastSpeedError !== speedProgress.error ? (
          <Text style={[type.rowMeta, tnum]}>{lastSpeedError}</Text>
        ) : null}

        <Button
          label={isSpeedRunning ? 'Cancel Test' : 'Run Speed Test'}
          variant={isSpeedRunning ? 'danger' : 'primary'}
          onPress={isSpeedRunning ? cancelSpeedTest : () => void startSpeedTest()}
        />
      </Card>

      {/* 2. Connection Strip */}
      <Card style={styles.cardGap}>
        <SectionHeader
          title="CONNECTION"
          right={
            <Pressable
              onPress={() => setDnsOpen((v) => !v)}
              hitSlop={8}
              accessibilityRole="button"
            >
              <Text style={[type.pill, { color: colors.accentText }]}>DNS lookup ›</Text>
            </Pressable>
          }
        />

        {publicIpError ? (
          <View style={styles.errorBanner} accessibilityRole="alert">
            <Text style={styles.errorText}>{publicIpError}</Text>
          </View>
        ) : null}

        <View>
          <KeyValueRow
            first
            label="Public IP"
            value={publicIp ? `${publicIp.ip} (${publicIp.type})` : '—'}
            mono
          />
          <KeyValueRow label="ISP" value={publicIp?.isp ?? '—'} />
          {publicIp?.asn ? <KeyValueRow label="ASN" value={publicIp.asn} mono /> : null}
          {publicIp?.city ? (
            <KeyValueRow
              label="Location"
              value={`${publicIp.city}, ${publicIp.region}`}
            />
          ) : null}
          <KeyValueRow
            label="VPN"
            right={
              <Pill
                label={network.isVpn ? 'Active' : 'Off'}
                tone={network.isVpn ? 'accent' : 'neutral'}
                dot={network.isVpn}
              />
            }
          />
        </View>
      </Card>

      {/* 3. Collapsible Diagnostics & Tools */}
      <Collapsible
        title="Connection health"
        subtitle={`${findings.length} check${findings.length === 1 ? '' : 's'} · ${network.type.toUpperCase()}`}
        pill={<Pill label={levelLabel(overall)} tone={levelTone(overall)} dot />}
      >
        {diagnosticsError ? (
          <View style={styles.errorBanner} accessibilityRole="alert">
            <Text style={styles.errorText}>{diagnosticsError}</Text>
          </View>
        ) : null}

        {findings.length === 0 ? (
          <Text style={type.body}>No diagnostics collected yet.</Text>
        ) : (
          <View style={styles.findingsList}>
            {findings.map((f) => (
              <View key={f.id} style={styles.findingRow}>
                <Pill label={levelLabel(f.level)} tone={levelTone(f.level)} />
                <View style={styles.flex}>
                  <Text style={type.rowTitle}>{f.title}</Text>
                  <Text style={type.body}>{f.detail}</Text>
                </View>
              </View>
            ))}
          </View>
        )}

        <Button
          label={loadingDiagnostics ? 'Refreshing…' : 'Refresh Diagnostics'}
          variant="secondary"
          loading={loadingDiagnostics}
          onPress={() => void refreshDiagnostics()}
        />
      </Collapsible>

      <Collapsible
        title="DNS lookup"
        subtitle={dnsResult ? `${dnsResult.host} · ${dnsResult.ms} ms` : 'Resolve A / AAAA via dns.google'}
        open={dnsOpen}
        onToggle={setDnsOpen}
      >
        <TextInput
          style={primitives.input}
          value={dnsHost}
          onChangeText={setDnsHost}
          placeholder="example.com"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
        />
        <Button
          label={dnsBusy ? 'Resolving…' : 'Resolve A / AAAA'}
          variant="secondary"
          loading={dnsBusy}
          onPress={() => void handleDns()}
        />
        {dnsError ? <Text style={styles.errorText}>{dnsError}</Text> : null}
        {dnsResult ? (
          <View style={styles.resultBox}>
            <Text style={[type.rowMeta, tnum]}>
              {dnsResult.host} · {dnsResult.ms} ms ·{' '}
              {dnsResult.resolved ? `${dnsResult.records.length} record(s)` : 'No records'}
            </Text>
            {dnsResult.records.map((rec, i) => (
              <Text key={`${rec.type}-${rec.data}-${i}`} style={type.mono}>
                {rec.type}  {rec.data}  (TTL {rec.ttl}s)
              </Text>
            ))}
          </View>
        ) : null}
      </Collapsible>

      <Collapsible
        title="Host reachability"
        subtitle={
          probeResult
            ? `${probeResult.host} · ${probeResult.reachable ? 'Reachable' : 'Unreachable'}`
            : `Target: ${probeTarget}`
        }
        pill={
          probeResult ? (
            <Pill
              label={probeResult.reachable ? 'Up' : 'Down'}
              tone={probeResult.reachable ? 'good' : 'bad'}
            />
          ) : undefined
        }
      >
        <TextInput
          style={primitives.input}
          value={probeTarget}
          onChangeText={setProbeTarget}
          placeholder="google.com"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
        />
        <Button
          label={probeBusy ? 'Checking…' : 'Check Reachability'}
          variant="secondary"
          loading={probeBusy}
          onPress={() => void handleProbe()}
        />
        {probeResult ? (
          <View style={styles.resultBox}>
            <Text style={type.rowTitle}>
              {probeResult.host}: {probeResult.reachable ? 'Reachable' : 'Unreachable'}
            </Text>
            <Text style={[type.rowMeta, tnum]}>
              {probeResult.ms != null ? `${probeResult.ms} ms` : 'No timing'}
              {probeResult.status ? ` · HTTP ${probeResult.status}` : ''}
              {probeResult.error ? ` · ${probeResult.error}` : ''}
            </Text>
          </View>
        ) : null}
      </Collapsible>

      <Collapsible
        title="Speed history"
        subtitle={
          summary
            ? `${speedRuns.length} run${speedRuns.length === 1 ? '' : 's'} · avg ${summary.avgDownload} ↓ Mbps`
            : 'No saved runs yet'
        }
      >
        {speedRuns.length === 0 ? (
          <Text style={type.body}>Run a speed test above to record throughput history on-device.</Text>
        ) : (
          <View style={styles.historyList}>
            <SectionHeader
              title={`SAVED RUNS (${speedRuns.length})`}
              actionLabel="Clear"
              actionTone="bad"
              onAction={() => void clearHistory()}
            />
            {speedRuns.slice(0, 8).map((run, index) => (
              <View
                key={run.id}
                style={[styles.historyRow, index === 0 ? styles.historyRowFirst : undefined]}
              >
                <Text style={[type.rowTitle, tnum]}>
                  {run.downloadMbps.toFixed(1)} ↓ / {run.uploadMbps.toFixed(1)} ↑ Mbps ·{' '}
                  {run.pingMs} ms
                </Text>
                <Text style={type.rowMeta}>
                  {new Date(run.timestamp).toLocaleString()} · {run.connectionType}
                  {run.isp ? ` · ${run.isp}` : ''}
                </Text>
              </View>
            ))}
          </View>
        )}
      </Collapsible>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  cardGap: { gap: space.md },
  speedHeroCenter: {
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
  },
  speedValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  speedUnit: {
    color: colors.textSecondary,
    fontSize: 16,
    fontWeight: '700',
  },
  gaugeTrack: {
    height: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.track,
    overflow: 'hidden',
  },
  gaugeFill: {
    height: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
  },
  statsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  findingsList: {
    gap: 10,
  },
  findingRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  flex: { flex: 1, gap: 2 },
  resultBox: {
    backgroundColor: colors.inset,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.md,
    padding: 12,
    gap: 4,
  },
  historyList: { gap: 8 },
  historyRow: {
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    gap: 2,
  },
  historyRowFirst: {
    borderTopWidth: 0,
    paddingTop: 2,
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
});
