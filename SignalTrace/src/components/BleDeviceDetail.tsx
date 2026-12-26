import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { BleSignalChart } from '@/components/BleSignalChart';
import { Button, Card, KeyValueRow, SectionHeader, StatTile } from '@/components/ui/Primitives';
import { MAX_LABEL_LENGTH } from '@/store/useBleStore';
import { displayRssi } from '@/services/bleTracker';
import { colors, radius, rssiColor, space, type } from '@/theme';
import { BleDevice } from '@/types';

interface BleDeviceDetailProps {
  device: BleDevice;
  label?: string;
  pinned?: boolean;
  onSaveLabel?: (label: string) => void;
  onTogglePin?: () => void;
}

export function BleLabelEditor({
  address,
  label,
  pinned,
  onSaveLabel,
  onTogglePin,
}: {
  address: string;
  label?: string;
  pinned?: boolean;
  onSaveLabel: (label: string) => void;
  onTogglePin?: () => void;
}): React.JSX.Element {
  const [draft, setDraft] = useState(label ?? '');

  useEffect(() => {
    setDraft(label ?? '');
  }, [address, label]);

  return (
    <Card style={styles.card}>
      <SectionHeader title="LABEL DEVICE" />
      <TextInput
        value={draft}
        onChangeText={setDraft}
        placeholder="e.g. Truck OBD, Garage Speaker"
        placeholderTextColor={colors.textMuted}
        maxLength={MAX_LABEL_LENGTH}
        style={styles.input}
        accessibilityLabel="Custom device label"
        returnKeyType="done"
        onSubmitEditing={() => onSaveLabel(draft)}
      />
      <View style={styles.buttonRow}>
        <Button label="Save label" variant="primary" onPress={() => onSaveLabel(draft)} style={styles.flexBtn} />
        <Button
          label="Clear"
          variant="secondary"
          onPress={() => {
            setDraft('');
            onSaveLabel('');
          }}
          style={styles.flexBtn}
        />
        {onTogglePin ? (
          <Button
            label={pinned ? 'Unpin' : 'Pin to top'}
            variant="secondary"
            onPress={onTogglePin}
            style={styles.flexBtn}
          />
        ) : null}
      </View>
      <Text style={type.rowMeta}>Labels and pins are saved on this phone only.</Text>
    </Card>
  );
}

export function BleDeviceDetail({
  device,
  label,
  pinned,
  onSaveLabel,
  onTogglePin,
}: BleDeviceDetailProps): React.JSX.Element {
  const rssi = displayRssi(device);
  return (
    <View style={styles.wrapper}>
      <View style={styles.statsRow}>
        <StatTile
          label="Signal"
          value={String(Math.round(rssi))}
          unit="dBm"
          valueColor={rssiColor(rssi)}
        />
        <StatTile
          label="Distance est."
          value={Number.isFinite(device.distanceMeters) ? String(device.distanceMeters) : '—'}
          unit="m"
        />
      </View>

      {onSaveLabel ? (
        <BleLabelEditor
          address={device.address}
          label={label}
          pinned={pinned}
          onSaveLabel={onSaveLabel}
          onTogglePin={onTogglePin}
        />
      ) : null}

      <Card style={styles.card}>
        <SectionHeader title="SIGNAL STRENGTH" />
        <BleSignalChart history={device.history} />
      </Card>

      <Card style={styles.card}>
        <SectionHeader title="BLUETOOTH INFORMATION" />
        <View>
          <KeyValueRow first label="Your label" value={label ?? '—'} />
          <KeyValueRow label="Name" value={device.name ?? '—'} />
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
  input: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.md,
    backgroundColor: colors.inset,
    color: colors.text,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 8,
  },
  flexBtn: {
    flex: 1,
  },
});
