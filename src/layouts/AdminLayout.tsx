import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  BarChart3,
  BookOpen,
  Boxes,
  Building2,
  ClipboardList,
  Landmark,
  LayoutDashboard,
  Lock,
  LogOut,
  Megaphone,
  Menu,
  MessageSquare,
  PackageSearch,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { BrandLogo } from '../components/ui/BrandLogo.tsx';
import { ThemeSwitcher } from '../components/ui/ThemeSwitcher.tsx';
import { Button } from '../components/ui/Button.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { getSupabaseClient } from '../lib/supabase.ts';
import { ROLE_TEMPLATES } from '../lib/rbac.ts';

const ADMIN_IDLE_TIMEOUT_MS = 30 * 60 * 1000;

interface AdminNavItem {
  to: string;
  label: string;
  end?: boolean;
  anyPermissions?: string[];
  Icon: React.FC<{ className?: string }>;
}

const ADMIN_NAV_ITEMS: AdminNavItem[] = [
  { to: '/admin', label: 'Overview', end: true, Icon: LayoutDashboard },
  {
    to: '/admin/analytics',
    label: 'Accounting & Expenses',
    Icon: BarChart3,
  },
  {
    to: '/admin/marketing',
    label: 'Marketing & Broadcasts',
    anyPermissions: ['crm:marketing:manage', 'security:audit:read'],
    Icon: Megaphone,
  },
  { to: '/admin/catalog', label: 'Catalog & Pricing', anyPermissions: ['catalog:product:read', 'catalog:fx:read'], Icon: PackageSearch },
  { to: '/admin/procurement', label: 'Procurement & Stock In', anyPermissions: ['wms:inventory:read', 'procurement:po:read'], Icon: ClipboardList },
  { to: '/admin/wms', label: 'Warehouse & Dispatch', anyPermissions: ['wms:inventory:read', 'wms:dispatch:handover'], Icon: Boxes },
  { to: '/admin/payments', label: 'Orders & Finance', anyPermissions: ['finance:invoice:read', 'orders:order:read'], Icon: Landmark },
  { to: '/admin/crm', label: 'Clients, KYB & Warranty', anyPermissions: ['crm:dealer:read', 'qa:rma:review'], Icon: Users },
  { to: '/admin/messages', label: 'Support Inbox', anyPermissions: ['crm:support:reply', 'crm:dealer:read', 'orders:order:read'], Icon: MessageSquare },
  { to: '/admin/security', label: 'Staff & Settings', anyPermissions: ['security:audit:read', 'security:rbac:read', 'security:rbac:manage'], Icon: ShieldCheck },
  { to: '/admin/guide', label: 'Role & ERP Guide', Icon: BookOpen },
];

