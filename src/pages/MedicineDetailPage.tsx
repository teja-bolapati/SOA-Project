import { AlertTriangle, ArrowLeft, Minus, Plus, ShieldAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, extractApiError } from '../api/client';
import { MedicineImage } from '../components/MedicineImage';
import { StockStatusLabel } from '../components/StatusText';
import { useCart } from '../context/CartContext';
import type { Medicine } from '../types';

export function MedicineDetailPage() {
  const { id } = useParams();
  const [med, setMed] = useState<Medicine | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [qty, setQty] = useState(1);
  const [notice, setNotice] = useState<string | null>(null);
  const { addItem } = useCart();

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .get<Medicine>(`/medicines/${id}`)
      .then((res) => {
        if (active) {
          setMed(res.data);
          setQty(res.data.availableQuantity > 0 ? 1 : 0);
        }
      })
      .catch((err) => {
        if (active) setError(extractApiError(err, 'Medicine not found'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-6 py-12">
        <div className="h-96 rounded-xl border border-slate-200 bg-slate-50 animate-pulse" />
      </div>
    );
  }

  if (error || !med) {
    return (
      <div className="max-w-3xl mx-auto px-6 py-16 text-center">
        <p className="font-display text-xl font-bold text-slate-900">{error || 'Medicine not found'}</p>
        <Link to="/catalog" className="mt-4 inline-block text-sm font-semibold text-sky-700 hover:underline">
          Return to Medicine Catalog
        </Link>
      </div>
    );
  }

  const handleAddToCart = () => {
    if (qty <= 0) return;
    const res = addItem(med, qty);
    if (!res.ok && res.message) {
      setNotice(res.message);
    } else {
      setNotice(`Added ${qty} unit(s) to cart.`);
    }
  };

  const hasStaffBatchLedger = Array.isArray(med.batches) && med.batches.length > 0;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
      <Link
        to="/catalog"
        className="inline-flex items-center gap-2 text-xs font-semibold text-[#02475B] hover:text-[#0F6E6E] mb-6"
      >
        <ArrowLeft className="w-4 h-4" /> Back to Pharmacy Catalog
      </Link>

      {/* Contiguous Purchase Module */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
        <div className="lg:col-span-6 lg:sticky lg:top-24 rounded-2xl overflow-hidden border border-[#DCEAED] bg-white aspect-[4/3]">
          <MedicineImage src={med.imageUrl} alt={med.name} className="w-full h-full object-cover" />
        </div>

        <div className="lg:col-span-6 border border-[#DCEAED] rounded-2xl p-6 sm:p-8 bg-white">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>{med.category}</span>
            <span aria-hidden="true">·</span>
            <span>{med.brand}</span>
            <span aria-hidden="true">·</span>
            <span>{med.manufacturer}</span>
          </div>

          <h1 className="mt-2 font-display text-2xl sm:text-3xl font-bold text-[#02475B] [text-wrap:balance]">
            {med.name}
          </h1>
          <p className="text-sm text-slate-600 mt-1">Generic: {med.genericName}</p>

          <div className="mt-5 flex items-baseline justify-between gap-4 pb-5 border-b border-[#DCEAED]">
            <span className="font-mono text-3xl font-bold text-[#02475B] tabular-nums">
              ${med.unitPrice.toFixed(2)}
            </span>
            <StockStatusLabel status={med.stockStatus} available={med.availableQuantity} />
          </div>

          <p className="mt-5 text-sm text-slate-700 leading-relaxed">{med.description}</p>

          <dl className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs border-y border-[#DCEAED] py-4">
            <div>
              <dt className="text-slate-500">Dosage &amp; Packaging</dt>
              <dd className="mt-1 font-medium text-slate-900">{med.dosagePackaging}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Fulfillment Availability</dt>
              <dd className="mt-1 font-mono tabular-nums text-slate-900">
                Available: {med.availableQuantity}
                {hasStaffBatchLedger ? ` · Reserved: ${med.reservedQuantity}` : ''}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Next Eligible Expiry</dt>
              <dd className="mt-1 font-mono tabular-nums text-slate-900">
                {med.earliestExpiryDate || 'No valid non-expired stock'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Storage &amp; Cold Chain</dt>
              <dd className="mt-1 font-mono text-slate-900">
                {med.warehouseLocations.length > 0 ? med.warehouseLocations.join(', ') : 'Quarantined / Out of Stock'}
              </dd>
            </div>
          </dl>

          {med.prescriptionRequired && (
            <div className="mt-5 flex items-start gap-2.5 p-3.5 rounded-xl bg-[#EBF5F6] border border-[#DCEAED] text-xs text-[#02475B]">
              <ShieldAlert className="w-4 h-4 text-[#0F6E6E] shrink-0 mt-0.5" />
              <span>
                Prescription Required: Attach a valid physician prescription (PDF, JPG, or PNG) at
                checkout for licensed pharmacist review before dispatch.
              </span>
            </div>
          )}

          {hasStaffBatchLedger && med.expiredQuantity > 0 && (
            <div className="mt-3 flex items-start gap-2.5 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span className="tabular-nums">
                {med.expiredQuantity} expired units are quarantined in warehouse logs and excluded from
                customer order fulfillment.
              </span>
            </div>
          )}

          <div className="mt-6 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <div className="inline-flex items-center justify-between border border-[#DCEAED] rounded-xl h-11 px-2 bg-[#F6FAFB]">
              <button
                type="button"
                aria-label="Decrease quantity"
                disabled={qty <= 1}
                onClick={() => setQty((q) => Math.max(1, q - 1))}
                className="p-2 text-[#02475B] disabled:text-slate-300 hover:bg-white rounded-lg"
              >
                <Minus className="w-4 h-4" />
              </button>
              <span className="w-12 text-center font-mono text-sm font-semibold tabular-nums text-[#02475B]">
                {qty}
              </span>
              <button
                type="button"
                aria-label="Increase quantity"
                disabled={qty >= med.availableQuantity}
                onClick={() => setQty((q) => Math.min(med.availableQuantity, q + 1))}
                className="p-2 text-[#02475B] disabled:text-slate-300 hover:bg-white rounded-lg"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              disabled={med.availableQuantity <= 0}
              onClick={handleAddToCart}
              className="flex-1 h-11 px-6 text-sm font-semibold text-white bg-[#02475B] hover:bg-[#0F6E6E] disabled:bg-slate-200 disabled:text-slate-500 rounded-xl transition-colors"
            >
              {med.availableQuantity > 0 ? 'Add to Cart' : 'Unavailable for Fulfillment'}
            </button>
          </div>

          {notice && (
            <p className="mt-3 text-xs font-medium text-[#0F6E6E]">
              {notice}{' '}
              <Link to="/cart" className="underline font-semibold ml-1 text-[#02475B]">
                Go to Cart
              </Link>
            </p>
          )}
        </div>
      </div>

      {/* Staff-only FEFO Batch Table (US-027 hides internal batch numbers from public/customers) */}
      {hasStaffBatchLedger && (
        <section className="mt-12 border border-slate-200 rounded-xl overflow-hidden bg-white">
          <div className="px-6 py-4 border-b border-slate-200 bg-slate-50">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Warehouse Batch &amp; Expiry Ledger (FEFO Order · Staff Only)
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500 bg-white">
                <tr>
                  <th className="py-3 px-6 font-medium">Batch Number</th>
                  <th className="py-3 px-4 font-medium">Warehouse Vault</th>
                  <th className="py-3 px-4 font-medium">Mfg Date</th>
                  <th className="py-3 px-4 font-medium">Expiry Date</th>
                  <th className="py-3 px-4 font-medium">QC Status</th>
                  <th className="py-3 px-4 font-medium text-right">Available</th>
                  <th className="py-3 px-4 font-medium text-right">Reserved</th>
                  <th className="py-3 px-6 font-medium">Dispatch Eligibility</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {med.batches!.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50">
                    <td className="py-3 px-6 font-mono font-medium text-slate-900">{b.batchNumber}</td>
                    <td className="py-3 px-4 font-mono text-slate-600">{b.warehouseLocation}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-600">{b.manufacturingDate}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-900">{b.expiryDate}</td>
                    <td className="py-3 px-4 font-mono text-slate-700">{b.qualityStatus || 'APPROVED'}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right font-semibold text-slate-900">
                      {b.availableQuantity}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-600">
                      {b.reservedQuantity}
                    </td>
                    <td className="py-3 px-6">
                      {b.isExpired ? (
                        <span className="text-rose-700 font-medium">Expired — Quarantined</span>
                      ) : b.qualityStatus && b.qualityStatus !== 'APPROVED' ? (
                        <span className="text-rose-700 font-medium">QC Held ({b.qualityStatus})</span>
                      ) : b.availableQuantity > 0 ? (
                        <span className="text-emerald-700 font-medium">Active FEFO Eligible</span>
                      ) : (
                        <span className="text-slate-500">Depleted</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
