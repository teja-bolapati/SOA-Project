import { AlertTriangle, Check, Copy, CreditCard, FileCheck2, Lock, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, extractApiError } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import type { Order } from '../types';

type PaymentMethod = 'UPI' | 'DEBIT_CARD' | 'CREDIT_CARD' | 'NET_BANKING' | 'COD';

const ALLOWED_RX_EXTENSIONS = ['.pdf', '.jpg', '.jpeg', '.png'];
const MAX_RX_BYTES = 5 * 1024 * 1024;

export function CheckoutPage() {
  const { user, isAuthenticated } = useAuth();
  const { items, subtotal, tax, shippingFee, totalAmount, requiresPrescription, clearCart } = useCart();
  const navigate = useNavigate();

  const idempotencyKeyRef = useRef<string>(crypto.randomUUID());

  const [recipientName, setRecipientName] = useState(user?.name || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [line1, setLine1] = useState(user?.savedAddresses?.[0]?.line1 || '');
  const [city, setCity] = useState(user?.savedAddresses?.[0]?.city || '');
  const [stateCode, setStateCode] = useState(user?.savedAddresses?.[0]?.state || '');
  const [postalCode, setPostalCode] = useState(user?.savedAddresses?.[0]?.postalCode || '');

  const [prescriptionFileName, setPrescriptionFileName] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('UPI');
  const [accountHint, setAccountHint] = useState('');
  const [codEnabled, setCodEnabled] = useState(true);
  const [simulateFailure, setSimulateFailure] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [completedOrder, setCompletedOrder] = useState<Order | null>(null);
  const [copiedTx, setCopiedTx] = useState(false);

  useEffect(() => {
    api
      .get<{ codEnabled: boolean }>('/payments/settings/cod')
      .then((res) => setCodEnabled(res.data.codEnabled))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (user) {
      if (!recipientName) setRecipientName(user.name);
      if (!phone) setPhone(user.phone || '');
      if (user.savedAddresses?.length && !line1) {
        const a = user.savedAddresses[0];
        setLine1(a.line1);
        setCity(a.city);
        setStateCode(a.state);
        setPostalCode(a.postalCode);
      }
    }
  }, [user]);

  if (items.length === 0 && !completedOrder) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16 sm:py-20 text-center">
        <h1 className="font-display text-2xl font-bold text-[#02475B]">No Items to Checkout</h1>
        <Link to="/catalog" className="mt-4 inline-block text-sm font-semibold text-[#0F6E6E] hover:text-[#02475B] hover:underline">
          Browse Medicines
        </Link>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="max-w-lg mx-auto px-4 sm:px-6 py-14 sm:py-16 text-center border border-[#DCEAED] rounded-xl my-10 sm:my-12 bg-white shadow-xs">
        <Lock className="w-8 h-8 text-[#02475B] mx-auto mb-3" />
        <h1 className="font-display text-xl font-bold text-[#02475B]">Sign In Required for Checkout</h1>
        <p className="text-sm text-slate-600 mt-2">
          Pharmaceutical order placement and prescription verification require an authenticated patient or clinic account.
        </p>
        <Link
          to="/auth"
          state={{ from: '/checkout' }}
          className="mt-6 inline-flex items-center justify-center px-6 h-11 text-sm font-semibold text-white bg-[#02475B] hover:bg-[#013849] rounded-lg transition-colors"
        >
          Sign In or Register
        </Link>
      </div>
    );
  }

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (!ALLOWED_RX_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
      setError('Prescription upload must be a PDF, JPG, or PNG file.');
      setPrescriptionFileName('');
      return;
    }
    if (file.size > MAX_RX_BYTES) {
      setError('Prescription document must be 5 MB or smaller.');
      setPrescriptionFileName('');
      return;
    }
    setPrescriptionFileName(file.name);
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (requiresPrescription && !prescriptionFileName.trim()) {
      setError('A valid prescription file upload (PDF, JPG, or PNG) is mandatory for prescription-only medicines.');
      return;
    }

    setSubmitting(true);
    try {
      const orderRes = await api.post('/orders', {
        idempotencyKey: idempotencyKeyRef.current,
        items: items.map((i) => ({ medicineId: i.medicine.id, quantity: i.quantity })),
        deliveryAddress: {
          recipientName,
          phone,
          line1,
          city,
          state: stateCode,
          postalCode,
        },
        prescriptionFileName,
      });

      const orderId = orderRes.data.id;

      const payRes = await api.post('/payments', {
        orderId,
        method,
        accountHint: accountHint.slice(-4) || '4242',
        simulateFailure,
      });

      clearCart();
      setCompletedOrder(payRes.data.order);
    } catch (err) {
      setError(extractApiError(err, 'Unable to complete checkout.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetryFromReceipt = async () => {
    if (!completedOrder) return;
    setError(null);
    setSubmitting(true);
    try {
      const payRes = await api.post('/payments', {
        orderId: completedOrder.id,
        method,
        accountHint: accountHint.slice(-4) || '4242',
        simulateFailure: false,
      });
      setCompletedOrder(payRes.data.order);
    } catch (err) {
      setError(extractApiError(err, 'Unable to retry payment.'));
    } finally {
      setSubmitting(false);
    }
  };

  if (completedOrder) {
    const tx = completedOrder.payment;
    const isSuccess = completedOrder.paymentStatus === 'SUCCESS';
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-10 sm:py-12">
        <div className="border border-[#DCEAED] rounded-2xl bg-white overflow-hidden shadow-sm">
          <div className={`px-6 py-5 border-b border-[#DCEAED] flex items-center gap-3 ${isSuccess ? 'bg-[#EBF5F6]' : 'bg-rose-50'}`}>
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${isSuccess ? 'bg-[#02475B] text-white' : 'bg-rose-600 text-white'}`}>
              {isSuccess ? <CreditCard className="w-5 h-5" /> : <AlertTriangle className="w-5 h-5" />}
            </div>
            <div>
              <p className={`text-xs font-semibold ${isSuccess ? 'text-[#0F6E6E]' : 'text-rose-700'}`}>
                {isSuccess ? 'Transaction Confirmed' : 'Transaction Declined — Reserved Stock Released'}
              </p>
              <h1 className="font-display text-xl font-bold text-[#02475B]">
                {isSuccess ? 'Payment Transaction Receipt' : 'Payment Failed'}
              </h1>
            </div>
          </div>

          <div className="p-6 space-y-5">
            {error && (
              <div className="p-3.5 rounded-xl border border-rose-200 bg-rose-50 text-xs text-rose-800">
                {error}
              </div>
            )}

            <div className="p-4 rounded-xl bg-[#F6FAFB] border border-[#DCEAED] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-xs text-slate-500">Transaction ID</p>
                <p className="font-mono text-base font-bold text-[#02475B] mt-0.5">
                  {tx?.transactionId || 'Pending'}
                </p>
              </div>
              {tx?.transactionId && (
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(tx.transactionId);
                    setCopiedTx(true);
                    setTimeout(() => setCopiedTx(false), 2000);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 h-9 text-xs font-semibold text-[#02475B] bg-white border border-[#DCEAED] hover:bg-[#EBF5F6] rounded-lg transition-colors self-start sm:self-center"
                >
                  {copiedTx ? <Check className="w-3.5 h-3.5 text-[#0F6E6E]" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedTx ? 'Copied' : 'Copy Txn ID'}
                </button>
              )}
            </div>

            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <dt className="text-slate-500">Order Number</dt>
                <dd className="mt-1 font-mono font-semibold text-[#02475B]">{completedOrder.orderNumber}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Tracking Reference</dt>
                <dd className="mt-1 font-mono font-semibold text-slate-900">{completedOrder.trackingNumber}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Payment Method</dt>
                <dd className="mt-1 font-medium text-slate-900">
                  {tx?.method || method} ({tx?.maskedReference || 'Sandbox'})
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Amount &amp; Status</dt>
                <dd className="mt-1 font-mono font-bold text-[#02475B] tabular-nums">
                  ${completedOrder.totalAmount.toFixed(2)} · {completedOrder.paymentStatus}
                </dd>
              </div>
            </dl>

            {!isSuccess && (
              <div className="p-4 rounded-xl border border-[#DCEAED] bg-[#F6FAFB] space-y-3">
                <p className="text-xs font-semibold text-[#02475B]">
                  Choose a Payment Option to Generate a Successful Transaction
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {([
                    { id: 'UPI', label: 'UPI Instant' },
                    { id: 'CREDIT_CARD', label: 'Credit Card' },
                    { id: 'DEBIT_CARD', label: 'Debit Card' },
                    { id: 'NET_BANKING', label: 'Net Banking' },
                    ...(codEnabled ? [{ id: 'COD', label: 'Cash on Delivery' }] : []),
                  ] as Array<{ id: PaymentMethod; label: string }>).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setMethod(opt.id)}
                      className={`h-9 px-3 text-xs font-semibold rounded-lg border text-left transition-colors ${
                        method === opt.id
                          ? 'border-[#02475B] bg-[#EBF5F6] text-[#02475B]'
                          : 'border-[#DCEAED] bg-white text-slate-700 hover:border-[#0F6E6E]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleRetryFromReceipt}
                  className="w-full h-10 text-xs font-semibold text-white bg-[#02475B] hover:bg-[#0F6E6E] disabled:bg-slate-400 rounded-lg transition-colors"
                >
                  {submitting ? 'Processing Transaction...' : 'Complete Payment & Get Transaction'}
                </button>
              </div>
            )}

            <div className="pt-4 border-t border-[#DCEAED] flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                onClick={() => navigate(`/orders/${completedOrder.id}`)}
                className="flex-1 h-11 px-5 text-sm font-semibold text-white bg-[#02475B] hover:bg-[#0F6E6E] rounded-lg transition-colors"
              >
                Track Order &amp; Invoice
              </button>
              <Link
                to="/profile?tab=payments"
                className="flex-1 h-11 px-5 inline-flex items-center justify-center text-sm font-semibold text-[#02475B] bg-[#EBF5F6] hover:bg-[#DCEAED] rounded-lg transition-colors"
              >
                View Payment History
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
      <div className="pb-5 sm:pb-6 border-b border-[#DCEAED]">
        <p className="text-xs font-semibold text-[#0F6E6E]">Apollo-Grade Pharmacy Fulfillment</p>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#02475B] mt-1">
          Clinical Checkout &amp; Atomic Reservation
        </h1>
      </div>

      {error && (
        <div className="mt-6 p-4 rounded-xl border border-rose-200 bg-rose-50 text-sm text-rose-800">
          {error}
        </div>
      )}

      <form onSubmit={handlePlaceOrder} className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
        <div className="lg:col-span-8 space-y-6 sm:space-y-8">
          {/* Delivery Details */}
          <section className="border border-[#DCEAED] rounded-xl p-5 sm:p-6 bg-white">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
              <h2 className="font-display text-lg font-bold text-[#02475B]">1. Delivery Address</h2>
              {user?.savedAddresses && user.savedAddresses.length > 0 && (
                <select
                  aria-label="Choose saved address"
                  onChange={(e) => {
                    const found = user.savedAddresses.find((a) => a.id === e.target.value);
                    if (found) {
                      setLine1(found.line1);
                      setCity(found.city);
                      setStateCode(found.state);
                      setPostalCode(found.postalCode);
                    }
                  }}
                  className="h-10 px-3 text-xs font-medium text-[#02475B] border border-[#DCEAED] bg-[#F6FAFB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#02475B]"
                >
                  <option value="">Use Saved Address...</option>
                  {user.savedAddresses.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label} — {a.city}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#02475B] mb-1">Recipient Full Name</label>
                <input
                  type="text"
                  required
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  className="w-full h-11 px-3.5 text-sm border border-[#DCEAED] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#02475B]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#02475B] mb-1">Contact Phone</label>
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+1-415-555-0190"
                  className="w-full h-11 px-3.5 text-sm border border-[#DCEAED] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#02475B]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#02475B] mb-1">Street Address / Clinic Wing</label>
                <input
                  type="text"
                  required
                  value={line1}
                  onChange={(e) => setLine1(e.target.value)}
                  placeholder="480 Sutter Medical Plaza, Suite 310"
                  className="w-full h-11 px-3.5 text-sm border border-[#DCEAED] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#02475B]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#02475B] mb-1">City</label>
                <input
                  type="text"
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full h-11 px-3.5 text-sm border border-[#DCEAED] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#02475B]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#02475B] mb-1">State</label>
                  <input
                    type="text"
                    required
                    value={stateCode}
                    onChange={(e) => setStateCode(e.target.value)}
                    placeholder="CA"
                    className="w-full h-11 px-3.5 text-sm border border-[#DCEAED] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#02475B]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#02475B] mb-1">Postal Code</label>
                  <input
                    type="text"
                    required
                    value={postalCode}
                    onChange={(e) => setPostalCode(e.target.value)}
                    placeholder="94108"
                    className="w-full h-11 px-3.5 text-sm border border-[#DCEAED] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#02475B]"
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Prescription Upload */}
          {requiresPrescription && (
            <section className="border border-[#B7D8DE] rounded-xl p-5 sm:p-6 bg-[#EBF5F6]/70">
              <h2 className="font-display text-lg font-bold text-[#02475B]">
                2. Prescription Documentation (Mandatory)
              </h2>
              <p className="text-xs text-slate-700 mt-1">
                One or more medicines in your cart are prescription-controlled. Upload a signed physician prescription (PDF, PNG, or JPG, max 5 MB).
              </p>

              <label className="mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 border border-dashed border-[#0F6E6E] rounded-lg bg-white cursor-pointer hover:bg-[#F3F8F9] transition-colors">
                <div className="flex items-center gap-3 min-w-0">
                  {prescriptionFileName ? (
                    <FileCheck2 className="w-5 h-5 text-[#0F6E6E] shrink-0" />
                  ) : (
                    <Upload className="w-5 h-5 text-[#02475B] shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#02475B] truncate">
                      {prescriptionFileName || 'Select Prescription File'}
                    </p>
                    <p className="text-xs text-slate-500">
                      Reviewed by a licensed pharmacist prior to shipment packing
                    </p>
                  </div>
                </div>
                <input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg"
                  onChange={handleFileChange}
                  className="sr-only"
                />
                <span className="inline-flex items-center justify-center px-3.5 py-2 text-xs font-semibold text-[#02475B] bg-[#EBF5F6] rounded-md whitespace-nowrap self-start sm:self-center">
                  Choose File
                </span>
              </label>
            </section>
          )}

          {/* Payment Method */}
          <section className="border border-[#DCEAED] rounded-xl p-5 sm:p-6 bg-white">
            <h2 className="font-display text-lg font-bold text-[#02475B]">
              {requiresPrescription ? '3. Payment Method' : '2. Payment Method'}
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              Tokenized sandbox gateway — card numbers and CVVs are never transmitted or stored.
            </p>

            <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
              {([
                { id: 'UPI', label: 'UPI Instant' },
                { id: 'CREDIT_CARD', label: 'Credit Card' },
                { id: 'DEBIT_CARD', label: 'Debit Card' },
                { id: 'NET_BANKING', label: 'Net Banking' },
                ...(codEnabled ? [{ id: 'COD', label: 'Cash on Delivery' }] : []),
              ] as Array<{ id: PaymentMethod; label: string }>).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setMethod(opt.id)}
                  className={`h-11 px-4 text-xs font-semibold rounded-lg border text-left transition-colors ${
                    method === opt.id
                      ? 'border-[#02475B] bg-[#EBF5F6] text-[#02475B]'
                      : 'border-[#DCEAED] bg-white text-slate-700 hover:border-[#0F6E6E]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {method !== 'COD' && (
              <div className="mt-4">
                <label className="block text-xs font-semibold text-[#02475B] mb-1">
                  {method === 'UPI' ? 'UPI Handle or Last 4 Reference' : 'Last 4 Digits / Bank Reference (No full card numbers)'}
                </label>
                <input
                  type="text"
                  maxLength={24}
                  value={accountHint}
                  onChange={(e) => setAccountHint(e.target.value)}
                  placeholder={method === 'UPI' ? 'clinic@okbank' : '4242'}
                  className="w-full sm:w-72 h-11 px-3.5 text-sm border border-[#DCEAED] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#02475B]"
                />
              </div>
            )}

            <div className="mt-5 pt-4 border-t border-[#DCEAED] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-[#02475B]">Sandbox Gateway Outcome</p>
                <p className="text-xs text-slate-500">
                  Simulate a declined transaction to verify automatic stock release and payment retry.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={simulateFailure}
                  onChange={(e) => setSimulateFailure(e.target.checked)}
                  className="rounded border-[#DCEAED] text-[#02475B] focus:ring-[#02475B]"
                />
                Simulate Payment Failure
              </label>
            </div>
          </section>
        </div>

        {/* Summary */}
        <aside className="lg:col-span-4 border border-[#DCEAED] rounded-xl p-5 sm:p-6 bg-[#EBF5F6]/50 lg:sticky lg:top-24">
          <h2 className="font-display text-lg font-bold text-[#02475B]">Order Summary</h2>
          <ul className="mt-4 divide-y divide-[#DCEAED] text-xs">
            {items.map(({ medicine, quantity }) => (
              <li key={medicine.id} className="py-3 flex justify-between gap-3">
                <div>
                  <p className="font-medium text-slate-900">{medicine.name}</p>
                  <p className="text-slate-600 tabular-nums">Qty: {quantity} × ${medicine.unitPrice.toFixed(2)}</p>
                </div>
                <span className="font-mono tabular-nums font-semibold text-[#02475B]">
                  ${(medicine.unitPrice * quantity).toFixed(2)}
                </span>
              </li>
            ))}
          </ul>

          <dl className="mt-4 pt-4 border-t border-[#DCEAED] space-y-2.5 text-sm">
            <div className="flex justify-between">
              <dt className="text-slate-600">Subtotal</dt>
              <dd className="font-mono tabular-nums">${subtotal.toFixed(2)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-600">Tax (5%)</dt>
              <dd className="font-mono tabular-nums">${tax.toFixed(2)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-600">Shipping</dt>
              <dd className="font-mono tabular-nums">{shippingFee === 0 ? 'Free' : `$${shippingFee.toFixed(2)}`}</dd>
            </div>
            <div className="pt-3 border-t border-[#DCEAED] flex justify-between font-bold text-base text-[#02475B]">
              <dt>Total Due</dt>
              <dd className="font-mono tabular-nums">${totalAmount.toFixed(2)}</dd>
            </div>
          </dl>

          <button
            type="submit"
            disabled={submitting}
            className="mt-6 w-full h-11 text-sm font-semibold text-white bg-[#02475B] hover:bg-[#013849] disabled:bg-slate-400 rounded-lg transition-colors"
          >
            {submitting ? 'Reserving Stock & Settling...' : 'Place Order & Pay'}
          </button>
        </aside>
      </form>
    </div>
  );
}
