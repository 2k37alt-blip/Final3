import { ChevronRight } from 'lucide-react';
import { api } from '../lib/api';
import { fmtAgo, fmtDateTime, fmtNum } from '../lib/format';
import { useData, useFreshness, usePoll } from '../lib/hooks';
import { levelOf, levelText, PARAMS, scaleFor, type ParamKey } from '../lib/params';
import type { AlertItem, Boiler } from '../lib/apiTypes';
import type { TabId } from '../App';
import { Btn, Empty, Loading, LevelBar, PageHeader, Panel, Pill, levelTone, cx } from '../components/ui';

const READOUTS: ParamKey[] = ['o2', 'co', 'nox', 'temp'];
const FIRING: Record<string, { label: string; tone: 'ok' | 'mute' | 'crit' }> = {
  FIRING: { label: 'Đang đốt', tone: 'ok' },
  STANDBY: { label: 'Dừng', tone: 'mute' },
  LOCKOUT: { label: 'Lockout', tone: 'crit' },
};

function Readout({ k, b, dim }: { k: ParamKey; b: Boiler; dim: boolean }) {
  const def = PARAMS[k];
  const value = Number(b.latest[def.field as keyof Boiler['latest']] ?? 0);
  const level = levelOf(k, value, b.thresholds);
  const scale = scaleFor(k, b.thresholds);
  return (
    <div className="min-w-0">
      <p className="text-sm text-ink-2">{def.label}</p>
      <p className="mt-1 flex items-baseline gap-1.5">
        <span className={cx('num text-[2rem] font-medium leading-none', !dim && level === 'warn' && 'text-warn', !dim && level === 'crit' && 'text-crit')}>{fmtNum(value, def.digits)}</span>
        <span className="text-sm text-ink-3">{def.unit}</span>
      </p>
      <div className="mt-2.5"><LevelBar value={value} scale={scale} level={dim ? 'ok' : level} /></div>
      <p className={cx('mt-1.5 text-xs', dim ? 'text-ink-3' : level === 'ok' ? 'text-ink-3' : level === 'warn' ? 'text-warn' : 'text-crit')}>
        {dim ? 'Giá trị cuối cùng nhận được' : levelText(k, value, b.thresholds)}
      </p>
    </div>
  );
}

