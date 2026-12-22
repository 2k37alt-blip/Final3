import { useState } from 'react';
import { api, errMsg } from '../lib/api';
import { fmtDateTime } from '../lib/format';
import { useAuth, usePoll } from '../lib/hooks';
import type { AdminOverview } from '../lib/apiTypes';
import type { UserRole } from '../lib/types';
import { Btn, cx, Empty, Field, Input, Loading, Notice, PageHeader, Panel, Pill, Select, Switch, tdCls, thCls, useToast } from '../components/ui';

const ROLE_LABEL: Record<UserRole, string> = { ADMIN: 'Quản trị', OPERATOR: 'Vận hành', VIEWER: 'Chỉ xem' };
const ACTION_LABEL: Record<string, string> = {
  LOGIN: 'Đăng nhập', INIT_ADMIN: 'Thiết lập Admin', CREATE_USER: 'Tạo người dùng', UPDATE_USER: 'Cập nhật người dùng',
  ACK_ALERT: 'Xác nhận cảnh báo', CLOSE_ALERT: 'Đóng cảnh báo', UPDATE_THRESHOLD: 'Sửa ngưỡng', UPDATE_WEBHOOK: 'Sửa webhook',
  TEST_WEBHOOK: 'Gửi thử webhook', ADD_MAINTENANCE: 'Ghi bảo trì', CHANGE_SIM_MODE: 'Đổi chế độ mô phỏng', NOTIFY_FAILED: 'Gửi thông báo lỗi',
};

