import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { shareLog } from '@/services/exportLog';
import { distinctCellSnapshots } from '@/services/cellIdentity';
import { Icon, IconName } from '@/components/ui/Icons';
import { Button, Card, EmptyState, Pill, PillTone, Sheet } from '@/components/ui/Primitives';
import { appConfig } from '@/config';
import {
  localBrief,
  SanitizedBriefPayload,
  sanitizeBriefInput,
} from '@/services/sanitizeBrief';
import { useBleStore } from '@/store/useBleStore';
import { useNetworkStore } from '@/store/useNetworkStore';
import { useSignalStore } from '@/store/useSignalStore';
import { useTrafficStore } from '@/store/useTrafficStore';
import { useWifiStore } from '@/store/useWifiStore';
import { colors, formatTime, primitives, space, type } from '@/theme';

const REMOTE_BRIEF_TIMEOUT_MS = 8000;

interface BriefGroupCard {
  id: string;
  icon: IconName;
  title: string;
  badgeLabel: string;
  badgeTone: PillTone;
  lines: string[];
}

function buildGroupedCards(payload: SanitizedBriefPayload): BriefGroupCard[] {
  const openOrWeakWifi =
    (payload.wifi.securityCounts.open ?? 0) + (payload.wifi.securityCounts.weak ?? 0);
  const netFlags = payload.network.findingRiskCount + payload.network.findingCautionCount;

  const cards: BriefGroupCard[] = [
    {
      id: 'cellular',
      icon: 'cellular',
      title: 'Cellular & RF',
      badgeLabel: payload.cells.ghostFlagCount > 0 ? `${payload.cells.ghostFlagCount} lead(s)` : 'Clear',
      badgeTone: payload.cells.ghostFlagCount > 0 ? 'warn' : 'good',
      lines: [
        `${payload.cells.count} distinct cell(s) in latest scan · Radios: ${payload.cells.radios.join(', ') || 'none'}`,
        payload.cells.strongestRsrp != null
          ? `Strongest RSRP: ${payload.cells.strongestRsrp} dBm`
          : 'Strongest RSRP: —',
        payload.cells.ghostFlagCount > 0
          ? `Pattern heuristics flagged ${payload.cells.ghostFlagCount} reading(s) (lead, not proof).`
          : 'No suspicious tower patterns in the current window.',
      ],
    },
    {
      id: 'detections',
      icon: 'shield',
      title: 'Baseline & Detections',
      badgeLabel:
        payload.detections.totalEvents > 0
          ? `${payload.detections.totalEvents} event(s)`
          : 'Baseline',
      badgeTone: payload.detections.totalEvents > 0 ? 'warn' : 'neutral',
      lines: [
        `${payload.detections.baselineKnownTowers} known tower(s) from ${payload.detections.baselineReadings} reading(s).`,
        payload.detections.totalEvents > 0
          ? Object.entries(payload.detections.countsByKind)
              .map(([k, n]) => `${k.replace(/_/g, ' ')}: ${n}`)
              .join(' · ')
          : 'No new-tower, downgrade, handoff-latency, LAC/TAC, or signal-drop events.',
      ],
    },
    {
      id: 'wifi',
      icon: 'wifi',
      title: 'Wi-Fi Environment',
      badgeLabel: openOrWeakWifi > 0 ? `${openOrWeakWifi} open/weak` : `${payload.wifi.apCount} APs`,
      badgeTone: openOrWeakWifi > 0 ? 'warn' : 'neutral',
      lines: [
        `${payload.wifi.apCount} access point(s) · Bands: ${payload.wifi.bands.join(', ') || 'none'}`,
        openOrWeakWifi > 0
          ? 'Open or weak encryption APs detected. Prefer WPA2/WPA3 networks.'
          : 'No open/WEP/TKIP APs in this sweep.',
        payload.wifi.duplicateSsidGroups > 0
          ? `${payload.wifi.duplicateSsidGroups} SSID(s) on multiple BSSIDs (mesh, extender, or lookalike).`
          : 'No duplicate SSID groups detected.',
      ],
    },
    {
      id: 'bluetooth',
      icon: 'bluetooth',
      title: 'Bluetooth LE',
      badgeLabel: `${payload.bluetooth.deviceCount} nearby`,
      badgeTone: 'neutral',
      lines: [
        `${payload.bluetooth.deviceCount} advertisement(s) (${payload.bluetooth.namedCount} named).`,
      ],
    },
    {
      id: 'network',
      icon: 'network',
      title: 'Network & Speed',
      badgeLabel:
        payload.network.findingRiskCount > 0
          ? 'Risk'
          : netFlags > 0
            ? 'Caution'
            : payload.network.isConnected
              ? 'Online'
              : 'Offline',
      badgeTone:
        payload.network.findingRiskCount > 0
          ? 'bad'
          : netFlags > 0
            ? 'warn'
            : payload.network.isConnected
              ? 'good'
              : 'neutral',
      lines: [
        `${payload.network.connectionType.toUpperCase()} · VPN ${payload.network.isVpn ? 'ON' : 'OFF'}`,
        payload.network.latencyMs != null
          ? `Latency: ${payload.network.latencyMs} ms (jitter ${payload.network.jitterMs ?? '—'} ms)`
          : 'Latency: —',
        payload.network.speedRunCount > 0
          ? `Latest speed: ${payload.network.latestDownloadMbps ?? '—'} ↓ / ${payload.network.latestUploadMbps ?? '—'} ↑ Mbps (${payload.network.speedRunCount} saved)`
          : 'No saved speed tests yet.',
      ],
    },
    {
      id: 'traffic',
      icon: 'alert',
      title: 'Traffic Anomalies',
      badgeLabel: payload.traffic.anomalyCount > 0 ? `${payload.traffic.anomalyCount} alert(s)` : 'Normal',
      badgeTone: payload.traffic.anomalyCount > 0 ? 'bad' : 'good',
      lines: [
        payload.traffic.anomalyCount > 0
          ? `${payload.traffic.anomalyCount} anomaly alert(s) (${payload.traffic.severities.join(', ')}).`
          : 'No unusual traffic bursts recorded.',
      ],
    },
  ];

  return cards;
}

