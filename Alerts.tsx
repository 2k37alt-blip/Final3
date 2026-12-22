import { useEffect, useState } from 'react';
import { api, errMsg } from '../lib/api';
import { fmtDateTime } from '../lib/format';
import { useAuth, useData, usePoll } from '../lib/hooks';
import type { AlertItem, Thresholds, WebhookItem } from '../lib/apiTypes';
import { Btn, cx, Empty, Field, Input, Loading, Notice, PageHeader, Panel, Pill, Segmented, Switch, useToast } from '../components/ui';

const TYPE_LABEL: Record<string, string> = {
  THRESHOLD: 'Vượt ngưỡng',
  LOCKOUT: 'Lockout',
  BURNER_FAULT: 'Lỗi đầu đốt',
  CONNECTION_LOST: 'Mất kết nối',
  FLATLINE: 'Giá trị đứng yên',
  MAINTENANCE: 'Bảo trì',
};
const STATUS_LABEL: Record<string, string> = { OPEN: 'Chưa xác nhận', ACKNOWLEDGED: 'Đã xác nhận', CLOSED: 'Đã đóng' };

type Filter = 'active' | 'closed' | 'all';

function AckForm({ alert, onDone }: { alert: AlertItem; onDone: () => void }) {
  const { user } = useAuth();
  const toast = useToast();
  const [name, setName] = useState(user?.fullName ?? '');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const send = async (close: boolean) => {
    setBusy(true);
    try {
      await api(`/api/alerts/${alert.id}/ack`, { method: 'POST', body: { handlerName: name.trim() || undefined, note: note.trim() || undefined, close } });
      toast(close ? 'Đã đóng cảnh báo.' : 'Đã xác nhận cảnh báo.');
      onDone();
    } catch (e) {
      toast(errMsg(e), 'crit');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-3 grid gap-3 rounded border border-line-2 bg-panel-2 p-3 sm:grid-cols-[200px_1fr]">
      <Field label="Người xử lý"><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></Field>
      <Field label="Ghi chú xử lý"><Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={240} placeholder="Nguyên nhân, biện pháp đã thực hiện…" /></Field>
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        {alert.status === 'OPEN' && <Btn variant="primary" size="sm" disabled={busy || name.trim().length < 2} onClick={() => void send(false)}>Xác nhận</Btn>}
        <Btn variant="subtle" size="sm" disabled={busy || name.trim().length < 2} onClick={() => void send(true)}>{alert.status === 'OPEN' ? 'Xác nhận và đóng' : 'Đóng cảnh báo'}</Btn>
        <Btn variant="ghost" size="sm" onClick={onDone}>Hủy</Btn>
      </div>
    </div>
  );
}

function AlertRow({ a, canOperate, onChanged }: { a: AlertItem; canOperate: boolean; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const bar = a.severity === 'CRITICAL' ? 'bg-crit' : a.severity === 'WARNING' ? 'bg-warn' : 'bg-flame';
  return (
    <li className="relative px-4 py-3 pl-5">
      <span className={cx('absolute inset-y-0 left-0 w-1', a.status === 'CLOSED' ? 'bg-line' : bar)} aria-hidden />
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <div className="min-w-0 flex-1">
          <p className={cx('text-sm', a.status === 'CLOSED' ? 'text-ink-2' : 'font-medium text-ink')}>{a.message}</p>
          <p className="mt-0.5 text-xs text-ink-3">
            {a.boilerCode} · {TYPE_LABEL[a.type] ?? a.type} · {a.parameter}{a.valueText && ` · ${a.valueText}`}
          </p>
          <p className="mt-0.5 text-xs text-ink-3">
            Phát sinh {fmtDateTime(a.createdAt)}
            {a.ackedBy && ` · ${a.ackedBy} xác nhận ${fmtDateTime(a.ackedAt)}`}
            {a.closedAt && ` · đóng ${fmtDateTime(a.closedAt)}`}
          </p>
          {a.ackNote && <p className="mt-1 text-xs text-ink-2">Ghi chú: {a.ackNote}</p>}
        </div>
        <div className="flex items-center gap-2">
          <Pill tone={a.status === 'CLOSED' ? 'mute' : a.severity === 'CRITICAL' ? 'crit' : 'warn'}>{a.status === 'CLOSED' ? 'Đã đóng' : a.severity === 'CRITICAL' ? 'Nghiêm trọng' : 'Cảnh báo'}</Pill>
          <Pill tone={a.status === 'OPEN' ? 'info' : 'mute'}>{STATUS_LABEL[a.status]}</Pill>
          {canOperate && a.status !== 'CLOSED' && !open && <Btn size="sm" variant="subtle" onClick={() => setOpen(true)}>Xử lý</Btn>}
        </div>
      </div>
      {open && <AckForm alert={a} onDone={() => { setOpen(false); onChanged(); }} />}
    </li>
  );
}

// ---------------------------------------------------------------------------
const TH_FIELDS: Array<{ key: keyof Thresholds; label: string; unit: string; min: number; max: number; step?: number }> = [
  { key: 'o2Min', label: 'O₂ tối thiểu', unit: '%', min: 0, max: 15, step: 0.1 },
  { key: 'o2Max', label: 'O₂ tối đa', unit: '%', min: 1, max: 20, step: 0.1 },
  { key: 'coWarn', label: 'CO cảnh báo', unit: 'ppm', min: 1, max: 5000 },
  { key: 'coCrit', label: 'CO nguy hiểm', unit: 'ppm', min: 1, max: 5000 },
  { key: 'noxWarn', label: 'NOx cảnh báo', unit: 'ppm', min: 1, max: 5000 },
  { key: 'noxCrit', label: 'NOx nguy hiểm', unit: 'ppm', min: 1, max: 5000 },
  { key: 'so2Warn', label: 'SO₂ cảnh báo', unit: 'ppm', min: 1, max: 5000 },
  { key: 'so2Crit', label: 'SO₂ nguy hiểm', unit: 'ppm', min: 1, max: 5000 },
  { key: 'tempWarn', label: 'T khói cảnh báo', unit: '°C', min: 50, max: 600 },
  { key: 'tempCrit', label: 'T khói nguy hiểm', unit: '°C', min: 50, max: 700 },
  { key: 'staleTimeoutSec', label: 'Báo mất dữ liệu sau', unit: 'giây', min: 15, max: 600 },
  { key: 'flatlineMinutes', label: 'Báo giá trị đứng yên sau', unit: 'phút', min: 2, max: 120 },
];

function ThresholdEditor() {
  const { selected, reload } = useData();
  const { canOperate } = useAuth();
  const toast = useToast();
  const [form, setForm] = useState<Record<string, number> | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (selected?.thresholds && form === null) {
      setForm(Object.fromEntries(TH_FIELDS.map((f) => [f.key, Number(selected.thresholds![f.key])])));
    }
  }, [selected, form]);

  if (!selected?.thresholds || !form) return null;

  const problems: string[] = [];
  if (form.o2Min >= form.o2Max) problems.push('O₂ tối thiểu phải nhỏ hơn O₂ tối đa.');
  for (const [w, c, n] of [['coWarn', 'coCrit', 'CO'], ['noxWarn', 'noxCrit', 'NOx'], ['so2Warn', 'so2Crit', 'SO₂'], ['tempWarn', 'tempCrit', 'Nhiệt độ khói']] as const) {
    if (form[w] >= form[c]) problems.push(`Ngưỡng cảnh báo ${n} phải thấp hơn ngưỡng nguy hiểm.`);
  }
  for (const f of TH_FIELDS) {
    if (!Number.isFinite(form[f.key]) || form[f.key] < f.min || form[f.key] > f.max) problems.push(`${f.label} phải trong khoảng ${f.min} đến ${f.max}.`);
  }

  const save = async () => {
    setBusy(true);
    try {
      await api(`/api/thresholds/${selected.id}`, { method: 'PUT', body: form });
      toast('Đã lưu ngưỡng cảnh báo.');
      reload();
    } catch (e) {
      toast(errMsg(e), 'crit');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel title="Ngưỡng cảnh báo" subtitle={`${selected.code} · cập nhật ${fmtDateTime(selected.thresholds.updatedAt)} bởi ${selected.thresholds.updatedBy}`}>
      <p className="mb-4 max-w-prose text-sm text-ink-2">Cảnh báo chỉ phát khi giá trị vượt ngưỡng liên tiếp 3 mẫu, và tự đóng khi giảm xuống dưới 95% ngưỡng cảnh báo. Ngưỡng tính theo ppm đo trực tiếp.</p>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {TH_FIELDS.map((f) => (
          <Field key={f.key} label={`${f.label} (${f.unit})`}>
            <Input type="number" min={f.min} max={f.max} step={f.step ?? 1} disabled={!canOperate} value={Number.isFinite(form[f.key]) ? form[f.key] : ''}
              onChange={(e) => setForm({ ...form, [f.key]: e.target.value === '' ? NaN : Number(e.target.value) })} className="num" />
          </Field>
        ))}
      </div>
      {problems.length > 0 && <div className="mt-4"><Notice tone="warn"><ul className="list-disc pl-4">{problems.slice(0, 4).map((p) => <li key={p}>{p}</li>)}</ul></Notice></div>}
      <div className="mt-4 flex items-center gap-3">
        <Btn variant="primary" disabled={!canOperate || busy || problems.length > 0} onClick={() => void save()}>{busy ? 'Đang lưu…' : 'Lưu ngưỡng'}</Btn>
        {!canOperate && <span className="text-xs text-ink-3">Đăng nhập với quyền Vận hành hoặc Quản trị để chỉnh ngưỡng.</span>}
      </div>
    </Panel>
  );
}

// ---------------------------------------------------------------------------
const CHANNEL_HELP: Record<string, { url: string; recipient: string }> = {
  TELEGRAM: { url: 'https://api.telegram.org/bot<TOKEN>/sendMessage', recipient: 'chat_id của nhóm hoặc người nhận' },
  ZALO_OA: { url: 'https://openapi.zalo.me/v3.0/oa/message/cs?access_token=<TOKEN>', recipient: 'user_id Zalo của người nhận' },
  EMAIL: { url: 'URL webhook nhận JSON {to, subject, text} (Make, n8n, Apps Script…)', recipient: 'Địa chỉ email người nhận' },
};

function WebhookCard({ hook, onSaved }: { hook: WebhookItem; onSaved: () => void }) {
  const { isAdmin, canOperate } = useAuth();
  const toast = useToast();
  const masked = hook.endpointUrl.startsWith('•') || hook.recipient.startsWith('•');
  const [enabled, setEnabled] = useState(hook.enabled);
  const [url, setUrl] = useState(masked ? '' : hook.endpointUrl);
  const [recipient, setRecipient] = useState(masked ? '' : hook.recipient);
  const [busy, setBusy] = useState<'save' | 'test' | null>(null);
  const help = CHANNEL_HELP[hook.channel];

  const save = async () => {
    setBusy('save');
    try {
      await api(`/api/webhooks/${hook.id}`, { method: 'PUT', body: { enabled, endpointUrl: url, recipient } });
      toast(`Đã lưu kênh ${hook.name}.`);
      onSaved();
    } catch (e) {
      toast(errMsg(e), 'crit');
    } finally {
      setBusy(null);
    }
  };
  const test = async () => {
    setBusy('test');
    try {
      await api(`/api/webhooks/${hook.id}/test`, { method: 'POST' });
      toast(`Đã gửi tin thử qua ${hook.name}.`);
    } catch (e) {
      toast(errMsg(e), 'crit');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="rounded border border-line-2 p-3">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-medium">{hook.name}</h3>
        <Switch checked={enabled} onChange={setEnabled} disabled={!isAdmin} label={`Bật kênh ${hook.name}`} />
      </div>
      {isAdmin ? (
        <div className="space-y-3">
          <Field label="URL webhook" hint={help.url}><Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" autoComplete="off" /></Field>
          <Field label="Người nhận" hint={help.recipient}><Input value={recipient} onChange={(e) => setRecipient(e.target.value)} autoComplete="off" /></Field>
          <div className="flex gap-2">
            <Btn size="sm" variant="primary" disabled={busy !== null} onClick={() => void save()}>{busy === 'save' ? 'Đang lưu…' : 'Lưu'}</Btn>
            <Btn size="sm" disabled={busy !== null || !hook.endpointUrl} onClick={() => void test()}>{busy === 'test' ? 'Đang gửi…' : 'Gửi thử'}</Btn>
          </div>
        </div>
      ) : (
        <div className="space-y-2 text-sm">
          <p className="text-ink-2">{hook.enabled ? 'Đang bật' : 'Đang tắt'} · {hook.endpointUrl ? 'đã cấu hình' : 'chưa cấu hình'}</p>
          {canOperate && hook.endpointUrl && <Btn size="sm" disabled={busy !== null} onClick={() => void test()}>{busy === 'test' ? 'Đang gửi…' : 'Gửi thử'}</Btn>}
        </div>
      )}
    </div>
  );
}

function Webhooks() {
  const { user } = useAuth();
  const hooks = usePoll<{ webhooks: WebhookItem[] }>((signal) => api('/api/webhooks', { signal }), 60000, [user?.id]);
  return (
    <Panel title="Gửi thông báo cảnh báo" subtitle="Cảnh báo mới hoặc được nâng mức sẽ gửi tới các kênh đang bật">
      {hooks.loading && !hooks.data ? <Loading /> : hooks.error ? <Notice tone="crit">{hooks.error}</Notice> : (
        <div className="grid gap-4 lg:grid-cols-3">
          {(hooks.data?.webhooks ?? []).map((h) => <WebhookCard key={`${h.id}-${h.updatedAt}-${user?.id}`} hook={h} onSaved={hooks.reload} />)}
        </div>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------------------
export function AlertsPage() {
  const { canOperate } = useAuth();
  const { reload: reloadOverview } = useData();
  const [filter, setFilter] = useState<Filter>('active');
  const list = usePoll<{ alerts: AlertItem[] }>((signal) => api('/api/alerts', { signal }), 10000);

  const all = list.data?.alerts ?? [];
  const shown = all.filter((a) => (filter === 'active' ? a.status !== 'CLOSED' : filter === 'closed' ? a.status === 'CLOSED' : true));
  const activeCount = all.filter((a) => a.status !== 'CLOSED').length;

  return (
    <>
      <PageHeader title="Cảnh báo" description="Cảnh báo vượt ngưỡng, lockout, mất kết nối và hiệu chuẩn. Người vận hành xác nhận và ghi lại cách xử lý." />
      <Panel
        title="Danh sách cảnh báo"
        actions={
          <Segmented label="Lọc cảnh báo" value={filter} onChange={setFilter} options={[
            { value: 'active', label: `Đang mở (${activeCount})` },
            { value: 'closed', label: 'Đã đóng' },
            { value: 'all', label: 'Tất cả' },
          ]} />
        }
        bodyClassName="p-0"
      >
        {list.loading && !list.data ? <Loading /> : list.error && !list.data ? <div className="p-4"><Notice tone="crit">{list.error}</Notice></div> : shown.length === 0 ? (
          <Empty title={filter === 'active' ? 'Không có cảnh báo đang mở' : 'Không có cảnh báo'} hint={filter === 'active' ? 'Mọi chỉ số đang trong giới hạn và thiết bị kết nối bình thường.' : undefined} />
        ) : (
          <ul className="divide-y divide-line-2">
            {shown.map((a) => <AlertRow key={a.id} a={a} canOperate={canOperate} onChanged={() => { list.reload(); reloadOverview(); }} />)}
          </ul>
        )}
      </Panel>
      {!canOperate && <p className="mt-2 text-xs text-ink-3">Đăng nhập với quyền Vận hành hoặc Quản trị để xác nhận cảnh báo.</p>}

      <div className="mt-5 space-y-5">
        <ThresholdEditor />
        <Webhooks />
      </div>
    </>
  );
}
