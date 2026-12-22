/**
 * alertEngine.ts
 * Centralized alert detection module for emissions monitoring
 * Shared by both simulator and real device ingest API
 */

import { getDb } from './db';

/**
 * TelemetrySnapshot interface
 * Represents a single telemetry data point from device or simulator
 */
export interface TelemetrySnapshot {
  boilerId: string;
  o2Pct: number;
  coPpm: number;
  noxPpm: number;
  so2Ppm: number;
  flueTempC: number;
  ts: string;  // ISO timestamp
}

/**
 * ThresholdRow interface
 * Represents threshold configuration from database
 * Internal use only - not exported
 */
interface ThresholdRow {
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
}

// ========================================
// Helper Functions
// ========================================

/**
 * Fetches threshold configuration for a given boiler from the database.
 * 
 * This function queries the `thresholds` table to retrieve emission limits
 * and warning/critical thresholds configured for a specific boiler.
 * Used by alert detection logic to determine when to raise alerts.
 * 
 * @param boilerId - The unique identifier of the boiler (e.g., 'b-lh01')
 * @returns ThresholdRow object with all numeric thresholds, or null if boiler not configured
 * 
 * **Validates: Requirements 3.4, 3.5**
 */
async function getThreshold(boilerId: string): Promise<ThresholdRow | null> {
  const db = getDb();
  const res = await db.execute({
    sql: 'SELECT * FROM thresholds WHERE boiler_id = ? LIMIT 1',
    args: [boilerId],
  });
  if (!res.rows[0]) return null;
  const r = res.rows[0];
  return {
    o2Min: Number(r.o2_min),
    o2Max: Number(r.o2_max),
    coWarn: Number(r.co_warn),
    coCrit: Number(r.co_crit),
    noxWarn: Number(r.nox_warn),
    noxCrit: Number(r.nox_crit),
    so2Warn: Number(r.so2_warn),
    so2Crit: Number(r.so2_crit),
    tempWarn: Number(r.temp_warn),
    tempCrit: Number(r.temp_crit),
  };
}

/**
 * Checks if an alert already exists with OPEN or ACKNOWLEDGED status.
 * 
 * This function prevents duplicate alerts from flooding the system by verifying
 * whether an alert for the same boiler, type, and parameter is already active.
 * Only creates new alerts when no existing open/acknowledged alert exists.
 * 
 * @param boilerId - The unique identifier of the boiler (e.g., 'b-lh01')
 * @param type - The alert type ('WARNING' or 'CRITICAL')
 * @param parameter - The parameter that triggered the alert (e.g., 'CO', 'NOx', 'SO2', 'O2', 'TEMP')
 * @returns Promise<boolean> - true if an open or acknowledged alert exists, false otherwise
 * 
 * **Validates: Requirements 1.12, 3.6**
 */
async function hasOpenAlert(
  boilerId: string,
  type: string,
  parameter: string
): Promise<boolean> {
  const db = getDb();
  const res = await db.execute({
    sql: `SELECT id FROM alerts
          WHERE boiler_id = ? AND type = ? AND parameter = ?
            AND status IN ('OPEN','ACKNOWLEDGED')
          LIMIT 1`,
    args: [boilerId, type, parameter],
  });
  return res.rows.length > 0;
}

/**
 * Automatically closes OPEN alerts when parameter values return to normal.
 * 
 * This function updates alerts to CLOSED status when their triggering condition
 * no longer applies (e.g., CO levels drop below threshold). It ONLY closes alerts
 * with status='OPEN'. ACKNOWLEDGED alerts are NOT auto-closed — those require
 * explicit operator action to maintain accountability and manual verification.
 * 
 * The WHERE clause specifically filters for status='OPEN' to prevent overriding
 * operator decisions on acknowledged alerts.
 * 
 * @param boilerId - The unique identifier of the boiler (e.g., 'b-lh01')
 * @param type - The alert type ('WARNING' or 'CRITICAL')
 * @param parameter - The parameter that triggered the alert (e.g., 'CO', 'NOx', 'SO2', 'O2', 'TEMP')
 * @param ts - ISO timestamp when the alert condition was resolved
 * @returns Promise<void>
 * 
 * **Validates: Requirements 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 3.8**
 */
