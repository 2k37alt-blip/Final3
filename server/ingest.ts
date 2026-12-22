import type { InStatement } from '@libsql/client';
import type { Request, Response } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { getDb } from './db';
import { checkAndRaiseAlerts } from './alertEngine';
import { noteRealIngest } from './simulator';

const MAX_POINTS_PER_REQUEST = 500;
const MAX_FUTURE_SKEW_MS = 10 * 60_000;
const MAX_PAST_MS = 30 * 86_400_000;
/** Mẫu mới hơn mức này mới coi là "đang chạy trực tiếp" (mẫu cũ là dữ liệu đệm gửi bù). */
const FRESH_MS = 120_000;

const timestamp = z.string().refine((s) => Number.isFinite(Date.parse(s)), 'ts phải là thời gian ISO-8601 hợp lệ');

const pointSchema = z.object({
  boilerId: z.string().min(1).max(64),
  ts: timestamp.optional(),
  o2Pct: z.number().min(0).max(21),
  coPpm: z.number().min(0).max(10000),
  noxPpm: z.number().min(0).max(10000),
  so2Ppm: z.number().min(0).max(10000),
  flueTempC: z.number().min(0).max(1000),
  efficiencyPct: z.number().min(0).max(100),
  loadPct: z.number().min(0).max(100),
  fuelServoPct: z.number().min(0).max(100),
  airServoPct: z.number().min(0).max(100),
  errorCode: z.string().max(16).optional(),
  lockout: z.boolean().optional(),
  lockoutReason: z.string().max(120).optional(),
});
type Point = z.infer<typeof pointSchema>;

const heartbeatSchema = z.object({
  boilerId: z.string().min(1).max(64),
  dtiConnected: z.boolean(),
  analyserConnected: z.boolean().optional(),
  rssiDbm: z.number().min(-140).max(0).optional(),
  collectorVersion: z.string().max(40).optional(),
});

function authorize(req: Request, res: Response): boolean {
  const configured = process.env.INGEST_API_KEY?.trim();
  if (!configured) {
    res.status(403).json({ error: 'Chưa cấu hình INGEST_API_KEY trên server.' });
    return false;
  }
  const header = req.headers.authorization || '';
  const presented = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  // So sánh băm để thời gian xử lý không phụ thuộc độ dài khóa
  const a = crypto.createHash('sha256').update(presented).digest();
  const b = crypto.createHash('sha256').update(configured).digest();
  if (!crypto.timingSafeEqual(a, b)) {
    res.status(401).json({ error: 'INGEST_API_KEY không hợp lệ.' });
    return false;
  }
  return true;
}

function signalLabel(rssi: number): string {
  // Ngưỡng tham khảo theo RSRP của 5G/LTE
  if (rssi >= -80) return 'Rất tốt';
  if (rssi >= -90) return 'Tốt';
  if (rssi >= -100) return 'Trung bình';
  return 'Yếu';
}

/**
 * POST /api/ingest
 * Nhận 1 điểm {…}, một mảng […], hoặc {points:[…]} (tối đa 500) — collector gửi bù khi mất 5G.
 * Ghi idempotent: gửi lại cùng (boilerId, ts) không tạo bản ghi trùng.
 */
