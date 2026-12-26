import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  Card,
  KeyValueRow,
  Pill,
  SectionHeader,
  StatTile,
} from '@/components/ui/Primitives';
import { deviceInfoModule } from '@/native/SignalTraceNative';
import { colors, primitives, radius, space, tnum, type } from '@/theme';
import { DeviceInfo } from '@/types';
import { formatBytes } from '@/utils/format';
import { BUILD_SHA, BUILD_TIME_UTC } from '@/buildInfo';
import { ApiKeysCard } from '@/components/ApiKeysCard';

interface DeviceScreenProps {
  refreshToken?: number;
}

export function DeviceScreen({ refreshToken = 0 }: DeviceScreenProps): React.JSX.Element {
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
  }, [load, refreshToken]);

  const storagePct =
    info && info.totalStorageBytes > 0
      ? Math.round((info.usedStorageBytes / info.totalStorageBytes) * 100)
      : null;

  const storageColor =
    storagePct == null
      ? colors.neutral
      : storagePct >= 90
        ? colors.bad
        : storagePct >= 75
          ? colors.warn
          : colors.good;

  const hasRam = info?.totalRamBytes != null && info?.availRamBytes != null && info.totalRamBytes > 0;
  const ramUsedBytes = hasRam ? (info!.totalRamBytes! - info!.availRamBytes!) : null;
  const ramPct =
    hasRam && ramUsedBytes != null
      ? Math.max(0, Math.min(100, Math.round((ramUsedBytes / info!.totalRamBytes!) * 100)))
      : null;
  const ramColor =
    ramPct == null
      ? colors.neutral
      : ramPct >= 90
        ? colors.bad
        : ramPct >= 75
          ? colors.warn
          : colors.good;

  return (
    <ScrollView
      style={primitives.screen}
      contentContainerStyle={primitives.screenContent}
      keyboardShouldPersistTaps="handled"
    >
      {loading && !info ? (
        <Card style={styles.loadingCard}>
          <ActivityIndicator size="small" color={colors.accent} />
          <Text style={type.body}>Reading device info…</Text>
        </Card>
      ) : null}

      {error ? (
        <Card style={styles.cardGap}>
          <SectionHeader title="DEVICE TELEMETRY" right={<Pill label="Unavailable" tone="neutral" />} />
          <Text style={type.body}>{error}</Text>
        </Card>
      ) : null}

      {info ? (
        <>
          {/* Identity Card */}
          <Card hero style={styles.cardGap}>
            <View style={primitives.rowBetween}>
              <View style={styles.identityText}>
                <Text style={type.title} numberOfLines={1}>
                  {info.model || 'Unknown model'}
                </Text>
                <Text style={type.rowMeta} numberOfLines={1}>
                  {info.manufacturer} · {info.brand}
                </Text>
              </View>
              <Pill
                label={info.isPhysicalDevice ? 'Physical device' : 'Emulator'}
                tone={info.isPhysicalDevice ? 'good' : 'warn'}
                dot
              />
            </View>
          </Card>

          {/* Hardware & OS */}
          <Card style={styles.cardGap}>
            <SectionHeader title="HARDWARE & OS" />
            <View>
              <KeyValueRow
                first
                label="OS"
                value={`${info.osName} ${info.osVersion} (API ${info.apiLevel})`}
              />
              <KeyValueRow label="Security patch" value={info.securityPatch || '—'} mono />
              <KeyValueRow label="Device code" value={info.device || '—'} mono />
              <KeyValueRow
                label="Airplane mode"
                right={
                  <Pill
                    label={info.isAirplaneMode ? 'On' : 'Off'}
                    tone={info.isAirplaneMode ? 'warn' : 'neutral'}
                  />
                }
              />
            </View>
          </Card>

          {/* Storage */}
          <Card style={styles.cardGap}>
            <SectionHeader
              title="INTERNAL STORAGE"
              right={
                <Text style={[type.metric, { color: storageColor }]}>
                  {storagePct != null ? `${storagePct}% used` : '—'}
                </Text>
              }
            />
            <View style={styles.track}>
              <View
                style={[
                  styles.fill,
                  { width: `${storagePct ?? 0}%`, backgroundColor: storageColor },
                ]}
              />
            </View>
            <View style={styles.statsRow}>
              <StatTile label="Used" value={formatBytes(info.usedStorageBytes)} />
              <StatTile label="Free" value={formatBytes(info.freeStorageBytes)} />
              <StatTile label="Total" value={formatBytes(info.totalStorageBytes)} />
            </View>
          </Card>

          {/* Memory */}
          {hasRam ? (
            <Card style={styles.cardGap}>
              <SectionHeader
                title="MEMORY (RAM)"
                right={
                  <Text style={[type.rowMeta, tnum]}>
                    {formatBytes(info.availRamBytes!)} free of {formatBytes(info.totalRamBytes!)}
                  </Text>
                }
              />
              <View style={styles.track}>
                <View
                  style={[
                    styles.fill,
                    { width: `${ramPct ?? 0}%`, backgroundColor: ramColor },
                  ]}
                />
              </View>
              <View style={styles.statsRow}>
                <StatTile label="Available" value={formatBytes(info.availRamBytes!)} />
                <StatTile label="Total" value={formatBytes(info.totalRamBytes!)} />
              </View>
            </Card>
          ) : null}
        </>
      ) : null}

      <ApiKeysCard />

      <Card style={styles.cardGap}>
        <SectionHeader title="BUILD" />
        <View>
          <KeyValueRow first label="Build" value={BUILD_SHA} mono />
          <KeyValueRow label="Built (UTC)" value={BUILD_TIME_UTC} mono />
        </View>
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  cardGap: { gap: space.md },
  loadingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  identityText: {
    flex: 1,
    gap: 2,
    paddingRight: 10,
  },
  track: {
    height: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.track,
    overflow: 'hidden',
  },
  fill: {
    height: 8,
    borderRadius: radius.pill,
  },
  statsRow: {
    flexDirection: 'row',
    gap: 8,
  },
});
