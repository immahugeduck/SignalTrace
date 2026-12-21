import React, { useEffect, useMemo, useState } from 'react';
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BleDeviceDetail } from '@/components/BleDeviceDetail';
import { BleDeviceList } from '@/components/BleDeviceList';
import { BleRadar } from '@/components/BleRadar';
import { Button, Card, EmptyState, Pill, SectionHeader, Sheet } from '@/components/ui/Primitives';
import { ensureBluetoothPermissions } from '@/services/permissions';
import { useBleStore } from '@/store/useBleStore';
import { colors, primitives, radius, space, type } from '@/theme';

export function BluetoothScreen(): React.JSX.Element {
  const devices = useBleStore((state) => state.devices);
  const isScanning = useBleStore((state) => state.isScanning);
  const realtime = useBleStore((state) => state.realtime);
  const supported = useBleStore((state) => state.supported);
  const lastError = useBleStore((state) => state.lastError);
  const selectedAddress = useBleStore((state) => state.selectedAddress);
  const samplingAddress = useBleStore((state) => state.samplingAddress);
  const heading = useBleStore((state) => state.heading);
  const bearingEstimate = useBleStore((state) => state.bearingEstimate);

  const startScan = useBleStore((state) => state.startScan);
  const stopScan = useBleStore((state) => state.stopScan);
  const setRealtime = useBleStore((state) => state.setRealtime);
  const selectDevice = useBleStore((state) => state.selectDevice);
  const startBearingSampling = useBleStore((state) => state.startBearingSampling);
  const stopBearingSampling = useBleStore((state) => state.stopBearingSampling);

  const [permissionError, setPermissionError] = useState<string | null>(null);

  const selected = useMemo(
    () => devices.find((device) => device.address === selectedAddress),
    [devices, selectedAddress],
  );

  // Stop scanning when the screen unmounts (e.g. switching tabs).
  useEffect(() => {
    return () => {
      void stopScan();
    };
  }, [stopScan]);

  async function handleToggleScan(): Promise<void> {
    if (isScanning) {
      await stopScan();
      return;
    }
    setPermissionError(null);
    const granted = await ensureBluetoothPermissions();
    if (!granted) {
      setPermissionError(
        'Nearby Bluetooth permission is required to scan for BLE devices. Grant it in App Settings and try again.',
      );
      return;
    }
    await startScan();
  }

  async function handleCloseDetail(): Promise<void> {
    await stopBearingSampling();
    selectDevice(undefined);
  }

  const isSampling = Boolean(selected && samplingAddress === selected.address);

  return (
    <ScrollView
      style={primitives.screen}
      contentContainerStyle={primitives.screenContent}
      keyboardShouldPersistTaps="handled"
    >
      {supported ? (
        <Button
          label={isScanning ? 'Stop Scan' : 'Start Scan'}
          variant={isScanning ? 'secondary' : 'primary'}
          onPress={() => void handleToggleScan()}
          accessibilityLabel={isScanning ? 'Stop Bluetooth scan' : 'Start Bluetooth scan'}
        />
      ) : (
        <Card style={styles.cardGap}>
          <SectionHeader
            title="BLUETOOTH RADIO"
            right={<Pill label="Unavailable" tone="neutral" />}
          />
          <Text style={type.body}>
            Bluetooth scanning is not available. Ensure the native build includes the BLE module
            and that Bluetooth is enabled.
          </Text>
        </Card>
      )}

      {permissionError ? (
        <EmptyState
          icon="lock"
          tone="bad"
          title="Bluetooth permission needed"
          body={permissionError}
          actionLabel="Open App Settings"
          onAction={() => void Linking.openSettings()}
        />
      ) : null}

      {lastError ? (
        <View style={styles.errorBanner} accessibilityRole="alert">
          <Text style={styles.errorText}>{lastError}</Text>
        </View>
      ) : null}

      {supported ? (
        <BleDeviceList
          devices={devices}
          isScanning={isScanning}
          realtime={realtime}
          onToggleRealtime={setRealtime}
          onSelect={selectDevice}
          onStartScan={() => void handleToggleScan()}
        />
      ) : null}

      <Sheet
        visible={Boolean(selected)}
        title={selected?.name ?? selected?.address ?? 'Device'}
        subtitle={
          selected
            ? isSampling
              ? 'Direction-finding radar'
              : `MAC ${selected.address}`
            : undefined
        }
        onClose={() => void handleCloseDetail()}
        footer={
          isSampling ? (
            <Button
              label="Stop Finding"
              variant="secondary"
              onPress={() => void stopBearingSampling()}
            />
          ) : (
            <Button
              label="Find Direction"
              variant="primary"
              onPress={() => selected && void startBearingSampling(selected.address)}
            />
          )
        }
      >
        {selected ? (
          isSampling ? (
            <BleRadar
              deviceLabel={selected.name ?? selected.address}
              rssi={selected.rssi}
              heading={heading}
              estimate={bearingEstimate}
              history={selected.history}
            />
          ) : (
            <BleDeviceDetail device={selected} />
          )
        ) : null}
      </Sheet>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  cardGap: {
    gap: space.sm,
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