function NewUserForm({ onCreated }: { onCreated: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ fullName: '', email: '', role: 'OPERATOR' as UserRole, password: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await api('/api/admin/users', { method: 'POST', body: f });
      toast(`Đã tạo tài khoản ${f.email}.`);
      setF({ fullName: '', email: '', role: 'OPERATOR', password: '' });
      onCreated();
    } catch (e2) {
      setErr(errMsg(e2));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="grid gap-3 border-t border-line-2 p-4 sm:grid-cols-2 lg:grid-cols-5">
      <Field label="Họ tên"><Input required minLength={2} maxLength={80} value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} /></Field>
      <Field label="Email"><Input type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} autoComplete="off" /></Field>
      <Field label="Vai trò">
        <Select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as UserRole })}>
          {(Object.keys(ROLE_LABEL) as UserRole[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
        </Select>
      </Field>
      <Field label="Mật khẩu ban đầu" hint="Tối thiểu 6 ký tự."><Input type="password" required minLength={6} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="new-password" /></Field>
      <div className="flex items-start pt-5"><Btn type="submit" variant="primary" disabled={busy}>{busy ? 'Đang tạo…' : 'Thêm người dùng'}</Btn></div>
      {err && <div className="sm:col-span-2 lg:col-span-5"><Notice tone="crit">{err}</Notice></div>}
    </form>
  );
}

export function AdminPage() {
  const { user: me } = useAuth();
  const toast = useToast();
  const poll = usePoll<AdminOverview>((signal) => api('/api/admin/overview', { signal }), 30000);
  const d = poll.data;

  const patch = async (id: string, body: { role?: UserRole; active?: boolean }) => {
    try {
      await api(`/api/admin/users/${id}`, { method: 'PATCH', body });
      toast('Đã cập nhật người dùng.');
      poll.reload();
    } catch (e) {
      toast(errMsg(e), 'crit');
    }
  };

  if (!d) return <><PageHeader title="Quản trị" />{poll.error ? <Notice tone="crit">{poll.error}</Notice> : <Loading />}</>;
  const si = d.systemInfo;

  return (
    <>
      <PageHeader title="Quản trị" description="Người dùng và phân quyền, thông tin kết nối hệ thống và nhật ký thao tác." />
      <div className="space-y-5">
        <Panel title="Người dùng & phân quyền" bodyClassName="p-0">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead><tr><th className={thCls}>Họ tên</th><th className={thCls}>Email</th><th className={thCls}>Vai trò</th><th className={thCls}>Mật khẩu</th><th className={thCls}>Đăng nhập cuối</th><th className={thCls}>Hoạt động</th></tr></thead>
              <tbody>
                {d.users.map((u) => {
                  const self = u.id === me?.id;
                  return (
                    <tr key={u.id}>
                      <td className={cx(tdCls, 'font-medium')}>{u.fullName}{self && <span className="ml-1.5 text-xs font-normal text-ink-3">(bạn)</span>}</td>
                      <td className={cx(tdCls, 'text-ink-2')}>{u.email}</td>
                      <td className={tdCls}>
                        <Select aria-label={`Vai trò của ${u.fullName}`} value={u.role} disabled={self} onChange={(e) => void patch(u.id, { role: e.target.value as UserRole })} className="h-8 w-32">
                          {(Object.keys(ROLE_LABEL) as UserRole[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                        </Select>
                      </td>
                      <td className={tdCls}>{u.hasPassword ? <Pill tone="ok">Đã đặt</Pill> : <Pill tone="warn">Chưa đặt</Pill>}</td>
                      <td className={cx(tdCls, 'text-ink-2')}>{fmtDateTime(u.lastLoginAt)}</td>
                      <td className={tdCls}><Switch checked={u.active} disabled={self} onChange={(v) => void patch(u.id, { active: v })} label={`Kích hoạt ${u.fullName}`} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <NewUserForm onCreated={poll.reload} />
        </Panel>

        <Panel title="Kết nối hệ thống">
          <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
            <div><dt className="text-xs text-ink-3">Cơ sở dữ liệu</dt><dd className="mt-0.5 text-sm">{si.dbLabel}</dd>
              {si.dbMode === 'LOCAL_SQLITE' && <dd className="mt-1"><Pill tone="warn">Dữ liệu mất khi Render khởi động lại</Pill></dd>}</div>
            <div><dt className="text-xs text-ink-3">Khóa INGEST_API_KEY</dt><dd className="mt-1">{si.ingestKeyConfigured ? <Pill tone="ok">Đã cấu hình</Pill> : <Pill tone="crit">Chưa cấu hình: collector không gửi được dữ liệu</Pill>}</dd></div>
            <div><dt className="text-xs text-ink-3">Nguồn dữ liệu</dt><dd className="mt-1">{si.simulatorRunning ? <Pill tone="warn">Đang chạy dữ liệu giả lập</Pill> : <Pill tone="ok">Thiết bị thật qua /api/ingest</Pill>}</dd></div>
            <div><dt className="text-xs text-ink-3">Giờ máy chủ</dt><dd className="num mt-0.5 text-sm">{fmtDateTime(si.serverTime)}</dd></div>
          </dl>
          <p className="mt-4 text-xs text-ink-3">Collector gửi dữ liệu tới <span className="num">POST /api/ingest</span> và trạng thái tới <span className="num">POST /api/heartbeat</span> với header <span className="num">Authorization: Bearer &lt;INGEST_API_KEY&gt;</span>.</p>
        </Panel>

        <Panel title="Nhật ký thao tác" subtitle="100 thao tác gần nhất" bodyClassName="p-0">
          {d.auditLogs.length === 0 ? <Empty title="Chưa có thao tác nào" /> : (
            <div className="max-h-96 overflow-auto">
              <table className="w-full border-collapse">
                <thead className="sticky top-0 bg-panel"><tr><th className={thCls}>Thời gian</th><th className={thCls}>Người thực hiện</th><th className={thCls}>Thao tác</th><th className={thCls}>Đối tượng</th><th className={thCls}>Chi tiết</th></tr></thead>
                <tbody>
                  {d.auditLogs.map((a) => (
                    <tr key={a.id}>
                      <td className={cx(tdCls, 'num whitespace-nowrap text-ink-2')}>{fmtDateTime(a.createdAt)}</td>
                      <td className={tdCls}>{a.actorName}<span className="ml-1.5 text-xs text-ink-3">{ROLE_LABEL[a.actorRole as UserRole] ?? a.actorRole}</span></td>
                      <td className={tdCls}>{ACTION_LABEL[a.action] ?? a.action}</td>
                      <td className={cx(tdCls, 'text-ink-2')}>{a.target}</td>
                      <td className={cx(tdCls, 'text-ink-2')}>{a.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </>
  );
}
