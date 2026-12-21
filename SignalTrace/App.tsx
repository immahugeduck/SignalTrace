import React, { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { BluetoothScreen } from '@/components/BluetoothScreen';
import { BriefScreen } from '@/components/BriefScreen';
import { CellularScreen } from '@/components/CellularScreen';
import { DeviceScreen } from '@/components/DeviceScreen';
import { NetworkSpeedScreen } from '@/components/NetworkSpeedScreen';
import { ScreenErrorBoundary } from '@/components/ScreenErrorBoundary';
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
  const activeLabel = TABS.find((t) => t.key === tab)?.label ?? 'Screen';

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.safe} edges={['top', 'bottom', 'left', 'right']}>
        <StatusBar barStyle="light-content" backgroundColor="#020617" />
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <Text style={styles.heading} accessibilityRole="header">
            SignalTrace
          </Text>
          <Text style={styles.subtitle}>
            Android RF, Wi-Fi, BLE, traffic, speed, and device analyzer
          </Text>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.tabs}
            accessibilityRole="tablist"
          >
            {TABS.map((item) => {
              const active = tab === item.key;
              return (
                <Pressable
                  key={item.key}
                  style={[styles.tab, active ? styles.tabActive : styles.tabInactive]}
                  onPress={() => setTab(item.key)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`${item.label} tab`}
                >
                  <Text style={[styles.tabLabel, active ? styles.tabLabelActive : undefined]}>
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <View style={styles.body}>
            <ScreenErrorBoundary screenName={activeLabel}>
              {tab === 'cellular' ? <CellularScreen /> : null}
              {tab === 'wifi' ? <WifiScreen /> : null}
              {tab === 'bluetooth' ? <BluetoothScreen /> : null}
              {tab === 'network' ? <NetworkSpeedScreen /> : null}
              {tab === 'device' ? <DeviceScreen /> : null}
              {tab === 'brief' ? <BriefScreen /> : null}
            </ScreenErrorBoundary>
          </View>
        </ScrollView>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#020617' },
  container: { padding: 16, paddingBottom: 32, gap: 14 },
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