async function autoCloseAlert(
  boilerId: string,
  type: string,
  parameter: string,
  ts: string
): Promise<void> {
  const db = getDb();
  await db.execute({
    sql: `UPDATE alerts
          SET status = 'CLOSED', closed_at = ?
          WHERE boiler_id = ? AND type = ? AND parameter = ? AND status = 'OPEN'`,
    args: [ts, boilerId, type, parameter],
  });
}

/**
 * Creates a new alert in the database with status='OPEN'.
 * 
 * This function is called only after checking that no duplicate alert exists
 * using hasOpenAlert(). It inserts a new alert record with the specified
 * severity (WARNING or CRITICAL), parameter, and descriptive message.
 * 
 * The function first verifies no existing OPEN or ACKNOWLEDGED alert exists
 * to prevent duplicate alerts from flooding the system. If an alert already
 * exists, it returns early without creating a duplicate.
 * 
 * @param boilerId - The unique identifier of the boiler (e.g., 'b-lh01')
 * @param type - The alert category: 'EMISSION' for gas parameters (CO, NOx, SO₂, O₂) or 'TEMPERATURE' for flue temperature
 * @param severity - Alert severity level: 'WARNING' for threshold exceedance or 'CRITICAL' for dangerous conditions
 * @param parameter - The parameter that triggered the alert: 'CO', 'NOx', 'SO2', 'TempKhoi', 'O2_High', or 'O2_Low'
 * @param message - Descriptive message in Vietnamese explaining the alert condition and threshold values
 * @param valueText - String representation of the current parameter value (e.g., '150 ppm' or '4.2%')
 * @param ts - ISO 8601 timestamp string when the alert was triggered
 * @returns Promise<void> - Resolves when alert is created or skipped if duplicate exists
 * 
 * **Validates: Requirements 1.2-1.11, 3.7**
 */
async function raiseAlert(
  boilerId: string,
  type: string,
  severity: 'WARNING' | 'CRITICAL',
  parameter: string,
  message: string,
  valueText: string,
  ts: string
): Promise<void> {
  const already = await hasOpenAlert(boilerId, type, parameter);
  if (already) return;
  const db = getDb();
  await db.execute({
    sql: `INSERT INTO alerts (boiler_id, type, severity, parameter, message, value_text, status, created_at)
          VALUES (?, ?, ?, ?, ?, ?, 'OPEN', ?)`,
    args: [boilerId, type, severity, parameter, message, valueText, ts],
  });
}

// ========================================
// Main Alert Detection Function
// ========================================

