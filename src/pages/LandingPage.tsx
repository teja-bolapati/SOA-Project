import {
  Activity,
  ArrowRight,
  FileCheck2,
  HeartPulse,
  Lock,
  Pill,
  Search,
  Shield,
  ShieldCheck,
  Snowflake,
  Thermometer,
  Wind,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { MedicineImage } from '../components/MedicineImage';
import { StockStatusLabel } from '../components/StatusText';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import type { Medicine } from '../types';

function categoryIcon(cat: string) {
  const lower = cat.toLowerCase();
  if (lower.includes('cardio') || lower.includes('heart')) return HeartPulse;
  if (lower.includes('endocrin') || lower.includes('diabet')) return Activity;
  if (lower.includes('respirat') || lower.includes('asthma')) return Wind;
  if (lower.includes('antibio') || lower.includes('infect')) return Shield;
  return Pill;
}

export function LandingPage() {
  const { isAuthenticated, openAuthModal } = useAuth();
  const [featured, setFeatured] = useState<Medicine[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(true);
  const { addItem } = useCart();
  const navigate = useNavigate();

  useEffect(() => {
    if (!isAuthenticated) {
      setFeatured([]);
      setCategories([]);
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    api
      .get<Medicine[]>('/medicines')
      .then((res) => {
        if (!active) return;
        setFeatured(res.data.slice(0, 6));
        setCategories(Array.from(new Set(res.data.map((m) => m.category))));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      openAuthModal('login');
      return;
    }
    navigate(`/catalog?q=${encodeURIComponent(searchTerm.trim())}`);
  };

  return (
    <div>
      {/* Apollo-Themed Hero Storefront Banner */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 sm:pt-8 pb-8">
        <div className="rounded-2xl bg-gradient-to-br from-[#02475B] via-[#03546A] to-[#0A6A6C] text-white p-6 sm:p-10 shadow-sm">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
            <div className="lg:col-span-7 flex flex-col justify-between">
              <div>
                <p className="text-xs sm:text-sm font-semibold text-[#FC9918]">
                  Smarter Pharmaceutical Supply. Safer Medicine Delivery.
                </p>
                <h1 className="mt-2.5 font-display text-3xl sm:text-4xl lg:text-[2.75rem] font-bold tracking-tight text-white leading-[1.14] [text-wrap:balance]">
                  Genuine clinical medicines &amp; verified Rx fulfillment, delivered safely.
                </h1>
                <p className="mt-4 text-sm sm:text-base text-slate-100/90 leading-relaxed max-w-2xl">
                  Search prescription and over-the-counter formulations backed by atomic stock
                  reservation, First-Expiry-First-Out batch dispatching, and licensed pharmacist review.
                </p>

                {isAuthenticated ? (
                  <>
                    {/* Inline Pharmacy Search Bar */}
                    <form
                      onSubmit={handleSearch}
                      className="mt-6 flex flex-col sm:flex-row gap-2.5 bg-white p-2 rounded-xl shadow-sm max-w-2xl"
                    >
                      <div className="relative flex-1">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={searchTerm}
                          onChange={(e) => setSearchTerm(e.target.value)}
                          placeholder="Search medicines, generic molecules, or brands..."
                          className="w-full h-11 pl-10 pr-4 text-sm text-slate-900 bg-transparent focus:outline-none"
                        />
                      </div>
                      <button
                        type="submit"
                        className="h-11 px-6 text-sm font-bold text-[#02475B] bg-[#FC9918] hover:bg-[#F59E0B] rounded-lg transition-colors whitespace-nowrap shrink-0"
                      >
                        Search Medicines
                      </button>
                    </form>

                    {/* Quick Condition Filter Shortcuts */}
                    {categories.length > 0 && (
                      <div className="mt-4 flex items-center gap-2 overflow-x-auto pb-1">
                        {categories.slice(0, 5).map((cat) => (
                          <Link
                            key={cat}
                            to={`/catalog?category=${encodeURIComponent(cat)}`}
                            className="px-3 py-1.5 text-xs font-medium text-white/95 bg-white/10 hover:bg-white/20 border border-white/15 rounded-lg transition-colors whitespace-nowrap shrink-0"
                          >
                            {cat}
                          </Link>
                        ))}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="mt-6 rounded-xl bg-white/10 border border-white/20 p-5 max-w-xl">
                    <div className="flex items-start gap-3">
                      <Lock className="w-5 h-5 text-[#FC9918] shrink-0 mt-0.5" />
                      <div>
                        <p className="text-sm font-semibold text-white">
                          Member Sign In Required
                        </p>
                        <p className="text-xs text-slate-100/85 mt-1 leading-relaxed">
                          Sign in or create an account to unlock the Medicine Catalog, Track Order,
                          Fulfillment Cart, and Account portal.
                        </p>
                      </div>
                    </div>
                    <div className="mt-4 flex flex-col sm:flex-row gap-3">
                      <button
                        type="button"
                        onClick={() => openAuthModal('login')}
                        className="h-11 px-6 text-sm font-bold text-[#02475B] bg-[#FC9918] hover:bg-[#F59E0B] rounded-lg transition-colors whitespace-nowrap"
                      >
                        Sign In to Continue
                      </button>
                      <button
                        type="button"
                        onClick={() => openAuthModal('register')}
                        className="h-11 px-6 text-sm font-semibold text-white bg-white/15 hover:bg-white/25 border border-white/25 rounded-lg transition-colors whitespace-nowrap"
                      >
                        Create New Account
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {isAuthenticated ? (
                <div className="mt-7 pt-5 border-t border-white/15 flex flex-wrap items-center gap-x-6 gap-y-2.5 text-sm">
                  <Link
                    to="/catalog"
                    className="inline-flex items-center gap-1.5 font-semibold text-[#FC9918] hover:underline whitespace-nowrap"
                  >
                    Browse All Medicines <ArrowRight className="w-4 h-4" />
                  </Link>
                  <Link
                    to="/catalog?rx=true"
                    className="text-white/90 hover:text-white font-medium whitespace-nowrap"
                  >
                    Order with Prescription
                  </Link>
                  <Link
                    to="/track"
                    className="text-white/90 hover:text-white font-medium whitespace-nowrap"
                  >
                    Track Shipment
                  </Link>
                </div>
              ) : (
                <div className="mt-7 pt-5 border-t border-white/15 text-xs text-slate-200/90">
                  Verified JWT access protects prescription records, warehouse inventory, and order tracking.
                </div>
              )}
            </div>

            <div className="lg:col-span-5 relative rounded-xl overflow-hidden bg-[#013A4B] min-h-[260px] lg:min-h-[380px] border border-white/15">
              <MedicineImage
                src="/src/assets/images/hero_pharmacy_fulfillment_1795870816402.jpg"
                alt="Apothecary Express sterile pharmaceutical cold-chain distribution cleanroom"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-x-0 bottom-0 p-4 sm:p-5 bg-gradient-to-t from-[#02475B]/95 via-[#02475B]/65 to-transparent flex items-end justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-[#FC9918]">Licensed Pharmacist Review</p>
                  <p className="text-sm font-semibold text-white mt-0.5">
                    {isAuthenticated ? "Have a doctor's prescription?" : 'Sign in for full Rx fulfillment'}
                  </p>
                </div>
                {isAuthenticated ? (
                  <Link
                    to="/catalog?rx=true"
                    className="px-3.5 py-2 text-xs font-bold text-[#02475B] bg-white hover:bg-[#EBF5F6] rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    Select Rx Items
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={() => openAuthModal('login')}
                    className="px-3.5 py-2 text-xs font-bold text-[#02475B] bg-white hover:bg-[#EBF5F6] rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    Sign In
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* 4-Column Clinical Service Strip */}
        <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            {
              icon: ShieldCheck,
              title: '100% Inventory Consistency',
              desc: 'Transactional stock locking eliminates overselling during high-demand surges.',
            },
            {
              icon: Thermometer,
              title: 'FEFO Batch Dispatching',
              desc: 'Earliest valid QC-approved batch allocated first; expired lots blocked.',
            },
            {
              icon: Snowflake,
              title: '2°C–8°C Cold Chain',
              desc: 'Insulin vials and biologics shipped from monitored refrigerated vaults.',
            },
            {
              icon: FileCheck2,
              title: 'Pharmacist Verification',
              desc: 'Licensed pharmacist sign-off protects every prescription fulfillment order.',
            },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="bg-white border border-[#DCEAED] rounded-xl p-5 flex items-start gap-3.5"
              >
                <div className="w-10 h-10 rounded-lg bg-[#EBF5F6] text-[#02475B] flex items-center justify-center shrink-0">
                  <Icon className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-[#02475B]">{item.title}</p>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">{item.desc}</p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Shop by Condition & Featured Formulations — Only rendered after Sign In / Sign Up */}
      {isAuthenticated && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
          {categories.length > 0 && (
            <div className="mb-10">
              <div className="flex items-end justify-between gap-4 mb-5">
                <div>
                  <h2 className="font-display text-xl sm:text-2xl font-bold text-[#02475B]">
                    Shop by Health Category
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600 mt-1">
                    Explore clinical specialties with live non-expired inventory across regional vaults.
                  </p>
                </div>
                <Link
                  to="/catalog"
                  className="text-xs sm:text-sm font-semibold text-[#0F6E6E] hover:text-[#02475B] whitespace-nowrap"
                >
                  View All →
                </Link>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
                {categories.slice(0, 5).map((cat) => {
                  const Icon = categoryIcon(cat);
                  return (
                    <Link
                      key={cat}
                      to={`/catalog?category=${encodeURIComponent(cat)}`}
                      className="group bg-white border border-[#DCEAED] hover:border-[#0F6E6E] rounded-xl p-4 flex flex-col items-start gap-3 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-sm"
                    >
                      <div className="w-10 h-10 rounded-lg bg-[#EBF5F6] text-[#02475B] group-hover:bg-[#02475B] group-hover:text-white flex items-center justify-center transition-colors">
                        <Icon className="w-5 h-5" />
                      </div>
                      <span className="text-xs sm:text-sm font-semibold text-slate-900 group-hover:text-[#02475B] line-clamp-1">
                        {cat}
                      </span>
                    </Link>
                  );
                })}
                <Link
                  to="/catalog?rx=true"
                  className="group bg-[#FFF8EB] border border-[#FDE2B8] hover:border-[#FC9918] rounded-xl p-4 flex flex-col items-start gap-3 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-sm"
                >
                  <div className="w-10 h-10 rounded-lg bg-[#FC9918] text-[#02475B] flex items-center justify-center">
                    <FileCheck2 className="w-5 h-5" />
                  </div>
                  <span className="text-xs sm:text-sm font-semibold text-[#02475B] line-clamp-1">
                    Rx Medicines
                  </span>
                </Link>
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
            <div>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-[#02475B]">
                Popular Clinical Formulations
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 mt-1">
                Real-time warehouse stock verified for expiration and quality compliance.
              </p>
            </div>
            <Link
              to="/catalog"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#02475B] hover:text-[#0F6E6E]"
            >
              Explore Full Catalog <ArrowRight className="w-4 h-4" />
            </Link>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-96 rounded-xl border border-[#DCEAED] bg-white animate-pulse" />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {featured.map((med) => (
                <article
                  key={med.id}
                  className="group border border-[#DCEAED] rounded-xl bg-white overflow-hidden flex flex-col transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md"
                >
                  <Link
                    to={`/medicines/${med.id}`}
                    className="block aspect-[4/3] bg-[#F3F8F9] overflow-hidden border-b border-[#DCEAED]"
                  >
                    <MedicineImage
                      src={med.imageUrl}
                      alt={med.name}
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                    />
                  </Link>
                  <div className="p-5 flex-1 flex flex-col justify-between">
                    <div>
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <span>{med.category}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            med.prescriptionRequired
                              ? 'text-[#02475B] font-semibold'
                              : 'text-[#0F6E6E] font-semibold'
                          }
                        >
                          {med.prescriptionRequired ? 'Prescription Required' : 'Over the Counter'}
                        </span>
                      </div>
                      <Link to={`/medicines/${med.id}`}>
                        <h3 className="mt-1.5 font-display text-base font-semibold text-slate-900 group-hover:text-[#02475B] transition-colors">
                          {med.name}
                        </h3>
                      </Link>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {med.genericName} · {med.manufacturer}
                      </p>
                    </div>

                    <div className="mt-5 pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-base font-bold text-[#02475B] font-mono tabular-nums">
                          ${med.unitPrice.toFixed(2)}
                        </p>
                        <div className="mt-0.5">
                          <StockStatusLabel status={med.stockStatus} available={med.availableQuantity} />
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={med.availableQuantity <= 0}
                        onClick={() => addItem(med, 1)}
                        className="h-10 px-4 text-xs font-semibold text-white bg-[#02475B] hover:bg-[#0F6E6E] disabled:bg-slate-200 disabled:text-slate-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
                      >
                        Add to Cart
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Supply Chain Assurance Section */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
        <div className="bg-[#EBF5F6] border border-[#DCEAED] rounded-2xl p-6 sm:p-10">
          <div className="max-w-2xl mb-8">
            <h2 className="font-display text-xl sm:text-2xl font-bold text-[#02475B]">
              From Verified Manufacturer to Your Doorstep
            </h2>
            <p className="text-sm text-slate-600 mt-2 leading-relaxed">
              Every order flows through strict regulatory checkpoints, ensuring authentic stock, valid expiry dates, and licensed clinical oversight.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            <div>
              <p className="font-mono text-xs font-bold text-[#0F6E6E]">01. Select &amp; Upload Rx</p>
              <h3 className="mt-2 font-display text-base font-semibold text-[#02475B]">
                Clinical Catalog Check
              </h3>
              <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                Browse live non-expired inventory. Controlled items require a clear PDF, JPG, or PNG physician prescription.
              </p>
            </div>
            <div>
              <p className="font-mono text-xs font-bold text-[#0F6E6E]">02. Atomic Reservation</p>
              <h3 className="mt-2 font-display text-base font-semibold text-[#02475B]">
                FEFO Vault Allocation
              </h3>
              <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                Transactional row locking reserves your exact units from the earliest QC-approved batch before payment starts.
              </p>
            </div>
            <div>
              <p className="font-mono text-xs font-bold text-[#0F6E6E]">03. Secure Settlement</p>
              <h3 className="mt-2 font-display text-base font-semibold text-[#02475B]">
                Confirm or Release
              </h3>
              <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                Approved payments finalize stock deduction; failed payments automatically restore inventory back to catalog.
              </p>
            </div>
            <div>
              <p className="font-mono text-xs font-bold text-[#0F6E6E]">04. Cold-Chain Dispatch</p>
              <h3 className="mt-2 font-display text-base font-semibold text-[#02475B]">
                Pharmacist &amp; Fleet Care
              </h3>
              <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                Licensed pharmacists sign off prescriptions before warehouse packing and tracked doorstep delivery.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
