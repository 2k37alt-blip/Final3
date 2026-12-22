import { useState } from 'react';
import { api, errMsg } from '../lib/api';
import { fmtAgo, fmtDate, fmtDateTime, fmtNum, toDateInput } from '../lib/format';
import { useAuth, useData, usePoll } from '../lib/hooks';
import type { DevicesResponse, SensorCell } from '../lib/apiTypes';
import { Btn, cx, Empty, Field, Input, Loading, Notice, PageHeader, Panel, Pill, Select, tdCls, thCls, useToast, type Tone } from '../components/ui';

const ROLE: Record<string, string> = {
  ROUTER: 'Router 5G', COLLECTOR: 'Collector', DTI: 'DTI', ANALYSER: 'Bộ phân tích khí', BURNER: 'Bộ điều khiển đầu đốt',
};
const STATUS: Record<string, { label: string; tone: Tone }> = {
  ONLINE: { label: 'Trực tuyến', tone: 'ok' },
  OFFLINE: { label: 'Mất kết nối', tone: 'crit' },
  UNKNOWN: { label: 'Chưa có dữ liệu', tone: 'mute' },
};
const CELL_STATUS: Record<string, { label: string; tone: Tone }> = {
  OK: { label: 'Tốt', tone: 'ok' },
  CAL_DUE_SOON: { label: 'Sắp đến hạn hiệu chuẩn', tone: 'warn' },
  CAL_OVERDUE: { label: 'Quá hạn hiệu chuẩn', tone: 'crit' },
  REPLACE_SOON: { label: 'Sắp đến hạn thay', tone: 'warn' },
  REPLACE_DUE: { label: 'Cần thay cell', tone: 'crit' },
};
const ACTION: Record<string, string> = { CALIBRATION: 'Hiệu chuẩn', CELL_REPLACE: 'Thay cell', PREVENTIVE: 'Bảo dưỡng định kỳ', REPAIR: 'Sửa chữa' };

function SignalBars({ rssi }: { rssi: number | null }) {
  if (rssi === null) return <span className="text-ink-3">-</span>;
  const level = rssi >= -80 ? 4 : rssi >= -90 ? 3 : rssi >= -100 ? 2 : 1;
  return (
    <span className="inline-flex items-end gap-0.5" role="img" aria-label={`Tín hiệu ${rssi} dBm`}>
      {[1, 2, 3, 4].map((i) => <span key={i} className={cx('w-1 rounded-sm', i <= level ? 'bg-ink' : 'bg-line')} style={{ height: 4 + i * 3 }} />)}
    </span>
  );
}

function CellRow({ c }: { c: SensorCell }) {
  const st = CELL_STATUS[c.status] ?? { label: c.status, tone: 'mute' as Tone };
  return (
    <tr>
      <td className={cx(tdCls, 'font-medium')}>{c.gasType.replace('2', '₂')}</td>
      <td className={cx(tdCls, 'num text-ink-2')}>{c.serialNo}</td>
      <td className={tdCls}>{fmtDate(c.calibratedAt)}</td>
      <td className={tdCls}>{fmtDate(c.nextCalAt)}</td>
      <td className={tdCls}>{fmtDate(c.replaceDueAt)}</td>
      <td className={tdCls}>
        <div className="flex items-center gap-2">
          <div className="h-1.5 w-20 overflow-hidden rounded-full bg-line-2" role="meter" aria-valuenow={c.healthPct} aria-valuemin={0} aria-valuemax={100} aria-label={`Tuổi thọ còn lại ${c.healthPct}%`}>
            <div className={cx('h-full rounded-full', c.healthPct < 20 ? 'bg-crit' : c.healthPct < 40 ? 'bg-warn' : 'bg-ok')} style={{ width: `${c.healthPct}%` }} />
          </div>
          <span className="num text-xs text-ink-2">{fmtNum(c.healthPct, 0)}%</span>
        </div>
      </td>
      <td className={tdCls}><Pill tone={st.tone}>{st.label}</Pill></td>
    </tr>
  );
}

