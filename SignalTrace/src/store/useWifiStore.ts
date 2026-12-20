import { create } from 'zustand';
import { wifiScannerModule } from '@/native/SignalTraceNative';
import { ensureWifiPermissions } from '@/services/permissions';
import { WifiAccessPoint } from '@/types';

function tail(bssid: string): string {
  const parts = bssid.split(':');
  return parts.slice(-2).join(':').toLowerCase();
}

interface WifiState {
  accessPoints: WifiAccessPoint[];
  scanning: boolean;
  error?: string;
  lastScanAt?: number;
  scan: () => Promise<void>;
}

export const useWifiStore = create<WifiState>((set, get) => ({
  accessPoints: [],
  scanning: false,
  scan: async () => {
    if (get().scanning) {
      return;
    }
    if (!wifiScannerModule) {
      set({ error: 'Wi-Fi scanner native module is not in this build.' });
      return;
    }

    const granted = await ensureWifiPermissions();
    if (!granted) {
      set({
        error:
          'Location (and Nearby Wi-Fi Devices on Android 13+) permission is required to scan nearby Wi-Fi networks.',
      });
      return;
    }

    set({ scanning: true, error: undefined });
    try {
      const raw = await wifiScannerModule.scanWifi();
      const accessPoints: WifiAccessPoint[] = raw.map((ap) => ({
        ssid: ap.ssid,
        bssid: ap.bssid,
        bssidTail: tail(ap.bssid),
        capabilities: ap.capabilities,
        rssi: ap.rssi,
        frequency: ap.frequency,
        band: ap.band,
        security: ap.security,
      }));
      accessPoints.sort((a, b) => b.rssi - a.rssi);
      set({ accessPoints, scanning: false, lastScanAt: Date.now() });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Wi-Fi scan failed';
      set({ scanning: false, error: message });
    }
  },
}));
