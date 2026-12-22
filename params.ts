import type { GasKey, TelemetryPoint } from './types';
import type { Thresholds } from './apiTypes';

export type ParamKey = 'o2' | 'co' | 'nox' | 'so2' | 'temp' | 'eff' | 'load';
export type Level = 'ok' | 'warn' | 'crit';

export interface ParamDef {
  key: ParamKey;
  label: string;
  unit: string;
  field: keyof TelemetryPoint;
  digits: number;
  gas?: GasKey;
  color: string;
}

export const PARAMS: Record<ParamKey, ParamDef> = {
  o2: { key: 'o2', label: 'O₂', unit: '%', field: 'o2Pct', digits: 2, color: '#2f7db8' },
  co: { key: 'co', label: 'CO', unit: 'ppm', field: 'coPpm', digits: 1, gas: 'co', color: '#7d5cb4' },
  nox: { key: 'nox', label: 'NOx', unit: 'ppm', field: 'noxPpm', digits: 1, gas: 'nox', color: '#1c9a8b' },
  so2: { key: 'so2', label: 'SO₂', unit: 'ppm', field: 'so2Ppm', digits: 1, gas: 'so2', color: '#b2527f' },
  temp: { key: 'temp', label: 'Nhiệt độ khói', unit: '°C', field: 'flueTempC', digits: 1, color: '#5f7f8e' },
  eff: { key: 'eff', label: 'Hiệu suất đốt', unit: '%', field: 'efficiencyPct', digits: 1, color: '#3d9a63' },
  load: { key: 'load', label: 'Tải đầu đốt', unit: '%', field: 'loadPct', digits: 1, color: '#6c7fd6' },
};

export const GAUGE_KEYS: ParamKey[] = ['o2', 'co', 'nox', 'so2', 'temp', 'eff'];

export interface Zone {
  from: number;
  to: number;
  tone: Level | 'neutral';
}

export interface Scale {
  min: number;
  max: number;
  zones: Zone[];
  /** Ngưỡng để vẽ đường tham chiếu trên biểu đồ */
  refs: Array<{ y: number; tone: 'warn' | 'crit'; label: string }>;
}

const DEFAULT_TH = {
  o2Min: 2, o2Max: 6, coWarn: 80, coCrit: 150, noxWarn: 100, noxCrit: 150, so2Warn: 60, so2Crit: 100, tempWarn: 205, tempCrit: 240,
};

/** Thang đo, vùng màu và đường ngưỡng của từng chỉ tiêu, lấy từ ngưỡng cấu hình của lò. */
export function scaleFor(key: ParamKey, th?: Thresholds): Scale {
  const t = { ...DEFAULT_TH, ...(th ?? {}) };
  const high = (warn: number, crit: number, unit: string): Scale => ({
    min: 0,
    max: Math.round(crit * 1.25),
    zones: [
      { from: 0, to: warn, tone: 'ok' },
      { from: warn, to: crit, tone: 'warn' },
      { from: crit, to: Math.round(crit * 1.25), tone: 'crit' },
    ],
    refs: [
      { y: warn, tone: 'warn', label: `Cảnh báo ${warn} ${unit}` },
      { y: crit, tone: 'crit', label: `Nguy hiểm ${crit} ${unit}` },
    ],
  });
  switch (key) {
    case 'o2': {
      const max = Math.max(10, Math.ceil(t.o2Max * 1.6));
      return {
        min: 0,
        max,
        zones: [
          { from: 0, to: t.o2Min, tone: 'warn' },
          { from: t.o2Min, to: t.o2Max, tone: 'ok' },
          { from: t.o2Max, to: max, tone: 'warn' },
        ],
        refs: [
          { y: t.o2Min, tone: 'warn', label: `O₂ tối thiểu ${t.o2Min}%` },
          { y: t.o2Max, tone: 'warn', label: `O₂ tối đa ${t.o2Max}%` },
        ],
      };
    }
    case 'co': return high(t.coWarn, t.coCrit, 'ppm');
    case 'nox': return high(t.noxWarn, t.noxCrit, 'ppm');
    case 'so2': return high(t.so2Warn, t.so2Crit, 'ppm');
    case 'temp': return high(t.tempWarn, t.tempCrit, '°C');
    case 'eff': return { min: 80, max: 100, zones: [{ from: 80, to: 100, tone: 'neutral' }], refs: [] };
    default: return { min: 0, max: 100, zones: [{ from: 0, to: 100, tone: 'neutral' }], refs: [] };
  }
}

export function levelOf(key: ParamKey, value: number, th?: Thresholds): Level {
  const t = { ...DEFAULT_TH, ...(th ?? {}) };
  switch (key) {
    case 'o2': return value < t.o2Min || value > t.o2Max ? 'warn' : 'ok';
    case 'co': return value >= t.coCrit ? 'crit' : value >= t.coWarn ? 'warn' : 'ok';
    case 'nox': return value >= t.noxCrit ? 'crit' : value >= t.noxWarn ? 'warn' : 'ok';
    case 'so2': return value >= t.so2Crit ? 'crit' : value >= t.so2Warn ? 'warn' : 'ok';
    case 'temp': return value >= t.tempCrit ? 'crit' : value >= t.tempWarn ? 'warn' : 'ok';
    default: return 'ok';
  }
}

export function levelText(key: ParamKey, value: number, th?: Thresholds): string {
  const t = { ...DEFAULT_TH, ...(th ?? {}) };
  const lv = levelOf(key, value, th);
  if (lv === 'ok') return 'Bình thường';
  if (key === 'o2') return value < t.o2Min ? 'Thấp hơn dải cho phép' : 'Cao hơn dải cho phép';
  return lv === 'crit' ? 'Vượt ngưỡng nguy hiểm' : 'Vượt ngưỡng cảnh báo';
}

export const toneVar = (tone: Level | 'neutral'): string =>
  tone === 'ok' ? 'var(--ok)' : tone === 'warn' ? 'var(--warn)' : tone === 'crit' ? 'var(--crit)' : 'var(--line)';
