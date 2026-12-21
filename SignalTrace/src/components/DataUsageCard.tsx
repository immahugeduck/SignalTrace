import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button, Card, KeyValueRow, Pill, SectionHeader, StatTile } from '@/components/ui/Primitives';
import { space, type } from '@/theme';
import { TrafficSnapshot } from '@/types';
import { formatBytes, formatRate } from '@/utils/format';

interface DataUsageCardProps {
  latest?: TrafficSnapshot;
  supported: boolean;
  usageAccessGranted: boolean;
  onRequestUsageAccess: () => void;
}

export function DataUsageCard({
  latest,
  supported,
  usageAccessGranted,
  onRequestUsageAccess,
}: DataUsageCardProps): React.JSX.Element {
  if (!supported) {
    return (
      <Card style={styles.card}>
        <SectionHeader title="LIVE DATA USAGE" />
        <Text style={type.body}>
          Live traffic monitoring is unavailable in this build because the native TrafficModule is
          not loaded.
        </Text>
      </Card>
    );
  }

  return (
    <Card style={styles.card}>
      <SectionHeader
        title="LIVE DATA USAGE"
        right={
          <Pill
            label={usageAccessGranted ? 'Per-app active' : 'Device totals'}
            tone={usageAccessGranted ? 'good' : 'neutral'}
          />
        }
      />

      <View style={styles.statsRow}>
        <StatTile
          label="Download rate"
          value={latest ? formatRate(latest.rxBytesPerSecond) : '—'}
        />
        <StatTile
          label="Upload rate"
          value={latest ? formatRate(latest.txBytesPerSecond) : '—'}
        />
      </View>

      <View>
        <KeyValueRow
          first
          label="Session received"
          value={latest ? formatBytes(latest.totalRxBytes) : '—'}
        />
        <KeyValueRow
          label="Session sent"
          value={latest ? formatBytes(latest.totalTxBytes) : '—'}
        />
      </View>

      {!usageAccessGranted ? (
        <View style={styles.ctaBlock}>
          <Text style={type.rowMeta}>
            Grant Android Usage Access to break down traffic per app and detect unusual background
            uploads.
          </Text>
          <Button
            label="Enable Per-App Usage Access"
            variant="secondary"
            onPress={onRequestUsageAccess}
          />
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.md },
  statsRow: { flexDirection: 'row', gap: 10 },
  ctaBlock: { gap: space.sm },
});
