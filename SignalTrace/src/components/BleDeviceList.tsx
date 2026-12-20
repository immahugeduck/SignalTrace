import React from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import {
  Card,
  EmptyState,
  ListRow,
  SectionHeader,
  SignalBars4,
} from '@/components/ui/Primitives';
import { colors, rssiColor, space, tnum, type } from '@/theme';
import { BleDevice } from '@/types';

interface BleDeviceListProps {
  devices: BleDevice[];
  isScanning: boolean;
  realtime: boolean;
  onToggleRealtime: (value: boolean) => void;
  onSelect: (address: string) => void;
  onStartScan: () => void;
}

export function BleDeviceList({
  devices,
  isScanning,
  realtime,
  onToggleRealtime,
  onSelect,
  onStartScan,
}: BleDeviceListProps): React.JSX.Element {
  if (devices.length === 0) {
    return (
      <EmptyState
        icon="bluetooth"
        title={isScanning ? 'Scanning for Bluetooth devices' : 'No scan running'}
        body={
          isScanning
            ? 'Scanning… move around to discover nearby Bluetooth LE devices.'
            : 'Tap Start Scan to discover nearby devices, inspect RSSI history, and launch the direction radar.'
        }
        actionLabel={isScanning ? undefined : 'Start Scan'}
        onAction={isScanning ? undefined : onStartScan}
      />
    );
  }

  return (
    <Card style={styles.card}>
      <SectionHeader
        title={`NEARBY DEVICES · ${devices.length}`}
        right={
          <View style={styles.toggle}>
            <Text style={type.rowMeta}>Real-time</Text>
            <Switch
              value={realtime}
              onValueChange={onToggleRealtime}
              trackColor={{ true: colors.accentLine, false: colors.track }}
              thumbColor={realtime ? colors.accent : colors.textSecondary}
              accessibilityLabel="Toggle real-time Bluetooth updates"
            />
          </View>
        }
      />

      <View>
        {devices.map((device, index) => {
          const color = rssiColor(device.rssi);
          return (
            <ListRow
              key={device.address}
              first={index === 0}
              icon="bluetooth"
              iconColor={color}
              title={device.name ?? 'Unknown'}
              meta={device.address}
              onPress={() => onSelect(device.address)}
              accessibilityLabel={`Inspect ${device.name ?? device.address}`}
              rightSlot={
                <View style={styles.rightCol}>
                  <View style={styles.rssiRow}>
                    <Text style={[type.kvValue, { color }]}>{device.rssi} dBm</Text>
                    <SignalBars4 rssi={device.rssi} color={color} />
                  </View>
                  <Text style={[type.rowMeta, tnum]}>
                    ≈ {Number.isFinite(device.distanceMeters) ? device.distanceMeters : '—'} m
                  </Text>
                </View>
              }
            />
          );
        })}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: space.sm,
  },
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rightCol: {
    alignItems: 'flex-end',
    gap: 3,
  },
  rssiRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
});
