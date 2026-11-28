import { Minus, Plus, Trash2 } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { MedicineImage } from '../components/MedicineImage';
import { useCart } from '../context/CartContext';

export function CartPage() {
  const { items, subtotal, tax, shippingFee, totalAmount, requiresPrescription, updateQuantity, removeItem } = useCart();
  const navigate = useNavigate();

  if (items.length === 0) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-20 text-center">
        <div className="bg-white border border-[#DCEAED] rounded-2xl p-10">
          <h1 className="font-display text-2xl font-bold text-[#02475B]">Your Cart Is Empty</h1>
          <p className="text-sm text-slate-600 mt-2">
            Browse the verified pharmaceutical catalog to add prescription or OTC items for fulfillment.
          </p>
          <Link
            to="/catalog"
            className="mt-6 inline-flex items-center justify-center h-11 px-6 text-sm font-semibold text-white bg-[#02475B] hover:bg-[#0F6E6E] rounded-xl transition-colors"
          >
            Browse Catalog
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
      <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#02475B] pb-6 border-b border-[#DCEAED]">
        Fulfillment Cart
      </h1>

      <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
        <div className="lg:col-span-8 divide-y divide-[#DCEAED] border border-[#DCEAED] rounded-2xl bg-white overflow-hidden">
          {items.map(({ medicine, quantity }) => (
            <div key={medicine.id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-5">
              <Link to={`/medicines/${medicine.id}`} className="w-24 h-20 rounded-xl overflow-hidden bg-[#F3F8F9] shrink-0 border border-[#DCEAED]">
                <MedicineImage src={medicine.imageUrl} alt={medicine.name} />
              </Link>

              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <span>{medicine.category}</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#02475B] font-medium">
                    {medicine.prescriptionRequired ? 'Rx Verification Required' : 'OTC'}
                  </span>
                </div>
                <Link to={`/medicines/${medicine.id}`} className="font-display text-base font-semibold text-slate-900 hover:text-[#02475B] block truncate mt-0.5">
                  {medicine.name}
                </Link>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  Unit Price: ${medicine.unitPrice.toFixed(2)} · Available: {medicine.availableQuantity}
                </p>
              </div>

              <div className="flex items-center justify-between sm:justify-end gap-4 pt-2 sm:pt-0 border-t sm:border-0 border-slate-100">
                <div className="inline-flex items-center border border-[#DCEAED] rounded-lg h-10 px-1 bg-[#F6FAFB]">
                  <button
                    type="button"
                    aria-label="Decrease item quantity"
                    onClick={() => updateQuantity(medicine.id, quantity - 1)}
                    className="p-1.5 text-[#02475B] hover:bg-white rounded"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="w-9 text-center font-mono text-xs font-semibold tabular-nums">
                    {quantity}
                  </span>
                  <button
                    type="button"
                    aria-label="Increase item quantity"
                    disabled={quantity >= medicine.availableQuantity}
                    onClick={() => updateQuantity(medicine.id, quantity + 1)}
                    className="p-1.5 text-[#02475B] disabled:text-slate-300 hover:bg-white rounded"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                <span className="w-20 text-right font-mono text-sm font-bold text-[#02475B] tabular-nums">
                  ${(medicine.unitPrice * quantity).toFixed(2)}
                </span>

                <button
                  type="button"
                  aria-label="Remove item"
                  onClick={() => removeItem(medicine.id)}
                  className="p-2 text-slate-400 hover:text-rose-700 transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>

        <aside className="lg:col-span-4 border border-[#DCEAED] rounded-2xl p-6 bg-white">
          <h2 className="font-display text-lg font-bold text-[#02475B]">Order Summary</h2>
          <dl className="mt-5 space-y-3 text-sm">
            <div className="flex justify-between">
              <dt className="text-slate-600">Subtotal</dt>
              <dd className="font-mono tabular-nums font-medium text-slate-900">${subtotal.toFixed(2)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-600">Clinical Tax (5%)</dt>
              <dd className="font-mono tabular-nums font-medium text-slate-900">${tax.toFixed(2)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-600">Cold-Chain Shipping</dt>
              <dd className="font-mono tabular-nums font-medium text-slate-900">
                {shippingFee === 0 ? 'Free ($100+)' : `$${shippingFee.toFixed(2)}`}
              </dd>
            </div>
            <div className="pt-3 border-t border-[#DCEAED] flex justify-between text-base font-bold text-[#02475B]">
              <dt>Estimated Total</dt>
              <dd className="font-mono tabular-nums">${totalAmount.toFixed(2)}</dd>
            </div>
          </dl>

          {requiresPrescription && (
            <p className="mt-4 text-xs text-[#02475B] bg-[#EBF5F6] border border-[#DCEAED] rounded-xl p-3">
              Prescription document upload will be required in the next step before stock reservation.
            </p>
          )}

          <button
            type="button"
            onClick={() => navigate('/checkout')}
            className="mt-6 w-full h-11 text-sm font-semibold text-white bg-[#02475B] hover:bg-[#0F6E6E] rounded-xl transition-colors"
          >
            Proceed to Checkout
          </button>
        </aside>
      </div>
    </div>
  );
}
