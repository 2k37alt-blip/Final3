import { useState } from 'react';
import { api, errMsg } from '../lib/api';
import { fmtDateTime } from '../lib/format';
import { useAuth, useData, usePoll } from '../lib/hooks';
import { Btn, cx, Empty, Field, Input, Notice, Panel, Pill, tdCls, thCls, useToast } from './ui';

interface Gateway {
  id: string;
  name: string;
  model: string;
  serialNo: string;
  active: boolean;
  lastSeenAt: string | null;
}

export function GatewayPanel({ onChanged }: { onChanged: () => void }) {
  const { isAdmin } = useAuth();
  const { serverNow } = useData();
  const toast = useToast();
  const poll = usePoll<{ gateways: Gateway[] }>((signal) => api('/api/gateways', { signal }), 10000);
  const [form, setForm] = useState({ name: '', model: 'GL.iNet GL-X3000', serialNo: '' });
  const [newKey, setNewKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const list = poll.data?.gateways ?? [];

  // Heartbeat mỗi 60 giây: im lặng quá 150 giây coi như offline
  const isOnline = (g: Gateway) => !!g.lastSeenAt && serverNow - Date.parse(g.lastSeenAt) < 150_000;

  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    try {
      await job();
      poll.reload();
      onChanged();
    } catch (e) {
      toast(errMsg(e), 'crit');
    } finally {
      setBusy(false);
    }
  };

  const activate = (g: Gateway) => {
    const warning = isOnline(g) ? '' : ' Router này đang offline nên lò sẽ mất dữ liệu cho đến khi nó kết nối.';
    if (!window.confirm(`Chuyển sang nhận dữ liệu từ "${g.name}"?${warning}`)) return;
    void run(async () => {
      await api(`/api/gateways/${g.id}/activate`, { method: 'POST' });
      toast(`Đã chọn router ${g.name}.`);
    });
  };

  const remove = (g: Gateway) => {
    if (!window.confirm(`Xóa router "${g.name}"? Khóa API của nó sẽ hết hiệu lực.`)) return;
    void run(async () => {
      await api(`/api/gateways/${g.id}`, { method: 'DELETE' });
    });
  };

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const res = (await api('/api/gateways', { method: 'POST', body: form })) as { apiKey: string };
      setNewKey(res.apiKey);
      setForm((f) => ({ ...f, name: '', serialNo: '' }));
    });
  };

  return (
    <Panel title="Router kết nối" subtitle="Chỉ dữ liệu từ router đang dùng được ghi vào hệ thống" bodyClassName="p-0">
      {poll.error && <div className="p-4"><Notice tone="crit">{poll.error}</Notice></div>}
      {list.length === 0 ? (
        <Empty title="Chưa đăng ký router nào" hint="Hệ thống đang nhận dữ liệu bằng INGEST_API_KEY chung." />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className={thCls}>Tên router</th><th className={thCls}>Model / Số seri</th>
                <th className={thCls}>Trạng thái</th><th className={thCls}>Liên lạc cuối</th><th className={thCls}>Sử dụng</th>
              </tr>
            </thead>
            <tbody>
              {list.map((g) => (
                <tr key={g.id}>
                  <td className={cx(tdCls, 'font-medium')}>{g.name}</td>
                  <td className={tdCls}>{g.model}{g.serialNo && <span className="num block text-xs text-ink-3">{g.serialNo}</span>}</td>
                  <td className={tdCls}><Pill tone={isOnline(g) ? 'ok' : 'mute'} dot>{isOnline(g) ? 'Trực tuyến' : 'Ngoại tuyến'}</Pill></td>
                  <td className={tdCls}>{g.lastSeenAt ? fmtDateTime(g.lastSeenAt) : 'Chưa từng'}</td>
                  <td className={cx(tdCls, 'whitespace-nowrap')}>
                    {g.active ? <Pill tone="ok">Đang dùng</Pill> : isAdmin ? (
                      <span className="flex gap-2">
                        <Btn size="sm" variant="primary" disabled={busy} onClick={() => activate(g)}>Chọn</Btn>
                        <Btn size="sm" variant="ghost" disabled={busy} onClick={() => remove(g)}>Xóa</Btn>
                      </span>
                    ) : 'Dự phòng'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {isAdmin && (
        <form onSubmit={add} className="grid items-end gap-3 border-t border-line-2 p-4 sm:grid-cols-4">
          <Field label="Tên router"><Input required minLength={2} maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Router dự phòng nhà lò" /></Field>
          <Field label="Model"><Input required minLength={2} maxLength={60} value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} /></Field>
          <Field label="Số seri"><Input maxLength={60} value={form.serialNo} onChange={(e) => setForm({ ...form, serialNo: e.target.value })} /></Field>
          <Btn type="submit" variant="primary" disabled={busy}>Thêm router</Btn>
        </form>
      )}

      {newKey && (
        <div className="p-4 pt-0">
          <Notice tone="info">
            Sao chép khóa API này vào cấu hình collector của router. Khóa chỉ hiện một lần:
            <code className="num mt-1 block select-all break-all">{newKey}</code>
            <Btn size="sm" variant="ghost" onClick={() => setNewKey(null)}>Đã lưu khóa</Btn>
          </Notice>
        </div>
      )}
    </Panel>
  );
}
