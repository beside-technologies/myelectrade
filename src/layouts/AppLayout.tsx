import React, { useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Bell,
  BookOpen,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  PackageCheck,
  ShieldAlert,
  ShoppingCart,
  Store,
  UserCircle2,
  Users,
  X,
} from 'lucide-react';
import { BrandLogo } from '../components/ui/BrandLogo.tsx';
import { ThemeSwitcher } from '../components/ui/ThemeSwitcher.tsx';
import { getSupabaseClient } from '../lib/supabase.ts';
import { formatAccountType } from '../lib/formatLabels.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { useCart } from '../context/CartContext.tsx';

const DEALER_NAV = [
  { to: '/app', label: 'Overview', end: true, Icon: LayoutDashboard },
  { to: '/app/cart', label: 'Cart & Checkout', end: false, Icon: ShoppingCart },
  { to: '/app/orders', label: 'Orders & Transfers', end: false, Icon: PackageCheck },
  { to: '/app/messages', label: 'Messages', end: false, Icon: MessageSquare },
  { to: '/app/notifications', label: 'Notifications', end: false, Icon: Bell },
  { to: '/app/warranty', label: 'Warranty Claims', end: false, Icon: ShieldAlert },
  { to: '/app/account', label: 'Account & Verification', end: false, Icon: UserCircle2 },
];

export const AppLayout: React.FC = () => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const { user, profile, organization, isStaff, signOut } = useAuth();
  const { summary } = useCart();

  const { data: unreadCount = 0 } = useQuery<number>({
    queryKey: ['dealer-unread-notifications-count', user?.id],
    enabled: Boolean(user?.id),
    staleTime: 30_000,
    queryFn: async () => {
      const supabase = getSupabaseClient();
      if (!supabase) return 0;
      const { count } = await supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .is('read_at', null);
      return count ?? 0;
    },
  });

  return (
    <div className="flex min-h-screen bg-surface-soft text-ink dark:bg-bg">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden w-64 shrink-0 flex-col border-r border-line bg-surface lg:sticky lg:top-0 lg:flex lg:h-[100dvh] lg:overflow-hidden">
        <div className="shrink-0 border-b border-line px-5 py-5">
          <Link to="/" aria-label="MyElectrade Home">
            <BrandLogo className="h-6 w-auto" />
          </Link>
          <div className="mt-3 truncate text-sm font-semibold text-ink">
            {organization?.trading_name || organization?.legal_name || profile?.full_name || 'Buyer Account'}
          </div>
          <div className="truncate text-xs text-ink-muted">
            {formatAccountType(profile?.account_type)}
          </div>
        </div>

        <nav
          className="sidebar-scroll min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain p-3"
          aria-label="Account navigation"
        >
          {DEALER_NAV.map(({ to, label, end, Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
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
              {to === '/app/cart' && summary.totalUnits > 0 && (
                <span className="font-mono-tabular rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-white">
                  {summary.totalUnits}
                </span>
              )}
              {to === '/app/notifications' && unreadCount > 0 && (
                <span className="font-mono-tabular rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-white">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="shrink-0 space-y-2.5 border-t border-line p-4">
          <Link
            to="/catalog"
            className="flex h-9 items-center gap-2 rounded-lg border border-line-strong bg-surface-soft px-3 text-xs font-medium text-ink transition-colors hover:bg-surface-subtle"
          >
            <Store className="h-4 w-4 text-accent" />
            <span>Browse Live Catalog</span>
          </Link>
          <Link
            to="/group-buy"
            className="flex h-9 items-center gap-2 rounded-lg border border-line bg-surface px-3 text-xs font-medium text-ink-muted transition-colors hover:bg-surface-soft hover:text-ink"
          >
            <Users className="h-4 w-4 text-accent" />
            <span>Group Buy Pools</span>
          </Link>
          <Link
            to="/guide"
            className="flex h-9 items-center gap-2 rounded-lg border border-line bg-surface px-3 text-xs font-medium text-ink-muted transition-colors hover:bg-surface-soft hover:text-ink"
          >
            <BookOpen className="h-4 w-4 text-accent" />
            <span>Interactive Guide</span>
          </Link>
          {isStaff && (
            <Link
              to="/admin"
              className="flex h-9 items-center justify-center rounded-lg border border-accent/40 bg-tint px-3 text-xs font-semibold text-accent transition-colors hover:bg-tint/80"
            >
              Open Admin Console
            </Link>
          )}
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

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="no-print sticky top-0 z-30 lg:hidden">
          <header className="flex items-center justify-between border-b border-line bg-surface px-4 py-3">
            <Link to="/">
              <BrandLogo className="h-6 w-auto" />
            </Link>
            <div className="flex items-center gap-2">
              <Link
                to="/app/notifications"
                aria-label="Notifications"
                className="relative rounded-lg border border-line p-2 text-ink"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="font-mono-tabular absolute -right-1 -top-1 rounded-full bg-accent px-1.5 text-[10px] font-semibold text-white">
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                )}
              </Link>
              <ThemeSwitcher compact />
              <button
                type="button"
                onClick={() => setDrawerOpen((o) => !o)}
                aria-label="Toggle menu"
                className="rounded-lg border border-line p-2"
              >
                {drawerOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
              </button>
            </div>
          </header>

          {drawerOpen && (
            <div className="sidebar-scroll max-h-[calc(100dvh-4rem)] overflow-y-auto overscroll-contain border-b border-line bg-surface p-3 shadow-sm">
              <nav className="space-y-1">
                {DEALER_NAV.map(({ to, label, end, Icon }) => (
                  <NavLink
                    key={to}
                    to={to}
                    end={end}
                    onClick={() => setDrawerOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium ${
                        isActive ? 'bg-tint text-accent' : 'text-ink-muted'
                      }`
                    }
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="h-4 w-4" />
                      <span>{label}</span>
                    </span>
                    {to === '/app/notifications' && unreadCount > 0 && (
                      <span className="font-mono-tabular rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-white">
                        {unreadCount}
                      </span>
                    )}
                  </NavLink>
                ))}
                <Link
                  to="/group-buy"
                  onClick={() => setDrawerOpen(false)}
                  className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-ink-muted hover:bg-surface-soft hover:text-ink"
                >
                  <Users className="h-4 w-4 text-accent" />
                  <span>Group Buy Pools</span>
                </Link>
                <Link
                  to="/guide"
                  onClick={() => setDrawerOpen(false)}
                  className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-ink-muted hover:bg-surface-soft hover:text-ink"
                >
                  <BookOpen className="h-4 w-4 text-accent" />
                  <span>Interactive Guide</span>
                </Link>
                {isStaff && (
                  <Link
                    to="/admin"
                    onClick={() => setDrawerOpen(false)}
                    className="block rounded-lg bg-tint px-3 py-2 text-sm font-semibold text-accent"
                  >
                    Open Admin Console
                  </Link>
                )}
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
