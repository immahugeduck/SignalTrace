import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import {
  Card,
  EmptyState,
  ListRow,
  SectionHeader,
  SignalBars4,
} from '@/components/ui/Primitives';
import { displayRssi } from '@/services/bleTracker';
import { colors, radius, rssiColor, space, tnum, type } from '@/theme';
import { BleDevice } from '@/types';

interface BleDeviceListProps {
  devices: BleDevice[];
  isScanning: boolean;
  realtime: boolean;
  onToggleRealtime: (value: boolean) => void;
  onSelect: (address: string) => void;
  onStartScan: () => void;
  labels: Record<string, string>;
  pinned: string[];
  onTogglePin: (address: string) => void;
}

/** Re-sort at most this often, and only when order really changed. */
const REORDER_INTERVAL_MS = 3000;
/** A device must beat the one above it by this many dB (smoothed) before they swap. */
const SWAP_HYSTERESIS_DB = 5;

/**
 * Stable ordering: keeps the previous order, inserts new devices at the end, removes gone
 * devices, and only swaps neighbours when the lower one is stronger by >= 5 dB.
 */
function stableOrder(previous: string[], devices: BleDevice[]): string[] {
  const byAddress = new Map(devices.map((d) => [d.address, d]));
  const order = previous.filter((a) => byAddress.has(a));
  const known = new Set(order);
  const newcomers = devices
    .filter((d) => !known.has(d.address))
    .sort((a, b) => displayRssi(b) - displayRssi(a))
    .map((d) => d.address);
  order.push(...newcomers);

  // Insertion-sort pass with hysteresis.
  for (let i = 1; i < order.length; i += 1) {
    let j = i;
    while (j > 0) {
      const above = byAddress.get(order[j - 1])!;
      const cur = byAddress.get(order[j])!;
      if (displayRssi(cur) - displayRssi(above) >= SWAP_HYSTERESIS_DB) {
        const tmp = order[j - 1];
        order[j - 1] = order[j];
        order[j] = tmp;
        j -= 1;
      } else {
        break;
      }
    }
  }
  return order;
}

function Chip({
  label,
  active,
  onPress,
  accessibilityLabel,
}: {
  label: string;
  active?: boolean;
  onPress: () => void;
  accessibilityLabel?: string;
}): React.JSX.Element {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected: Boolean(active) }}
      style={[styles.chip, active ? styles.chipActive : null]}
    >
      <Text style={[styles.chipText, active ? styles.chipTextActive : null]}>{label}</Text>
    </Pressable>
  );
}