function MaintenanceForm({ data, onSaved }: { data: DevicesResponse; onSaved: () => void }) {
  const { boilers } = useData();
  const { user } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [f, setF] = useState({
    deviceId: '', actionType: 'CALIBRATION', performedAt: toDateInput(new Date()), performedBy: user?.fullName ?? '', summary: '', certificateNo: '', nextDueAt: '',
  });
  const set = (k: keyof typeof f, v: string) => setF((s) => ({ ...s, [k]: v }));
  const device = data.devices.find((d) => d.id === (f.deviceId || data.devices[0]?.id));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!device) return;
    setBusy(true);
    setErr(null);
    try {
      await api('/api/maintenance', {
        method: 'POST',
        body: {
          boilerId: device.boilerId || boilers[0]?.id,
          deviceId: device.id,
          actionType: f.actionType,
          performedAt: f.performedAt,
          performedBy: f.performedBy,
          summary: f.summary,
          certificateNo: f.certificateNo || undefined,
          nextDueAt: f.nextDueAt || undefined,
        },
      });
      toast('Đã ghi nhật ký bảo trì.');
      setF((s) => ({ ...s, summary: '', certificateNo: '', nextDueAt: '' }));
      onSaved();
    } catch (e2) {
      setErr(errMsg(e2));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="grid gap-3 border-t border-line-2 p-4 sm:grid-cols-2 lg:grid-cols-4">
      <Field label="Thiết bị">
        <Select value={device?.id ?? ''} onChange={(e) => set('deviceId', e.target.value)}>
          {data.devices.map((d) => <option key={d.id} value={d.id}>{ROLE[d.role] ?? d.role} · {d.model}</option>)}
        </Select>
      </Field>
      <Field label="Loại công việc">
        <Select value={f.actionType} onChange={(e) => set('actionType', e.target.value)}>
          {Object.entries(ACTION).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
      </Field>
      <Field label="Ngày thực hiện"><Input type="date" required value={f.performedAt} onChange={(e) => set('performedAt', e.target.value)} /></Field>
      <Field label="Người thực hiện"><Input required minLength={2} maxLength={80} value={f.performedBy} onChange={(e) => set('performedBy', e.target.value)} /></Field>
      <Field label="Nội dung" className="sm:col-span-2"><Input required minLength={5} maxLength={400} value={f.summary} onChange={(e) => set('summary', e.target.value)} placeholder="Ví dụ: Hiệu chuẩn 4 cell bằng khí chuẩn" /></Field>
      <Field label="Số chứng chỉ"><Input maxLength={60} value={f.certificateNo} onChange={(e) => set('certificateNo', e.target.value)} /></Field>
      <Field label="Hạn lần tiếp theo" hint={f.actionType === 'CALIBRATION' ? 'Cập nhật hạn hiệu chuẩn các cell.' : undefined}><Input type="date" value={f.nextDueAt} onChange={(e) => set('nextDueAt', e.target.value)} /></Field>
      {err && <div className="sm:col-span-2 lg:col-span-4"><Notice tone="crit">{err}</Notice></div>}
      <div className="sm:col-span-2 lg:col-span-4"><Btn type="submit" variant="primary" disabled={busy || !device}>{busy ? 'Đang ghi…' : 'Ghi nhật ký'}</Btn></div>
    </form>
  );
}

