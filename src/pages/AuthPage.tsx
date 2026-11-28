import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api, extractApiError } from '../api/client';
import { roleHomeRoute, useAuth } from '../context/AuthContext';

export function AuthPage() {
  const { isAuthenticated, user, login, register, bootstrapAdmin } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const requestedFrom = (location.state as { from?: string } | null)?.from;

  const [tab, setTab] = useState<'login' | 'register' | 'admin-setup'>('login');
  const [adminStatus, setAdminStatus] = useState<{ adminClaimed: boolean; envPasscodeConfigured: boolean }>({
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

  useEffect(() => {
    if (isAuthenticated && user) {
      navigate(user.role === 'CUSTOMER' ? requestedFrom || '/' : roleHomeRoute(user.role), { replace: true });
    }
  }, [isAuthenticated, user, navigate, requestedFrom]);

  useEffect(() => {
    api
      .get('/users/admin-status')
      .then((res) => {
        setAdminStatus(res.data);
      })
      .catch(() => {
        // Ignore if status check fails
      });
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (tab === 'login') {
        const loggedUser = await login(email, password);
        if (loggedUser.role === 'CUSTOMER') {
          navigate(requestedFrom || '/');
        } else {
          navigate(roleHomeRoute(loggedUser.role));
        }
      } else if (tab === 'register') {
        await register(name, email, password, phone);
        navigate(requestedFrom || '/');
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
    <div className="max-w-md mx-auto px-4 sm:px-6 py-12 sm:py-14">
      <div className="border border-[#DCEAED] rounded-2xl bg-white p-6 sm:p-7 shadow-sm">
        <h1 className="font-display text-2xl font-bold text-[#02475B]">Apothecary Express Account</h1>
        <p className="text-xs text-slate-600 mt-1">
          Role-based JWT portal for patients, clinics, suppliers, pharmacists, warehouse managers, and delivery partners.
        </p>

        {/* Segmented Auth Tabs */}
        <div className="mt-6 grid grid-cols-2 sm:grid-cols-3 gap-1 p-1 bg-[#F3F8F9] border border-[#DCEAED] rounded-xl">
          <button
            type="button"
            onClick={() => {
              setTab('login');
              setError(null);
            }}
            className={`py-2 px-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              tab === 'login' ? 'bg-white text-[#02475B] shadow-sm' : 'text-slate-600 hover:text-[#02475B]'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('register');
              setError(null);
            }}
            className={`py-2 px-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              tab === 'register' ? 'bg-white text-[#02475B] shadow-sm' : 'text-slate-600 hover:text-[#02475B]'
            }`}
          >
            Register
          </button>
          {!adminStatus.adminClaimed && (
            <button
              type="button"
              onClick={() => {
                setTab('admin-setup');
                setError(null);
              }}
              className={`col-span-2 sm:col-span-1 py-2 px-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                tab === 'admin-setup' ? 'bg-white text-[#02475B] shadow-sm' : 'text-[#0F6E6E] hover:text-[#02475B]'
              }`}
            >
              Claim Admin
            </button>
          )}
        </div>

        {tab === 'admin-setup' && (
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

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {(tab === 'register' || tab === 'admin-setup') && (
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

          {tab === 'register' && (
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

          {tab === 'admin-setup' && adminStatus.envPasscodeConfigured && (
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
              : tab === 'login'
                ? 'Sign In'
                : tab === 'register'
                  ? 'Create Customer Account'
                  : 'Claim Administrator Account'}
          </button>
        </form>
      </div>
    </div>
  );
}