/**
 * Main alert detection function - evaluates telemetry snapshot against thresholds
 * and raises or closes alerts accordingly.
 * 
 * This function is the central entry point for alert detection, called by both:
 * - Simulator ticks (server/simulator.ts via Requirement 3.9)
 * - Real device ingest API (POST /api/ingest in server.ts via Requirement 3.10)
 * 
 * **Alert Decision Logic:**
 * For each parameter, the function implements a three-tier decision:
 * 1. CRITICAL violation → Raise CRITICAL alert (if not already open/acknowledged)
 * 2. WARNING violation → Raise WARNING alert (if not already open/acknowledged)
 * 3. Normal value → Auto-close any OPEN alerts (preserves ACKNOWLEDGED alerts)
 * 
 * **Parameters Monitored:**
 * - CO (Carbon Monoxide): WARNING at co_warn, CRITICAL at co_crit
 * - NOx (Nitrogen Oxides): WARNING at nox_warn, CRITICAL at nox_crit
 * - SO₂ (Sulfur Dioxide): WARNING at so2_warn, CRITICAL at so2_crit
 * - Flue Temperature: WARNING at temp_warn, CRITICAL at temp_crit
 * - O₂ High: WARNING when > o2_max (inefficient combustion)
 * - O₂ Low: CRITICAL when < o2_min (dangerous incomplete combustion)
 * 
 * **Auto-close Behavior:**
 * - Only OPEN alerts are auto-closed when values return to normal (Requirement 2.1-2.6)
 * - ACKNOWLEDGED alerts are preserved and require manual operator action (Requirement 2.6)
 * - This maintains accountability and ensures operators verify resolution
 * 
 * **Duplicate Prevention:**
 * Before creating any alert, the function checks if an OPEN or ACKNOWLEDGED
 * alert already exists for the same boiler/type/parameter combination (Requirement 1.12).
 * This prevents alert flooding and ensures one active alert per condition.
 * 
 * **Error Handling:**
 * If no threshold configuration exists for the boiler, the function returns
 * early without raising alerts (Requirement 3.5). This allows boilers to send
 * data before thresholds are configured.
 * 
 * @param snap - Telemetry snapshot containing all measured parameters:
 *               - boilerId: Unique boiler identifier (e.g., 'b-lh01')
 *               - o2Pct: Oxygen percentage (0-100%)
 *               - coPpm: Carbon monoxide in parts per million
 *               - noxPpm: Nitrogen oxides in parts per million
 *               - so2Ppm: Sulfur dioxide in parts per million
 *               - flueTempC: Flue gas temperature in Celsius
 *               - ts: ISO 8601 timestamp string
 * @returns Promise<void> - Resolves when all alert checks are complete
 * 
 * **Validates: Requirements 1.1-1.12, 2.1-2.6, 3.2, 3.5, 8.1-8.3**
 * 
 * @example
 * ```typescript
 * // Example 1: Normal operation - no alerts raised
 * await checkAndRaiseAlerts({
 *   boilerId: 'b-lh01',
 *   o2Pct: 4.2,
 *   coPpm: 45,
 *   noxPpm: 54,
 *   so2Ppm: 20,
 *   flueTempC: 185,
 *   ts: new Date().toISOString()
 * });
 * 
 * // Example 2: CO exceeds warning threshold - WARNING alert created
 * await checkAndRaiseAlerts({
 *   boilerId: 'b-lh01',
 *   o2Pct: 4.2,
 *   coPpm: 150,  // Exceeds co_warn (100 ppm)
 *   noxPpm: 54,
 *   so2Ppm: 20,
 *   flueTempC: 185,
 *   ts: new Date().toISOString()
 * });
 * // → Creates: type='EMISSION', severity='WARNING', parameter='CO'
 * 
 * // Example 3: Multiple violations - multiple alerts
 * await checkAndRaiseAlerts({
 *   boilerId: 'b-lh01',
 *   o2Pct: 1.8,   // Below o2_min (2.0%) - CRITICAL
 *   coPpm: 250,   // Above co_crit (200 ppm) - CRITICAL
 *   noxPpm: 120,  // Above nox_crit (100 ppm) - CRITICAL
 *   so2Ppm: 20,
 *   flueTempC: 185,
 *   ts: new Date().toISOString()
 * });
 * // → Creates 3 CRITICAL alerts: O2_Low, CO, NOx
 * ```
 */
