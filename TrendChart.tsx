import { useMemo } from 'react';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fmtNum } from '../lib/format';
import { toneVar } from '../lib/params';

export interface ChartPoint {
  t: number;
  v: number | null;
}

interface Props {
  data: ChartPoint[];
  color: string;
  unit: string;
  name: string;
  digits?: number;
  height?: number;
  refs?: Array<{ y: number; tone: 'warn' | 'crit'; label: string }>;
}

const hhmm = (t: number) => new Date(t).toLocaleTimeString('vi-VN', { hour12: false, hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });
const ddmm = (t: number) => new Date(t).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });

export function TrendChart({ data, color, unit, name, digits = 1, height = 260, refs = [] }: Props) {
  const spanMs = data.length > 1 ? data[data.length - 1].t - data[0].t : 0;
  const multiDay = spanMs > 36 * 3600_000;

  const domain = useMemo<[number, number]>(() => {
    const vals = data.map((d) => d.v).filter((v): v is number => v !== null);
    if (vals.length === 0) return [0, 1];
    // luôn gồm các đường ngưỡng để thấy khoảng cách tới giới hạn
    const all = [...vals, ...refs.map((r) => r.y)];
    const lo = Math.min(...all);
    const hi = Math.max(...all);
    const pad = (hi - lo || Math.abs(hi) || 1) * 0.08;
    return [Math.max(0, Math.floor((lo - pad) * 10) / 10), Math.ceil((hi + pad) * 10) / 10];
  }, [data, refs]);

  if (data.length === 0) {
    return <div style={{ height }} className="grid place-items-center text-sm text-ink-3">Chưa có dữ liệu trong khoảng thời gian này.</div>;
  }

  return (
    <div style={{ height }} className="w-full" role="img" aria-label={`Biểu đồ ${name} (${unit})`}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid stroke="var(--line-2)" vertical={false} />
          <XAxis
            dataKey="t"
            type="number"
            scale="time"
            domain={['dataMin', 'dataMax']}
            tickFormatter={(t: number) => (multiDay ? `${ddmm(t)} ${hhmm(t)}` : hhmm(t))}
            tick={{ fill: 'var(--ink-3)', fontSize: 11 }}
            stroke="var(--line)"
            minTickGap={48}
          />
          <YAxis
            domain={domain}
            tick={{ fill: 'var(--ink-3)', fontSize: 11 }}
            stroke="var(--line)"
            width={46}
            tickFormatter={(v: number) => fmtNum(v, digits > 1 ? 1 : 0)}
          />
          <Tooltip
            isAnimationActive={false}
            cursor={{ stroke: 'var(--ink-3)', strokeDasharray: '3 3' }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0].payload as ChartPoint;
              return (
                <div className="rounded border border-line bg-panel px-2.5 py-1.5 text-xs shadow">
                  <div className="text-ink-3">{ddmm(p.t)} {new Date(p.t).toLocaleTimeString('vi-VN', { hour12: false, timeZone: 'Asia/Ho_Chi_Minh' })}</div>
                  <div className="num text-sm text-ink">{fmtNum(p.v, digits)} {unit}</div>
                </div>
              );
            }}
          />
          {refs.map((r) => (
            <ReferenceLine
              key={`${r.tone}-${r.y}`}
              y={r.y}
              stroke={toneVar(r.tone)}
              strokeDasharray="5 4"
              strokeWidth={1.25}
              label={{ value: r.label, position: 'insideTopRight', fill: toneVar(r.tone), fontSize: 11 }}
            />
          ))}
          <Line type="monotone" dataKey="v" name={name} stroke={color} strokeWidth={1.75} dot={false} activeDot={{ r: 3 }} isAnimationActive={false} connectNulls={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
