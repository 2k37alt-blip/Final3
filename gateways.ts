import type { Express, Request, RequestHandler, Response } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { getDb } from './db';
import type { UserRole } from '../src/lib/types';

const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

export interface Source {
  legacy: boolean;
  boilerId: string;
  active: boolean;
}

/** Tạo/bổ sung cấu trúc bảng. Gọi sau initDatabase(). */
export async function initGateways(): Promise<void> {
  const db = getDb();
  await db.execute(`CREATE TABLE IF NOT EXISTS gateways (
    id TEXT PRIMARY KEY, boiler_id TEXT NOT NULL, name TEXT NOT NULL, model TEXT NOT NULL,
    serial_no TEXT NOT NULL DEFAULT '', api_key_hash TEXT, is_active INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'OFFLINE', last_seen_at TEXT,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`);

  const addColumn = async (table: string, column: string, type: string) => {
    const info = await db.execute(`PRAGMA table_info(${table})`);
    if (!info.rows.some((r) => String(r.name) === column)) {
      await db.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
    }
  };
  await addColumn('gateways', 'is_active', 'INTEGER NOT NULL DEFAULT 0');
  await addColumn('boilers', 'last_seen_at', 'TEXT'); // ingest.ts cần cột này

  try {
    await db.execute('CREATE UNIQUE INDEX IF NOT EXISTS uq_telemetry_boiler_ts ON telemetry(boiler_id, ts)');
  } catch (e) {
    console.warn('[gateways] Không tạo được chỉ mục chống trùng telemetry:', e);
  }
}

/** Xác thực Bearer key: khóa riêng của từng router, hoặc INGEST_API_KEY cũ. */
export async function authenticate(req: Request, res: Response): Promise<Source | null> {
  const header = req.headers.authorization || '';
  const key = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (key) {
    const db = getDb();
    const r = await db.execute({ sql: 'SELECT id, boiler_id, is_active FROM gateways WHERE api_key_hash = ?', args: [sha(key)] });
    const g = r.rows[0];
    if (g) {
      // Router dự phòng vẫn được ghi nhận "đang online" để người dùng biết trước khi chuyển
      await db.execute({
        sql: `UPDATE gateways SET status = 'ONLINE', last_seen_at = ? WHERE id = ?`,
        args: [new Date().toISOString(), String(g.id)],
      });
      return { legacy: false, boilerId: String(g.boiler_id), active: Number(g.is_active) === 1 };
    }
    const old = process.env.INGEST_API_KEY?.trim();
    if (old && crypto.timingSafeEqual(Buffer.from(sha(key)), Buffer.from(sha(old)))) {
      return { legacy: true, boilerId: '', active: true };
    }
  }
  res.status(401).json({ error: 'Khóa API không hợp lệ.' });
  return null;
}

/** Chỉ router đang được chọn mới được ghi dữ liệu. Trả false nếu đã tự phản hồi. */
export async function allowSource(src: Source, boilerIds: string[], res: Response, heartbeat = false): Promise<boolean> {
  if (!src.legacy) {
    if (boilerIds.some((id) => id !== src.boilerId)) {
      res.status(403).json({ error: 'Router này không được gán cho lò hơi đã gửi.' });
      return false;
    }
    if (src.active) return true;
  } else {
    // Khóa cũ chỉ còn hiệu lực khi lò chưa chọn router nào
    const r = await getDb().execute({
      sql: `SELECT COUNT(*) AS n FROM gateways WHERE is_active = 1 AND boiler_id IN (${boilerIds.map(() => '?').join(',')})`,
      args: boilerIds,
    });
    if (Number(r.rows[0]?.n ?? 0) === 0) return true;
  }
  if (heartbeat) res.json({ ok: true, active: false, serverTime: new Date().toISOString() });
  else res.status(409).json({ error: 'Router này không phải router đang được chọn.' });
  return false;
}

type Audit = (name: string, role: string, action: string, target: string, detail: string) => Promise<void>;
const actor = (req: Request) => (req as Request & { user: { fullName: string; role: string } }).user;

export function registerGatewayRoutes(app: Express, requireRole: (r: UserRole[]) => RequestHandler, audit: Audit): void {
  app.get('/api/gateways', async (_req, res) => {
    const r = await getDb().execute('SELECT * FROM gateways ORDER BY created_at');
    res.json({
      gateways: r.rows.map((g) => ({
        id: String(g.id), name: String(g.name), model: String(g.model), serialNo: String(g.serial_no),
        active: Number(g.is_active) === 1, lastSeenAt: g.last_seen_at ? String(g.last_seen_at) : null,
      })),
    });
  });

  app.post('/api/gateways', requireRole(['ADMIN']), async (req, res) => {
    const p = z.object({
      name: z.string().trim().min(2).max(60),
      model: z.string().trim().min(2).max(60),
      serialNo: z.string().trim().max(60).default(''),
      boilerId: z.string().min(1).default('b-lh01'),
    }).safeParse(req.body);
    if (!p.success) {
      res.status(400).json({ error: 'Vui lòng nhập tên và model router (ít nhất 2 ký tự).' });
      return;
    }
    const id = `gw-${crypto.randomUUID().slice(0, 8)}`;
    const apiKey = crypto.randomBytes(32).toString('hex');
    const now = new Date().toISOString();
    const d = p.data;
    await getDb().execute({
      sql: `INSERT INTO gateways (id, boiler_id, name, model, serial_no, api_key_hash, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [id, d.boilerId, d.name, d.model, d.serialNo, sha(apiKey), now, now],
    });
    await audit(actor(req).fullName, actor(req).role, 'CREATE_GATEWAY', id, `Thêm router ${d.name}`);
    res.status(201).json({ id, apiKey }); // khóa chỉ trả về đúng một lần
  });

  app.post('/api/gateways/:id/activate', requireRole(['ADMIN']), async (req, res) => {
    const db = getDb();
    const r = await db.execute({ sql: 'SELECT * FROM gateways WHERE id = ?', args: [req.params.id] });
    const g = r.rows[0];
    if (!g) {
      res.status(404).json({ error: 'Không tìm thấy router.' });
      return;
    }
    const boilerId = String(g.boiler_id);
    await db.batch([
      { sql: 'UPDATE gateways SET is_active = 0 WHERE boiler_id = ?', args: [boilerId] },
      { sql: 'UPDATE gateways SET is_active = 1, updated_at = ? WHERE id = ?', args: [new Date().toISOString(), req.params.id] },
      {
        sql: `UPDATE devices SET model = ?, serial_no = ?, status = 'UNKNOWN', rssi_dbm = NULL, signal_label = '-'
              WHERE boiler_id = ? AND role = 'ROUTER'`,
        args: [String(g.model), String(g.serial_no), boilerId],
      },
    ], 'write');
    await audit(actor(req).fullName, actor(req).role, 'ACTIVATE_GATEWAY', req.params.id, `Chọn router ${String(g.name)}`);
    res.json({ ok: true });
  });

  app.delete('/api/gateways/:id', requireRole(['ADMIN']), async (req, res) => {
    const r = await getDb().execute({ sql: 'DELETE FROM gateways WHERE id = ? AND is_active = 0', args: [req.params.id] });
    if (r.rowsAffected === 0) {
      res.status(409).json({ error: 'Không thể xóa router đang được chọn hoặc không tồn tại.' });
      return;
    }
    await audit(actor(req).fullName, actor(req).role, 'DELETE_GATEWAY', req.params.id, 'Xóa router');
    res.json({ ok: true });
  });
}
