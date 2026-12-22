import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { toneVar, type Level, type Scale } from '../lib/params';

export const cx = (...a: Array<string | false | null | undefined>) => a.filter(Boolean).join(' ');

// ---------------------------------------------------------------------------
// Bố cục
// ---------------------------------------------------------------------------
export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight text-ink">{title}</h1>
        {description && <p className="mt-0.5 max-w-prose text-sm text-ink-2">{description}</p>}
      </div>
      {actions && <div className="no-print flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Panel({
  title, subtitle, actions, children, className, bodyClassName,
}: { title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; bodyClassName?: string }) {
  return (
    <section className={cx('print-keep rounded-md border border-line bg-panel', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line-2 px-4 py-2.5">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-ink">{title}</h2>
            {subtitle && <p className="text-xs text-ink-3">{subtitle}</p>}
          </div>
          {actions && <div className="no-print flex items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cx('p-4', bodyClassName)}>{children}</div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Nhãn trạng thái
// ---------------------------------------------------------------------------
export type Tone = 'ok' | 'warn' | 'crit' | 'info' | 'mute';
const toneCls: Record<Tone, string> = {
  ok: 'bg-ok-soft text-ok',
  warn: 'bg-warn-soft text-warn',
  crit: 'bg-crit-soft text-crit',
  info: 'bg-flame-soft text-flame',
  mute: 'bg-line-2 text-ink-2',
};
export const levelTone = (l: Level): Tone => l;

export function Pill({ tone = 'mute', children, dot, pulse }: { tone?: Tone; children: ReactNode; dot?: boolean; pulse?: boolean }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 whitespace-nowrap rounded px-2 py-0.5 text-xs font-medium', toneCls[tone])}>
      {dot && <span className={cx('size-1.5 rounded-full bg-current', pulse && 'live-dot')} aria-hidden />}
      {children}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Nút và ô nhập
// ---------------------------------------------------------------------------
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'subtle' | 'ghost' | 'danger'; size?: 'sm' | 'md' };
const btnVariant = {
  primary: 'bg-flame text-white hover:brightness-110 dark:text-[#06131d]',
  subtle: 'border border-line bg-panel text-ink hover:bg-panel-2',
  ghost: 'text-ink-2 hover:bg-line-2 hover:text-ink',
  danger: 'bg-crit text-white hover:brightness-110 dark:text-[#1d0608]',
};

export function Btn({ variant = 'subtle', size = 'md', className, type = 'button', ...rest }: BtnProps) {
  return (
    <button
      type={type}
      className={cx(
        'inline-flex shrink-0 items-center justify-center gap-1.5 rounded font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        size === 'sm' ? 'h-8 px-2.5 text-xs' : 'h-9 px-3.5 text-sm',
        btnVariant[variant],
        className
      )}
      {...rest}
    />
  );
}

export const inputCls =
  'h-9 w-full rounded border border-line bg-panel px-2.5 text-sm text-ink placeholder:text-ink-3 focus:border-flame focus:outline-none disabled:opacity-60';

export function Field({ label, hint, children, className }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-ink-2">{label}</label>
      <FieldIdContext.Provider value={id}>{children}</FieldIdContext.Provider>
      {hint && <p className="mt-1 text-xs text-ink-3">{hint}</p>}
    </div>
  );
}
const FieldIdContext = createContext<string | undefined>(undefined);
export const useFieldId = () => useContext(FieldIdContext);

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  const id = useFieldId();
  return <input id={id} {...props} className={cx(inputCls, props.className)} />;
}

export function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  const id = useFieldId();
  return <select id={id} {...props} className={cx(inputCls, 'pr-7', props.className)} />;
}

export function Segmented<T extends string>({
  value, onChange, options, label,
}: { value: T; onChange: (v: T) => void; options: Array<{ value: T; label: string }>; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded border border-line bg-panel p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={cx(
            'h-8 rounded-[3px] px-3 text-xs font-medium transition-colors',
            o.value === value ? 'bg-flame text-white dark:text-[#06131d]' : 'text-ink-2 hover:text-ink'
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        'relative h-5 w-9 shrink-0 rounded-full transition-colors disabled:opacity-50',
        checked ? 'bg-flame' : 'bg-line'
      )}
    >
      <span className={cx('absolute top-0.5 size-4 rounded-full bg-white transition-all', checked ? 'left-[18px]' : 'left-0.5')} />
    </button>
  );
}

// ---------------------------------------------------------------------------
// Phản hồi: thông báo, trạng thái rỗng, hộp thoại, toast
// ---------------------------------------------------------------------------
export function Notice({ tone = 'info', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <div role={tone === 'crit' ? 'alert' : 'status'} className={cx('rounded border px-3 py-2 text-sm', toneCls[tone], 'border-current/20')}>
      {children}
    </div>
  );
}

export function Empty({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="px-4 py-10 text-center">
      <p className="text-sm font-medium text-ink">{title}</p>
      {hint && <p className="mx-auto mt-1 max-w-sm text-sm text-ink-3">{hint}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function Loading({ label = 'Đang tải dữ liệu…' }: { label?: string }) {
  return <p className="px-4 py-8 text-center text-sm text-ink-3" role="status">{label}</p>;
}

export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    ref.current?.querySelector<HTMLElement>('input,select,button')?.focus();
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-sm rounded-md border border-line bg-panel shadow-xl">
        <div className="flex items-center justify-between border-b border-line-2 px-4 py-3">
          <h2 className="text-sm font-semibold">{title}</h2>
          <button onClick={onClose} aria-label="Đóng" className="rounded p-1 text-ink-3 hover:bg-line-2 hover:text-ink"><X className="size-4" /></button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}

interface Toast { id: number; tone: Tone; text: string }
const ToastContext = createContext<(text: string, tone?: Tone) => void>(() => undefined);
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((text: string, tone: Tone = 'ok') => {
    const id = Date.now() + Math.random();
    setItems((l) => [...l, { id, tone, text }]);
    window.setTimeout(() => setItems((l) => l.filter((t) => t.id !== id)), 4500);
  }, []);
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="no-print pointer-events-none fixed bottom-4 right-4 z-[60] flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={cx('pointer-events-auto rounded border px-3 py-2 text-sm shadow-lg', 'bg-panel', t.tone === 'crit' ? 'border-crit text-crit' : t.tone === 'warn' ? 'border-warn text-warn' : 'border-ok text-ink')}>
            {t.text}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

// ---------------------------------------------------------------------------
// Thanh mức: giá trị so với vùng bình thường / cảnh báo / nguy hiểm
// ---------------------------------------------------------------------------
export function LevelBar({ value, scale, level }: { value: number; scale: Scale; level: Level }) {
  const span = scale.max - scale.min || 1;
  const pct = (v: number) => Math.max(0, Math.min(100, ((v - scale.min) / span) * 100));
  return (
    <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-line-2" aria-hidden>
      {scale.zones.map((z, i) => (
        <span
          key={i}
          className="absolute inset-y-0 opacity-30"
          style={{ left: `${pct(z.from)}%`, width: `${pct(z.to) - pct(z.from)}%`, background: toneVar(z.tone) }}
        />
      ))}
      <span className="absolute inset-y-0 w-0.5 -translate-x-1/2 rounded-full" style={{ left: `${pct(value)}%`, background: level === 'ok' ? 'var(--ink)' : toneVar(level) }} />
    </div>
  );
}

export function Meter({ value, label, unit = '%' }: { value: number; label: string; unit?: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between text-sm">
        <span className="text-ink-2">{label}</span>
        <span className="num text-ink">{v.toLocaleString('vi-VN', { maximumFractionDigits: 1, minimumFractionDigits: 1 })}{unit}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-line-2" role="meter" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        <div className="h-full rounded-full bg-flame" style={{ width: `${v}%` }} />
      </div>
    </div>
  );
}

export const thCls = 'whitespace-nowrap border-b border-line px-3 py-2 text-left text-xs font-medium text-ink-3';
export const tdCls = 'border-b border-line-2 px-3 py-2 text-sm text-ink';
