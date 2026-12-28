import React, { useEffect, useState } from 'react';
import { Freeze } from 'react-freeze';
import { Pressable, StatusBar, StyleSheet, View } from 'react-native';
import {
  SafeAreaProvider,
  SafeAreaView,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { BluetoothScreen } from '@/components/BluetoothScreen';
import { BriefSheet } from '@/components/BriefScreen';
import { CellularScreen } from '@/components/CellularScreen';
import { DeviceScreen } from '@/components/DeviceScreen';
import { NetworkSpeedScreen } from '@/components/NetworkSpeedScreen';
import { ScreenErrorBoundary } from '@/components/ScreenErrorBoundary';
import { Icon } from '@/components/ui/Icons';
import { AppBar, BottomTabBar, Pill, PillTone, TabDefinition } from '@/components/ui/Primitives';
import { WifiScreen } from '@/components/WifiScreen';
import { overallNetworkLevel } from '@/services/networkAssessment';
import { useBleStore } from '@/store/useBleStore';
import { useNetworkStore } from '@/store/useNetworkStore';
import { useSignalStore } from '@/store/useSignalStore';
import { useWifiStore } from '@/store/useWifiStore';
import { colors } from '@/theme';

type Tab = 'cellular' | 'wifi' | 'bluetooth' | 'network' | 'device';

const TABS: TabDefinition<Tab>[] = [
  { key: 'cellular', label: 'Cellular', icon: 'cellular' },
  { key: 'wifi', label: 'Wi-Fi', icon: 'wifi' },
  { key: 'bluetooth', label: 'Bluetooth', icon: 'bluetooth' },
  { key: 'network', label: 'Network', icon: 'network' },
  { key: 'device', label: 'Device', icon: 'device' },
];

/**
 * Keeps a visited tab mounted, so returning to it is instant and keeps its scroll
 * position, but frozen while hidden, so live data does not redraw it off screen.
 */
function TabPane({
  name,
  active,
  children,
}: {
  name: string;
  active: boolean;
  children: React.ReactNode;
}): React.JSX.Element | null {
  const [visited, setVisited] = useState(active);
  useEffect(() => {
    if (active) {
      setVisited(true);
    }
  }, [active]);
  if (!visited) {
    return null;
  }
  return (
    <View style={active ? styles.pane : styles.paneHidden}>
      <Freeze freeze={!active}>
        <ScreenErrorBoundary screenName={name}>{children}</ScreenErrorBoundary>
      </Freeze>
    </View>
  );
}

function AppShell(): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<Tab>('cellular');
  const [briefOpen, setBriefOpen] = useState(false);
  const [deviceRefreshToken, setDeviceRefreshToken] = useState(0);

  const cellScanning = useSignalStore((s) => s.isScanning);
  const downgradeActive = useSignalStore((s) => s.downgradeActive);
  const wifiScanning = useWifiStore((s) => s.scanning);
  const wifiCount = useWifiStore((s) => s.accessPoints.length);
  const bleScanning = useBleStore((s) => s.isScanning);
  const bleCount = useBleStore((s) => s.devices.length);
  const networkType = useNetworkStore((s) => s.network.type);
  const findings = useNetworkStore((s) => s.findings);

  // Bluetooth scanning is power-hungry, so it still stops when you leave its tab.
  useEffect(() => {
    if (tab !== 'bluetooth' && useBleStore.getState().isScanning) {
      void useBleStore.getState().stopScan();
    }
  }, [tab]);

  const activeLabel = TABS.find((t) => t.key === tab)?.label ?? 'Cellular';

  function renderStatusPill(): React.ReactNode {
    switch (tab) {
      case 'cellular':
        if (downgradeActive) {
          return <Pill label="2G Alert" tone="bad" dot />;
        }
        return (
          <Pill
            label={cellScanning ? 'LIVE' : 'Idle'}
            tone={cellScanning ? 'accent' : 'neutral'}
            pulsing={cellScanning}
          />
        );
      case 'wifi':
        return (
          <Pill
            label={wifiScanning ? 'Scanning' : `${wifiCount} APs`}
            tone={wifiScanning ? 'accent' : 'neutral'}
            pulsing={wifiScanning}
          />
        );
      case 'bluetooth':
        return (
          <Pill
            label={bleScanning ? 'Scanning' : `${bleCount} found`}
            tone={bleScanning ? 'accent' : 'neutral'}
            pulsing={bleScanning}
          />
        );
      case 'network': {
        const lvl = overallNetworkLevel(findings);
        const tone: PillTone =
          lvl === 'secure' ? 'good' : lvl === 'caution' ? 'warn' : lvl === 'risk' ? 'bad' : 'neutral';
        const suffix =
          lvl === 'secure' ? 'Healthy' : lvl === 'caution' ? 'Caution' : lvl === 'risk' ? 'Risk' : '—';
        return (
          <Pill
            label={`${networkType.toUpperCase()} · ${suffix}`}
            tone={tone}
            dot={lvl !== 'unknown'}
          />
        );
      }
      case 'device':
      default:
        return null;
    }
  }

  const deviceRefreshAction =
    tab === 'device' ? (
      <Pressable
        style={styles.iconActionBtn}
        onPress={() => setDeviceRefreshToken((n) => n + 1)}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel="Refresh device info"
      >
        <Icon name="refresh" color={colors.accentText} size={18} />
      </Pressable>
    ) : undefined;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <StatusBar barStyle="light-content" backgroundColor={colors.bg} />

      <AppBar
        screenTitle={activeLabel}
        statusPill={renderStatusPill()}
        extraAction={deviceRefreshAction}
        onOpenBrief={() => setBriefOpen(true)}
      />

      <View style={styles.body}>
        <TabPane name="Cellular" active={tab === 'cellular'}>
          <CellularScreen />
        </TabPane>
        <TabPane name="Wi-Fi" active={tab === 'wifi'}>
          <WifiScreen />
        </TabPane>
        <TabPane name="Bluetooth" active={tab === 'bluetooth'}>
          <BluetoothScreen />
        </TabPane>
        <TabPane name="Network" active={tab === 'network'}>
          <NetworkSpeedScreen />
        </TabPane>
        <TabPane name="Device" active={tab === 'device'}>
          <DeviceScreen refreshToken={deviceRefreshToken} />
        </TabPane>
      </View>

      <BottomTabBar
        tabs={TABS}
        active={tab}
        onSelect={setTab}
        bottomInset={insets.bottom}
      />

      <BriefSheet visible={briefOpen} onClose={() => setBriefOpen(false)} />
    </SafeAreaView>
  );
}

export default function App(): React.JSX.Element {
  return (
    <SafeAreaProvider>
      <AppShell />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  body: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  pane: {
    flex: 1,
  },
  paneHidden: {
    display: 'none',
  },
  iconActionBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
