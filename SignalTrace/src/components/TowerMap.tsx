import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import { Button, Card, KeyValueRow, Pill, SectionHeader } from '@/components/ui/Primitives';
import { deviceInfoModule } from '@/native/SignalTraceNative';
import { useApiKeyStore } from '@/services/apiKeys';
import { loadBaseline } from '@/services/towerBaseline';
import {
  buildTowerMapModel,
  formatDistance,
  MapUserLocation,
  TowerMapFeature,
} from '@/services/towerMapData';
import { buildTowerMapHtml, isPublicMapboxToken, MapStyleId } from '@/services/towerMapHtml';
import { useSignalStore } from '@/store/useSignalStore';
import { radius, space, tnum, type } from '@/theme';
import { mapTheme, statusColor, TowerMapStatus } from '@/theme/mapTheme';
import { BaselineTowerEntry, ScanSnapshot } from '@/types';

interface TowerMapProps {
  snapshots: ScanSnapshot[];
}

const STATUS_LABEL: Record<TowerMapStatus, string> = {
  trusted: 'Trusted baseline',
  unfamiliar: 'Unfamiliar',
  ghost: 'Flagged',
  observed: 'Observed',
};

const STATUS_PILL: Record<TowerMapStatus, string> = {
  trusted: 'Trusted',
  unfamiliar: 'Unfamiliar',
  ghost: 'Flagged',
  observed: 'Observed',
};

const LOCATION_POLL_MS = 15_000;
const DASH = '—';

function withAlpha(hex: string, alpha: number): string {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** 40×40dp floating control (Night Neon spec). */
function OverlayButton({
  icon,
  onPress,
  active,
  accessibilityLabel,
}: {
  icon: string;
  onPress: () => void;
  active?: boolean;
  accessibilityLabel: string;
}): React.JSX.Element {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.overlayBtn, active ? styles.overlayBtnActive : null]}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={active != null ? { selected: active } : undefined}
      hitSlop={4}
    >
      <Text style={[styles.overlayBtnIcon, active ? styles.overlayBtnIconActive : null]}>{icon}</Text>
    </Pressable>
  );
}

function num(v: number | undefined | null): string {
  return v != null && Number.isFinite(v) ? String(v) : DASH;
}

/**
 * Night Neon interactive tower map. Renders in a WebView with inlined Leaflet,
 * so it works in public APKs with no Google Maps key. An optional Mapbox public
 * pk. token saved on the Device tab switches the basemap to Mapbox Dark /
 * Satellite.
 */