interface BriefContentProps {
  onRenderFooter?: (footer: React.ReactNode) => void;
}

function useBriefRunner() {
  const [payload, setPayload] = useState<SanitizedBriefPayload | null>(null);
  const [remoteText, setRemoteText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [source, setSource] = useState<'local' | 'remote' | null>(null);
  const [generatedAt, setGeneratedAt] = useState<number | null>(null);
  const [showPrivacyNote, setShowPrivacyNote] = useState(false);

  const run = async () => {
    setBusy(true);
    try {
      // Pull in any events the native Background Watch logged before counting detections.
      await useSignalStore.getState().mergeBackgroundEvents();
      // Saved speed runs are only loaded when the Network tab opens; load them here so
      // speedRunCount reflects the runs actually saved on this phone.
      await useNetworkStore.getState().loadHistory().catch(() => undefined);
      // Latest scan only: the snapshot history accumulates every 5 s scan.
      const latestScan = useSignalStore.getState().latestScan;
      const netState = useNetworkStore.getState();
      const nextPayload = sanitizeBriefInput({
        cells: latestScan.map((s) => s.reading),
        ghostFlagCount: distinctCellSnapshots(latestScan).filter((s) => s.ghostAssessment.isLikelyGhost)
          .length,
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
      const fallback = localBrief(nextPayload);
      const base = appConfig.signalTraceApiBaseUrl.replace(/\/$/, '');

      if (base) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), REMOTE_BRIEF_TIMEOUT_MS);
        try {
          const res = await fetch(`${base}/api/brief`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(nextPayload),
            signal: controller.signal,
          });
          if (res.ok) {
            const json = (await res.json()) as { brief?: string };
            setPayload(nextPayload);
            setRemoteText(json.brief?.trim() || fallback);
            setSource('remote');
            setGeneratedAt(Date.now());
            return;
          }
        } catch {
          /* local fallback */
        } finally {
          clearTimeout(timer);
        }
      }

      setPayload(nextPayload);
      setRemoteText(null);
      setSource('local');
      setGeneratedAt(Date.now());
    } finally {
      setBusy(false);
    }
  };

  return {
    payload,
    remoteText,
    busy,
    source,
    generatedAt,
    showPrivacyNote,
    setShowPrivacyNote,
    run,
  };
}

