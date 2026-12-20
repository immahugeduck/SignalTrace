import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { BleSignalChart } from '@/components/BleSignalChart';
import { Card, KeyValueRow, SectionHeader, StatTile } from '@/components/ui/Primitives';
import { rssiColor, space } from '@/theme';
import { BleDevice } from '@/types';

interface BleDeviceDetailProps {
  device: BleDevice;
}

export function BleDeviceDetail({ device }: BleDeviceDetailProps): React.JSX.Element {
  return (
    <View style={styles.wrapper}>
      <View style={styles.statsRow}>
        <StatTile
          label="Signal"
          value={String(device.rssi)}
          unit="dBm"
          valueColor={rssiColor(device.rssi)}
        />
        <StatTile
          label="Distance est."
          value={Number.isFinite(device.distanceMeters) ? String(device.distanceMeters) : '—'}
          unit="m"
        />
      </View>

      <Card style={styles.card}>
        <SectionHeader title="SIGNAL STRENGTH" />
        <BleSignalChart history={device.history} />
      </Card>

      <Card style={styles.card}>
        <SectionHeader title="BLUETOOTH INFORMATION" />
        <View>
          <KeyValueRow first label="Name" value={device.name ?? '—'} />
          <KeyValueRow label="MAC address" value={device.address} mono />
          <KeyValueRow label="Bond status" value={device.bondState || '—'} />
          <KeyValueRow label="Radio type" value={device.type || '—'} />
          <KeyValueRow
            label="Manufacturer"
            value={device.manufacturerData ? device.manufacturerData : '—'}
            mono
          />
        </View>
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    gap: space.md,
  },
  statsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  card: {
    gap: space.sm,
  },
});
