import { lazy, Suspense, useCallback, useEffect, useState, type ComponentType } from 'react';
import { Activity, Bell, Cpu, FileText, Flame, Gauge as GaugeIcon, LayoutDashboard, LogIn, LogOut, Moon, ShieldCheck, Sun } from 'lucide-react';
import { AuthProvider, DataProvider, useAuth, useData, useTheme } from './lib/hooks';
import { cx, Loading, Pill, ToastProvider } from './components/ui';
import { AuthModal } from './components/AuthModal';
import { fmtClock } from './lib/format';
import { OverviewPage } from './pages/Overview';
// Các trang còn lại tải khi mở (trang Live/Lịch sử kéo theo thư viện biểu đồ khá nặng)
const LivePage = lazy(() => import('./pages/Live').then((m) => ({ default: m.LivePage })));
const HistoryPage = lazy(() => import('./pages/History').then((m) => ({ default: m.HistoryPage })));
const AlertsPage = lazy(() => import('./pages/Alerts').then((m) => ({ default: m.AlertsPage })));
const ReportsPage = lazy(() => import('./pages/Reports').then((m) => ({ default: m.ReportsPage })));
const DevicesPage = lazy(() => import('./pages/Devices').then((m) => ({ default: m.DevicesPage })));
const AdminPage = lazy(() => import('./pages/Admin').then((m) => ({ default: m.AdminPage })));

export type TabId = 'overview' | 'live' | 'history' | 'alerts' | 'reports' | 'devices' | 'admin';

interface NavItem { id: TabId; label: string; icon: ComponentType<{ className?: string }>; adminOnly?: boolean }
const NAV: NavItem[] = [
  { id: 'overview', label: 'Tổng quan', icon: LayoutDashboard },
  { id: 'live', label: 'Chi tiết trực tiếp', icon: GaugeIcon },
  { id: 'history', label: 'Lịch sử & phân tích', icon: Activity },
  { id: 'alerts', label: 'Cảnh báo', icon: Bell },
  { id: 'reports', label: 'Báo cáo', icon: FileText },
  { id: 'devices', label: 'Thiết bị & hiệu chuẩn', icon: Cpu },
  { id: 'admin', label: 'Quản trị', icon: ShieldCheck, adminOnly: true },
];

const isTab = (s: string): s is TabId => NAV.some((n) => n.id === s);

