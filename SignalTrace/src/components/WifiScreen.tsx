import React, { useMemo } from 'react';
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  Button,
  Card,
  EmptyState,
  ListRow,
  Pill,
  PillTone,
  SectionHeader,
  SignalBars4,
} from '@/components/ui/Primitives';
import { useWifiStore } from '@/store/useWifiStore';
import { colors, formatTime, primitives, radius, rssiColor, space, tnum, type } from '@/theme';
import { WifiSecurity } from '@/types';

function securityBadge(sec: WifiSecurity): { label: string; tone: PillTone } {
  switch (sec) {
    case 'wpa3':
      return { label: 'WPA3', tone: 'good' };
    case 'wpa2':
      return { label: 'WPA2', tone: 'good' };
    case 'wpa':
      return { label: 'WPA', tone: 'warn' };
    case 'weak':
      return { label: 'Weak', tone: 'warn' };
    case 'open':
      return { label: 'Open', tone: 'bad' };
    default:
      return { label: 'Unknown', tone: 'neutral' };
  }
}

export function WifiScreen(): React.JSX.Element {
  const { accessPoints, scanning, error, lastScanAt, scan } = useWifiStore();

  const sortedAps = useMemo(
    () => [...accessPoints].sort((a, b) => b.rssi - a.rssi),
    [accessPoints],
  );

  const counts = useMemo(() => {
    let modern = 0;
    let open = 0;
    let weak = 0;
    for (const ap of accessPoints) {
      if (ap.security === 'wpa2' || ap.security === 'wpa3') modern++;
      else if (ap.security === 'open') open++;
      else if (ap.security === 'weak' || ap.security === 'wpa') weak++;
    }
    return { modern, open, weak };
  }, [accessPoints]);

  const isPermissionError = Boolean(
    error && /permission|location|denied/i.test(error),
  );

  return (
    <ScrollView
      style={primitives.screen}
      contentContainerStyle={primitives.screenContent}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.headerRow}>
        <Text style={type.sectionLabel}>ACCESS POINTS · {accessPoints.length}</Text>
        <Text style={[type.rowMeta, tnum]}>
          {lastScanAt ? `Updated ${formatTime(lastScanAt)}` : 'Not scanned yet'}
        </Text>
      </View>

      <Button
        label={scanning ? 'Scanning…' : 'Scan Wi-Fi'}
        loading={scanning}
        onPress={() => void scan()}
        accessibilityLabel="Scan nearby Wi-Fi networks"
      />

      {error ? (
        isPermissionError ? (
          <EmptyState
            icon="lock"
            tone="bad"
            title="Location or Wi-Fi permission needed"
            body={error}
            actionLabel="Open App Settings"
            onAction={() => void Linking.openSettings()}
          />
        ) : (
          <View style={styles.errorBanner} accessibilityRole="alert">
            <Text style={styles.errorText}>{error}</Text>
          </View>
        )
      ) : null}

      {accessPoints.length > 0 ? (
        <View style={styles.chipsRow}>
          <Pill label={`WPA2/3 ${counts.modern}`} tone="good" />
          <Pill label={`Open ${counts.open}`} tone={counts.open > 0 ? 'bad' : 'neutral'} />
          <Pill label={`Weak ${counts.weak}`} tone={counts.weak > 0 ? 'warn' : 'neutral'} />
        </View>
      ) : null}

      {sortedAps.length === 0 && !scanning && !error ? (
        <EmptyState
          icon="wifi"
          title={lastScanAt ? 'No access points reported' : 'No Wi-Fi scan yet'}
          body={
            lastScanAt
              ? 'No access points were returned by this scan. Ensure Wi-Fi and Location are enabled and try again.'
              : 'Tap Scan Wi-Fi to inspect nearby access points, frequency bands, and encryption classes.'
          }
          actionLabel="Scan Wi-Fi"
          onAction={() => void scan()}
        />
      ) : null}

      {sortedAps.length > 0 ? (
        <Card style={styles.listCard}>
          <SectionHeader
            title="NEARBY NETWORKS"
            right={<Text style={type.rowMeta}>Strongest first</Text>}
          />
          <View>
            {sortedAps.map((ap, index) => {
              const color = rssiColor(ap.rssi);
              const badge = securityBadge(ap.security);
              const displaySsid =
                !ap.ssid || ap.ssid === '(hidden)' ? '(Hidden network)' : ap.ssid;

              return (
                <ListRow
                  key={ap.bssid}
                  first={index === 0}
                  icon="wifi"
                  iconColor={color}
                  title={displaySsid}
                  meta={`${ap.band} · BSSID …${ap.bssidTail}`}
                  rightSlot={
                    <View style={styles.rightCol}>
                      <View style={styles.rssiRow}>
                        <Text style={[type.kvValue, { color }]}>{ap.rssi} dBm</Text>
                        <SignalBars4 rssi={ap.rssi} color={color} />
                      </View>
                      <Pill label={badge.label} tone={badge.tone} />
                    </View>
                  }
                />
              );
            })}
          </View>
        </Card>
      ) : null}

      <Text style={styles.footnote}>
        Readings come directly from this phone&apos;s Wi-Fi radio. RSSI is not distance, and
        open/WEP/TKIP networks are weak-encryption leads rather than proof of interception.
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  listCard: {
    gap: space.sm,
  },
  rightCol: {
    alignItems: 'flex-end',
    gap: 6,
  },
  rssiRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  footnote: {
    ...type.rowMeta,
    textAlign: 'center',
    paddingHorizontal: 8,
    paddingTop: 4,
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