export function TowerMap({ snapshots }: TowerMapProps): React.JSX.Element {
  const events = useSignalStore((s) => s.events);
  const baselineStats = useSignalStore((s) => s.baseline);
  const trustTowerCell = useSignalStore((s) => s.trustTowerCell);
  const savedKeys = useApiKeyStore((s) => s.saved);
  const loadApiKeys = useApiKeyStore((s) => s.load);

  const [baselineTowers, setBaselineTowers] = useState<BaselineTowerEntry[]>([]);
  const [user, setUser] = useState<MapUserLocation | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [style, setStyle] = useState<MapStyleId>('dark');
  const [ready, setReady] = useState(false);
  const [webFailed, setWebFailed] = useState(false);
  const [trusting, setTrusting] = useState(false);
  const [trustNotice, setTrustNotice] = useState<string | null>(null);
  const [ringsOn, setRingsOn] = useState(true);
  const [legendOpen, setLegendOpen] = useState(false);
  const webRef = useRef<WebView>(null);

  const mapboxToken = isPublicMapboxToken(savedKeys.mapbox) ? savedKeys.mapbox.trim() : null;

  useEffect(() => {
    void loadApiKeys();
  }, [loadApiKeys]);

  // Reload baseline identities whenever baseline stats change (e.g. after Trust tower).
  useEffect(() => {
    let mounted = true;
    loadBaseline()
      .then((b) => {
        if (mounted) setBaselineTowers(Object.values(b.towers));
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
  }, [baselineStats.knownTowers, baselineStats.totalReadings, baselineStats.updatedAt]);

  // Real device location only (Android last-known fix); never synthesized.
  useEffect(() => {
    let mounted = true;
    const read = () => {
      if (!deviceInfoModule) return;
      deviceInfoModule
        .getLastKnownLocation()
        .then((loc) => {
          if (!mounted) return;
          if (loc && Number.isFinite(loc.latitude) && Number.isFinite(loc.longitude)) {
            setUser({
              latitude: loc.latitude,
              longitude: loc.longitude,
              accuracyMeters: loc.accuracyMeters,
              timestamp: loc.timestamp,
            });
          }
        })
        .catch(() => undefined);
    };
    read();
    const timer = setInterval(read, LOCATION_POLL_MS);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, []);

  const model = useMemo(
    () => buildTowerMapModel({ snapshots, baselineTowers, events, user }),
    [snapshots, baselineTowers, events, user],
  );

  // Stable object: a new one on every render makes the WebView re-check a large HTML string.
  const source = useMemo(
    () => ({ html: buildTowerMapHtml({ mapboxToken, style }), baseUrl: 'https://localhost/' }),
    [mapboxToken, style],
  );

  const selected = useMemo(
    () => model.features.find((f) => f.id === selectedId) ?? null,
    [model.features, selectedId],
  );

  const pushData = useCallback(() => {
    const payload = JSON.stringify({
      features: model.features,
      user: model.user,
      selectedId: selected ? selected.id : null,
    })
      .replace(/</g, '\\u003c')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029');
    webRef.current?.injectJavaScript(
      `window.__stSetData && window.__stSetData(${payload}); window.__stSetRings && window.__stSetRings(${ringsOn ? 'true' : 'false'}); true;`,
    );
  }, [model, selected, ringsOn]);

  useEffect(() => {
    if (ready) pushData();
  }, [ready, pushData]);

  const run = (js: string) => webRef.current?.injectJavaScript(`${js}; true;`);

  function onMessage(event: WebViewMessageEvent): void {
    try {
      const msg = JSON.parse(event.nativeEvent.data) as { type?: string; id?: string };
      if (msg.type === 'ready') {
        setReady(true);
      } else if (msg.type === 'select' && typeof msg.id === 'string') {
        setSelectedId(msg.id);
        setTrustNotice(null);
      } else if (msg.type === 'deselect') {
        setSelectedId(null);
      }
    } catch {
      // ignore malformed messages
    }
  }

  async function handleTrust(feature: TowerMapFeature): Promise<void> {
    if (feature.cid == null) return;
    setTrusting(true);
    setTrustNotice(null);
    try {
      const ok = await trustTowerCell({
        cid: feature.cid,
        mcc: feature.mcc,
        mnc: feature.mnc,
        area: feature.area,
      });
      const b = await loadBaseline();
      setBaselineTowers(Object.values(b.towers));
      setTrustNotice(ok ? `CID ${feature.cid} added to your local baseline.` : 'Could not trust this tower.');
    } catch {
      setTrustNotice('Could not trust this tower.');
    } finally {
      setTrusting(false);
    }
  }

  const hasFeatures = model.features.length > 0;
  const showMap = hasFeatures || model.user != null;

  return (
    <View style={styles.stack}>
      <Card style={styles.headerCard}>
        <SectionHeader
          title="TOWER MAP"
          right={
            <Pill
              label={hasFeatures ? `${model.features.length} plotted` : 'No coordinates'}
              tone={hasFeatures ? 'accent' : 'neutral'}
            />
          }
        />
        {!hasFeatures ? (
          <Text style={type.body}>
            No resolved tower coordinates yet. Add a free OpenCellID or WiGLE key on the Device tab
            under API Keys, then start a scan so serving towers can be located. Towers are only
            plotted from real lookup results — nothing is estimated.
            {model.distinctCells > 0
              ? ` ${model.unresolvedCells} distinct cell${model.unresolvedCells === 1 ? '' : 's'} seen without coordinates.`
              : ''}
          </Text>
        ) : null}
      </Card>

      {showMap ? (
        <View style={styles.mapFrame}>
          {webFailed ? (
            <View style={styles.fallback}>
              <Text style={type.rowTitle}>Interactive map unavailable</Text>
              <Text style={type.body}>
                The map view could not start on this device. Resolved towers are listed below.
              </Text>
            </View>
          ) : (
            <WebView
              ref={webRef}
              source={source}
              originWhitelist={['*']}
              style={styles.web}
              containerStyle={styles.web}
              javaScriptEnabled
              domStorageEnabled={false}
              nestedScrollEnabled
              setSupportMultipleWindows={false}
              androidLayerType="hardware"
              onMessage={onMessage}
              onLoadStart={() => setReady(false)}
              onError={() => setWebFailed(true)}
              onRenderProcessGone={() => setWebFailed(true)}
              onContentProcessDidTerminate={() => setWebFailed(true)}
            />
          )}

          {!webFailed ? (
            <>
              {/* Compact floating legend (top-left) */}
              <View style={styles.legendWrap} pointerEvents="box-none">
                {legendOpen ? (
                  <View style={styles.legendCard}>
                    <Pressable
                      onPress={() => setLegendOpen(false)}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel="Collapse map legend"
                      style={styles.legendHeader}
                    >
                      <Text style={styles.legendPillText}>Legend</Text>
                      <Text style={styles.legendClose}>×</Text>
                    </Pressable>
                    <LegendRow color={mapTheme.userDot} label="You" round />
                    <LegendRow color={mapTheme.serving} label="Serving" />
                    <LegendRow color={mapTheme.trusted} label="Trusted" />
                    <LegendRow color={mapTheme.unfamiliar} label="Unfamiliar" />
                    <LegendRow color={mapTheme.ghost} label="Flagged" diamond />
                  </View>
                ) : (
                  <Pressable
                    onPress={() => setLegendOpen(true)}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel="Expand map legend"
                    style={styles.legendPill}
                  >
                    {[mapTheme.serving, mapTheme.trusted, mapTheme.unfamiliar, mapTheme.ghost].map((c) => (
                      <View key={c} style={[styles.legendMiniDot, { backgroundColor: c }]} />
                    ))}
                    <Text style={styles.legendPillText}>Legend</Text>
                  </Pressable>
                )}
              </View>

              {/* Floating controls (top-right) */}
              <View style={styles.controls} pointerEvents="box-none">
                <OverlayButton
                  icon="⌖"
                  onPress={() => run('window.__stRecenter && window.__stRecenter()')}
                  accessibilityLabel="Recenter map on my location"
                />
                <OverlayButton
                  icon="◎"
                  active={ringsOn}
                  onPress={() => setRingsOn((v) => !v)}
                  accessibilityLabel={ringsOn ? 'Hide signal range rings' : 'Show signal range rings'}
                />
                <OverlayButton
                  icon="⤢"
                  onPress={() => run('window.__stFitAll && window.__stFitAll()')}
                  accessibilityLabel="Fit all towers on the map"
                />
                {mapboxToken ? (
                  <OverlayButton
                    icon={style === 'dark' ? '◐' : '☾'}
                    active={style === 'satellite'}
                    onPress={() => setStyle((s) => (s === 'dark' ? 'satellite' : 'dark'))}
                    accessibilityLabel="Toggle dark or satellite map style"
                  />
                ) : null}
              </View>

              {/* Selected-tower overlay card (bottom) */}
              {selected ? (
                <SelectedTowerCard
                  feature={selected}
                  trusting={trusting}
                  trustNotice={trustNotice}
                  onTrust={() => void handleTrust(selected)}
                  onDismiss={() => {
                    setSelectedId(null);
                    setTrustNotice(null);
                  }}
                />
              ) : null}
            </>
          ) : null}
        </View>
      ) : null}

      {hasFeatures && !selected ? <Text style={styles.hint}>Tap a tower marker for details.</Text> : null}

      {webFailed || (hasFeatures && model.unresolvedCells > 0) ? (
        <Card style={styles.headerCard}>
          <SectionHeader title="PLOTTED TOWERS" right={<Text style={type.rowMeta}>{model.features.length}</Text>} />
          {model.features.map((f, i) => (
            <Pressable
              key={f.id}
              onPress={() => {
                setSelectedId(f.id);
                run(`window.__stFocus && window.__stFocus(${JSON.stringify(f.id)})`);
              }}
            >
              <KeyValueRow
                first={i === 0}
                label={`CID ${f.cid ?? DASH} · ${f.serving ? 'Serving' : STATUS_LABEL[f.status]}`}
                value={`${f.latitude.toFixed(4)}, ${f.longitude.toFixed(4)}`}
                mono
              />
            </Pressable>
          ))}
          {model.unresolvedCells > 0 ? (
            <Text style={type.rowMeta}>
              {model.unresolvedCells} other distinct cell{model.unresolvedCells === 1 ? '' : 's'} had no
              resolved coordinates and {model.unresolvedCells === 1 ? 'is' : 'are'} not plotted.
            </Text>
          ) : null}
        </Card>
      ) : null}
    </View>
  );
}

function contextLine(f: TowerMapFeature): { text: string; color: string } {
  if (f.status === 'ghost') {
    const reason = f.flagReasons?.length ? f.flagReasons.join(' · ') : 'Flagged by ghost assessment';
    return { text: reason, color: mapTheme.ghost };
  }
  if (f.status === 'unfamiliar') {
    return { text: 'Not in your local baseline · flagged as a new cell', color: mapTheme.unfamiliar };
  }
  if (f.status === 'trusted') {
    const seen = f.baselineSeenCount != null ? `Seen ${f.baselineSeenCount}× · ` : '';
    return { text: `${seen}Local baseline · ${f.source}`, color: mapTheme.overlayMuted };
  }
  return { text: `Observed · not yet in local baseline · ${f.source}`, color: mapTheme.overlayMuted };
}

function SelectedTowerCard({
  feature,
  trusting,
  trustNotice,
  onTrust,
  onDismiss,
}: {
  feature: TowerMapFeature;
  trusting: boolean;
  trustNotice: string | null;
  onTrust: () => void;
  onDismiss: () => void;
}): React.JSX.Element {
  const color = feature.serving && feature.status !== 'unfamiliar' && feature.status !== 'ghost'
    ? mapTheme.serving
    : statusColor(feature.status);
  const borderColor =
    feature.status === 'ghost'
      ? mapTheme.overlayBorderBad
      : feature.status === 'unfamiliar'
        ? mapTheme.overlayBorderWarn
        : mapTheme.overlayBorder;
  const title = feature.serving
    ? `Serving · ${feature.radio}${feature.enodeb != null ? ` · eNB ${feature.enodeb}` : ''}`
    : `CID ${num(feature.cid)}`;
  const ctx = contextLine(feature);
  const rsrp = feature.rsrp != null && Number.isFinite(feature.rsrp) ? `${feature.rsrp}` : DASH;
  const dist = formatDistance(feature.distanceMeters);
  const stats: { label: string; value: string }[] = [
    { label: 'CID', value: num(feature.cid) },
    { label: 'PCI', value: num(feature.pci) },
    { label: feature.radio === 'LTE' || feature.radio === 'NR' ? 'TAC' : 'LAC', value: num(feature.area) },
    { label: 'RSRP / Dist', value: `${rsrp}${rsrp !== DASH ? ' dBm' : ''} / ${dist}` },
  ];

  return (
    <View style={[styles.selCard, { borderColor }]}>
      <View style={[styles.selAccent, { backgroundColor: color }]} />
      <View style={styles.selHeader}>
        <View style={styles.selTitleWrap}>
          <View style={[styles.selDot, { backgroundColor: color }]} />
          <Text style={styles.selTitle} numberOfLines={1}>
            {title}
          </Text>
        </View>
        <View style={styles.selHeaderRight}>
          <View style={[styles.selPill, { backgroundColor: withAlpha(color, 0.12), borderColor: withAlpha(color, 0.35) }]}>
            <Text style={[styles.selPillText, { color }]}>{STATUS_PILL[feature.status]}</Text>
          </View>
          <Pressable
            onPress={onDismiss}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Dismiss tower details"
            style={styles.selClose}
          >
            <Text style={styles.selCloseText}>×</Text>
          </Pressable>
        </View>
      </View>
      <View style={styles.statStrip}>
        {stats.map((s) => (
          <View key={s.label} style={styles.statCol}>
            <Text style={styles.statLabel} numberOfLines={1}>
              {s.label}
            </Text>
            <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
              {s.value}
            </Text>
          </View>
        ))}
      </View>
      <Text style={[styles.selContext, { color: ctx.color }]} numberOfLines={1}>
        {ctx.text}
      </Text>
      {feature.canTrust ? (
        <Button
          label="Trust tower"
          variant="secondary"
          loading={trusting}
          onPress={onTrust}
          accessibilityLabel="Trust this tower and add it to the local baseline"
        />
      ) : null}
      {trustNotice ? <Text style={styles.selNotice}>{trustNotice}</Text> : null}
    </View>
  );
}

function LegendRow({
  color,
  label,
  round,
  diamond,
}: {
  color: string;
  label: string;
  round?: boolean;
  diamond?: boolean;
}): React.JSX.Element {
  return (
    <View style={styles.legendItem}>
      <View
        style={[
          styles.legendSwatch,
          { borderColor: color },
          round ? { backgroundColor: color, borderRadius: 5 } : null,
          diamond ? { transform: [{ rotate: '45deg' }], borderRadius: 1 } : null,
        ]}
      />
      <Text style={styles.legendText}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.sm },
  headerCard: { gap: space.sm },
  mapFrame: {
    height: 440,
    borderRadius: radius.card,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: mapTheme.frameBorder,
    backgroundColor: mapTheme.canvas,
  },
  web: { flex: 1, backgroundColor: mapTheme.canvas },
  fallback: {
    flex: 1,
    padding: 16,
    justifyContent: 'center',
    gap: 8,
    backgroundColor: mapTheme.canvas,
  },
  legendWrap: { position: 'absolute', left: 12, top: 12 },
  legendPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    backgroundColor: mapTheme.overlayBg,
    borderWidth: 1,
    borderColor: mapTheme.overlayBorder,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  legendMiniDot: { width: 6, height: 6, borderRadius: 3 },
  legendPillText: { color: mapTheme.overlayMuted, fontSize: 11, fontWeight: '600', marginLeft: 4 },
  legendCard: {
    borderRadius: 14,
    maxWidth: 220,
    padding: 10,
    gap: 6,
    backgroundColor: mapTheme.overlayBg,
    borderWidth: 1,
    borderColor: mapTheme.overlayBorder,
  },
  legendHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  legendClose: { color: mapTheme.overlayMuted, fontSize: 16, lineHeight: 18, paddingHorizontal: 4 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  legendSwatch: { width: 10, height: 10, borderRadius: 5, borderWidth: 2 },
  legendText: { color: mapTheme.overlayText, fontSize: 11.5, fontWeight: '500' },
  controls: { position: 'absolute', right: 12, top: 12, gap: 8 },
  overlayBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: mapTheme.overlayBg,
    borderWidth: 1,
    borderColor: mapTheme.overlayBorder,
  },
  overlayBtnActive: { borderColor: mapTheme.overlayActiveBorder },
  overlayBtnIcon: { color: mapTheme.overlayText, fontSize: 18, fontWeight: '600', lineHeight: 22 },
  overlayBtnIconActive: { color: mapTheme.overlayActive },
  selCard: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 12,
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    gap: 10,
    backgroundColor: mapTheme.overlayCardBg,
    overflow: 'hidden',
  },
  selAccent: { position: 'absolute', top: 0, left: 20, right: 20, height: 2, opacity: 0.85 },
  selHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  selTitleWrap: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  selDot: { width: 8, height: 8, borderRadius: 4 },
  selTitle: { color: mapTheme.overlayText, fontSize: 14, fontWeight: '700', flexShrink: 1, ...tnum },
  selHeaderRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  selPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, borderWidth: 1 },
  selPillText: { fontSize: 11, fontWeight: '700' },
  selClose: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  selCloseText: { color: mapTheme.overlayMuted, fontSize: 22, lineHeight: 24 },
  statStrip: {
    flexDirection: 'row',
    backgroundColor: mapTheme.statStripBg,
    borderRadius: 12,
    padding: 10,
    gap: 6,
  },
  statCol: { flex: 1, gap: 3 },
  statLabel: { color: mapTheme.overlayDim, fontSize: 10, fontWeight: '700', textTransform: 'uppercase' },
  statValue: { color: mapTheme.overlayText, fontSize: 13, fontWeight: '700', ...tnum },
  selContext: { fontSize: 12 },
  selNotice: { color: mapTheme.overlayMuted, fontSize: 12 },
  hint: { ...type.rowMeta, textAlign: 'center' },
});
