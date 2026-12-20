import { NativeModules } from 'react-native';

interface BuildConfigConstants {
  OPENCELLID_API_KEY?: string;
  WIGLE_API_TOKEN?: string;
  SIGNALTRACE_API_BASE_URL?: string;
}

const nativeModule = NativeModules.SignalTraceDeviceInfo as
  | (BuildConfigConstants & { getConstants?: () => BuildConfigConstants })
  | undefined;

const constants: BuildConfigConstants = nativeModule?.getConstants?.() ?? nativeModule ?? {};

export const appConfig = {
  openCellIdApiKey: (constants.OPENCELLID_API_KEY ?? '').trim(),
  wigleApiToken: (constants.WIGLE_API_TOKEN ?? '').trim(),
  signalTraceApiBaseUrl: (constants.SIGNALTRACE_API_BASE_URL ?? '').trim(),
};

export const hasTowerApisConfigured =
  appConfig.openCellIdApiKey.length > 0 || appConfig.wigleApiToken.length > 0;
