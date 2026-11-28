import { Menu, X } from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { roleHomeRoute, roleLabel, useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';

export function Navbar() {
  const { isAuthenticated, user, openAuthModal } = useAuth();
  const { totalItems, lastAddedMessage } = useCart();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);

  const isActive = (path: string) =>
    location.pathname === path || (path !== '/' && location.pathname.startsWith(path));

  const primaryAction =
    isAuthenticated && user
      ? {
          to: roleHomeRoute(user.role),
          label: user.role === 'CUSTOMER' ? user.name.split(' ')[0] || 'My Profile' : roleLabel(user.role),
        }
      : null;

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-[#DCEAED] shadow-[0_1px_2px_rgba(2,71,91,0.04)]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-8">
        {/* Zone 1: Single text element wordmark with Apollo-styled clinical emblem */}
        <Link
          to="/"
          className="inline-flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-[#02475B] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F6E6E] rounded"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 28 28"
            className="w-7 h-7 shrink-0"
            fill="none"
          >
            <rect width="28" height="28" rx="7" fill="#02475B" />
            <path d="M14 6.5V21.5M6.5 14H21.5" stroke="#FC9918" strokeWidth="2.8" strokeLinecap="round" />
            <circle cx="14" cy="14" r="2.2" fill="#FFFFFF" />
          </svg>
          <span>Apothecary Express</span>
        </Link>

        {/* Zone 2: Only visible once user is authenticated */}
        {isAuthenticated ? (
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <Link
              to="/catalog"
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                isActive('/catalog') || isActive('/medicines')
                  ? 'text-[#02475B] border-[#FC9918] font-semibold'
                  : 'border-transparent hover:text-[#02475B] hover:border-[#DCEAED]'
              }`}
            >
              Catalog
            </Link>
            <Link
              to="/track"
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                isActive('/track') || isActive('/orders')
                  ? 'text-[#02475B] border-[#FC9918] font-semibold'
                  : 'border-transparent hover:text-[#02475B] hover:border-[#DCEAED]'
              }`}
            >
              Track Order
            </Link>
            <Link
              to="/cart"
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors tabular-nums ${
                isActive('/cart') || isActive('/checkout')
                  ? 'text-[#02475B] border-[#FC9918] font-semibold'
                  : 'border-transparent hover:text-[#02475B] hover:border-[#DCEAED]'
              }`}
            >
              Cart ({totalItems})
            </Link>
            <Link
              to="/profile"
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                isActive('/profile')
                  ? 'text-[#02475B] border-[#FC9918] font-semibold'
                  : 'border-transparent hover:text-[#02475B] hover:border-[#DCEAED]'
              }`}
            >
              Account
            </Link>
          </nav>
        ) : (
          <div className="hidden md:block" />
        )}

        {/* Zone 3: Auth buttons when logged out, primary portal button when signed in */}
        <div className="flex items-center gap-2.5 shrink-0">
          {isAuthenticated && primaryAction ? (
            <>
              <Link
                to={primaryAction.to}
                className="hidden md:inline-flex items-center justify-center px-4 py-2 text-xs font-semibold text-white bg-[#02475B] hover:bg-[#0F6E6E] rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F6E6E]"
              >
                {primaryAction.label}
              </Link>
              <button
                type="button"
                aria-label="Toggle navigation menu"
                aria-expanded={mobileOpen}
                onClick={() => setMobileOpen((v) => !v)}
                className="md:hidden min-h-[44px] min-w-[44px] flex items-center justify-center text-[#02475B] hover:bg-[#EBF5F6] rounded-lg transition-colors"
              >
                {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            </>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => openAuthModal('register')}
                className="hidden sm:inline-flex items-center justify-center px-3.5 py-2 text-xs font-semibold text-[#02475B] border border-[#DCEAED] hover:bg-[#EBF5F6] rounded-lg transition-colors whitespace-nowrap"
              >
                Sign Up
              </button>
              <button
                type="button"
                onClick={() => openAuthModal('login')}
                className="inline-flex items-center justify-center px-4 py-2 text-xs font-semibold text-white bg-[#02475B] hover:bg-[#0F6E6E] rounded-lg transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F6E6E]"
              >
                Sign In
              </button>
            </div>
          )}
        </div>
      </div>

      {isAuthenticated && lastAddedMessage && (
        <div className="bg-[#02475B] text-white text-xs font-medium py-2 px-4 text-center border-t border-white/10">
          {lastAddedMessage} —{' '}
          <Link to="/cart" className="underline text-[#FC9918] font-semibold ml-1">
            Review Cart
          </Link>
        </div>
      )}

      {isAuthenticated && mobileOpen && primaryAction && (
        <div className="md:hidden border-t border-[#DCEAED] bg-white px-4 py-4 flex flex-col gap-1.5 text-sm font-medium shadow-md">
          <Link
            to="/catalog"
            onClick={() => setMobileOpen(false)}
            className="py-2.5 px-3 rounded-lg text-slate-700 hover:bg-[#EBF5F6] hover:text-[#02475B]"
          >
            Catalog
          </Link>
          <Link
            to="/track"
            onClick={() => setMobileOpen(false)}
            className="py-2.5 px-3 rounded-lg text-slate-700 hover:bg-[#EBF5F6] hover:text-[#02475B]"
          >
            Track Order
          </Link>
          <Link
            to="/cart"
            onClick={() => setMobileOpen(false)}
            className="py-2.5 px-3 rounded-lg text-slate-700 hover:bg-[#EBF5F6] hover:text-[#02475B] tabular-nums"
          >
            Cart ({totalItems})
          </Link>
          <Link
            to="/profile"
            onClick={() => setMobileOpen(false)}
            className="py-2.5 px-3 rounded-lg text-slate-700 hover:bg-[#EBF5F6] hover:text-[#02475B]"
          >
            Account
          </Link>
          <Link
            to={primaryAction.to}
            onClick={() => setMobileOpen(false)}
            className="mt-2 py-3 px-4 text-center font-semibold text-white bg-[#02475B] hover:bg-[#0F6E6E] rounded-lg transition-colors"
          >
            {primaryAction.label}
          </Link>
        </div>
      )}
    </header>
  );
}
