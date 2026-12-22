import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, errMsg, setToken } from './api';
import type { AuthStatus, Boiler, OverviewResponse, UserItem, UserRole } from './apiTypes';

// ---------------------------------------------------------------------------
// Polling: gọi lại định kỳ, tạm dừng khi tab bị ẩn, tự hủy khi đổi tham số
// ---------------------------------------------------------------------------
export interface PollState<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  reload: () => void;
}

export function usePoll<T>(fn: (signal: AbortSignal) => Promise<T>, intervalMs: number, deps: unknown[] = []): PollState<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  useEffect(() => {
    let alive = true;
    const ctrl = new AbortController();
    setLoading(true);
    const run = async () => {
      if (document.hidden && data !== null) return;
      try {
        const d = await fnRef.current(ctrl.signal);
        if (alive) {
          setData(d);
          setError(null);
        }
      } catch (e) {
        if (alive && (e as Error).name !== 'AbortError') setError(errMsg(e));
      } finally {
        if (alive) setLoading(false);
      }
    };
    void run();
    const id = window.setInterval(() => void run(), intervalMs);
    const onVisible = () => !document.hidden && void run();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      ctrl.abort();
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intervalMs, tick, ...deps]);

  return { data, error, loading, reload: useCallback(() => setTick((n) => n + 1), []) };
}

// ---------------------------------------------------------------------------
// Theme
// ---------------------------------------------------------------------------
export function useTheme(): [boolean, () => void] {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  const toggle = useCallback(() => {
    setDark((d) => {
      const next = !d;
      document.documentElement.classList.toggle('dark', next);
      try {
        localStorage.setItem('emissions.theme', next ? 'dark' : 'light');
      } catch {
        /* bỏ qua */
      }
      return next;
    });
  }, []);
  return [dark, toggle];
}

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------
interface AuthCtx {
  user: UserItem | null;
  needsSetup: boolean;
  ready: boolean;
  login: (email: string, password: string) => Promise<void>;
  setup: (password: string, fullName: string) => Promise<void>;
  logout: () => Promise<void>;
  /** Có thao tác (xác nhận cảnh báo, sửa ngưỡng, ghi bảo trì) */
  canOperate: boolean;
  isAdmin: boolean;
  hasRole: (...roles: UserRole[]) => boolean;
}

const AuthContext = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserItem | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    api<AuthStatus>('/api/auth/status')
      .then((s) => {
        setUser(s.user);
        setNeedsSetup(s.needsSetup);
      })
      .catch(() => undefined)
      .finally(() => setReady(true));
    const onExpired = () => {
      setToken(null);
      setUser(null);
    };
    window.addEventListener('auth:expired', onExpired);
    return () => window.removeEventListener('auth:expired', onExpired);
  }, []);

  const value = useMemo<AuthCtx>(() => {
    const role = user?.role;
    return {
      user,
      needsSetup,
      ready,
      async login(email, password) {
        const r = await api<{ token: string; user: UserItem }>('/api/auth/login', { method: 'POST', body: { email, password } });
        setToken(r.token);
        setUser(r.user);
      },
      async setup(password, fullName) {
        const r = await api<{ token: string; user: UserItem }>('/api/auth/setup', {
          method: 'POST',
          body: { password, fullName: fullName.trim() || undefined },
        });
        setToken(r.token);
        setUser(r.user);
        setNeedsSetup(false);
      },
      async logout() {
        await api('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
        setToken(null);
        setUser(null);
      },
      canOperate: role === 'ADMIN' || role === 'OPERATOR',
      isAdmin: role === 'ADMIN',
      hasRole: (...roles) => !!role && roles.includes(role),
    };
  }, [user, needsSetup, ready]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthCtx {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth phải nằm trong AuthProvider');
  return ctx;
}

// ---------------------------------------------------------------------------
// Dữ liệu tổng quan dùng chung (poll 5 giây) + đồng hồ đã bù lệch giờ máy chủ
// ---------------------------------------------------------------------------
interface DataCtx {
  boilers: Boiler[];
  loading: boolean;
  error: string | null;
  reload: () => void;
  /** Thời gian hiện tại theo đồng hồ máy chủ (ms), cập nhật mỗi giây */
  serverNow: number;
  selectedId: string | null;
  select: (id: string) => void;
  selected: Boiler | null;
}

const DataContext = createContext<DataCtx | null>(null);

export function DataProvider({ children }: { children: ReactNode }) {
  const [offset, setOffset] = useState(0);
  const poll = usePoll<OverviewResponse>(async (signal) => {
    const r = await api<OverviewResponse>('/api/overview', { signal });
    setOffset(Date.parse(r.serverTime) - Date.now());
    return r;
  }, 5000);
  const [now, setNow] = useState(Date.now());
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const boilers = poll.data?.boilers ?? [];
  const selected = boilers.find((b) => b.id === selectedId) ?? boilers[0] ?? null;

  const value: DataCtx = {
    boilers,
    loading: poll.loading,
    error: poll.error,
    reload: poll.reload,
    serverNow: now + offset,
    selectedId: selected?.id ?? null,
    select: setSelectedId,
    selected,
  };
  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export function useData(): DataCtx {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error('useData phải nằm trong DataProvider');
  return ctx;
}

/** Tuổi của dữ liệu và trạng thái mất dữ liệu của một lò */
export function useFreshness(b: Boiler | null): { ageSec: number; stale: boolean; offline: boolean } {
  const { serverNow } = useData();
  if (!b) return { ageSec: 0, stale: false, offline: false };
  const ageSec = Math.max(0, (serverNow - Date.parse(b.lastUpdatedAt)) / 1000);
  const limit = b.thresholds?.staleTimeoutSec ?? 60;
  return { ageSec, stale: ageSec > limit, offline: !b.online };
}
