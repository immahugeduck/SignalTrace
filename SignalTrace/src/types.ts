export type RadioType = 'GSM' | 'CDMA' | 'WCDMA' | 'LTE' | 'NR' | 'UNKNOWN';

export type TowerLookupStatus = 'resolved' | 'not_found' | 'not_configured' | 'error';

export interface CellReading {
  timestamp: number;
  radioType: RadioType;
  registered?: boolean;
  mcc?: number;
  mnc?: number;
  lac?: number;
  tac?: number;
  cid?: number;
  pci?: number;
  arfcn?: number;
  rsrp?: number;
  rsrq?: number;
  rssi?: number;
  sinr?: number;
  neighboringCellCount?: number;
  latitude?: number;
  longitude?: number;
}

export interface TowerRecord {
  cid?: number;
  lac?: number;
  mcc?: number;
  mnc?: number;
  latitude: number;
  longitude: number;
  rangeMeters?: number;
  source: 'OpenCellID' | 'WiGLE' | 'Internal';
  firstSeenAt: number;
  lastSeenAt: number;
  confidence: number;
}

export interface TowerLookupResult {
  status: TowerLookupStatus;
  tower?: TowerRecord;
  error?: string;
}

export interface GhostAssessment {
  score: number;
  isLikelyGhost: boolean;
  reasons: string[];
}

export interface ScanSnapshot {
  reading: CellReading;
  tower?: TowerRecord;
  towerLookupStatus: TowerLookupStatus;
  ghostAssessment: GhostAssessment;
}

export type SignalQualityLevel = 'excellent' | 'good' | 'fair' | 'poor' | 'unknown';

export interface SignalQuality {
  level: SignalQualityLevel;
  label: string;
  bars: number;
}

export interface TrafficSample {
  timestamp: number;
  rxBytes: number;
  txBytes: number;
}

export interface AppTrafficSample extends TrafficSample {
  uid: number;
  packageName?: string;
  appLabel?: string;
}

export interface TrafficSnapshot {
  timestamp: number;
  rxDeltaBytes: number;
  txDeltaBytes: number;
  rxBytesPerSecond: number;
  txBytesPerSecond: number;
  totalRxBytes: number;
  totalTxBytes: number;
}

export type AnomalySeverity = 'info' | 'warning' | 'critical';

export interface TrafficAnomaly {
  id: string;
  timestamp: number;
  severity: AnomalySeverity;
  title: string;
  detail: string;
  packageName?: string;
  appLabel?: string;
}

export interface BleSignalSample {
  timestamp: number;
  rssi: number;
}

export type BleDeviceType = 'BR/EDR' | 'LE' | 'BR/EDR/LE' | 'UNKNOWN';

export interface BleDevice {
  address: string;
  name?: string;
  rssi: number;
  /** EMA-smoothed RSSI with single-packet spike rejection (used for display/sort/distance). */
  smoothedRssi?: number;
  txPower?: number;
  type: BleDeviceType;
  bondState: string;
  connectable: boolean;
  manufacturerId?: number;
  manufacturerData?: string;
  firstSeenAt: number;
  lastSeenAt: number;
  distanceMeters: number;
  history: BleSignalSample[];
}

export interface BearingSample {
  heading: number;
  rssi: number;
  timestamp: number;
}

export interface BearingEstimate {
  bearing: number | null;
  confidence: number;
  distanceMeters: number;
  sampleCount: number;
}

export type WifiSecurity = 'open' | 'weak' | 'wpa' | 'wpa2' | 'wpa3' | 'unknown';

export interface WifiAccessPoint {
  ssid: string;
  bssid: string;
  bssidTail: string;
  capabilities: string;
  rssi: number;
  frequency: number;
  band: string;
  security: WifiSecurity;
}

export interface NetworkInfo {
  isConnected: boolean | null;
  isInternetReachable: boolean | null;
  type: string;
  ipAddress: string | null;
  ssid: string | null;
  isVpn: boolean;
  isExpensive: boolean | null;
  isAirplaneMode: boolean | null;
}

