import React, { useState } from 'react';
import {
  Pressable,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { BluetoothScreen } from '@/components/BluetoothScreen';
import { BriefScreen } from '@/components/BriefScreen';
import { CellularScreen } from '@/components/CellularScreen';
import { DeviceScreen } from '@/components/DeviceScreen';
import { NetworkSpeedScreen } from '@/components/NetworkSpeedScreen';
import { WifiScreen } from '@/components/WifiScreen';

type Tab = 'cellular' | 'wifi' | 'bluetooth' | 'network' | 'device' | 'brief';

const TABS: { key: Tab; label: string }[] = [
  { key: 'cellular', label: 'Cellular' },
  { key: 'wifi', label: 'Wi-Fi' },
  { key: 'bluetooth', label: 'BLE' },
  { key: 'network', label: 'Network' },
  { key: 'device', label: 'Device' },
  { key: 'brief', label: 'Brief' },
];

export default function App(): React.JSX.Element {
  const [tab, setTab] = useState<Tab>('cellular');

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="light-content" />
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={styles.heading}>SignalTrace</Text>
        <Text style={styles.subtitle}>
          Android RF, Wi-Fi, BLE, traffic, speed, and device analyzer
        </Text>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabs}
        >
          {TABS.map((item) => {
            const active = tab === item.key;
            return (
              <Pressable
                key={item.key}
                style={[styles.tab, active ? styles.tabActive : styles.tabInactive]}
                onPress={() => setTab(item.key)}
              >
                <Text style={[styles.tabLabel, active ? styles.tabLabelActive : undefined]}>
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <View style={styles.body}>
          {tab === 'cellular' ? <CellularScreen /> : null}
          {tab === 'wifi' ? <WifiScreen /> : null}
          {tab === 'bluetooth' ? <BluetoothScreen /> : null}
          {tab === 'network' ? <NetworkSpeedScreen /> : null}
          {tab === 'device' ? <DeviceScreen /> : null}
          {tab === 'brief' ? <BriefScreen /> : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#020617' },
  container: { padding: 16, gap: 14 },
  heading: { fontSize: 30, fontWeight: '800', color: '#f8fafc' },
  subtitle: { color: '#94a3b8', fontSize: 14 },
  tabs: {
    flexDirection: 'row',
    backgroundColor: '#0f1b2a',
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  tab: { paddingVertical: 10, paddingHorizontal: 14, borderRadius: 9, alignItems: 'center' },
  tabActive: { backgroundColor: '#2563eb' },
  tabInactive: { backgroundColor: 'transparent' },
  tabLabel: { color: '#94a3b8', fontWeight: '700', fontSize: 12 },
  tabLabelActive: { color: '#f8fafc' },
  body: { flex: 1 },
});
