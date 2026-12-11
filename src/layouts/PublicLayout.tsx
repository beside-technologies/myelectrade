import React, { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate, useSearchParams } from 'react-router-dom';
import { Menu, Search, ShoppingBag, User, X } from 'lucide-react';
import { BrandLogo } from '../components/ui/BrandLogo.tsx';
import { ThemeSwitcher } from '../components/ui/ThemeSwitcher.tsx';
import { Button } from '../components/ui/Button.tsx';
import { CartDrawer } from '../components/store/CartDrawer.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { useCart } from '../context/CartContext.tsx';
import { formatNairaFromKobo } from '../lib/money.ts';
import { triggerOpenCookieSettings } from '../lib/cookieConsent.ts';

const STORE_CATEGORIES = [
  { to: '/catalog', label: 'All Stock', cat: '' },
  { to: '/catalog?category=smartphones', label: 'Smartphones', cat: 'smartphones' },
  { to: '/catalog?category=laptops', label: 'Laptops', cat: 'laptops' },
  { to: '/catalog?category=tablets', label: 'Tablets', cat: 'tablets' },
  { to: '/catalog?category=accessories', label: 'Accessories', cat: 'accessories' },
];

export const PublicLayout: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [menuOpen, setMenuOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [headerQuery, setHeaderQuery] = useState(() => searchParams.get('q') ?? '');
  const { user, isStaff } = useAuth();
  const { summary } = useCart();

  const handleHeaderSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = headerQuery.trim();
    navigate(q ? `/catalog?q=${encodeURIComponent(q)}` : '/catalog');
    setMenuOpen(false);
  };

  return (
    <div className="flex min-h-screen flex-col bg-bg text-ink">
      {/* Top Utility Bar */}
      <div className="border-b border-inverse-border bg-inverse-bg text-inverse-ink">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-2 text-xs sm:px-6">
          <span className="text-inverse-muted">
            Wholesale electronics across Nigeria. Same-day pickup and nationwide delivery.
          </span>
          <div className="hidden items-center gap-5 sm:flex">
            <Link to="/group-buy" className="text-inverse-muted transition-colors hover:text-inverse-ink">
              Group Buy (1-2 Units)
            </Link>
            <Link to="/guide" className="text-inverse-muted transition-colors hover:text-inverse-ink">
              Interactive Guide
            </Link>
            <Link to="/verify" className="text-inverse-muted transition-colors hover:text-inverse-ink">
              Check IMEI
            </Link>
            <Link to="/warranty-policy" className="text-inverse-muted transition-colors hover:text-inverse-ink">
              Warranty
            </Link>
          </div>
        </div>
      </div>

      {/* Main E-Commerce Store Header */}
      <header className="sticky top-0 z-40 border-b border-line bg-bg/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <Link to="/" className="flex shrink-0 items-center" aria-label="MyElectrade Home">
            <BrandLogo className="h-7 w-auto" />
          </Link>

          {/* Center Live Product Search Bar */}
          <form onSubmit={handleHeaderSearch} className="hidden max-w-xl flex-1 md:block">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                type="search"
                value={headerQuery}
                onChange={(e) => setHeaderQuery(e.target.value)}
                placeholder="Search iPhone, Samsung Galaxy, MacBook, iPad, chargers..."
                className="h-10 w-full rounded-full border border-line-strong bg-surface-soft pl-10 pr-24 text-sm text-ink placeholder:text-ink-muted/75 transition-colors hover:border-ink-muted/50 focus:bg-surface"
              />
              <button
                type="submit"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-full bg-brand px-3.5 py-1.5 text-xs font-medium text-brand-ink transition-colors hover:bg-brand-hover"
              >
                Search
              </button>
            </div>
          </form>

          {/* Right Store Actions */}
          <div className="hidden items-center gap-2.5 lg:flex">
            <ThemeSwitcher compact />

            {isStaff && (
              <Link to="/admin">
                <Button variant="secondary" size="sm" className="whitespace-nowrap">
                  Admin Console
                </Button>
              </Link>
            )}

            <Link to={user ? '/app' : '/app/sign-in'}>
              <Button variant="secondary" size="sm" className="whitespace-nowrap">
                <User className="h-4 w-4" />
                <span>{user ? 'Account' : 'Sign In'}</span>
              </Button>
            </Link>

            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-lg bg-brand px-3.5 text-xs font-medium text-brand-ink shadow-sm transition-colors hover:bg-brand-hover"
            >
              <ShoppingBag className="h-4 w-4" />
              <span>
                {summary.totalUnits > 0
                  ? `${summary.totalUnits} (${formatNairaFromKobo(summary.subtotalKobo)})`
                  : 'Cart'}
              </span>
            </button>
          </div>

          {/* Mobile Header Controls */}
          <div className="flex items-center gap-2 lg:hidden">
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              aria-label="Open wholesale cart"
              className="relative inline-flex items-center justify-center rounded-lg border border-line bg-surface p-2 text-ink"
            >
              <ShoppingBag className="h-4 w-4" />
              {summary.totalUnits > 0 && (
                <span className="font-mono-tabular absolute -right-1.5 -top-1.5 rounded-full bg-accent px-1.5 text-[10px] font-semibold text-white">
                  {summary.totalUnits}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              aria-expanded={menuOpen}
              aria-label="Toggle menu"
              className="inline-flex items-center justify-center rounded-lg border border-line bg-surface p-2 text-ink"
            >
              {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Clean Category Strip */}
        <div className="hidden border-t border-line bg-surface-soft/70 md:block">
          <div className="mx-auto flex max-w-7xl items-center justify-between px-4 sm:px-6">
            <nav className="flex items-center gap-1" aria-label="Store categories">
              {STORE_CATEGORIES.map((item) => (
                <Link
                  key={item.label}
                  to={item.to}
                  className="px-3.5 py-2.5 text-xs font-medium text-ink-muted transition-colors hover:text-ink"
                >
                  {item.label}
                </Link>
              ))}
            </nav>
            <div className="flex items-center gap-5">
              <NavLink
                to="/group-buy"
                className={({ isActive }) =>
                  `py-2.5 text-xs font-medium transition-colors ${
                    isActive ? 'text-accent' : 'text-ink-muted hover:text-ink'
                  }`
                }
              >
                Group Buy
              </NavLink>
              <NavLink
                to="/guide"
                className={({ isActive }) =>
                  `py-2.5 text-xs font-medium transition-colors ${
                    isActive ? 'text-accent' : 'text-ink-muted hover:text-ink'
                  }`
                }
              >
                How to Order Guide
              </NavLink>
              <NavLink
                to="/verify"
                className={({ isActive }) =>
                  `py-2.5 text-xs font-medium transition-colors ${
                    isActive ? 'text-accent' : 'text-ink-muted hover:text-ink'
                  }`
                }
              >
                Check Device IMEI
              </NavLink>
            </div>
          </div>
        </div>

        {/* Mobile Drawer */}
        {menuOpen && (
          <div className="space-y-4 border-t border-line bg-surface px-4 py-4 lg:hidden">
            <form onSubmit={handleHeaderSearch} className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                type="search"
                value={headerQuery}
                onChange={(e) => setHeaderQuery(e.target.value)}
                placeholder="Search phones, laptops, tablets..."
                className="h-10 w-full rounded-lg border border-line-strong bg-surface-soft pl-9 pr-3 text-sm"
              />
            </form>
            <nav className="grid grid-cols-2 gap-1.5">
              {STORE_CATEGORIES.map((item) => (
                <Link
                  key={item.label}
                  to={item.to}
                  onClick={() => setMenuOpen(false)}
                  className="rounded-lg border border-line bg-surface-soft px-3 py-2 text-sm font-medium text-ink"
                >
                  {item.label}
                </Link>
              ))}
              <Link
                to="/verify"
                onClick={() => setMenuOpen(false)}
                className="rounded-lg border border-line bg-surface-soft px-3 py-2 text-sm font-medium text-ink"
              >
                Verify IMEI
              </Link>
              <Link
                to="/group-buy"
                onClick={() => setMenuOpen(false)}
                className="rounded-lg border border-accent/30 bg-tint px-3 py-2 text-sm font-semibold text-accent"
              >
                Group Buy
              </Link>
              <Link
                to="/guide"
                onClick={() => setMenuOpen(false)}
                className="rounded-lg border border-line bg-surface-soft px-3 py-2 text-sm font-medium text-ink"
              >
                Buyer Guide
              </Link>
            </nav>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
              <ThemeSwitcher />
              <div className="flex items-center gap-2">
                {isStaff && (
                  <Link to="/admin" onClick={() => setMenuOpen(false)}>
                    <Button variant="secondary" size="sm">
                      Admin
                    </Button>
                  </Link>
                )}
                <Link to={user ? '/app' : '/app/sign-in'} onClick={() => setMenuOpen(false)}>
                  <Button size="sm">{user ? 'My Account' : 'Sign In'}</Button>
                </Link>
              </div>
            </div>
          </div>
        )}
      </header>

      <main className="flex-1">
        <Outlet />
      </main>

      <CartDrawer open={cartOpen} onClose={() => setCartOpen(false)} />

      <footer className="border-t border-inverse-border bg-inverse-bg text-inverse-ink">
        <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-4">
          <div className="md:col-span-2">
            <BrandLogo tone="dark" className="h-7 w-auto" />
            <p className="mt-4 max-w-md text-sm leading-relaxed text-inverse-muted">
              Wholesale smartphones, laptops, tablets, and accessories for resellers and businesses
              across Nigeria. Tested devices, clear condition grades, and direct bank transfer with
              no card fees.
            </p>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-inverse-muted">
              Store
            </h3>
            <ul className="mt-3 space-y-2 text-sm text-inverse-muted">
              <li>
                <Link to="/catalog?category=smartphones" className="hover:text-inverse-ink">
                  Smartphones
                </Link>
              </li>
              <li>
                <Link to="/catalog?category=laptops" className="hover:text-inverse-ink">
                  Laptops
                </Link>
              </li>
              <li>
                <Link to="/catalog?category=tablets" className="hover:text-inverse-ink">
                  Tablets
                </Link>
              </li>
              <li>
                <Link to="/catalog?category=accessories" className="hover:text-inverse-ink">
                  Accessories
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-inverse-muted">
              Account &amp; Policies
            </h3>
            <ul className="mt-3 space-y-2 text-sm text-inverse-muted">
              <li>
                <Link to="/group-buy" className="hover:text-inverse-ink">
                  Group Buy (1-2 Units)
                </Link>
              </li>
              <li>
                <Link to="/guide" className="hover:text-inverse-ink">
                  Interactive Buyer Guide
                </Link>
              </li>
              <li>
                <Link to="/verify" className="hover:text-inverse-ink">
                  Verify Device IMEI
                </Link>
              </li>
              <li>
                <Link to="/warranty-policy" className="hover:text-inverse-ink">
                  Warranty Policy
                </Link>
              </li>
              <li>
                <Link to="/terms" className="hover:text-inverse-ink">
                  Wholesale Trade Terms
                </Link>
              </li>
              <li>
                <Link to="/privacy" className="hover:text-inverse-ink">
                  Privacy Notice
                </Link>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => triggerOpenCookieSettings()}
                  className="hover:text-inverse-ink"
                >
                  Cookie Preferences
                </button>
              </li>
            </ul>
          </div>
        </div>
        <div className="border-t border-inverse-border">
          <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-2 px-4 py-5 text-xs text-inverse-muted sm:flex-row sm:items-center sm:px-6">
            <span>MyElectrade Nigeria</span>
            <span>Tested devices with serial tracking and official invoices on every order.</span>
          </div>
        </div>
      </footer>
    </div>
  );
};
