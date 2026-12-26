import NetInfo from '@react-native-community/netinfo';
import { create } from 'zustand';
import { deviceInfoModule } from '@/native/SignalTraceNative';
import { quickPing } from '@/services/netcheck';
import { buildNetworkFindings } from '@/services/networkAssessment';
import { fetchPublicIp } from '@/services/publicIp';
import { clearSpeedRuns, loadSpeedRuns, saveSpeedRun } from '@/services/speedHistory';
import { emptySpeedProgress, runSpeedTest, speedTestEngine } from '@/services/speedtest';
import { loadLastSpeedError, saveLastSpeedError } from '@/services/speedDiagnostics';
import { NetworkFinding, NetworkInfo, PingResult, PublicIpInfo, SpeedProgress, SpeedRun } from '@/types';

const EMPTY_NETWORK: NetworkInfo = {
  isConnected: null,
  isInternetReachable: null,
  type: 'unknown',
  ipAddress: null,
  ssid: null,
  isVpn: false,
  isExpensive: null,
  isAirplaneMode: null,
};

interface NetworkStoreState {
  network: NetworkInfo;
  publicIp: PublicIpInfo | null;
  publicIpError: string | null;
  diagnosticsError: string | null;
  ping: PingResult | null;
  findings: NetworkFinding[];
  loadingDiagnostics: boolean;
  speedProgress: SpeedProgress;
  speedRuns: SpeedRun[];
  /** Last speed-test failure/diagnostic message (persisted on this phone), or null. */
  lastSpeedError: string | null;
  refreshDiagnostics: () => Promise<void>;
  loadHistory: () => Promise<void>;
  startSpeedTest: () => Promise<void>;
  cancelSpeedTest: () => void;
  clearHistory: () => Promise<void>;
}

let activeController: AbortController | null = null;

export const useNetworkStore = create<NetworkStoreState>((set, get) => ({
  network: EMPTY_NETWORK,
  publicIp: null,
  publicIpError: null,
  diagnosticsError: null,
  ping: null,
  findings: [],
  loadingDiagnostics: false,
  speedProgress: emptySpeedProgress(),
  speedRuns: [],
  lastSpeedError: null,

  loadHistory: async () => {
    const runs = await loadSpeedRuns();
    const lastSpeedError = await loadLastSpeedError();
    set({ speedRuns: runs, lastSpeedError });
  },

  refreshDiagnostics: async () => {
    if (get().loadingDiagnostics) {
      return;
    }
    set({ loadingDiagnostics: true, publicIpError: null, diagnosticsError: null });
    try {
      const [netState, deviceInfo] = await Promise.all([
        NetInfo.fetch(),
        deviceInfoModule ? deviceInfoModule.getDeviceInfo().catch(() => null) : Promise.resolve(null),
      ]);

      const details = netState.details as Record<string, unknown> | null;
      const network: NetworkInfo = {
        isConnected: netState.isConnected ?? null,
        isInternetReachable: netState.isInternetReachable ?? null,
        type: String(netState.type ?? 'unknown'),
        ipAddress: details && typeof details.ipAddress === 'string' ? details.ipAddress : null,
        ssid: details && typeof details.ssid === 'string' ? details.ssid : null,
        isVpn: netState.type === 'vpn',
        isExpensive:
          details && typeof details.isConnectionExpensive === 'boolean'
            ? details.isConnectionExpensive
            : null,
        isAirplaneMode: deviceInfo?.isAirplaneMode ?? null,
      };

      const [pubResult, pingResult] = await Promise.all([
        fetchPublicIp().catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : 'Public IP lookup failed';
          return { error: msg };
        }),
        quickPing(4),
      ]);

      const publicIp = 'ip' in pubResult ? pubResult : null;
      const publicIpError = 'error' in pubResult ? pubResult.error : null;
      const findings = buildNetworkFindings(network, publicIp, pingResult);

      set({
        network,
        publicIp,
        publicIpError,
        diagnosticsError: null,
        ping: pingResult,
        findings,
        loadingDiagnostics: false,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to refresh network diagnostics.';
      set({ loadingDiagnostics: false, diagnosticsError: message });
    }
  },

  startSpeedTest: async () => {
    if (activeController) {
      activeController.abort();
    }
    const controller = new AbortController();
    activeController = controller;

    set({ lastSpeedError: null });

    const finalState = await runSpeedTest(
      (progress) => {
        // Ignore late updates from a run that was cancelled or replaced.
        if (activeController === controller) {
          set({ speedProgress: progress });
        }
      },
      controller.signal,
    );

    if (activeController === controller) {
      activeController = null;
    }

    if (
      finalState.phase === 'done' &&
      finalState.downloadMbps != null &&
      finalState.uploadMbps != null &&
      finalState.latencyMs != null &&
      finalState.jitterMs != null
    ) {
      const { network, publicIp } = get();
      const runs = await saveSpeedRun({
        downloadMbps: Number(finalState.downloadMbps.toFixed(2)),
        uploadMbps: Number(finalState.uploadMbps.toFixed(2)),
        pingMs: finalState.latencyMs,
        jitterMs: finalState.jitterMs,
        connectionType: network.type,
        isp: publicIp?.isp ?? null,
        countryCode: publicIp?.countryCode ?? null,
        isVpn: network.isVpn,
      });
      set({ speedRuns: runs, lastSpeedError: null });
      void saveLastSpeedError(null);
    } else if (finalState.phase === 'error') {
      const message = `[${new Date().toLocaleString()} · ${speedTestEngine()} engine] ${
        finalState.error ?? 'Speed test failed'
      }`;
      set({ lastSpeedError: message });
      void saveLastSpeedError(message);
    }
  },

  cancelSpeedTest: () => {
    if (activeController) {
      activeController.abort();
      activeController = null;
    }
    set({ speedProgress: emptySpeedProgress() });
  },

  clearHistory: async () => {
    await clearSpeedRuns();
    set({ speedRuns: [] });
  },
}));
