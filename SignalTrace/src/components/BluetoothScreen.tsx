import React, { useEffect, useMemo, useState } from 'react';
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BleDeviceDetail, BleLabelEditor } from '@/components/BleDeviceDetail';
import { displayRssi } from '@/services/bleTracker';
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
  const smoothedBearing = useBleStore((state) => state.smoothedBearing);
  const selectedSnapshot = useBleStore((state) => state.selectedSnapshot);
  const labels = useBleStore((state) => state.labels);
  const pinned = useBleStore((state) => state.pinned);

  const startScan = useBleStore((state) => state.startScan);
  const stopScan = useBleStore((state) => state.stopScan);
  const setRealtime = useBleStore((state) => state.setRealtime);
  const selectDevice = useBleStore((state) => state.selectDevice);
  const startBearingSampling = useBleStore((state) => state.startBearingSampling);
  const stopBearingSampling = useBleStore((state) => state.stopBearingSampling);
  const loadPrefs = useBleStore((state) => state.loadPrefs);
  const setLabel = useBleStore((state) => state.setLabel);
  const togglePin = useBleStore((state) => state.togglePin);

  // Ticks once a second so "Signal paused · X s ago" stays current.
  const [now, setNow] = useState(() => Date.now());

  const [permissionError, setPermissionError] = useState<string | null>(null);

  useEffect(() => {
    void loadPrefs();
  }, [loadPrefs]);

  useEffect(() => {
    if (!selectedAddress) {
      return;
    }
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [selectedAddress]);

  // Keep the selected device visible from its last real record if it drops out of the live list.
  const selected = useMemo(() => {
    const live = devices.find((device) => device.address === selectedAddress);
    if (live) {
      return live;
    }
    return selectedAddress && selectedSnapshot?.address === selectedAddress ? selectedSnapshot : undefined;
  }, [devices, selectedAddress, selectedSnapshot]);

  const pausedSeconds = selected ? Math.max(0, Math.round((now - selected.lastSeenAt) / 1000)) : 0;
  const signalPaused = Boolean(selected && (pausedSeconds >= 4 || !isScanning));
  const selectedLabel = selected ? labels[selected.address] : undefined;

  // App.tsx stops the scan when you leave this tab; this covers a full unmount.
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
          labels={labels}
          pinned={pinned}
          onTogglePin={(address) => void togglePin(address)}
        />
      ) : null}

      <Sheet
        visible={Boolean(selected)}
        title={selectedLabel ?? selected?.name ?? selected?.address ?? 'Device'}
        subtitle={
          selected
            ? isSampling
              ? `Direction-finding radar${selectedLabel || selected.name ? ` · ${selected.name ?? selected.address}` : ''}`
              : `${selectedLabel && selected.name ? `${selected.name} · ` : ''}MAC ${selected.address}`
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
            <View style={styles.radarStack}>
              <BleRadar
                deviceLabel={selectedLabel ?? selected.name ?? selected.address}
                rssi={displayRssi(selected)}
                heading={heading}
                estimate={
                  smoothedBearing != null && bearingEstimate.bearing != null
                    ? { ...bearingEstimate, bearing: smoothedBearing }
                    : bearingEstimate
                }
                history={selected.history}
                pausedSeconds={signalPaused ? pausedSeconds : null}
              />
              <BleLabelEditor
                address={selected.address}
                label={selectedLabel}
                pinned={pinned.includes(selected.address)}
                onSaveLabel={(label) => void setLabel(selected.address, label)}
                onTogglePin={() => void togglePin(selected.address)}
              />
            </View>
          ) : (
            <View style={styles.radarStack}>
              {signalPaused ? (
                <Text style={styles.pausedText}>
                  Signal paused · {pausedSeconds} s ago · showing last reading
                </Text>
              ) : null}
              <BleDeviceDetail
                device={selected}
                label={selectedLabel}
                pinned={pinned.includes(selected.address)}
                onSaveLabel={(label) => void setLabel(selected.address, label)}
                onTogglePin={() => void togglePin(selected.address)}
              />
            </View>
          )
        ) : null}
      </Sheet>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  radarStack: {
    gap: space.md,
  },
  pausedText: {
    color: colors.warn,
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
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
