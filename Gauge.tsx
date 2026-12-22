import { toneVar, type Level, type Scale } from '../lib/params';
import { fmtNum } from '../lib/format';

const CX = 100;
const CY = 96;
const R = 72;
const START = 135; // góc bắt đầu (độ, theo chiều kim đồng hồ từ trục +x)
const SWEEP = 270;

const pt = (angle: number, r: number) => {
  const a = (angle * Math.PI) / 180;
  return { x: CX + r * Math.cos(a), y: CY + r * Math.sin(a) };
};

function arc(a1: number, a2: number, r: number): string {
  const p1 = pt(a1, r);
  const p2 = pt(a2, r);
  return `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} A ${r} ${r} 0 ${a2 - a1 > 180 ? 1 : 0} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
}

interface Props {
  label: string;
  unit: string;
  value: number;
  scale: Scale;
  level: Level;
  digits?: number;
  dim?: boolean;
}

/** Đồng hồ kim 270° với các vùng màu lấy từ ngưỡng cảnh báo của lò. */
export function Gauge({ label, unit, value, scale, level, digits = 1, dim }: Props) {
  const span = scale.max - scale.min || 1;
  const angleOf = (v: number) => START + SWEEP * Math.max(0, Math.min(1, (v - scale.min) / span));
  const needle = pt(angleOf(value), R - 12);
  const color = level === 'ok' ? 'var(--ink)' : toneVar(level);

  return (
    <figure className={dim ? 'opacity-50' : undefined} aria-label={`${label}: ${fmtNum(value, digits)} ${unit}`}>
      <svg viewBox="0 0 200 150" className="block w-full" role="img" aria-hidden>
        <path d={arc(START, START + SWEEP, R)} fill="none" stroke="var(--line-2)" strokeWidth={11} strokeLinecap="butt" />
        {scale.zones.map((z, i) => (
          <path
            key={i}
            d={arc(angleOf(z.from), Math.max(angleOf(z.to), angleOf(z.from) + 0.5), R)}
            fill="none"
            stroke={toneVar(z.tone)}
            strokeWidth={11}
            opacity={z.tone === 'neutral' ? 0.5 : 0.55}
          />
        ))}
        {/* vạch chia đầu và cuối thang */}
        <text x={pt(START, R + 15).x} y={pt(START, R + 15).y + 10} fontSize="9" textAnchor="middle" fill="var(--ink-3)" className="num">{scale.min}</text>
        <text x={pt(START + SWEEP, R + 15).x} y={pt(START + SWEEP, R + 15).y + 10} fontSize="9" textAnchor="middle" fill="var(--ink-3)" className="num">{scale.max}</text>
        <line x1={CX} y1={CY} x2={needle.x} y2={needle.y} stroke={color} strokeWidth={2.5} strokeLinecap="round" />
        <circle cx={CX} cy={CY} r={5} fill={color} />
        <circle cx={CX} cy={CY} r={2} fill="var(--panel)" />
        <text x={CX} y={CY + 33} textAnchor="middle" fontSize="25" fontWeight="500" fill={color} className="num">{fmtNum(value, digits)}</text>
      </svg>
      <figcaption className="-mt-1 text-center">
        <span className="block text-sm font-medium text-ink">{label}</span>
        <span className="block text-xs text-ink-3">{unit}</span>
      </figcaption>
    </figure>
  );
}