export interface PublicIpInfo {
  ip: string;
  type: string;
  city: string;
  region: string;
  country: string;
  countryCode: string;
  isp: string;
  org: string;
  asn: string;
  timezone: string;
}

export interface DnsRecord {
  type: 'A' | 'AAAA';
  data: string;
  ttl: number;
}

export interface DnsResult {
  host: string;
  records: DnsRecord[];
  ms: number;
  resolved: boolean;
}

export interface ProbeResult {
  host: string;
  reachable: boolean;
  ms: number | null;
  status?: number;
  error?: string;
}

export interface PingResult {
  latencyMs: number;
  jitterMs: number;
}

export type SpeedPhase = 'idle' | 'latency' | 'download' | 'upload' | 'done' | 'error';

export interface SpeedProgress {
  phase: SpeedPhase;
  latencyMs: number | null;
  jitterMs: number | null;
  downloadMbps: number | null;
  uploadMbps: number | null;
  fraction: number;
  error?: string;
}

export interface SpeedRun {
  id: string;
  timestamp: number;
  downloadMbps: number;
  uploadMbps: number;
  pingMs: number;
  jitterMs: number;
  connectionType: string;
  isp: string | null;
  countryCode: string | null;
  isVpn: boolean | null;
}

export type StatusLevel = 'secure' | 'caution' | 'risk' | 'unknown';

export interface NetworkFinding {
  id: string;
  title: string;
  detail: string;
  level: StatusLevel;
}

export interface DeviceInfo {
  manufacturer: string;
  brand: string;
  model: string;
  device: string;
  osName: string;
  osVersion: string;
  apiLevel: number;
  securityPatch: string;
  isPhysicalDevice: boolean;
  isAirplaneMode: boolean;
  totalStorageBytes: number;
  freeStorageBytes: number;
  usedStorageBytes: number;
  totalRamBytes?: number;
  availRamBytes?: number;
}

export type DetectionEventKind =
  | 'new_tower'
  | 'downgrade'
  | 'handoff_latency'
  | 'lac_mismatch'
  | 'signal_drop'
  | 'service_loss';

export type DetectionSeverity = 'info' | 'warning' | 'critical';

export interface DetectionEvent {
  id: string;
  timestamp: number;
  kind: DetectionEventKind;
  severity: DetectionSeverity;
  title: string;
  detail: string;
  /** Real serving-cell identity captured with the event (used by Trust tower). */
  cell?: DetectionEventCell;
  /** True after the user tapped Trust tower for this new_tower event. */
  trusted?: boolean;
}

export interface DetectionEventCell {
  cid?: number;
  mcc?: number;
  mnc?: number;
  /** LAC (2G/3G) or TAC (LTE/NR). */
  area?: number;
  lac?: number;
  tac?: number;
  radio?: string;
}

export interface BaselineTowerEntry {
  key: string;
  mcc: number;
  mnc: number;
  area: string;
  lac?: number;
  cid: number;
  firstSeenAt: number;
  lastSeenAt: number;
  seenCount: number;
}

export interface BaselineGroup {
  area: string;
  mcc: number;
  mnc: number;
  seenCount: number;
  lacs: Record<string, number>;
}

export interface TowerBaseline {
  version: 1;
  towers: Record<string, BaselineTowerEntry>;
  groups: Record<string, BaselineGroup>;
  totalReadings: number;
  createdAt: number;
  updatedAt: number;
}

export interface BaselineStats {
  knownTowers: number;
  groups: number;
  totalReadings: number;
  updatedAt?: number;
}

export interface BaselineAssessment {
  area: string;
  baselineReady: boolean;
  newTower: boolean;
  /** Set with newTower: 'info' = new sector on a known site, 'warning' = unknown site or odd TAC. */
  newTowerSeverity?: 'info' | 'warning';
  lacMismatch: boolean;
  reasons: string[];
}
