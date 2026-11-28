import { Lock, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api, extractApiError } from '../api/client';
import { roleHomeRoute, useAuth } from '../context/AuthContext';

export function AuthModal() {
  const {
    isAuthenticated,
    authModalOpen,
    authModalTab,
    pendingRedirect,
    setAuthModalTab,
    closeAuthModal,
    login,
    register,
    bootstrapAdmin,
  } = useAuth();

  const navigate = useNavigate();
  const location = useLocation();

  const [adminStatus, setAdminStatus] = useState<{
    adminClaimed: boolean;
    envPasscodeConfigured: boolean;
  }>({
    adminClaimed: true,
    envPasscodeConfigured: false,
  });

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [passcode, setPasscode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const shouldShow = !isAuthenticated && authModalOpen && location.pathname !== '/auth';

  useEffect(() => {
    if (!shouldShow) return;
    api
      .get('/users/admin-status')
      .then((res) => {
        setAdminStatus(res.data);
      })
      .catch(() => {
        // Ignore status check errors
      });
  }, [shouldShow]);

  useEffect(() => {
    if (!shouldShow) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeAuthModal();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [shouldShow, closeAuthModal]);

  if (!shouldShow) {
    return null;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (authModalTab === 'login') {
        const loggedUser = await login(email, password);
        if (loggedUser.role === 'CUSTOMER') {
          navigate(pendingRedirect || '/');
        } else {
          navigate(roleHomeRoute(loggedUser.role));
        }
      } else if (authModalTab === 'register') {
        await register(name, email, password, phone);
        navigate(pendingRedirect || '/');
      } else {
        await bootstrapAdmin(name, email, password, passcode || undefined);
        navigate('/admin');
      }
    } catch (err) {
      setError(extractApiError(err, 'Authentication failed.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#02475B]/60 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={closeAuthModal}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-[#DCEAED] bg-white shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Apollo Clinical Header */}
        <div className="bg-[#02475B] px-5 sm:px-6 py-4 flex items-start justify-between gap-4 text-white shrink-0">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-white/10 border border-white/15 flex items-center justify-center shrink-0 mt-0.5">
              <Lock className="w-4 h-4 text-[#FC9918]" />
            </div>
            <div>
              <h2 id="auth-modal-title" className="font-display text-lg font-bold text-white leading-tight">
                Sign In or Sign Up
              </h2>
              <p className="text-xs text-slate-200 mt-0.5">
                Authenticate first to access Catalog, Track Order, Cart, and Account.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeAuthModal}
            aria-label="Close sign in popup"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-white/80 hover:text-white hover:bg-white/10 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 sm:p-6 overflow-y-auto">
          {/* Segmented Auth Tabs */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1 p-1 bg-[#F3F8F9] border border-[#DCEAED] rounded-xl">
            <button
              type="button"
              onClick={() => {
                setAuthModalTab('login');
                setError(null);
              }}
              className={`py-2 px-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                authModalTab === 'login' ? 'bg-white text-[#02475B] shadow-sm' : 'text-slate-600 hover:text-[#02475B]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthModalTab('register');
                setError(null);
              }}
              className={`py-2 px-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                authModalTab === 'register'
                  ? 'bg-white text-[#02475B] shadow-sm'
                  : 'text-slate-600 hover:text-[#02475B]'
              }`}
            >
              Sign Up
            </button>
            {!adminStatus.adminClaimed && (
              <button
                type="button"
                onClick={() => {
                  setAuthModalTab('admin-setup');
                  setError(null);
                }}
                className={`col-span-2 sm:col-span-1 py-2 px-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  authModalTab === 'admin-setup'
                    ? 'bg-white text-[#02475B] shadow-sm'
                    : 'text-[#0F6E6E] hover:text-[#02475B]'
                }`}
              >
                Claim Admin
              </button>
            )}
          </div>

          {authModalTab === 'admin-setup' && (
            <div className="mt-4 p-3.5 rounded-xl bg-[#EBF5F6] border border-[#DCEAED] text-xs text-[#02475B] leading-relaxed">
              First-run setup: Create the primary Administrator account for this instance. Once claimed,
              this setup locks automatically and staff/supplier/delivery accounts can be created in the Admin Console.
            </div>
          )}

          {error && (
            <div className="mt-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
            {(authModalTab === 'register' || authModalTab === 'admin-setup') && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Full Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Dr. Jordan Mercer"
                  className="w-full h-11 px-3 text-sm border border-[#DCEAED] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F6E6E]"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Email Address</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@hospital.org"
                className="w-full h-11 px-3 text-sm border border-[#DCEAED] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F6E6E]"
              />
            </div>

            {authModalTab === 'register' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Unique Phone Number (min 7 digits)
                </label>
                <input
                  type="tel"
                  required
                  minLength={7}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+1-415-555-0192"
                  className="w-full h-11 px-3 text-sm border border-[#DCEAED] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F6E6E]"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Password (min 8 chars)</label>
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full h-11 px-3 text-sm border border-[#DCEAED] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F6E6E]"
              />
            </div>

            {authModalTab === 'admin-setup' && adminStatus.envPasscodeConfigured && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Server Admin Passcode</label>
                <input
                  type="password"
                  required
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  className="w-full h-11 px-3 text-sm border border-[#DCEAED] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F6E6E]"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 text-sm font-semibold text-white bg-[#02475B] hover:bg-[#0F6E6E] disabled:bg-slate-400 rounded-xl transition-colors"
            >
              {submitting
                ? 'Authenticating...'
                : authModalTab === 'login'
                  ? 'Sign In & Unlock Pharmacy'
                  : authModalTab === 'register'
                    ? 'Sign Up & Unlock Pharmacy'
                    : 'Claim Administrator Account'}
            </button>
          </form>

          <p className="mt-4 text-center text-xs text-slate-500">
            {authModalTab === 'login' ? (
              <>
                New to Apothecary Express?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setAuthModalTab('register');
                    setError(null);
                  }}
                  className="font-semibold text-[#0F6E6E] hover:text-[#02475B] underline"
                >
                  Create an account
                </button>
              </>
            ) : (
              <>
                Already registered?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setAuthModalTab('login');
                    setError(null);
                  }}
                  className="font-semibold text-[#0F6E6E] hover:text-[#02475B] underline"
                >
                  Sign in instead
                </button>
              </>
            )}
          </p>
        </div>
      </div>
    </div>
  );
}
