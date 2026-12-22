import type { AlertSeverity, AlertStatus, FiringStatus, SimMode, TelemetryPoint, UserItem, UserRole } from './types';

export interface Thresholds {
  boilerId: string;
  o2Min: number;
  o2Max: number;
  coWarn: number;
  coCrit: number;
  noxWarn: number;
  noxCrit: number;
  so2Warn: number;
  so2Crit: number;
  tempWarn: number;
  tempCrit: number;
  staleTimeoutSec: number;
  flatlineMinutes: number;
  updatedAt: string;
  updatedBy: string;
}

export interface Latest {
  o2Pct: number;
  coPpm: number;
  noxPpm: number;
  so2Ppm: number;
  flueTempC: number;
  efficiencyPct: number;
  ts: string;
}

export interface Boiler {
  id: string;
  code: string;
  name: string;
  location: string;
  fuelType: string;
  capacityLabel: string;
  refO2Pct: number;
  online: boolean;
  firingStatus: FiringStatus;
  burnerLoadPct: number;
  fuelServoPct: number;
  airServoPct: number;
  errorCode: string;
  lockoutStatus: boolean;
  lockoutReason: string;
  dtiConnected: boolean;
  router5gConnected: boolean;
  simMode: SimMode;
  lastUpdatedAt: string;
  openAlertsCount: number;
  latest: Latest;
  thresholds?: Thresholds;
}

export interface OverviewResponse {
  boilers: Boiler[];
  serverTime: string;
}

export interface AuthStatus {
  needsSetup: boolean;
  envOverride: boolean;
  user: UserItem | null;
}

export interface AlertItem {
  id: number;
  boilerId: string;
  boilerCode: string;
  boilerName: string;
  type: string;
  severity: AlertSeverity;
  parameter: string;
  message: string;
  valueText: string;
  status: AlertStatus;
  createdAt: string;
  ackedAt: string | null;
  ackedBy: string | null;
  ackNote: string | null;
  closedAt: string | null;
}

export interface WebhookItem {
  id: string;
  channel: 'EMAIL' | 'TELEGRAM' | 'ZALO_OA';
  name: string;
  enabled: boolean;
  endpointUrl: string;
  recipient: string;
  updatedAt: string;
}

export interface SeriesResponse {
  points: TelemetryPoint[];
  range?: string;
  bucketMinutes: number;
}

export interface HistoryResponse {
  points: TelemetryPoint[];
  refO2Pct: number;
  boilerCode: string;
  bucketMinutes: number;
}

export interface MetricStats {
  avg: number;
  min: number;
  max: number;
  samples?: number;
  exceedCount?: number;
  exceedPct?: number;
  validPct?: number;
  limit?: number;
  unit?: string;
}

export interface ReportRow {
  boilerId: string;
  boilerCode: string;
  boilerName: string;
  refO2Pct: number;
  dataValidityPct: number;
  expectedSamples: number;
  validSamples: number;
  metrics: { o2: MetricStats; co: MetricStats; nox: MetricStats; so2: MetricStats; temp: MetricStats; efficiency: MetricStats };
}

export interface ReportResponse {
  period: 'daily' | 'monthly';
  generatedAt: string;
  rows: ReportRow[];
}

export interface DeviceItem {
  id: string;
  boilerId: string;
  boilerCode: string;
  role: string;
  model: string;
  serialNo: string;
  firmware: string;
  ipVpn: string;
  protocol: string;
  status: string;
  rssiDbm: number | null;
  signalLabel: string;
  lastSeenAt: string;
  notes: string;
}

export interface SensorCell {
  id: string;
  boilerId: string;
  boilerCode: string;
  gasType: string;
  serialNo: string;
  installedAt: string;
  calibratedAt: string;
  nextCalAt: string;
  replaceDueAt: string;
  healthPct: number;
  status: string;
}

export interface MaintenanceLog {
  id: number;
  boilerId: string;
  boilerCode: string;
  deviceId: string;
  actionType: string;
  performedAt: string;
  performedBy: string;
  summary: string;
  certificateNo: string;
  nextDueAt: string | null;
}

export interface DevicesResponse {
  devices: DeviceItem[];
  sensorCells: SensorCell[];
  maintenanceLogs: MaintenanceLog[];
}

export interface AuditLog {
  id: number;
  actorName: string;
  actorRole: string;
  action: string;
  target: string;
  detail: string;
  createdAt: string;
}

export interface AdminOverview {
  users: UserItem[];
  auditLogs: AuditLog[];
  systemInfo: {
    dbMode: 'TURSO_REMOTE' | 'LOCAL_SQLITE';
    dbLabel: string;
    renderReady: boolean;
    ingestKeyConfigured: boolean;
    serverTime: string;
    simulatorRunning: boolean;
  };
}

export type { UserItem, UserRole };
