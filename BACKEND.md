# Backend & Database: Giám sát khí thải Autoflame

## 1. Kiến trúc

```
Autoflame Mk8 ─┐
               ├─(DTI, Modbus TCP)─► GL-X3000 (collector.py) ──5G / HTTPS──► Render (Express) ──► Turso (libSQL)
EGA EVO ───────┘                         │ đệm file khi mất mạng                  │
                                         │ POST /api/ingest   (mỗi 20 s)          ├─ alertEngine (ngưỡng, lockout, flatline)
                                         └ POST /api/heartbeat (mỗi 60 s)         ├─ watchdog (mất 5G / mất dữ liệu, mỗi 15 s)
                                                                                  └─ webhook (Telegram / Zalo OA / Email)
```

Điểm thiết kế chính:

- **Phân biệt "mất 5G" và "mất DTI"**: collector gửi heartbeat kể cả khi không đọc được DTI. Server im lặng hoàn toàn thì là mất 5G/collector; heartbeat còn nhưng `dtiConnected=false` thì là mất DTI.
- **Store-and-forward + idempotent**: collector đệm vào file khi mất mạng rồi gửi bù theo lô (tối đa 500 điểm/yêu cầu). Khóa chính `(boiler_id, ts)` nên gửi lại không bị trùng.
- **Gộp dữ liệu trong SQL**: biểu đồ/lịch sử dùng `AVG ... GROUP BY` ngay trong DB, không kéo hàng chục nghìn dòng về Node (tiết kiệm RAM của gói free và số dòng đọc của Turso).

## 2. Cấu trúc file

| File | Vai trò |
|---|---|
| `server.ts` | Các route REST (đã vá, xem mục 7) |
| `server/db.ts` | Kết nối Turso/SQLite, migration có version, dữ liệu khởi tạo, dọn dữ liệu cũ |
| `server/auth.ts` | Băm mật khẩu scrypt, token phiên, giới hạn đăng nhập sai |
| `server/ingest.ts` | `POST /api/ingest`, `POST /api/heartbeat` |
| `server/alertEngine.ts` | Phát/nâng mức/tự đóng cảnh báo, watchdog, trạng thái cell cảm biến |
| `server/webhook.ts` | Gửi Telegram / Zalo OA / Email, chống SSRF |
| `server/telemetry.ts` | Truy vấn chuỗi thời gian (gộp trong SQL) |
| `server/simulator.ts` | Dữ liệu giả lập để demo |
| `server/http.ts` | Bắt lỗi async của Express 4, 404 cho `/api`, error handler |
| `src/lib/emissionsMath.ts` | ppm ↔ mg/Nm³, quy đổi O₂ chuẩn, thống kê tuân thủ |
| `src/lib/types.ts` | Kiểu dữ liệu dùng chung |
| `collector/collector.py` | Chạy trên GL-X3000 |

## 3. Database (11 bảng + `schema_migrations`)

| Bảng | Ghi chú |
|---|---|
| `users`, `sessions` | Mật khẩu scrypt; token phiên chỉ lưu bản băm SHA-256, hết hạn 24 h |
| `audit_logs` | Nhật ký thao tác |
| `boilers` | Trạng thái hiện tại của lò, đầu đốt, `dti_connected`, `router_5g_connected`, `last_updated_at` (có số liệu), `last_seen_at` (có liên lạc) |
| `thresholds` | Ngưỡng cảnh báo/nguy hiểm từng chỉ tiêu, `stale_timeout_sec`, `flatline_minutes` |
| `telemetry` | PK `(boiler_id, ts)` `WITHOUT ROWID`; nồng độ khí lưu **ppm**, quy đổi khi hiển thị |
| `alerts` | Chỉ mục duy nhất từng phần: tối đa **một** cảnh báo đang mở cho mỗi `(lò, type, parameter)` |
| `webhook_configs` | 3 kênh: EMAIL, TELEGRAM, ZALO_OA |
| `devices`, `sensor_cells`, `maintenance_logs` | Thiết bị, cell EGA, lịch sử hiệu chuẩn/bảo trì |

Thời gian luôn lưu ISO-8601 UTC dạng chuỗi (`2026-12-21T07:11:49.239Z`). Muốn đổi schema, **thêm migration mới vào cuối mảng `MIGRATIONS`** trong `db.ts`, không sửa migration cũ.

**Ước tính dung lượng**: 1 mẫu/20 s ≈ 4 320 dòng/ngày ≈ 130 000 dòng/tháng cho mỗi lò. Mặc định giữ 90 ngày (`TELEMETRY_RETENTION_DAYS`).

## 4. Các loại cảnh báo