export function DevicesPage() {
  const { canOperate } = useAuth();
  const { serverNow } = useData();
  const poll = usePoll<DevicesResponse>((signal) => api('/api/devices', { signal }), 30000);
  const d = poll.data;

  if (!d) return <><PageHeader title="Thiết bị & hiệu chuẩn" />{poll.error ? <Notice tone="crit">{poll.error}</Notice> : <Loading />}</>;

  return (
    <>
      <PageHeader title="Thiết bị & hiệu chuẩn" description="Chuỗi thiết bị hiện trường, tuổi thọ cell cảm biến của EGA EVO và nhật ký bảo trì." />
      <div className="space-y-5">
        <Panel title="Thiết bị hiện trường" bodyClassName="p-0">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead><tr>
                <th className={thCls}>Thiết bị</th><th className={thCls}>Model</th><th className={thCls}>Số seri</th><th className={thCls}>Giao thức</th>
                <th className={thCls}>Trạng thái</th><th className={thCls}>Tín hiệu</th><th className={thCls}>Liên lạc cuối</th>
              </tr></thead>
              <tbody>
                {d.devices.map((x) => {
                  const st = STATUS[x.status] ?? STATUS.UNKNOWN;
                  return (
                    <tr key={x.id}>
                      <td className={cx(tdCls, 'font-medium')}>{ROLE[x.role] ?? x.role}{x.boilerCode && <span className="num ml-1.5 text-xs font-normal text-ink-3">{x.boilerCode}</span>}</td>
                      <td className={tdCls}>{x.model}{x.firmware && <span className="block text-xs text-ink-3">v{x.firmware}</span>}</td>
                      <td className={cx(tdCls, 'num text-ink-2')}>{x.serialNo}</td>
                      <td className={cx(tdCls, 'text-ink-2')}>{x.protocol || '-'}{x.ipVpn && <span className="num block text-xs text-ink-3">{x.ipVpn}</span>}</td>
                      <td className={tdCls}><Pill tone={st.tone} dot>{st.label}</Pill></td>
                      <td className={tdCls}>
                        <span className="flex items-center gap-2"><SignalBars rssi={x.rssiDbm} />{x.rssiDbm !== null && <span className="num text-xs text-ink-2">{x.rssiDbm} dBm · {x.signalLabel}</span>}</span>
                      </td>
                      <td className={cx(tdCls, 'text-ink-2')} title={fmtDateTime(x.lastSeenAt)}>{fmtAgo((serverNow - Date.parse(x.lastSeenAt)) / 1000)} trước</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel title="Cell cảm biến EGA EVO" subtitle="Tuổi thọ còn lại tính từ ngày lắp đến hạn thay" bodyClassName="p-0">
          {d.sensorCells.length === 0 ? <Empty title="Chưa có cell cảm biến nào" /> : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse">
                <thead><tr>
                  <th className={thCls}>Khí</th><th className={thCls}>Số seri</th><th className={thCls}>Hiệu chuẩn gần nhất</th><th className={thCls}>Hạn hiệu chuẩn</th>
                  <th className={thCls}>Hạn thay</th><th className={thCls}>Tuổi thọ còn lại</th><th className={thCls}>Trạng thái</th>
                </tr></thead>
                <tbody>{d.sensorCells.map((c) => <CellRow key={c.id} c={c} />)}</tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel title="Nhật ký bảo trì & hiệu chuẩn" bodyClassName="p-0">
          {d.maintenanceLogs.length === 0 ? <Empty title="Chưa có bản ghi bảo trì" hint="Ghi lại mỗi lần hiệu chuẩn, thay cell hoặc sửa chữa để có hồ sơ khi cơ quan quản lý kiểm tra." /> : (
            <div className="max-h-96 overflow-auto">
              <table className="w-full border-collapse">
                <thead className="sticky top-0 bg-panel"><tr>
                  <th className={thCls}>Ngày</th><th className={thCls}>Công việc</th><th className={thCls}>Nội dung</th><th className={thCls}>Người thực hiện</th><th className={thCls}>Chứng chỉ</th><th className={thCls}>Hạn tiếp theo</th>
                </tr></thead>
                <tbody>
                  {d.maintenanceLogs.map((m) => (
                    <tr key={m.id}>
                      <td className={cx(tdCls, 'whitespace-nowrap')}>{fmtDate(m.performedAt)}</td>
                      <td className={tdCls}><Pill tone="info">{ACTION[m.actionType] ?? m.actionType}</Pill></td>
                      <td className={tdCls}>{m.summary}</td>
                      <td className={tdCls}>{m.performedBy}</td>
                      <td className={cx(tdCls, 'num text-ink-2')}>{m.certificateNo || '-'}</td>
                      <td className={cx(tdCls, 'whitespace-nowrap')}>{m.nextDueAt ? fmtDate(m.nextDueAt) : '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {canOperate ? <MaintenanceForm data={d} onSaved={poll.reload} /> : <p className="border-t border-line-2 px-4 py-3 text-xs text-ink-3">Đăng nhập với quyền Vận hành hoặc Quản trị để ghi nhật ký bảo trì.</p>}
        </Panel>
      </div>
    </>
  );
}
