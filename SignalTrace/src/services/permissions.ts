import { Platform } from 'react-native';
import {
  PERMISSIONS,
  RESULTS,
  Permission,
  checkMultiple,
  requestMultiple,
} from 'react-native-permissions';

/**
 * A granted result includes both GRANTED and (on OS versions where the
 * permission doesn't exist) UNAVAILABLE, which we treat as "nothing to ask".
 */
function isSatisfied(status: string): boolean {
  return status === RESULTS.GRANTED || status === RESULTS.UNAVAILABLE;
}

async function ensure(permissions: Permission[]): Promise<boolean> {
  const checks = await checkMultiple(permissions);
  if (Object.values(checks).every(isSatisfied)) {
    return true;
  }
  const request = await requestMultiple(permissions);
  return Object.values(request).every(isSatisfied);
}

export async function ensureAndroidSignalPermissions(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    return false;
  }

  return ensure([
    PERMISSIONS.ANDROID.ACCESS_FINE_LOCATION,
    PERMISSIONS.ANDROID.ACCESS_COARSE_LOCATION,
    PERMISSIONS.ANDROID.READ_PHONE_STATE,
  ]);
}

/**
 * Requests permissions required for WifiManager.startScan() / getScanResults().
 * Android requires ACCESS_FINE_LOCATION on all supported versions, and on
 * Android 13+ (API 33) NEARBY_WIFI_DEVICES is also requested when present.
 */
export async function ensureWifiPermissions(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    return false;
  }

  const apiLevel = typeof Platform.Version === 'number' ? Platform.Version : 0;
  const perms: Permission[] = [PERMISSIONS.ANDROID.ACCESS_FINE_LOCATION];
  if (apiLevel >= 33 && PERMISSIONS.ANDROID.NEARBY_WIFI_DEVICES) {
    perms.push(PERMISSIONS.ANDROID.NEARBY_WIFI_DEVICES);
  }
  return ensure(perms);
}

export async function ensureBluetoothPermissions(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    return false;
  }

  const apiLevel = typeof Platform.Version === 'number' ? Platform.Version : 0;
  if (apiLevel >= 31) {
    return ensure([
      PERMISSIONS.ANDROID.BLUETOOTH_SCAN,
      PERMISSIONS.ANDROID.BLUETOOTH_CONNECT,
    ]);
  }

  return ensure([PERMISSIONS.ANDROID.ACCESS_FINE_LOCATION]);
}