export function BleDeviceList({
  devices,
  isScanning,
  realtime,
  onToggleRealtime,
  onSelect,
  onStartScan,
  labels,
  pinned,
  onTogglePin,
}: BleDeviceListProps): React.JSX.Element {
  const [holdOrder, setHoldOrder] = useState(false);
  const orderRef = useRef<string[]>([]);
  const lastReorderRef = useRef(0);
  const [, forceRender] = useState(0);

  const pinnedSet = new Set(pinned);
  const byAddress = new Map(devices.map((d) => [d.address, d]));

  // Compute the display order. Membership changes (new/gone devices) apply immediately;
  // re-sorting existing rows happens at most every few seconds unless order is held.
  const present = new Set(devices.map((d) => d.address));
  const membershipChanged =
    orderRef.current.length !== devices.length || orderRef.current.some((a) => !present.has(a));
  const now = Date.now();
  if (orderRef.current.length === 0 || membershipChanged) {
    orderRef.current = stableOrder(orderRef.current, devices);
    if (orderRef.current.length === 0) {
      lastReorderRef.current = now;
    }
  } else if (!holdOrder && now - lastReorderRef.current >= REORDER_INTERVAL_MS) {
    orderRef.current = stableOrder(orderRef.current, devices);
    lastReorderRef.current = now;
  }

  // Make sure a pending re-sort happens even if advertisements pause.
  useEffect(() => {
    if (holdOrder) {
      return;
    }
    const timer = setInterval(() => {
      const next = stableOrder(orderRef.current, devices);
      if (next.join('|') !== orderRef.current.join('|')) {
        orderRef.current = next;
        lastReorderRef.current = Date.now();
        forceRender((n) => n + 1);
      }
    }, REORDER_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [holdOrder, devices]);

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

  const pinnedDevices = pinned
    .map((a) => byAddress.get(a))
    .filter((d): d is BleDevice => Boolean(d));
  const unpinned = orderRef.current
    .filter((a) => !pinnedSet.has(a))
    .map((a) => byAddress.get(a))
    .filter((d): d is BleDevice => Boolean(d));

  function renderRow(device: BleDevice, index: number): React.JSX.Element {
    const rssi = displayRssi(device);
    const color = rssiColor(rssi);
    const label = labels[device.address];
    const isPinned = pinnedSet.has(device.address);
    const pausedSec = Math.round((Date.now() - device.lastSeenAt) / 1000);
    const paused = pausedSec >= 5;
    const nameLine = device.name ?? 'Unknown';
    const meta = label
      ? `${nameLine} · ${device.address}`
      : device.address;
    return (
      <ListRow
        key={device.address}
        first={index === 0}
        icon="bluetooth"
        iconColor={color}
        title={label ?? nameLine}
        meta={paused ? `${meta} · last seen ${pausedSec}s ago` : meta}
        onPress={() => onSelect(device.address)}
        accessibilityLabel={`Inspect ${label ?? device.name ?? device.address}`}
        rightSlot={
          <View style={styles.rightCol}>
            <View style={styles.rssiRow}>
              <Text style={[type.kvValue, { color }]}>{Math.round(rssi)} dBm</Text>
              <SignalBars4 rssi={rssi} color={color} />
            </View>
            <View style={styles.rssiRow}>
              <Text style={[type.rowMeta, tnum]}>
                ≈ {Number.isFinite(device.distanceMeters) ? device.distanceMeters : '—'} m
              </Text>
              <Pressable
                onPress={() => onTogglePin(device.address)}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={isPinned ? 'Unpin device' : 'Pin device to top'}
                style={[styles.pinBtn, isPinned ? styles.pinBtnActive : null]}
              >
                <Text style={[styles.pinText, isPinned ? styles.pinTextActive : null]}>
                  {isPinned ? 'Pinned' : 'Pin'}
                </Text>
              </Pressable>
            </View>
          </View>
        }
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

      <View style={styles.controls}>
        <Chip
          label={holdOrder ? 'Order held · tap to release' : 'Hold order'}
          active={holdOrder}
          onPress={() => {
            if (holdOrder) {
              orderRef.current = stableOrder(orderRef.current, devices);
              lastReorderRef.current = Date.now();
            }
            setHoldOrder((v) => !v);
          }}
          accessibilityLabel={holdOrder ? 'Release held list order' : 'Hold list order'}
        />
        <Text style={[type.rowMeta, styles.hint]}>
          {holdOrder ? 'Rows stay put while you tap.' : 'Rows re-sort gently, every few seconds.'}
        </Text>
      </View>

      {pinnedDevices.length > 0 ? (
        <View>
          <Text style={[type.sectionLabel, styles.groupLabel]}>PINNED · {pinnedDevices.length}</Text>
          {pinnedDevices.map((d, i) => renderRow(d, i))}
        </View>
      ) : null}

      <View>
        {pinnedDevices.length > 0 && unpinned.length > 0 ? (
          <Text style={[type.sectionLabel, styles.groupLabel]}>ALL DEVICES</Text>
        ) : null}
        {unpinned.map((d, i) => renderRow(d, i))}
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
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexWrap: 'wrap',
  },
  hint: {
    flexShrink: 1,
  },
  groupLabel: {
    marginTop: 6,
    marginBottom: 2,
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
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.inset,
  },
  chipActive: {
    borderColor: colors.accentLine,
    backgroundColor: colors.accentSoft,
  },
  chipText: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  chipTextActive: {
    color: colors.accentText,
  },
  pinBtn: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.line,
  },
  pinBtnActive: {
    borderColor: colors.accentLine,
    backgroundColor: colors.accentSoft,
  },
  pinText: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '700',
  },
  pinTextActive: {
    color: colors.accentText,
  },
});