| `type` | `parameter` | Điều kiện | Mức |
|---|---|---|---|
| `THRESHOLD` | O2, CO, NOx, SO2, Nhiệt độ khói | Vượt ngưỡng **3 mẫu liên tiếp**; tự đóng khi < 95% ngưỡng cảnh báo | WARNING / CRITICAL (leo thang tại chỗ, mở lại để xác nhận lại) |
| `LOCKOUT` | Autoflame Mk8 | `lockout=true` | CRITICAL |
| `BURNER_FAULT` | Autoflame Mk8 | `errorCode` khác `00` | WARNING |
| `CONNECTION_LOST` | 5G / Collector | Im lặng quá `stale_timeout_sec` | CRITICAL |
| `CONNECTION_LOST` | DTI | Heartbeat `dtiConnected=false` | CRITICAL |
| `FLATLINE` | O2/CO/NOx/SO2 | Không đổi trong `flatline_minutes` khi đầu đốt đang chạy (CO/NOx/SO2 bằng 0 không tính) | WARNING |
| `MAINTENANCE` | Cell O2/CO/NOx/SO2 | Quá hạn hiệu chuẩn hoặc đến hạn thay (kiểm tra mỗi giờ) | WARNING |

## 5. API dành cho collector

Header: `Authorization: Bearer <INGEST_API_KEY>`

```http
POST /api/ingest
{ "points": [ { "boilerId": "b-lh01", "ts": "2026-12-21T07:00:00.000Z",
                "o2Pct": 3.4, "coPpm": 28.5, "noxPpm": 54, "so2Ppm": 4.2,
                "flueTempC": 162.5, "efficiencyPct": 92.4,
                "loadPct": 74, "fuelServoPct": 68.2, "airServoPct": 71.4,
                "errorCode": "00", "lockout": false } ] }
→ 202 { "ok": true, "accepted": 1, "duplicates": 0, "rejected": 0, "ts": "..." }

POST /api/heartbeat
{ "boilerId": "b-lh01", "dtiConnected": true, "rssiDbm": -87, "collectorVersion": "1.0.0" }
```

Chấp nhận 1 điểm, một mảng, hoặc `{points:[…]}` (tối đa 500). `ts` bị từ chối nếu ở tương lai > 10 phút hoặc cũ hơn 30 ngày (thường do đồng hồ router chưa đồng bộ NTP).

## 6. Triển khai

### Turso
```bash
turso db create autoflame-emissions
turso db show autoflame-emissions --url         # → TURSO_DATABASE_URL
turso db tokens create autoflame-emissions      # → TURSO_AUTH_TOKEN
openssl rand -hex 32                            # → INGEST_API_KEY
```
Bảng được tạo tự động ở lần khởi động đầu tiên.

### Render
Dùng `render.yaml` (Blueprint), điền 4 biến `sync: false`: `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `INGEST_API_KEY`, `ADMIN_PASSCODE` (tuỳ chọn). Giữ `ENABLE_SIMULATOR=false`.

Lưu ý gói free: dịch vụ ngủ sau ~15 phút không có request. Collector gửi mỗi 20 s nên sẽ giữ dịch vụ thức; nếu collector mất mạng lâu, dịch vụ ngủ và watchdog tạm dừng, nhưng khi thức dậy sẽ phát hiện ngay mất dữ liệu.

### GL-X3000
```bash
opkg update && opkg install python3
mkdir -p /etc/emissions && cp config.example.json /etc/emissions/config.json   # rồi sửa
python3 collector.py --config /etc/emissions/config.json --once                 # thử 1 vòng
```
Chạy nền lúc khởi động bằng `/etc/rc.local` hoặc một dịch vụ `procd`:
```bash
cat > /etc/init.d/emissions <<'EOF'
#!/bin/sh /etc/rc.common
START=95
USE_PROCD=1
start_service() {
  procd_open_instance
  procd_set_param command python3 /root/collector.py --config /etc/emissions/config.json
  procd_set_param respawn
  procd_set_param stdout 1
  procd_set_param stderr 1
  procd_close_instance
}
EOF
chmod +x /etc/init.d/emissions && /etc/init.d/emissions enable && /etc/init.d/emissions start
```

**Bản đồ thanh ghi Modbus**: `config.example.json` chỉ là ví dụ. Địa chỉ, kiểu dữ liệu và hệ số thật phải lấy từ tài liệu Modbus của Autoflame cho đúng model DTI/Mk8/EGA EVO của bạn. Collector hỗ trợ `u16`, `s16`, `u32`, `s32`, `f32`, `scale`, `offset`, `word_order`.

### Webhook
- **Telegram**: URL `https://api.telegram.org/bot<TOKEN>/sendMessage`, người nhận = `chat_id`.
- **Zalo OA**: URL `https://openapi.zalo.me/v3.0/oa/message/cs?access_token=<TOKEN>`, người nhận = `user_id` (server chuyển token vào header `access_token`).
- **Email**: URL của webhook nhận JSON `{to, subject, text}` (Make, n8n, Apps Script…).

Chỉ chấp nhận HTTPS tới địa chỉ công cộng (chống SSRF).