export const AdminLayout: React.FC = () => {
  const { staffMember, staffRoles, hasPermission, signOut } = useAuth();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sessionLocked, setSessionLocked] = useState(false);
  const timerRef = useRef<number | null>(null);

  const { data: openThreadsCount = 0 } = useQuery<number>({
    queryKey: ['admin-open-threads-count'],
    enabled:
      hasPermission('crm:support:reply') ||
      hasPermission('crm:dealer:read') ||
      hasPermission('orders:order:read'),
    refetchInterval: 45_000,
    queryFn: async () => {
      const supabase = getSupabaseClient();
      if (!supabase) return 0;
      const { count } = await supabase
        .from('support_threads')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'open');
      return count ?? 0;
    },
  });

  useEffect(() => {
    const resetTimer = () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        setSessionLocked(true);
      }, ADMIN_IDLE_TIMEOUT_MS);
    };

    const events = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'] as const;
    events.forEach((evt) => window.addEventListener(evt, resetTimer, { passive: true }));
    resetTimer();

    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      events.forEach((evt) => window.removeEventListener(evt, resetTimer));
    };
  }, []);

  const visibleNav = ADMIN_NAV_ITEMS.filter(
    (item) =>
      !item.anyPermissions ||
      item.anyPermissions.length === 0 ||
      item.anyPermissions.some((p) => hasPermission(p))
  );

  const primaryRoleLabel = staffRoles[0] ? ROLE_TEMPLATES[staffRoles[0]]?.label || staffRoles[0] : 'Staff';

  if (sessionLocked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface-soft px-4 dark:bg-bg">
        <div className="max-w-md rounded-xl border border-line bg-surface p-8 text-center shadow-card">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-tint text-accent">
            <Lock className="h-5 w-5" />
          </div>
          <h1 className="mt-4 text-xl font-bold text-ink">Session Locked for Security</h1>
          <p className="mt-2 text-sm text-ink-muted">
            Admin sessions automatically lock after 30 minutes of inactivity. Sign in again to
            continue.
          </p>
          <div className="mt-6 flex justify-center">
            <Button onClick={() => void signOut()}>Sign In Again</Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-surface-soft text-ink dark:bg-bg">
      <aside className="no-print hidden w-64 shrink-0 flex-col border-r border-line bg-surface lg:sticky lg:top-0 lg:flex lg:h-[100dvh] lg:overflow-hidden">
        <div className="shrink-0 border-b border-line px-5 py-5">
          <Link to="/admin">
            <BrandLogo className="h-6 w-auto" />
          </Link>
          <div className="mt-3 truncate text-sm font-semibold text-ink">{primaryRoleLabel}</div>
          <div className="font-mono-tabular text-xs text-ink-muted">
            {staffMember?.staff_code || 'STAFF'}
          </div>
        </div>

        <nav
          className="sidebar-scroll min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain p-3"
          aria-label="Admin navigation"
        >
          {visibleNav.map(({ to, label, end, Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-tint text-accent'
                    : 'text-ink-muted hover:bg-surface-soft hover:text-ink'
                }`
              }
            >
              <span className="flex items-center gap-2.5">
                <Icon className="h-4 w-4 shrink-0" />
                <span>{label}</span>
              </span>
              {to === '/admin/messages' && openThreadsCount > 0 && (
                <span className="font-mono-tabular rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-white">
                  {openThreadsCount > 99 ? '99+' : openThreadsCount}
                </span>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="shrink-0 space-y-2.5 border-t border-line p-4">
          <Link
            to="/app"
            className="flex h-9 items-center gap-2 rounded-lg border border-line-strong bg-surface-soft px-3 text-xs font-medium text-ink transition-colors hover:bg-surface-subtle"
          >
            <Building2 className="h-4 w-4 text-accent" />
            <span>Switch to Dealer Portal</span>
          </Link>
          <div className="flex items-center justify-between pt-1">
            <ThemeSwitcher compact />
            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-ink-muted hover:bg-surface-soft hover:text-ink"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="no-print sticky top-0 z-30 lg:hidden">
          <header className="flex items-center justify-between border-b border-line bg-surface px-4 py-3">
            <Link to="/admin">
              <BrandLogo className="h-6 w-auto" />
            </Link>
            <div className="flex items-center gap-2">
              <ThemeSwitcher compact />
              <button
                type="button"
                onClick={() => setDrawerOpen((o) => !o)}
                aria-label="Toggle admin menu"
                className="rounded-lg border border-line p-2"
              >
                {drawerOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
              </button>
            </div>
          </header>

          {drawerOpen && (
            <div className="sidebar-scroll max-h-[calc(100dvh-4rem)] overflow-y-auto overscroll-contain border-b border-line bg-surface p-3 shadow-sm">
              <nav className="space-y-1">
                {visibleNav.map(({ to, label, end, Icon }) => (
                  <NavLink
                    key={to}
                    to={to}
                    end={end}
                    onClick={() => setDrawerOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm font-medium ${
                        isActive ? 'bg-tint text-accent' : 'text-ink-muted'
                      }`
                    }
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="h-4 w-4" />
                      <span>{label}</span>
                    </span>
                    {to === '/admin/messages' && openThreadsCount > 0 && (
                      <span className="font-mono-tabular rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-white">
                        {openThreadsCount > 99 ? '99+' : openThreadsCount}
                      </span>
                    )}
                  </NavLink>
                ))}
                <Link
                  to="/app"
                  onClick={() => setDrawerOpen(false)}
                  className="mt-2 flex items-center gap-2.5 rounded-lg border border-line bg-surface-soft px-3 py-2 text-sm font-medium text-ink"
                >
                  <Building2 className="h-4 w-4 text-accent" />
                  <span>Switch to Dealer Portal</span>
                </Link>
                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-red-600"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Sign Out</span>
                </button>
              </nav>
            </div>
          )}
        </div>

        <main className="flex-1 p-5 sm:p-7 lg:p-9">
          <Outlet />
        </main>
      </div>
    </div>
  );
};
