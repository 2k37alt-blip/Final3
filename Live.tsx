import { useMemo, useState } from 'react';
import { api, errMsg } from '../lib/api';
import { fmtAgo, fmtDateTime } from '../lib/format';
import { useAuth, useData, useFreshness, usePoll } from '../lib/hooks';
import { GAUGE_KEYS, levelOf, PARAMS, scaleFor, type ParamKey } from '../lib/params';
import type { AdminOverview, Boiler, SeriesResponse } from '../lib/apiTypes';
import type { SimMode } from '../lib/types';
import { Gauge } from '../components/Gauge';
import { TrendChart, type ChartPoint } from '../components/TrendChart';
import { cx, Empty, Loading, Meter, Notice, PageHeader, Panel, Pill, Segmented, Select, Field, useToast } from '../components/ui';

const RANGES = [
  { value: '1h', label: '1 giờ' },
  { value: '8h', label: '8 giờ' },
  { value: '24h', label: '24 giờ' },
  { value: '7d', label: '7 ngày' },
] as const;
type Range = (typeof RANGES)[number]['value'];

const TREND_KEYS: ParamKey[] = ['o2', 'co', 'nox', 'so2', 'temp', 'eff'];

function value(b: Boiler, k: ParamKey): number {
  return Number(b.latest[PARAMS[k].field as keyof Boiler['latest']] ?? 0);
}

function BurnerPanel({ b }: { b: Boiler }) {
  const hasError = b.errorCode !== '' && b.errorCode !== '00' && b.errorCode !== '0';
  return (
    <Panel title="Đầu đốt Autoflame Mk8" subtitle="Dữ liệu đọc qua DTI">
      <div className="space-y-4">
        <Meter label="Tải đầu đốt" value={b.burnerLoadPct} />
        <Meter label="Servo nhiên liệu" value={b.fuelServoPct} />
        <Meter label="Servo gió" value={b.airServoPct} />
        <dl className="grid grid-cols-2 gap-3 border-t border-line-2 pt-3 text-sm">
          <div>
            <dt className="text-ink-3">Mã lỗi</dt>
            <dd className={cx('num mt-0.5 text-lg', hasError && 'text-warn')}>{b.errorCode || '00'}</dd>
          </div>
          <div>
            <dt className="text-ink-3">Lockout</dt>
            <dd className="mt-1">{b.lockoutStatus ? <Pill tone="crit" dot>Đang lockout</Pill> : <Pill tone="ok">Bình thường</Pill>}</dd>
          </div>
        </dl>
        {b.lockoutStatus && b.lockoutReason && <Notice tone="crit">{b.lockoutReason}</Notice>}
      </div>
    </Panel>
  );
}

function SimControl({ b }: { b: Boiler }) {
  const { isAdmin } = useAuth();
  const { reload } = useData();
  const toast = useToast();
  const info = usePoll<AdminOverview>((signal) => (isAdmin ? api('/api/admin/overview', { signal }) : Promise.reject(new Error('skip'))), 60000, [isAdmin]);
  if (!isAdmin || !info.data?.systemInfo.simulatorRunning) return null;

  const change = async (mode: SimMode) => {
    try {
      await api(`/api/boilers/${b.id}/sim-mode`, { method: 'POST', body: { mode } });
      toast('Đã đổi chế độ mô phỏng.');
      reload();
    } catch (e) {
      toast(errMsg(e), 'crit');
    }
  };

  return (
    <Panel title="Mô phỏng dữ liệu" subtitle="Chỉ hiện khi máy chủ đang chạy simulator">
      <Field label="Tình huống thử nghiệm">
        <Select value={b.simMode} onChange={(e) => void change(e.target.value as SimMode)}>
          <option value="NORMAL">Hoạt động bình thường</option>
          <option value="HIGH_NOX">NOx cao</option>
          <option value="FLATLINE_CO">CO đứng yên</option>
          <option value="STALE">Mất kết nối</option>
        </Select>
      </Field>
    </Panel>
  );
}