## 7. Những thay đổi so với `server.ts` ban đầu

| Vấn đề | Cách xử lý |
|---|---|
| `esbuild ^0.25` xung đột peer-dependency với `vite@8`, làm **`npm install` trên Render thất bại** | `package.json`: `esbuild ^0.28.0` |
| Express 4 không bắt lỗi handler async: một lần DB lỗi làm request treo hoặc sập tiến trình | `server/http.ts` + error handler |
| `/api/admin/overview` (danh sách người dùng + audit log) **không cần đăng nhập** | Chỉ `ADMIN` |
| `/api/webhooks` trả URL chứa **token bot** cho bất kỳ ai | Che URL/người nhận với người không phải Admin |
| Đăng nhập không giới hạn số lần thử | 5 lần sai / 15 phút / (IP + email) |
| `/api/ingest` không kiểm tra lò tồn tại, không gọi bộ máy cảnh báo, không nhận lô, không xử lý trùng | `server/ingest.ts` |
| `history` có `LIMIT 5000` lấy **bản ghi cũ nhất**: khoảng > ~28 giờ mất dữ liệu mới nhất | Gộp trong SQL, tự nới bucket |
| `sim-mode` có thể đánh dấu lò thật là OFFLINE | Chỉ khi simulator đang chạy |
| Simulator chạy mặc định ở production | Production phải đặt `ENABLE_SIMULATOR=true` mới chạy |
| Ghi hiệu chuẩn không cập nhật cell cảm biến | `calibrated_at`/`next_cal_at` được cập nhật |
| Health check phụ thuộc DB | `/api/health` nhẹ |

## 8. Cần biết

- **Giá trị mặc định mẫu**: ngưỡng (CO 80/150, NOx 100/150, SO₂ 60/100 ppm, T khói 205/240 °C, O₂ 2–6%), O₂ chuẩn 3%, thời hạn cell. Hãy chỉnh theo giấy phép môi trường/QCVN áp dụng cho lò của bạn.
- **Flatline**: cảm biến SO₂ độ phân giải 1 ppm đứng ở một giá trị khác 0 suốt `flatline_minutes` vẫn bị báo. Nếu sai báo nhiều, tăng `flatline_minutes`.
- **`/api/reports`**: `dataValidityPct` = số mẫu thu được / số mẫu kỳ vọng (kỳ đã có dữ liệu ÷ chu kỳ gửi, mặc định 20 s; đổi bằng `EXPECTED_SAMPLE_INTERVAL_SEC` nếu collector gửi chu kỳ khác). Hệ thống mới lắp chỉ tính từ mẫu đầu tiên.
- **Báo cáo tháng** đọc ~130 000 dòng mỗi lần gọi; nên tính trước theo ngày nếu có nhiều người dùng.
- **Frontend** nằm ở `src/` (xem mục 9). Nếu bạn đổi tên các giá trị enum ở backend (vai trò thiết bị, `type` cảnh báo, trạng thái cell), cập nhật các bảng nhãn trong `src/pages/Alerts.tsx` và `src/pages/Devices.tsx`.

## 9. Frontend

React 19 + Vite + Tailwind v4 + Recharts, giao diện tiếng Việt, sáng/tối. Chạy cùng server Express (`npm run dev`) hoặc build tĩnh (`npm run build`, Express phục vụ thư mục `dist/`).

| File | Vai trò |
|---|---|
| `src/App.tsx` | Khung ứng dụng, điều hướng theo hash (`#live`, `#alerts`…), tải trang theo nhu cầu |
| `src/pages/Overview.tsx` | Thẻ trạng thái lò; làm mờ và gắn "Mất dữ liệu" khi quá `staleTimeoutSec` |
| `src/pages/Live.tsx` | 6 đồng hồ, đầu đốt Mk8, biểu đồ 1h/8h/24h/7d kèm đường ngưỡng |
| `src/pages/History.tsx` | Nhiều chỉ tiêu, ppm ↔ mg/Nm³, quy đổi O₂ chuẩn, xuất CSV/Excel |
| `src/pages/Alerts.tsx` | Xác nhận/đóng cảnh báo, sửa ngưỡng, cấu hình webhook |
| `src/pages/Reports.tsx` | Báo cáo ngày/tháng; **Xuất PDF** dùng hộp thoại in của trình duyệt (chọn "Lưu dưới dạng PDF") |
| `src/pages/Devices.tsx` | Thiết bị, cell cảm biến, nhật ký bảo trì |
| `src/pages/Admin.tsx` | Người dùng, kết nối hệ thống, nhật ký thao tác (chỉ Admin) |
| `src/lib/*` | Client API, hook (polling, đăng nhập, dữ liệu dùng chung), định nghĩa chỉ tiêu và ngưỡng |

Phân quyền trên giao diện chỉ để ẩn/hiện nút cho gọn; **quyền thật được kiểm tra ở backend** cho mọi thao tác ghi.
