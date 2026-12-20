import NetInfo from '@react-native-community/netinfo';
import { CellReading, RadioType } from '@/types';
import { NativeCellReading, cellScannerModule } from '@/native/SignalTraceNative';

function parseRadioType(value?: string): RadioType {
  switch (value?.toUpperCase()) {
    case 'GSM':
    case 'CDMA':
    case 'WCDMA':
    case 'LTE':
    case 'NR':
      return value.toUpperCase() as RadioType;
    default:
      return 'UNKNOWN';
  }
}

function parseCellularGeneration(gen?: string | null): RadioType {
  switch (gen?.toLowerCase()) {
    case '2g':
      return 'GSM';
    case '3g':
      return 'WCDMA';
    case '4g':
      return 'LTE';
    case '5g':
      return 'NR';
    default:
      return 'UNKNOWN';
  }
}

function mapNativeReading(item: NativeCellReading): CellReading {
  return {
    timestamp: Date.now(),
    radioType: parseRadioType(item.radioType),
    registered: item.registered,
    mcc: item.mcc,
    mnc: item.mnc,
    lac: item.lac,
    tac: item.tac,
    cid: item.cid,
    pci: item.pci,
    arfcn: item.arfcn,
    rsrp: item.rsrp,
    rsrq: item.rsrq,
    rssi: item.rssi,
    sinr: item.sinr,
    neighboringCellCount: item.neighboringCellCount,
  };
}

async function readFromNativeModule(): Promise<CellReading[]> {
  if (!cellScannerModule) {
    return [];
  }

  try {
    const current = await cellScannerModule.getCellInfo();
    return current.map(mapNativeReading);
  } catch {
    return [];
  }
}

export async function scanCellReadings(): Promise<CellReading[]> {
  const readings = await readFromNativeModule();
  if (readings.length > 0) {
    return readings;
  }

  // Fallback path provides minimal live context when the native cellular
  // module returned no cells. Report the real OS cellularGeneration if
  // available, otherwise UNKNOWN — never guess a radio type.
  const networkState = await NetInfo.fetch();
  const details = networkState.details as { cellularGeneration?: string | null } | null;
  const radioType =
    networkState.type === 'cellular'
      ? parseCellularGeneration(details?.cellularGeneration)
      : 'UNKNOWN';

  const fallback: CellReading = {
    timestamp: Date.now(),
    radioType,
  };

  return [fallback];
}