function useHashTab(): [TabId, (t: TabId) => void] {
  const read = (): TabId => {
    const h = window.location.hash.replace('#', '');
    return isTab(h) ? h : 'overview';
  };
  const [tab, setTab] = useState<TabId>(read);
  useEffect(() => {
    const onHash = () => setTab(read());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const go = useCallback((t: TabId) => {
    window.location.hash = t;
  }, []);
  return [tab, go];
}

function Shell() {
  const { user, isAdmin, logout, ready } = useAuth();
  const { boilers, error, serverNow } = useData();
  const [dark, toggleTheme] = useTheme();
  const [tab, go] = useHashTab();
  const [loginOpen, setLoginOpen] = useState(false);

  const openAlerts = boilers.reduce((n, b) => n + b.openAlertsCount, 0);
  const items = NAV.filter((n) => !n.adminOnly || isAdmin);
  // Người không phải Admin mở thẳng #admin: đưa về Tổng quan thay vì hiện trang trống
  const active: TabId = tab === 'admin' && !isAdmin ? 'overview' : tab;

  useEffect(() => {
    document.title = `${NAV.find((n) => n.id === active)?.label ?? 'Giám sát'} · Giám sát khí thải Autoflame`;
  }, [active]);

  const page = {
    overview: <OverviewPage go={go} />,
    live: <LivePage />,
    history: <HistoryPage />,
    alerts: <AlertsPage />,
    reports: <ReportsPage />,
    devices: <DevicesPage />,
    admin: <AdminPage />,
  }[active];

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[232px_1fr]">
      {/* Thanh điều hướng: cột dọc trên máy tính, dải ngang trên điện thoại */}
      <aside className="no-print border-b border-line bg-panel lg:sticky lg:top-0 lg:h-screen lg:border-b-0 lg:border-r">
        <div className="flex items-center gap-2.5 px-4 py-3 lg:py-5">
          <span className="grid size-8 place-items-center rounded bg-flame text-white dark:text-[#06131d]"><Flame className="size-4" aria-hidden /></span>
          <div className="min-w-0 leading-tight">
            <p className="truncate text-sm font-semibold">Giám sát khí thải</p>
            <p className="truncate text-xs text-ink-3">Autoflame Mk8 · EGA EVO</p>
          </div>
          <div className="ml-auto flex items-center gap-1 lg:hidden">
            <button onClick={toggleTheme} aria-label={dark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'} className="rounded p-2 text-ink-2 hover:bg-line-2">
              {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </button>
            {user ? (
              <button onClick={() => void logout()} aria-label="Đăng xuất" className="rounded p-2 text-ink-2 hover:bg-line-2"><LogOut className="size-4" /></button>
            ) : (
              <button onClick={() => setLoginOpen(true)} aria-label="Đăng nhập" className="rounded p-2 text-ink-2 hover:bg-line-2"><LogIn className="size-4" /></button>
            )}
          </div>
        </div>

        <nav aria-label="Phân hệ" className="flex gap-1 overflow-x-auto px-2 pb-2 lg:flex-col lg:overflow-visible lg:pb-0">
          {items.map((n) => {
            const Icon = n.icon;
            const current = n.id === active;
            return (
              <a
                key={n.id}
                href={`#${n.id}`}
                aria-current={current ? 'page' : undefined}
                className={cx(
                  'flex shrink-0 items-center gap-2.5 rounded px-3 py-2 text-sm transition-colors',
                  current ? 'bg-flame-soft font-medium text-flame' : 'text-ink-2 hover:bg-line-2 hover:text-ink'
                )}
              >
                <Icon className="size-4" aria-hidden />
                <span className="whitespace-nowrap">{n.label}</span>
                {n.id === 'alerts' && openAlerts > 0 && (
                  <span className="num ml-auto rounded bg-crit px-1.5 text-xs text-white dark:text-[#1d0608]" aria-label={`${openAlerts} cảnh báo đang mở`}>{openAlerts}</span>
                )}
              </a>
            );
          })}
        </nav>

        <div className="mt-auto hidden border-t border-line-2 p-3 lg:absolute lg:inset-x-0 lg:bottom-0 lg:block">
          <p className="num mb-2 px-1 text-xs text-ink-3">{fmtClock(serverNow, true)} · giờ máy chủ</p>
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              {user ? (
                <>
                  <p className="truncate text-sm font-medium">{user.fullName}</p>
                  <p className="text-xs text-ink-3">{{ ADMIN: 'Quản trị', OPERATOR: 'Vận hành', VIEWER: 'Chỉ xem' }[user.role]}</p>
                </>
              ) : (
                <p className="text-xs text-ink-3">{ready ? 'Đang xem ở chế độ chỉ đọc' : ''}</p>
              )}
            </div>
            <button onClick={toggleTheme} aria-label={dark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'} className="rounded p-2 text-ink-2 hover:bg-line-2">
              {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </button>
            {user ? (
              <button onClick={() => void logout()} aria-label="Đăng xuất" className="rounded p-2 text-ink-2 hover:bg-line-2"><LogOut className="size-4" /></button>
            ) : (
              <button onClick={() => setLoginOpen(true)} aria-label="Đăng nhập" className="rounded p-2 text-ink-2 hover:bg-line-2"><LogIn className="size-4" /></button>
            )}
          </div>
        </div>
      </aside>

      <main className="min-w-0 px-4 py-5 sm:px-6 lg:px-8 lg:py-7">
        {error && boilers.length === 0 && (
          <div className="mb-4"><Pill tone="crit" dot>Không tải được dữ liệu từ máy chủ: {error}</Pill></div>
        )}
        <Suspense fallback={<Loading />}>{page}</Suspense>
      </main>

      <AuthModal open={loginOpen} onClose={() => setLoginOpen(false)} />
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <DataProvider>
          <Shell />
        </DataProvider>
      </AuthProvider>
    </ToastProvider>
  );
}