export async function ingestHandler(req: Request, res: Response): Promise<void> {
  if (!authorize(req, res)) return;

  const body: unknown = req.body;
  const rawPoints: unknown[] = Array.isArray(body)
    ? body
    : body && typeof body === 'object' && Array.isArray((body as { points?: unknown }).points)
      ? (body as { points: unknown[] }).points
      : [body];
  if (rawPoints.length === 0 || rawPoints.length > MAX_POINTS_PER_REQUEST) {
    res.status(400).json({ error: `Mỗi yêu cầu phải có từ 1 đến ${MAX_POINTS_PER_REQUEST} điểm dữ liệu.` });
    return;
  }

  const nowMs = Date.now();
  const valid: Array<{ p: Point; ts: string }> = [];
  let firstError = '';
  for (const raw of rawPoints) {
    const parsed = pointSchema.safeParse(raw);
    if (!parsed.success) {
      firstError ||= `${parsed.error.issues[0]?.path.join('.') || 'payload'}: ${parsed.error.issues[0]?.message ?? 'không hợp lệ'}`;
      continue;
    }
    const t = parsed.data.ts ? Date.parse(parsed.data.ts) : nowMs;
    if (t > nowMs + MAX_FUTURE_SKEW_MS || t < nowMs - MAX_PAST_MS) {
      firstError ||= 'ts nằm ngoài khoảng cho phép (kiểm tra đồng hồ của router)';
      continue;
    }
    valid.push({ p: parsed.data, ts: new Date(t).toISOString() });
  }
  if (valid.length === 0) {
    res.status(400).json({ error: `Payload dữ liệu thiết bị không hợp lệ. ${firstError}`.trim() });
    return;
  }

  const db = getDb();
  const ids = [...new Set(valid.map((v) => v.p.boilerId))];
  const known = await db.execute({
    sql: `SELECT id FROM boilers WHERE id IN (${ids.map(() => '?').join(',')})`,
    args: ids,
  });
  const knownIds = new Set(known.rows.map((r) => String(r.id)));
  const accepted = valid.filter((v) => knownIds.has(v.p.boilerId));
  if (accepted.length === 0) {
    res.status(404).json({ error: `Không tìm thấy lò hơi: ${ids.join(', ')}` });
    return;
  }

  accepted.sort((a, b) => a.ts.localeCompare(b.ts));
  const nowIso = new Date(nowMs).toISOString();
  const stmts: InStatement[] = accepted.map(({ p, ts }) => ({
    sql: `INSERT OR IGNORE INTO telemetry (boiler_id, ts, o2_pct, co_ppm, nox_ppm, so2_ppm, flue_temp_c, efficiency_pct, load_pct, fuel_servo_pct, air_servo_pct)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [p.boilerId, ts, p.o2Pct, p.coPpm, p.noxPpm, p.so2Ppm, p.flueTempC, p.efficiencyPct, p.loadPct, p.fuelServoPct, p.airServoPct],
  }));
  const insertCount = stmts.length;

  const lastTsByBoiler = new Map<string, string>();
  for (const id of knownIds) {
    const mine = accepted.filter((v) => v.p.boilerId === id);
    if (mine.length === 0) continue;
    const { p, ts } = mine[mine.length - 1];
    lastTsByBoiler.set(id, ts);
    const fresh = nowMs - Date.parse(ts) <= FRESH_MS;

    // Có liên lạc từ collector => 5G/router đang sống (kể cả khi chỉ gửi bù dữ liệu cũ)
    stmts.push({ sql: `UPDATE boilers SET router_5g_connected = 1, last_seen_at = ? WHERE id = ?`, args: [nowIso, id] });
    stmts.push({
      sql: `UPDATE devices SET status = 'ONLINE', last_seen_at = ? WHERE boiler_id = ? AND role IN ('ROUTER','COLLECTOR')`,
      args: [nowIso, id],
    });

    if (fresh) {
      const lockout = p.lockout === true;
      const firing = lockout ? 'LOCKOUT' : p.loadPct > 0 ? 'FIRING' : 'STANDBY';
      stmts.push({
        sql: `UPDATE boilers
              SET online = 1, dti_connected = 1, firing_status = ?, burner_load_pct = ?, fuel_servo_pct = ?, air_servo_pct = ?,
                  error_code = COALESCE(?, error_code), lockout_status = ?, lockout_reason = ?, last_updated_at = ?
              WHERE id = ? AND (last_updated_at IS NULL OR last_updated_at <= ?)`,
        args: [
          firing, p.loadPct, p.fuelServoPct, p.airServoPct,
          p.errorCode ?? null, lockout ? 1 : 0, lockout ? p.lockoutReason ?? `Mã lỗi ${p.errorCode ?? '?'}` : '',
          ts, id, ts,
        ],
      });
      stmts.push({
        sql: `UPDATE devices SET status = 'ONLINE', last_seen_at = ? WHERE boiler_id = ? AND role IN ('DTI','ANALYSER','BURNER')`,
        args: [nowIso, id],
      });
    }
  }

  const results = await db.batch(stmts, 'write');
  const inserted = results.slice(0, insertCount).reduce((sum, r) => sum + r.rowsAffected, 0);

  for (const id of lastTsByBoiler.keys()) {
    noteRealIngest(id);
    void checkAndRaiseAlerts(id);
  }

  res.status(202).json({
    ok: true,
    accepted: inserted,
    duplicates: accepted.length - inserted,
    rejected: rawPoints.length - accepted.length,
    ts: [...lastTsByBoiler.values()].sort().pop(),
  });
}

/**
 * POST /api/heartbeat — collector báo "còn sống" mỗi ~60 giây, kể cả khi KHÔNG đọc được DTI.
 * Nhờ đó hệ thống phân biệt "mất 5G/collector" (im lặng hoàn toàn) với "mất DTI" (heartbeat có dtiConnected=false).
 */
export async function heartbeatHandler(req: Request, res: Response): Promise<void> {
  if (!authorize(req, res)) return;
  const parsed = heartbeatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Payload heartbeat không hợp lệ.' });
    return;
  }
  const d = parsed.data;
  const db = getDb();
  const exists = await db.execute({ sql: 'SELECT id FROM boilers WHERE id = ?', args: [d.boilerId] });
  if (exists.rows.length === 0) {
    res.status(404).json({ error: `Không tìm thấy lò hơi: ${d.boilerId}` });
    return;
  }

  const nowIso = new Date().toISOString();
  const analyserOk = d.analyserConnected ?? d.dtiConnected;
  const stmts: InStatement[] = [
    {
      sql: `UPDATE boilers SET router_5g_connected = 1, dti_connected = ?, last_seen_at = ?, online = CASE WHEN ? = 1 THEN online ELSE 0 END WHERE id = ?`,
      args: [d.dtiConnected ? 1 : 0, nowIso, d.dtiConnected ? 1 : 0, d.boilerId],
    },
    {
      sql: `UPDATE devices SET status = 'ONLINE', last_seen_at = ?,
                firmware = CASE WHEN role = 'COLLECTOR' AND ? != '' THEN ? ELSE firmware END
            WHERE boiler_id = ? AND role IN ('ROUTER','COLLECTOR')`,
      args: [nowIso, d.collectorVersion ?? '', d.collectorVersion ?? '', d.boilerId],
    },
    {
      sql: `UPDATE devices SET status = ? WHERE boiler_id = ? AND role IN ('DTI','BURNER')`,
      args: [d.dtiConnected ? 'ONLINE' : 'OFFLINE', d.boilerId],
    },
    { sql: `UPDATE devices SET status = ? WHERE boiler_id = ? AND role = 'ANALYSER'`, args: [analyserOk ? 'ONLINE' : 'OFFLINE', d.boilerId] },
  ];
  if (d.rssiDbm !== undefined) {
    stmts.push({
      sql: `UPDATE devices SET rssi_dbm = ?, signal_label = ? WHERE boiler_id = ? AND role = 'ROUTER'`,
      args: [d.rssiDbm, signalLabel(d.rssiDbm), d.boilerId],
    });
  }
  await db.batch(stmts, 'write');

  noteRealIngest(d.boilerId);
  void checkAndRaiseAlerts(d.boilerId);
  res.json({ ok: true, serverTime: nowIso });
}
