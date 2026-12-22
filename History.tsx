import { useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { api, errMsg } from '../lib/api';
import { fmtDateTime, fmtNum, toLocalInput } from '../lib/format';
import { useData } from '../lib/hooks';
import { PARAMS, type ParamKey } from '../lib/params';
import { formatGasValue } from '../lib/emissionsMath';
import type { HistoryResponse } from '../lib/apiTypes';
import type { ConcentrationUnit } from '../lib/types';
import { TrendChart, type ChartPoint } from '../components/TrendChart';
import { Btn, cx, Empty, Field, Input, Loading, Notice, PageHeader, Panel, Segmented, Select, tdCls, thCls } from '../components/ui';

const PRESETS = [
  { value: '24h', label: '24 giờ', ms: 24 * 3600_000 },
  { value: '3d', label: '3 ngày', ms: 3 * 24 * 3600_000 },
  { value: '7d', label: '7 ngày', ms: 7 * 24 * 3600_000 },
  { value: '30d', label: '30 ngày', ms: 30 * 24 * 3600_000 },
  { value: 'custom', label: 'Tùy chọn', ms: 0 },
] as const;
type Preset = (typeof PRESETS)[number]['value'];

const ALL_KEYS: ParamKey[] = ['o2', 'co', 'nox', 'so2', 'temp', 'eff', 'load'];
const TABLE_ROWS = 200;

interface Applied {
  boilerId: string;
  fromIso: string;
  toIso: string;
  bucket: 1 | 15 | 60;
}

export function HistoryPage() {
  const { selected, boilers, select } = useData();
  const [preset, setPreset] = useState<Preset>('24h');
  const [from, setFrom] = useState(() => toLocalInput(new Date(Date.now() - 24 * 3600_000)));
  const [to, setTo] = useState(() => toLocalInput(new Date()));
  const [bucket, setBucket] = useState<1 | 15 | 60>(15);
  const [keys, setKeys] = useState<ParamKey[]>(['co', 'nox']);
  const [unit, setUnit] = useState<ConcentrationUnit>('ppm');
  const [normalizeO2, setNormalizeO2] = useState(false);
  const [refO2, setRefO2] = useState<number | null>(null);

  const [applied, setApplied] = useState<Applied | null>(null);
  const [result, setResult] = useState<HistoryResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // O₂ chuẩn mặc định lấy từ cấu hình lò
  useEffect(() => {
    if (selected && refO2 === null) setRefO2(selected.refO2Pct);
  }, [selected, refO2]);

  const query = (a: Applied) =>
    `boilerId=${encodeURIComponent(a.boilerId)}&from=${encodeURIComponent(a.fromIso)}&to=${encodeURIComponent(a.toIso)}&bucket=${a.bucket}`;

  const run = async (a: Applied) => {
    setLoading(true);
    setError(null);
    try {
      setResult(await api<HistoryResponse>(`/api/history?${query(a)}`));
      setApplied(a);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setLoading(false);
    }
  };

  const apply = () => {
    if (!selected) return;
    const p = PRESETS.find((x) => x.value === preset)!;
    const toDate = preset === 'custom' ? new Date(to) : new Date();
    const fromDate = preset === 'custom' ? new Date(from) : new Date(toDate.getTime() - p.ms);
    if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime()) || fromDate >= toDate) {
      setError('Khoảng thời gian không hợp lệ: thời điểm bắt đầu phải trước thời điểm kết thúc.');
      return;
    }
    void run({ boilerId: selected.id, fromIso: fromDate.toISOString(), toIso: toDate.toISOString(), bucket });
  };

  // Tải lần đầu khi đã có lò
  useEffect(() => {
    if (selected && !applied && !loading) apply();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id]);

  const ref = refO2 ?? selected?.refO2Pct ?? 3;
  const unitLabel = unit === 'mg_nm3' ? 'mg/Nm³' : 'ppm';
  const gasSuffix = normalizeO2 ? ` @O₂ ${ref}%` : '';

  /** Giá trị của một chỉ tiêu tại một điểm, sau khi quy đổi đơn vị/O₂ chuẩn (khí) */
  const valueOf = useMemo(() => {
    return (k: ParamKey, p: HistoryResponse['points'][number]): number | null => {
      const def = PARAMS[k];
      const raw = Number(p[def.field]);
      return def.gas ? formatGasValue(raw, def.gas, p.o2Pct, { unit, normalizeO2, refO2Pct: ref }) : raw;
    };
  }, [unit, normalizeO2, ref]);

  const unitOf = (k: ParamKey) => (PARAMS[k].gas ? unitLabel : PARAMS[k].unit);

  const series = useMemo(() => {
    const pts = result?.points ?? [];
    return keys.map((k) => {
      const data: ChartPoint[] = pts.map((p) => ({ t: Date.parse(p.ts), v: valueOf(k, p) }));
      const vals = data.map((d) => d.v).filter((v): v is number => v !== null);
      return {
        k,
        data,
        stats: vals.length ? { avg: vals.reduce((s, v) => s + v, 0) / vals.length, min: Math.min(...vals), max: Math.max(...vals) } : null,
      };
    });
  }, [result, keys, valueOf]);

  const toggleKey = (k: ParamKey) => setKeys((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]));

  const exportQs = applied
    ? `${query(applied)}&unit=${unit}&normalizeO2=${normalizeO2}&refO2=${ref}`
    : '';

  const rows = result ? [...result.points].reverse().slice(0, TABLE_ROWS) : [];

  return (
    <>
      <PageHeader
        title="Lịch sử & phân tích"
        description="Chọn khoảng thời gian, chỉ tiêu và đơn vị. Biểu đồ và bảng dùng cùng một cách quy đổi."
        actions={
          <>
            <a href={applied ? `/api/history/export.csv?${exportQs}` : undefined} aria-disabled={!applied}
              className={cx('inline-flex h-9 items-center gap-1.5 rounded border border-line bg-panel px-3.5 text-sm font-medium text-ink hover:bg-panel-2', !applied && 'pointer-events-none opacity-50')}>
              <Download className="size-4" aria-hidden /> CSV
            </a>
            <a href={applied ? `/api/history/export.xlsx?${exportQs}` : undefined} aria-disabled={!applied}
              className={cx('inline-flex h-9 items-center gap-1.5 rounded border border-line bg-panel px-3.5 text-sm font-medium text-ink hover:bg-panel-2', !applied && 'pointer-events-none opacity-50')}>
              <Download className="size-4" aria-hidden /> Excel
            </a>
          </>
        }
      />

      <Panel className="mb-5">
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {boilers.length > 1 && (
            <Field label="Lò hơi">
              <Select value={selected?.id ?? ''} onChange={(e) => { select(e.target.value); setApplied(null); }}>
                {boilers.map((b) => <option key={b.id} value={b.id}>{b.code} · {b.name}</option>)}
              </Select>
            </Field>
          )}
          <div className="md:col-span-2">
            <p className="mb-1 text-xs font-medium text-ink-2">Khoảng thời gian</p>
            <Segmented label="Khoảng thời gian" value={preset} onChange={setPreset} options={PRESETS.map((p) => ({ value: p.value, label: p.label }))} />
            {preset === 'custom' && (
              <div className="mt-2 grid grid-cols-2 gap-2">
                <Field label="Từ"><Input type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
                <Field label="Đến"><Input type="datetime-local" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
              </div>
            )}
          </div>
          <Field label="Độ gộp dữ liệu" hint="Khoảng dài sẽ tự được nới độ gộp.">
            <Select value={bucket} onChange={(e) => setBucket(Number(e.target.value) as 1 | 15 | 60)}>
              <option value={1}>1 phút</option>
              <option value={15}>15 phút</option>
              <option value={60}>1 giờ</option>
            </Select>
          </Field>
        </div>

        <div className="mt-4 grid gap-4 border-t border-line-2 pt-4 md:grid-cols-2 xl:grid-cols-4">
          <div className="md:col-span-2">
            <p className="mb-1.5 text-xs font-medium text-ink-2">Chỉ tiêu</p>
            <div className="flex flex-wrap gap-1.5">
              {ALL_KEYS.map((k) => (
                <button key={k} type="button" aria-pressed={keys.includes(k)} onClick={() => toggleKey(k)}
                  className={cx('rounded border px-2.5 py-1 text-xs font-medium transition-colors', keys.includes(k) ? 'border-flame bg-flame-soft text-flame' : 'border-line text-ink-2 hover:text-ink')}>
                  {PARAMS[k].label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-1 text-xs font-medium text-ink-2">Đơn vị nồng độ khí</p>
            <Segmented label="Đơn vị" value={unit} onChange={setUnit} options={[{ value: 'ppm', label: 'ppm' }, { value: 'mg_nm3', label: 'mg/Nm³' }]} />
          </div>
          <div>
            <label className="mb-1 flex items-center gap-2 text-xs font-medium text-ink-2">
              <input type="checkbox" checked={normalizeO2} onChange={(e) => setNormalizeO2(e.target.checked)} className="size-3.5 accent-[var(--flame)]" />
              Quy đổi về O₂ chuẩn
            </label>
            <div className="flex items-center gap-2">
              <Input type="number" min={0} max={19.9} step={0.1} disabled={!normalizeO2} value={ref} onChange={(e) => setRefO2(Number(e.target.value))} className="w-24" aria-label="O₂ chuẩn (%)" />
              <span className="text-sm text-ink-3">%</span>
            </div>
          </div>
        </div>

        <div className="mt-4 flex items-center gap-3">
          <Btn variant="primary" onClick={apply} disabled={loading || !selected || keys.length === 0}>{loading ? 'Đang tải…' : 'Xem dữ liệu'}</Btn>
          {keys.length === 0 && <span className="text-xs text-ink-3">Chọn ít nhất một chỉ tiêu.</span>}
        </div>
      </Panel>

      {error && <div className="mb-5"><Notice tone="crit">{error}</Notice></div>}
      {normalizeO2 && <div className="mb-5"><Notice tone="info">Điểm có O₂ đo được ≥ 20,5% (đầu đốt dừng, khí loãng) không quy đổi được nên bị bỏ trống.</Notice></div>}

      {loading && !result ? <Loading /> : result && (
        <>
          {result.bucketMinutes !== applied?.bucket && (
            <div className="mb-5"><Notice tone="info">Khoảng thời gian dài nên độ gộp được nới lên {result.bucketMinutes === 60 ? '1 giờ' : `${result.bucketMinutes} phút`}.</Notice></div>
          )}
          <div className="space-y-5">
            {series.map(({ k, data, stats }) => {
              const def = PARAMS[k];
              const u = unitOf(k);
              return (
                <Panel key={k} title={`${def.label} (${u}${def.gas ? gasSuffix : ''})`}
                  subtitle={stats ? undefined : 'Không có giá trị hợp lệ trong khoảng này'}
                  actions={stats && (
                    <dl className="num flex gap-4 text-xs text-ink-2">
                      <div><dt className="inline text-ink-3 font-sans">TB </dt><dd className="inline">{fmtNum(stats.avg, def.digits)}</dd></div>
                      <div><dt className="inline text-ink-3 font-sans">Min </dt><dd className="inline">{fmtNum(stats.min, def.digits)}</dd></div>
                      <div><dt className="inline text-ink-3 font-sans">Max </dt><dd className="inline">{fmtNum(stats.max, def.digits)}</dd></div>
                    </dl>
                  )}>
                  <TrendChart data={data} color={def.color} unit={u} name={def.label} digits={def.digits} height={200} />
                </Panel>
              );
            })}
          </div>

          <Panel className="mt-5" title="Bảng số liệu" subtitle={`${result.points.length.toLocaleString('vi-VN')} điểm · hiển thị ${rows.length} điểm mới nhất. Tải CSV/Excel để lấy đầy đủ.`} bodyClassName="p-0">
            {rows.length === 0 ? <Empty title="Không có dữ liệu trong khoảng đã chọn" hint="Thử mở rộng khoảng thời gian." /> : (
              <div className="max-h-[28rem] overflow-auto">
                <table className="w-full border-collapse">
                  <thead className="sticky top-0 bg-panel">
                    <tr>
                      <th className={thCls}>Thời gian</th>
                      {ALL_KEYS.map((k) => <th key={k} className={cx(thCls, 'text-right')}>{PARAMS[k].label} ({unitOf(k)})</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((p) => (
                      <tr key={p.ts} className="hover:bg-panel-2">
                        <td className={cx(tdCls, 'num whitespace-nowrap')}>{fmtDateTime(p.ts)}</td>
                        {ALL_KEYS.map((k) => <td key={k} className={cx(tdCls, 'num text-right')}>{fmtNum(valueOf(k, p), PARAMS[k].digits)}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </>
      )}
    </>
  );
}
