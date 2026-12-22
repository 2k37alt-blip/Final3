import { useState } from 'react';
import { Printer } from 'lucide-react';
import { api } from '../lib/api';
import { fmtDateTime, fmtNum } from '../lib/format';
import { usePoll } from '../lib/hooks';
import type { MetricStats, ReportResponse, ReportRow } from '../lib/apiTypes';
import { Btn, cx, Empty, Loading, Notice, PageHeader, Panel, Pill, Segmented, tdCls, thCls } from '../components/ui';

type Period = 'daily' | 'monthly';

const METRICS: Array<{ key: keyof ReportRow['metrics']; label: string; unit: string; digits: number; hasLimit: boolean }> = [
  { key: 'o2', label: 'O₂', unit: '%', digits: 2, hasLimit: true },
  { key: 'co', label: 'CO', unit: 'ppm', digits: 1, hasLimit: true },
  { key: 'nox', label: 'NOx', unit: 'ppm', digits: 1, hasLimit: true },
  { key: 'so2', label: 'SO₂', unit: 'ppm', digits: 1, hasLimit: true },
  { key: 'temp', label: 'Nhiệt độ khói', unit: '°C', digits: 1, hasLimit: true },
  { key: 'efficiency', label: 'Hiệu suất đốt', unit: '%', digits: 1, hasLimit: false },
];

function validityTone(pct: number) {
  return pct >= 95 ? 'ok' : pct >= 80 ? 'warn' : 'crit';
}

function ReportTable({ row }: { row: ReportRow }) {
  return (
    <Panel
      title={<span><span className="num">{row.boilerCode}</span> <span className="font-normal text-ink-2">{row.boilerName}</span></span>}
      subtitle={`O₂ chuẩn ${fmtNum(row.refO2Pct, 1)}% · ${row.validSamples.toLocaleString('vi-VN')} mẫu thu được / ${row.expectedSamples.toLocaleString('vi-VN')} mẫu kỳ vọng`}
      actions={<Pill tone={validityTone(row.dataValidityPct)}>Dữ liệu hợp lệ {fmtNum(row.dataValidityPct, 1)}%</Pill>}
      bodyClassName="p-0"
    >
      <div className="overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th className={thCls}>Chỉ tiêu</th>
              <th className={cx(thCls, 'text-right')}>Trung bình</th>
              <th className={cx(thCls, 'text-right')}>Nhỏ nhất</th>
              <th className={cx(thCls, 'text-right')}>Lớn nhất</th>
              <th className={cx(thCls, 'text-right')}>Ngưỡng cảnh báo</th>
              <th className={cx(thCls, 'text-right')}>Tỷ lệ vượt ngưỡng</th>
            </tr>
          </thead>
          <tbody>
            {METRICS.map((m) => {
              const s: MetricStats = row.metrics[m.key];
              const exceed = s.exceedPct ?? 0;
              return (
                <tr key={m.key}>
                  <td className={tdCls}>{m.label} <span className="text-ink-3">({m.unit})</span></td>
                  <td className={cx(tdCls, 'num text-right')}>{fmtNum(s.avg, m.digits)}</td>
                  <td className={cx(tdCls, 'num text-right')}>{fmtNum(s.min, m.digits)}</td>
                  <td className={cx(tdCls, 'num text-right')}>{fmtNum(s.max, m.digits)}</td>
                  <td className={cx(tdCls, 'num text-right text-ink-2')}>{m.hasLimit ? fmtNum(s.limit, m.digits) : '-'}</td>
                  <td className={cx(tdCls, 'num text-right', m.hasLimit && exceed > 0 && 'font-medium text-warn')}>{m.hasLimit ? `${fmtNum(exceed, 1)}%` : '-'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

export function ReportsPage() {
  const [period, setPeriod] = useState<Period>('daily');
  const report = usePoll<ReportResponse>((signal) => api(`/api/reports?period=${period}`, { signal }), 120000, [period]);
  const data = report.data && report.data.period === period ? report.data : null;

  return (
    <>
      <PageHeader
        title={`Báo cáo khí thải ${period === 'daily' ? 'ngày' : 'tháng'}`}
        description={period === 'daily' ? 'Tổng hợp 24 giờ gần nhất.' : 'Tổng hợp 30 ngày gần nhất.'}
        actions={
          <>
            <Segmented label="Kỳ báo cáo" value={period} onChange={setPeriod} options={[{ value: 'daily', label: 'Ngày' }, { value: 'monthly', label: 'Tháng' }]} />
            <Btn onClick={() => window.print()} disabled={!data}><Printer className="size-4" aria-hidden /> Xuất PDF</Btn>
          </>
        }
      />
      {data && <p className="mb-4 text-xs text-ink-3">Lập lúc {fmtDateTime(data.generatedAt)}. Tỷ lệ vượt ngưỡng tính trên các mẫu hợp lệ so với ngưỡng cảnh báo đã cấu hình. Để xuất PDF, chọn "Lưu dưới dạng PDF" trong hộp thoại in.</p>}
      {!data && report.loading ? <Loading label="Đang tổng hợp báo cáo…" /> : report.error && !data ? <Notice tone="crit">{report.error}</Notice> : !data || data.rows.length === 0 ? (
        <Panel><Empty title="Chưa có dữ liệu để lập báo cáo" /></Panel>
      ) : (
        <div className="space-y-5">{data.rows.map((r) => <ReportTable key={r.boilerId} row={r} />)}</div>
      )}
    </>
  );
}