export async function checkAndRaiseAlerts(snap: TelemetrySnapshot): Promise<void> {
  // Fetch threshold configuration for this boiler
  const th = await getThreshold(snap.boilerId);
  
  // Early return if no threshold configured (Requirement 3.5)
  // This allows boilers to send data before thresholds are set up
  if (!th) return;

  const { boilerId, ts } = snap;

  // ========================================
  // CO (Carbon Monoxide) Checks
  // Task 1.7: CO threshold checks
  // 
  // 3-Tier Alert Decision Logic:
  // 1. CRITICAL (coPpm >= coCrit): Dangerous CO levels require immediate action
  //    → Create CRITICAL alert if not already open/acknowledged
  // 2. WARNING (coWarn <= coPpm < coCrit): Elevated CO, needs monitoring
  //    → Create WARNING alert if not already open/acknowledged
  // 3. NORMAL (coPpm < coWarn): CO within safe limits
  //    → Auto-close any OPEN alerts (ACKNOWLEDGED alerts remain for manual closure)
  // ========================================
  
  if (snap.coPpm >= th.coCrit) {
    // CRITICAL violation: CO exceeds critical threshold
    await raiseAlert(
      boilerId,
      'EMISSION',
      'CRITICAL',
      'CO',
      `CO vượt ngưỡng NGUY HIỂM: ${snap.coPpm} ppm (giới hạn ${th.coCrit} ppm)`,
      `${snap.coPpm} ppm`,
      ts
    );
  } else if (snap.coPpm >= th.coWarn) {
    // WARNING violation: CO exceeds warning threshold but below critical
    await raiseAlert(
      boilerId,
      'EMISSION',
      'WARNING',
      'CO',
      `CO vượt ngưỡng cảnh báo: ${snap.coPpm} ppm (giới hạn ${th.coWarn} ppm)`,
      `${snap.coPpm} ppm`,
      ts
    );
  } else {
    // Normal: CO is below warning threshold
    // Auto-close any OPEN alerts (preserves ACKNOWLEDGED alerts)
    await autoCloseAlert(boilerId, 'EMISSION', 'CO', ts);
  }

  // ========================================
  // NOx (Nitrogen Oxides) Checks
  // Task 1.8: NOx threshold checks
  // 
  // 3-Tier Alert Decision Logic:
  // 1. CRITICAL (noxPpm >= noxCrit): NOx at dangerous regulatory violation levels
  //    → Create CRITICAL alert if not already open/acknowledged
  // 2. WARNING (noxWarn <= noxPpm < noxCrit): NOx elevated, approaching limits
  //    → Create WARNING alert if not already open/acknowledged
  // 3. NORMAL (noxPpm < noxWarn): NOx within acceptable regulatory range
  //    → Auto-close any OPEN alerts (ACKNOWLEDGED alerts remain for manual closure)
  // ========================================
  
  if (snap.noxPpm >= th.noxCrit) {
    // CRITICAL violation: NOx exceeds critical threshold
    await raiseAlert(
      boilerId,
      'EMISSION',
      'CRITICAL',
      'NOx',
      `NOx vượt ngưỡng NGUY HIỂM: ${snap.noxPpm} ppm (giới hạn ${th.noxCrit} ppm)`,
      `${snap.noxPpm} ppm`,
      ts
    );
  } else if (snap.noxPpm >= th.noxWarn) {
    // WARNING violation: NOx exceeds warning threshold but below critical
    await raiseAlert(
      boilerId,
      'EMISSION',
      'WARNING',
      'NOx',
      `NOx vượt ngưỡng cảnh báo: ${snap.noxPpm} ppm (giới hạn ${th.noxWarn} ppm)`,
      `${snap.noxPpm} ppm`,
      ts
    );
  } else {
    // Normal: NOx is below warning threshold
    await autoCloseAlert(boilerId, 'EMISSION', 'NOx', ts);
  }

  // ========================================
  // SO₂ (Sulfur Dioxide) Checks
  // Task 1.9: SO₂ threshold checks
  // 
  // 3-Tier Alert Decision Logic:
  // 1. CRITICAL (so2Ppm >= so2Crit): SO₂ at dangerous levels, environmental violation
  //    → Create CRITICAL alert if not already open/acknowledged
  // 2. WARNING (so2Warn <= so2Ppm < so2Crit): SO₂ elevated above normal operating range
  //    → Create WARNING alert if not already open/acknowledged
  // 3. NORMAL (so2Ppm < so2Warn): SO₂ within safe operating limits
  //    → Auto-close any OPEN alerts (ACKNOWLEDGED alerts remain for manual closure)
  // ========================================
  
  if (snap.so2Ppm >= th.so2Crit) {
    // CRITICAL violation: SO₂ exceeds critical threshold
    await raiseAlert(
      boilerId,
      'EMISSION',
      'CRITICAL',
      'SO2',
      `SO₂ vượt ngưỡng NGUY HIỂM: ${snap.so2Ppm} ppm (giới hạn ${th.so2Crit} ppm)`,
      `${snap.so2Ppm} ppm`,
      ts
    );
  } else if (snap.so2Ppm >= th.so2Warn) {
    // WARNING violation: SO₂ exceeds warning threshold but below critical
    await raiseAlert(
      boilerId,
      'EMISSION',
      'WARNING',
      'SO2',
      `SO₂ vượt ngưỡng cảnh báo: ${snap.so2Ppm} ppm (giới hạn ${th.so2Warn} ppm)`,
      `${snap.so2Ppm} ppm`,
      ts
    );
  } else {
    // Normal: SO₂ is below warning threshold
    await autoCloseAlert(boilerId, 'EMISSION', 'SO2', ts);
  }

  // ========================================
  // Flue Temperature Checks
  // Task 1.10: Flue temperature threshold checks
  // 
  // 3-Tier Alert Decision Logic:
  // 1. CRITICAL (flueTempC >= tempCrit): Dangerous overheating, equipment damage risk
  //    → Create CRITICAL alert if not already open/acknowledged
  // 2. WARNING (tempWarn <= flueTempC < tempCrit): Temperature elevated above optimal range
  //    → Create WARNING alert if not already open/acknowledged
  // 3. NORMAL (flueTempC < tempWarn): Temperature within safe operating envelope
  //    → Auto-close any OPEN alerts (ACKNOWLEDGED alerts remain for manual closure)
  // ========================================
  
  if (snap.flueTempC >= th.tempCrit) {
    // CRITICAL violation: Temperature exceeds critical threshold
    await raiseAlert(
      boilerId,
      'TEMPERATURE',
      'CRITICAL',
      'TempKhoi',
      `Nhiệt độ khói vượt ngưỡng NGUY HIỂM: ${snap.flueTempC}°C (giới hạn ${th.tempCrit}°C)`,
      `${snap.flueTempC}°C`,
      ts
    );
  } else if (snap.flueTempC >= th.tempWarn) {
    // WARNING violation: Temperature exceeds warning threshold but below critical
    await raiseAlert(
      boilerId,
      'TEMPERATURE',
      'WARNING',
      'TempKhoi',
      `Nhiệt độ khói vượt ngưỡng cảnh báo: ${snap.flueTempC}°C (giới hạn ${th.tempWarn}°C)`,
      `${snap.flueTempC}°C`,
      ts
    );
  } else {
    // Normal: Temperature is below warning threshold
    await autoCloseAlert(boilerId, 'TEMPERATURE', 'TempKhoi', ts);
  }

  // ========================================
  // O₂ (Oxygen) Range Checks
  // Task 1.11: O₂ range checks (high and low)
  // 
  // O₂ operates on a RANGE-based alert logic (not simple threshold):
  // - Optimal: o2Min <= o2Pct <= o2Max (safe combustion zone)
  // - Too High (o2Pct > o2Max): Excess air reduces thermal efficiency → WARNING
  // - Too Low (o2Pct < o2Min): Incomplete combustion, CO risk → CRITICAL
  // 
  // Note: Unlike other parameters, O₂ has TWO independent alert conditions:
  // - O2_High and O2_Low are separate alerts that can exist simultaneously
  // - Each follows the standard 3-tier logic independently
  // ========================================
  
  // ----------------------------------------
  // O₂ High Check
  // 3-Tier Alert Decision Logic:
  // 1. WARNING (o2Pct > o2Max): Excess oxygen, inefficient combustion
  //    → Create WARNING alert if not already open/acknowledged
  // 2. NORMAL (o2Pct <= o2Max): Oxygen within or below optimal maximum
  //    → Auto-close any OPEN O2_High alerts (ACKNOWLEDGED remain for manual closure)
  // ----------------------------------------
  if (snap.o2Pct > th.o2Max) {
    // WARNING: O₂ too high (inefficient combustion, wasted heat)
    await raiseAlert(
      boilerId,
      'EMISSION',
      'WARNING',
      'O2_High',
      `O₂ cao hơn vùng tối ưu: ${snap.o2Pct}% (giới hạn ${th.o2Max}%). Hiệu suất giảm.`,
      `${snap.o2Pct}%`,
      ts
    );
  } else {
    // Normal: O₂ is within or below maximum threshold
    await autoCloseAlert(boilerId, 'EMISSION', 'O2_High', ts);
  }

  // ----------------------------------------
  // O₂ Low Check
  // 3-Tier Alert Decision Logic:
  // 1. CRITICAL (o2Pct < o2Min): Insufficient oxygen, dangerous incomplete combustion
  //    → Create CRITICAL alert if not already open/acknowledged
  // 2. NORMAL (o2Pct >= o2Min): Oxygen within or above minimum safe threshold
  //    → Auto-close any OPEN O2_Low alerts (ACKNOWLEDGED remain for manual closure)
  // ----------------------------------------
  if (snap.o2Pct < th.o2Min) {
    // CRITICAL: O₂ too low (dangerous incomplete combustion, CO risk)
    await raiseAlert(
      boilerId,
      'EMISSION',
      'CRITICAL',
      'O2_Low',
      `O₂ thấp dưới ngưỡng an toàn: ${snap.o2Pct}% (giới hạn tối thiểu ${th.o2Min}%). Nguy cơ cháy không hoàn toàn.`,
      `${snap.o2Pct}%`,
      ts
    );
  } else {
    // Normal: O₂ is within or above minimum threshold
    await autoCloseAlert(boilerId, 'EMISSION', 'O2_Low', ts);
  }
  
  // Task 1.12: Error handling for missing threshold config
  // Handled by early return at the beginning of this function (line 23-26)
}