function BriefBody({
  payload,
  remoteText,
  source,
  showPrivacyNote,
  onTogglePrivacy,
}: {
  payload: SanitizedBriefPayload | null;
  remoteText: string | null;
  source: 'local' | 'remote' | null;
  showPrivacyNote: boolean;
  onTogglePrivacy: () => void;
}): React.JSX.Element {
  const leadsCount = payload
    ? payload.cells.ghostFlagCount +
      payload.detections.totalEvents +
      payload.traffic.anomalyCount +
      payload.network.findingRiskCount
    : 0;

  const cards = payload ? buildGroupedCards(payload) : [];

  return (
    <View style={styles.wrap}>
      <View style={styles.pillsRow}>
        {payload ? (
          <Pill
            label={leadsCount > 0 ? `${leadsCount} lead(s) to review` : 'No critical flags'}
            tone={leadsCount > 0 ? 'warn' : 'good'}
            dot
          />
        ) : null}
        <Pressable onPress={onTogglePrivacy} accessibilityRole="button">
          <Pill label="Nothing leaves this phone ⓘ" tone="neutral" />
        </Pressable>
        {source ? (
          <Pill label={source === 'remote' ? 'Source: API' : 'Source: on-device'} tone="neutral" />
        ) : null}
      </View>

      {showPrivacyNote ? (
        <Card style={styles.privacyCard}>
          <Text style={type.body}>
            Only counts, radio types, security classes, speeds, and heuristic flags are used. No
            BSSID, MAC address, cell ID, public IP, or device name leaves this phone.
          </Text>
        </Card>
      ) : null}

      {!payload ? (
        <EmptyState
          icon="brief"
          title="No brief generated yet"
          body="Generate a brief to summarize what this phone has measured across Cellular, Wi-Fi, Bluetooth, Traffic, and Network."
        />
      ) : remoteText ? (
        <Card style={styles.groupCard}>
          <Text style={type.body}>{remoteText}</Text>
        </Card>
      ) : (
        <>
          {cards.map((group) => (
            <Card key={group.id} style={styles.groupCard}>
              <View style={styles.groupHeader}>
                <View style={styles.groupLeft}>
                  <View style={primitives.iconTile}>
                    <Icon name={group.icon} color={colors.accentText} size={17} />
                  </View>
                  <Text style={type.rowTitle}>{group.title}</Text>
                </View>
                <Pill label={group.badgeLabel} tone={group.badgeTone} />
              </View>
              <View style={styles.groupLines}>
                {group.lines.map((line, i) => (
                  <Text key={i} style={type.body}>
                    {line}
                  </Text>
                ))}
              </View>
            </Card>
          ))}
          <Card style={styles.nextChecks}>
            <Text style={type.sectionLabel}>NEXT CHECKS</Text>
            <Text style={type.body}>
              Keep Location On before Wi-Fi/cell scans; treat one-off RSSI jumps as noise; do not
              treat BLE broadcast names as verified identity.
            </Text>
          </Card>
        </>
      )}
    </View>
  );
}

interface BriefSheetProps {
  visible: boolean;
  onClose: () => void;
}

export function BriefSheet({ visible, onClose }: BriefSheetProps): React.JSX.Element {
  const brief = useBriefRunner();

  return (
    <Sheet
      visible={visible}
      title="Brief"
      subtitle={
        brief.generatedAt
          ? `On-device summary · generated ${formatTime(brief.generatedAt)}`
          : 'On-device summary across all radios'
      }
      onClose={onClose}
      footer={
        <View style={styles.footerRow}>
          <Button
            label={
              brief.busy
                ? 'Building…'
                : brief.payload
                  ? 'Regenerate Brief'
                  : 'Generate Brief'
            }
            loading={brief.busy}
            onPress={() => void brief.run()}
            style={styles.footerButton}
          />
          <Button
            label="Share / Export Log"
            variant="secondary"
            onPress={() =>
              void (async () => {
                // Include background-detected events that have not been merged yet.
                await useSignalStore.getState().mergeBackgroundEvents();
                await shareLog({
                  events: useSignalStore.getState().events,
                  baseline: useSignalStore.getState().baseline,
                  brief: brief.payload ?? undefined,
                  briefText: brief.remoteText,
                  anomalies: useTrafficStore.getState().anomalies,
                  findings: useNetworkStore.getState().findings,
                });
              })().catch(() => undefined)
            }
            style={styles.footerButton}
          />
        </View>
      }
    >
      <BriefBody
        payload={brief.payload}
        remoteText={brief.remoteText}
        source={brief.source}
        showPrivacyNote={brief.showPrivacyNote}
        onTogglePrivacy={() => brief.setShowPrivacyNote((v) => !v)}
      />
    </Sheet>
  );
}

export function BriefScreen(_props?: BriefContentProps): React.JSX.Element {
  const brief = useBriefRunner();

  return (
    <View style={styles.wrap}>
      <Button
        label={
          brief.busy
            ? 'Building…'
            : brief.payload
              ? 'Regenerate Brief'
              : 'Generate Brief'
        }
        loading={brief.busy}
        onPress={() => void brief.run()}
      />
      <BriefBody
        payload={brief.payload}
        remoteText={brief.remoteText}
        source={brief.source}
        showPrivacyNote={brief.showPrivacyNote}
        onTogglePrivacy={() => brief.setShowPrivacyNote((v) => !v)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.md },
  pillsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  privacyCard: { backgroundColor: colors.inset },
  groupCard: { gap: space.sm },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  groupLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  groupLines: { gap: 4 },
  nextChecks: { gap: 6, backgroundColor: colors.inset },
  footerRow: { gap: space.sm },
  footerButton: { alignSelf: 'stretch' },
});
