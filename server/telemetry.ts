import type { Row } from '@libsql/client';
import { getDb } from './db';
import type { TelemetryPoint } from '../src/lib/types';

export type Bucket = 1 | 15 | 60;

/** Số điểm tối đa trả về cho một biểu đồ/bảng lịch sử. */
const MAX_POINTS = 5000;

function rowToPoint(r: Row, ts: string): TelemetryPoint {
  return {
    ts,
    o2Pct: Number(r.o2_pct),
    coPpm: Number(r.co_ppm),
    noxPpm: Number(r.nox_ppm),
    so2Ppm: Number(r.so2_ppm),
    flueTempC: Number(r.flue_temp_c),
    efficiencyPct: Number(r.efficiency_pct),
    loadPct: Number(r.load_pct),
    fuelServoPct: Number(r.fuel_servo_pct),
    airServoPct: Number(r.air_servo_pct),
  };
}

/** N mẫu thô mới nhất kể từ sinceIso (trả về theo thứ tự thời gian tăng dần). */
export async function queryRecentRaw(boilerId: string, sinceIso: string, limit: number): Promise<TelemetryPoint[]> {
  const res = await getDb().execute({
    sql: `SELECT ts, o2_pct, co_ppm, nox_ppm, so2_ppm, flue_temp_c, efficiency_pct, load_pct, fuel_servo_pct, air_servo_pct
          FROM telemetry
          WHERE boiler_id = ? AND ts >= ?
          ORDER BY ts DESC
          LIMIT ?`,
    args: [boilerId, sinceIso, limit],
  });
  return res.rows.map((r) => rowToPoint(r, String(r.ts))).reverse();
}

/**
 * Trung bình theo nhóm bucketMinutes ngay trong SQL. Nếu khoảng thời gian cần quá nhiều điểm,
 * tự nới bucket (1 → 15 → 60 phút) và trả về bucket thực tế đã dùng.
 */
export async function queryAggregated(
  boilerId: string,
  fromIso: string,
  toIso: string,
  bucketMinutes: Bucket
): Promise<{ points: TelemetryPoint[]; bucketMinutes: Bucket }> {
  const fromMs = Date.parse(fromIso);
  const toMs = Date.parse(toIso);
  const from = new Date(Number.isFinite(fromMs) ? fromMs : Date.now() - 86_400_000).toISOString();
  const to = new Date(Number.isFinite(toMs) ? toMs : Date.now()).toISOString();

  const spanMinutes = Math.max(1, (Date.parse(to) - Date.parse(from)) / 60_000);
  let bucket: Bucket = bucketMinutes;
  const ladder: Bucket[] = [1, 15, 60];
  for (const candidate of ladder) {
    if (candidate < bucket) continue;
    bucket = candidate;
    if (spanMinutes / candidate <= MAX_POINTS) break;
  }

  const bucketSec = bucket * 60;
  const res = await getDb().execute({
    // CAST(? AS INTEGER): tham số JS có thể được bind dạng REAL, khi đó phép chia sẽ không còn là chia nguyên
    sql: `SELECT (CAST(strftime('%s', ts) AS INTEGER) / CAST(? AS INTEGER)) * CAST(? AS INTEGER) AS bucket_epoch,
                 AVG(o2_pct) AS o2_pct, AVG(co_ppm) AS co_ppm, AVG(nox_ppm) AS nox_ppm, AVG(so2_ppm) AS so2_ppm,
                 AVG(flue_temp_c) AS flue_temp_c, AVG(efficiency_pct) AS efficiency_pct, AVG(load_pct) AS load_pct,
                 AVG(fuel_servo_pct) AS fuel_servo_pct, AVG(air_servo_pct) AS air_servo_pct
          FROM telemetry
          WHERE boiler_id = ? AND ts >= ? AND ts <= ?
          GROUP BY bucket_epoch
          ORDER BY bucket_epoch ASC`,
    args: [bucketSec, bucketSec, boilerId, from, to],
  });

  return {
    points: res.rows.map((r) => rowToPoint(r, new Date(Number(r.bucket_epoch) * 1000).toISOString())),
    bucketMinutes: bucket,
  };
}