function BoilerCard({ b, go }: { b: Boiler; go: (t: TabId) => void }) {
  const { ageSec, stale, offline } = useFreshness(b);
  const { select } = useData();
  const lost = stale || offline;
  const firing = FIRING[b.firingStatus] ?? FIRING.STANDBY;

  return (
    <Panel
      className={cx(lost && 'border-dashed')}
      title={
        <span className="flex flex-wrap items-center gap-2">
          <span className="num text-base">{b.code}</span>
          <span className="font-normal text-ink-2">{b.name}</span>
        </span>
      }
      subtitle={b.location || undefined}
      actions={
        <Btn size="sm" variant="ghost" onClick={() => { select(b.id); go('live'); }}>
          Xem chi tiết <ChevronRight className="size-3.5" aria-hidden />
        </Btn>
      }
    >
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {lost ? (
          <Pill tone="crit" dot>{offline && !stale ? 'Mất kết nối' : 'Mất dữ liệu'}</Pill>
        ) : (
          <Pill tone="ok" dot pulse>Trực tuyến</Pill>
        )}
        <Pill tone={firing.tone}>{firing.label}{b.firingStatus === 'FIRING' && ` · Tải ${fmtNum(b.burnerLoadPct, 0)}%`}</Pill>
        {b.lockoutStatus && <Pill tone="crit">Lockout: {b.lockoutReason || `mã lỗi ${b.errorCode}`}</Pill>}
        {b.openAlertsCount > 0 ? (
          <button onClick={() => go('alerts')} className="rounded focus-visible:outline-2">
            <Pill tone="crit">{b.openAlertsCount} cảnh báo đang mở</Pill>
          </button>
        ) : (
          <Pill tone="mute">Không có cảnh báo</Pill>
        )}
        <span className={cx('ml-auto text-xs', lost ? 'font-medium text-crit' : 'text-ink-3')} title={fmtDateTime(b.lastUpdatedAt)}>
          Cập nhật cách đây {fmtAgo(ageSec)}
        </span>
      </div>

      <div className={cx('grid grid-cols-2 gap-x-6 gap-y-6 lg:grid-cols-4', lost && 'opacity-60')}>
        {READOUTS.map((k) => <Readout key={k} k={k} b={b} dim={lost} />)}
      </div>

      <dl className="mt-5 flex flex-wrap gap-x-6 gap-y-1 border-t border-line-2 pt-3 text-xs text-ink-3">
        <div className="flex items-center gap-1.5"><dt>Autoflame DTI</dt><dd className={b.dtiConnected ? 'text-ok' : 'font-medium text-crit'}>{b.dtiConnected ? 'kết nối' : 'mất kết nối'}</dd></div>
        <div className="flex items-center gap-1.5"><dt>Router 5G</dt><dd className={b.router5gConnected ? 'text-ok' : 'font-medium text-crit'}>{b.router5gConnected ? 'kết nối' : 'mất kết nối'}</dd></div>
        <div className="flex items-center gap-1.5"><dt>Hiệu suất đốt</dt><dd className="num text-ink-2">{fmtNum(b.latest.efficiencyPct, 1)}%</dd></div>
        <div className="flex items-center gap-1.5"><dt>SO₂</dt><dd className="num text-ink-2">{fmtNum(b.latest.so2Ppm, 1)} ppm</dd></div>
        {b.fuelType && b.fuelType !== 'Chưa cấu hình' && <div className="flex items-center gap-1.5"><dt>Nhiên liệu</dt><dd className="text-ink-2">{b.fuelType}</dd></div>}
      </dl>
    </Panel>
  );
}

export function OverviewPage({ go }: { go: (t: TabId) => void }) {
  const { boilers, loading } = useData();
  const alerts = usePoll<{ alerts: AlertItem[] }>((signal) => api('/api/alerts', { signal }), 10000);
  const open = (alerts.data?.alerts ?? []).filter((a) => a.status !== 'CLOSED').slice(0, 5);

  return (
    <>
      <PageHeader title="Tổng quan" description="Trạng thái lò hơi và bốn chỉ số khí thải chính, cập nhật mỗi 5 giây." />
      {loading && boilers.length === 0 ? (
        <Loading />
      ) : boilers.length === 0 ? (
        <Panel><Empty title="Chưa có lò hơi nào" hint="Lò hơi được tạo khi khởi tạo cơ sở dữ liệu. Kiểm tra kết nối Turso của máy chủ." /></Panel>
      ) : (
        <div className="space-y-5">
          {boilers.map((b) => <BoilerCard key={b.id} b={b} go={go} />)}
        </div>
      )}

      {open.length > 0 && (
        <Panel className="mt-5" title="Cảnh báo cần xử lý" actions={<Btn size="sm" variant="ghost" onClick={() => go('alerts')}>Xem tất cả</Btn>} bodyClassName="p-0">
          <ul className="divide-y divide-line-2">
            {open.map((a) => (
              <li key={a.id} className="flex items-start gap-3 px-4 py-2.5">
                <span className={cx('mt-1.5 size-2 shrink-0 rounded-full', a.severity === 'CRITICAL' ? 'bg-crit' : a.severity === 'WARNING' ? 'bg-warn' : 'bg-flame')} aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-ink">{a.message}</p>
                  <p className="text-xs text-ink-3">{a.boilerCode} · {a.parameter}{a.valueText && ` · ${a.valueText}`}</p>
                </div>
                <Pill tone={levelTone(a.severity === 'CRITICAL' ? 'crit' : 'warn')}>{a.status === 'OPEN' ? 'Chưa xác nhận' : 'Đã xác nhận'}</Pill>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}