export function LivePage() {
  const { boilers, selected, select, loading } = useData();
  const [range, setRange] = useState<Range>('1h');
  const [param, setParam] = useState<ParamKey>('nox');
  const { ageSec, stale, offline } = useFreshness(selected);
  const lost = stale || offline;

  const series = usePoll<SeriesResponse>(
    (signal) => api(`/api/boilers/${selected?.id}/series?range=${range}`, { signal }),
    range === '1h' ? 10000 : 30000,
    [selected?.id, range]
  );

  const def = PARAMS[param];
  const scale = useMemo(() => scaleFor(param, selected?.thresholds), [param, selected?.thresholds]);
  const data = useMemo<ChartPoint[]>(
    () => (series.data?.points ?? []).map((p) => ({ t: Date.parse(p.ts), v: Number(p[def.field]) })),
    [series.data, def.field]
  );

  if (loading && !selected) return <Loading />;
  if (!selected) return <Panel><Empty title="Chưa có lò hơi nào" /></Panel>;

  return (
    <>
      <PageHeader
        title="Chi tiết trực tiếp"
        description="Sáu chỉ số khí thải theo thời gian thực. Vùng màu trên mặt đồng hồ là ngưỡng cảnh báo của lò."
        actions={
          boilers.length > 1 ? (
            <Select aria-label="Chọn lò hơi" value={selected.id} onChange={(e) => select(e.target.value)} className="w-40">
              {boilers.map((b) => <option key={b.id} value={b.id}>{b.code} · {b.name}</option>)}
            </Select>
          ) : undefined
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <span className="num text-base font-medium">{selected.code}</span>
        {lost ? <Pill tone="crit" dot>{offline && !stale ? 'Mất kết nối' : 'Mất dữ liệu'}</Pill> : <Pill tone="ok" dot pulse>Trực tuyến</Pill>}
        <span className={cx('text-xs', lost ? 'font-medium text-crit' : 'text-ink-3')} title={fmtDateTime(selected.lastUpdatedAt)}>
          Cập nhật cách đây {fmtAgo(ageSec)}
        </span>
      </div>

      <Panel bodyClassName="p-3 sm:p-5">
        <div className="grid grid-cols-2 gap-x-4 gap-y-5 md:grid-cols-3 xl:grid-cols-6">
          {GAUGE_KEYS.map((k) => {
            const d = PARAMS[k];
            const v = value(selected, k);
            return (
              <Gauge
                key={k}
                label={d.label}
                unit={d.unit}
                value={v}
                digits={d.digits}
                scale={scaleFor(k, selected.thresholds)}
                level={levelOf(k, v, selected.thresholds)}
                dim={lost}
              />
            );
          })}
        </div>
      </Panel>

      <div className="mt-5 grid gap-5 xl:grid-cols-[1fr_300px]">
        <Panel
          title={`Xu hướng ${def.label}`}
          subtitle={series.data ? `Trung bình ${series.data.bucketMinutes} phút/điểm · ${data.length} điểm` : undefined}
          actions={<Segmented label="Khoảng thời gian" value={range} onChange={setRange} options={RANGES.map((r) => ({ value: r.value, label: r.label }))} />}
        >
          <div className="mb-3 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Chỉ tiêu">
            {TREND_KEYS.map((k) => (
              <button
                key={k}
                role="radio"
                aria-checked={k === param}
                onClick={() => setParam(k)}
                className={cx('rounded border px-2.5 py-1 text-xs font-medium transition-colors', k === param ? 'border-flame bg-flame-soft text-flame' : 'border-line text-ink-2 hover:text-ink')}
              >
                {PARAMS[k].label}
              </button>
            ))}
          </div>
          {series.error ? <Notice tone="crit">{series.error}</Notice> : series.loading && !series.data ? <Loading /> : (
            <TrendChart data={data} color={def.color} unit={def.unit} name={def.label} digits={def.digits} refs={scale.refs} />
          )}
        </Panel>

        <div className="space-y-5">
          <BurnerPanel b={selected} />
          <SimControl b={selected} />
        </div>
      </div>
    </>
  );
}
