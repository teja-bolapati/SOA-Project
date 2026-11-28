import { Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import { MedicineImage } from '../components/MedicineImage';
import { StockStatusLabel } from '../components/StatusText';
import { useCart } from '../context/CartContext';
import type { Medicine } from '../types';

type SortOption = 'default' | 'price_asc' | 'price_desc' | 'name_asc';

export function CatalogPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(searchParams.get('q') || '');
  const [selectedCategory, setSelectedCategory] = useState(searchParams.get('category') || 'ALL');
  const initialRx = searchParams.get('rx');
  const [rxFilter, setRxFilter] = useState<'ALL' | 'true' | 'false'>(
    initialRx === 'true' || initialRx === 'false' ? initialRx : 'ALL'
  );
  const [stockFilter, setStockFilter] = useState<'ALL' | 'IN_STOCK' | 'LOW_STOCK'>('ALL');
  const [sortBy, setSortBy] = useState<SortOption>('default');
  const [feedback, setFeedback] = useState<string | null>(null);
  const { addItem } = useCart();

  useEffect(() => {
    const qParam = searchParams.get('q') || '';
    const catParam = searchParams.get('category') || 'ALL';
    const rxParam = searchParams.get('rx');
    setSearch(qParam);
    setSelectedCategory(catParam);
    if (rxParam === 'true' || rxParam === 'false') {
      setRxFilter(rxParam);
    }
  }, [searchParams]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .get<Medicine[]>('/medicines')
      .then((res) => {
        if (active) setMedicines(res.data);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const categories = useMemo(
    () => ['ALL', ...Array.from(new Set(medicines.map((m) => m.category)))],
    [medicines]
  );

  const filtered = useMemo(() => {
    const list = medicines.filter((m) => {
      if (selectedCategory !== 'ALL' && m.category !== selectedCategory) return false;
      if (rxFilter === 'true' && !m.prescriptionRequired) return false;
      if (rxFilter === 'false' && m.prescriptionRequired) return false;
      if (stockFilter !== 'ALL' && m.stockStatus !== stockFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const hay = `${m.name} ${m.genericName} ${m.brand} ${m.manufacturer} ${m.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sortBy === 'price_asc') return [...list].sort((a, b) => a.unitPrice - b.unitPrice);
    if (sortBy === 'price_desc') return [...list].sort((a, b) => b.unitPrice - a.unitPrice);
    if (sortBy === 'name_asc') return [...list].sort((a, b) => a.name.localeCompare(b.name));
    return list;
  }, [medicines, selectedCategory, rxFilter, stockFilter, search, sortBy]);

  const handleAdd = (med: Medicine) => {
    const res = addItem(med, 1);
    if (!res.ok && res.message) {
      setFeedback(res.message);
      setTimeout(() => setFeedback(null), 3000);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
      {/* Header & Search */}
      <div className="bg-white border border-[#DCEAED] rounded-2xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#02475B]">
            Online Pharmacy Catalog
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            Live non-expired warehouse availability verified across regional hubs.
          </p>
        </div>

        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              const next = new URLSearchParams(searchParams);
              if (e.target.value) next.set('q', e.target.value);
              else next.delete('q');
              setSearchParams(next, { replace: true });
            }}
            placeholder="Search medicine, generic, or brand..."
            className="w-full h-11 pl-10 pr-4 text-sm border border-[#DCEAED] bg-[#F6FAFB] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F6E6E] focus:bg-white"
          />
        </div>
      </div>

      {/* Responsive Filters Toolbar */}
      <div className="mt-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white border border-[#DCEAED] rounded-xl p-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                selectedCategory === cat
                  ? 'bg-[#02475B] text-white'
                  : 'text-slate-600 hover:bg-[#EBF5F6] hover:text-[#02475B]'
              }`}
            >
              {cat === 'ALL' ? 'All Categories' : cat}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="flex items-center gap-1 bg-[#F3F8F9] p-1 rounded-lg border border-[#DCEAED]">
            {(
              [
                { id: 'ALL', label: 'All Types' },
                { id: 'true', label: 'Rx Only' },
                { id: 'false', label: 'OTC' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRxFilter(opt.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  rxFilter === opt.id
                    ? 'bg-white text-[#02475B] shadow-sm'
                    : 'text-slate-600 hover:text-[#02475B]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter by stock availability"
            value={stockFilter}
            onChange={(e) => setStockFilter(e.target.value as any)}
            className="h-9 px-3 text-xs font-semibold bg-white border border-[#DCEAED] rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#0F6E6E]"
          >
            <option value="ALL">All Availability</option>
            <option value="IN_STOCK">In Stock Only</option>
            <option value="LOW_STOCK">Low Stock Alerts</option>
          </select>

          <select
            aria-label="Sort medicines"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortOption)}
            className="h-9 px-3 text-xs font-semibold bg-white border border-[#DCEAED] rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#0F6E6E]"
          >
            <option value="default">Sort: Featured</option>
            <option value="price_asc">Price: Low to High</option>
            <option value="price_desc">Price: High to Low</option>
            <option value="name_asc">Name: A to Z</option>
          </select>
        </div>
      </div>

      {feedback && (
        <div className="mt-4 px-4 py-3 rounded-xl border border-amber-200 bg-amber-50 text-amber-800 text-sm">
          {feedback}
        </div>
      )}

      {/* Results Grid */}
      {loading ? (
        <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="h-96 rounded-xl border border-[#DCEAED] bg-white animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="mt-8 text-center py-16 border border-[#DCEAED] rounded-2xl bg-white px-4">
          <p className="font-display text-lg font-semibold text-[#02475B]">No matching medicines found</p>
          <p className="text-sm text-slate-600 mt-1">
            Adjust your search query or clear category filters to inspect the full formulary.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setSelectedCategory('ALL');
              setRxFilter('ALL');
              setStockFilter('ALL');
              setSortBy('default');
              setSearchParams({}, { replace: true });
            }}
            className="mt-4 h-10 px-5 text-xs font-semibold text-white bg-[#02475B] hover:bg-[#0F6E6E] rounded-lg"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {filtered.map((med) => (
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
                      {med.prescriptionRequired ? 'Rx Required' : 'OTC'}
                    </span>
                  </div>
                  <Link to={`/medicines/${med.id}`}>
                    <h2 className="mt-1.5 font-display text-base font-semibold text-slate-900 group-hover:text-[#02475B] transition-colors">
                      {med.name}
                    </h2>
                  </Link>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {med.genericName} · {med.brand}
                  </p>
                  <p className="text-xs text-slate-600 mt-2 line-clamp-2 leading-relaxed">
                    {med.dosagePackaging}
                  </p>
                </div>

                <div className="mt-5 pt-4 border-t border-slate-100">
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <span className="text-base font-bold text-[#02475B] font-mono tabular-nums">
                      ${med.unitPrice.toFixed(2)}
                    </span>
                    <StockStatusLabel status={med.stockStatus} available={med.availableQuantity} />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <Link
                      to={`/medicines/${med.id}`}
                      className="h-10 flex items-center justify-center px-3 text-xs font-semibold text-[#02475B] bg-[#EBF5F6] hover:bg-[#DCEAED] rounded-lg transition-colors whitespace-nowrap"
                    >
                      View Details
                    </Link>
                    <button
                      type="button"
                      disabled={med.availableQuantity <= 0}
                      onClick={() => handleAdd(med)}
                      className="h-10 px-3 text-xs font-semibold text-white bg-[#02475B] hover:bg-[#0F6E6E] disabled:bg-slate-200 disabled:text-slate-500 rounded-lg transition-colors whitespace-nowrap"
                    >
                      Add to Cart
                    </button>
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
