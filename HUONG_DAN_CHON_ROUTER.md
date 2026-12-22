# Thêm chức năng chọn router

Chép `server/gateways.ts` và `src/components/GatewayPanel.tsx` vào dự án, rồi sửa 4 file sau.

## 1. server/db.ts (bắt buộc, đang lỗi cú pháp SQL)

Bảng `gateways` đang bị dán vào giữa bảng `devices`. Thay toàn bộ đoạn từ
`CREATE TABLE IF NOT EXISTS devices (` đến ngay trước `CREATE TABLE IF NOT EXISTS sensor_cells` bằng:

```sql
    CREATE TABLE IF NOT EXISTS devices (
      id TEXT PRIMARY KEY,
      boiler_id TEXT NOT NULL,
      role TEXT NOT NULL,
      model TEXT NOT NULL,
      serial_no TEXT NOT NULL,
      firmware TEXT NOT NULL,
      ip_vpn TEXT NOT NULL,
      protocol TEXT NOT NULL,
      status TEXT NOT NULL,
      rssi_dbm REAL,
      signal_label TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT ''
    );
```

## 2. server.ts

Thêm import:

```ts
import { initGateways, registerGatewayRoutes } from './server/gateways';
```

Thêm ngay **trước** `app.use('/api', apiNotFound);`:

```ts
registerGatewayRoutes(app, requireRole, writeAudit);
```

Trong `startServer()`, ngay sau `await initDatabase();`:

```ts
await initGateways();
```

## 3. server/ingest.ts

Thêm `import { authenticate, allowSource } from './gateways';`, rồi xóa hàm `authorize` và `import crypto`.

Trong **cả hai** handler, thay `if (!authorize(req, res)) return;` bằng:

```ts
const src = await authenticate(req, res);
if (!src) return;
```

Trong `ingestHandler`, ngay sau dòng `const ids = [...]`:

```ts
if (!(await allowSource(src, ids, res))) return;
```

Trong `heartbeatHandler`, ngay sau `const d = parsed.data;`:

```ts
if (!(await allowSource(src, [d.boilerId], res, true))) return;
```

## 4. src/pages/Devices.tsx

```tsx
import { GatewayPanel } from '../components/GatewayPanel';
```

Đặt ngay sau `<div className="space-y-5">` trong `DevicesPage`:

```tsx
<GatewayPanel onChanged={poll.reload} />
```

## Cách chuyển router

1. Đăng nhập Admin, vào **Thiết bị & hiệu chuẩn**.
2. Thêm **cả router đang chạy** và router mới.
3. Đặt khóa của từng router vào `/etc/emissions/config.json`, đúng chỗ đang ghi `INGEST_API_KEY`, rồi chạy `/etc/init.d/emissions restart`.
4. Đợi router hiện **Trực tuyến**, rồi bấm **Chọn**.

Khi chưa chọn router nào, `INGEST_API_KEY` cũ vẫn hoạt động. Sau khi chọn, khóa cũ bị từ chối.

Khi dùng dữ liệu thật, đặt `ENABLE_SIMULATOR=false` trong `render.yaml` (hiện đang là `"true"`).
