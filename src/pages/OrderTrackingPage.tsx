import { Check, Copy, CreditCard, Printer, RefreshCw, RotateCcw, Search, Upload, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, extractApiError } from '../api/client';
import { OrderStatusLabel } from '../components/StatusText';
import { useAuth } from '../context/AuthContext';
import type { Order, PaymentRecord } from '../types';

type PaymentMethod = PaymentRecord['method'];

export function OrderTrackingPage() {
  const { id } = useParams();
  const { isAuthenticated } = useAuth();
  const [order, setOrder] = useState<Order | null>(null);
  const [publicTrack, setPublicTrack] = useState<any | null>(null);
  const [lookupCode, setLookupCode] = useState('APX-TRK-904101');
  const [loading, setLoading] = useState(Boolean(id));
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  // Payment option state for pending/failed orders
  const [payMethod, setPayMethod] = useState<PaymentMethod>('UPI');
  const [payAccountHint, setPayAccountHint] = useState('');
  const [codEnabled, setCodEnabled] = useState(true);
  const [copiedTx, setCopiedTx] = useState(false);

  // Rx resubmission
  const [resubmitFile, setResubmitFile] = useState('');

  // Return request form
  const [returnMedId, setReturnMedId] = useState<number>(0);
  const [returnQty, setReturnQty] = useState(1);
  const [returnReason, setReturnReason] = useState('Damaged packaging on arrival');
  const [returnEvidence, setReturnEvidence] = useState('');

  const loadOrder = async (orderId: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<Order>(`/orders/${orderId}`);
      setOrder(res.data);
      if (res.data.items.length > 0) {
        setReturnMedId(res.data.items[0].medicineId);
      }
      setPublicTrack(null);
    } catch (err) {
      setError(extractApiError(err, 'Unable to load order details.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (id && isAuthenticated) {
      loadOrder(id);
    }
  }, [id, isAuthenticated]);

  useEffect(() => {
    api
      .get<{ codEnabled: boolean }>('/payments/settings/cod')
      .then((res) => setCodEnabled(res.data.codEnabled))
      .catch(() => {});
  }, []);

  const handlePublicLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lookupCode.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.get(`/orders/track/${encodeURIComponent(lookupCode.trim())}`);
      setPublicTrack(res.data);
      setOrder(null);
    } catch (err) {
      setError(extractApiError(err, 'Tracking reference not found.'));
      setPublicTrack(null);
    } finally {
      setLoading(false);
    }
  };

  const handleRetryPayment = async () => {
    if (!order) return;
    setActionBusy(true);
    setError(null);
    try {
      const res = await api.post('/payments', {
        orderId: order.id,
        method: payMethod,
        accountHint: payAccountHint.slice(-4) || '4242',
        simulateFailure: false,
      });
      setOrder(res.data.order);
      setNotice(`Payment confirmed (${res.data.payment.transaction_id}) and stock deduction finalized.`);
    } catch (err) {
      setError(extractApiError(err, 'Payment transaction failed.'));
    } finally {
      setActionBusy(false);
    }
  };

  const handleCancelOrder = async () => {
    if (!order) return;
    setActionBusy(true);
    setError(null);
    try {
      const res = await api.put<Order>(`/orders/${order.id}/cancel`, {
        reason: 'Cancelled by customer',
      });
      setOrder(res.data);
      setNotice('Order cancelled and stock/payment compensated.');
    } catch (err) {
      setError(extractApiError(err, 'Unable to cancel order.'));
    } finally {
      setActionBusy(false);
    }
  };

  const handleResubmitRx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order || !resubmitFile.trim()) return;
    setActionBusy(true);
    setError(null);
    try {
      const res = await api.put<Order>(`/orders/${order.id}/resubmit-rx`, {
        prescriptionFileName: resubmitFile.trim(),
      });
      setOrder(res.data);
      setResubmitFile('');
      setNotice('Updated prescription submitted to pharmacist review queue.');
    } catch (err) {
      setError(extractApiError(err, 'Failed to resubmit prescription.'));
    } finally {
      setActionBusy(false);
    }
  };

  const handleSubmitReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order) return;
    setActionBusy(true);
    setError(null);
    try {
      const res = await api.post('/returns', {
        orderId: order.id,
        medicineId: returnMedId,
        quantity: returnQty,
        reason: returnReason,
        evidenceFileName: returnEvidence,
      });
      setNotice(`Return request ${res.data.return_number} submitted for warehouse/admin review.`);
      setReturnEvidence('');
    } catch (err) {
      setError(extractApiError(err, 'Failed to submit return request.'));
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
      <div className="pb-6 border-b border-[#DCEAED] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[#0F6E6E]">Cold-Chain Shipment Visibility</p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#02475B] mt-1">
            Order Tracking &amp; Fulfillment Ledger
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Inspect live cold-chain milestones, prescription review status, delivery assignments, and receipts.
          </p>
        </div>

        <form onSubmit={handlePublicLookup} className="flex gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 text-[#0F6E6E] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={lookupCode}
              onChange={(e) => setLookupCode(e.target.value)}
              placeholder="Tracking or Order # (e.g. APX-TRK-904101)"
              className="w-full h-11 pl-9 pr-3 text-xs font-mono bg-white border border-[#DCEAED] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#02475B]"
            />
          </div>
          <button
            type="submit"
            className="h-11 px-5 text-xs font-semibold text-white bg-[#02475B] hover:bg-[#013849] rounded-lg whitespace-nowrap transition-colors"
          >
            Track
          </button>
        </form>
      </div>

      {error && (
        <div className="mt-6 p-4 rounded-xl border border-rose-200 bg-rose-50 text-sm text-rose-800">
          {error}
        </div>
      )}

      {notice && (
        <div className="mt-6 p-4 rounded-xl border border-[#B7D8DE] bg-[#EBF5F6] text-sm text-[#02475B]">
          {notice}
        </div>
      )}

      {loading && <div className="mt-8 h-64 rounded-xl border border-[#DCEAED] bg-[#EBF5F6]/50 animate-pulse" />}

      {!loading && order && (
        <div className="mt-8 space-y-6 sm:space-y-8">
          <div className="border border-[#DCEAED] rounded-xl p-5 sm:p-6 bg-white flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-xs text-slate-500 font-mono">
                <span className="font-semibold text-[#02475B]">Order: {order.orderNumber}</span>
                <span aria-hidden="true">·</span>
                <span>Tracking: {order.trackingNumber}</span>
              </div>
              <div className="mt-2.5 flex flex-wrap items-center gap-3 sm:gap-4">
                <OrderStatusLabel status={order.orderStatus} />
                <span className="text-xs text-slate-500">
                  Payment: <strong className="text-[#02475B]">{order.paymentStatus}</strong>
                </span>
                <span className="text-xs text-slate-500">
                  Rx: <strong className="text-[#02475B]">{order.prescriptionStatus}</strong>
                </span>
                <span className="text-xs text-slate-500">
                  Est. Delivery: <span className="font-mono text-[#02475B]">{order.estimatedDelivery}</span>
                </span>
              </div>
              {order.prescriptionRemarks && (
                <p className="mt-2 text-xs text-slate-600">
                  Pharmacist note: {order.prescriptionRemarks}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {order.orderStatus === 'FAILED' && (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={handleRetryPayment}
                  className="inline-flex items-center gap-1.5 px-4 h-10 text-xs font-semibold text-white bg-[#02475B] hover:bg-[#013849] rounded-lg transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Retry Payment
                </button>
              )}
              {!['SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'].includes(order.orderStatus) && (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={handleCancelOrder}
                  className="inline-flex items-center gap-1.5 px-4 h-10 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition-colors"
                >
                  <XCircle className="w-3.5 h-3.5" /> Cancel Order
                </button>
              )}
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 h-10 text-xs font-semibold text-[#02475B] bg-[#EBF5F6] hover:bg-[#DCEAED] rounded-lg transition-colors"
              >
                <Printer className="w-3.5 h-3.5" /> Print Invoice
              </button>
            </div>
          </div>

          {/* Rx Resubmission Box */}
          {(order.prescriptionStatus === 'RESUBMISSION_REQUIRED' || order.prescriptionStatus === 'REJECTED') && (
            <form onSubmit={handleResubmitRx} className="border border-amber-300 rounded-xl p-5 bg-[#FFF8EB] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-sm font-bold text-[#02475B]">
                  Prescription Resubmission Required
                </h2>
                <p className="text-xs text-slate-700 mt-1">
                  {order.prescriptionRemarks || 'Please upload a clearer signed physician prescription (PDF, JPG, or PNG).'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <label className="inline-flex items-center gap-1.5 px-3.5 h-10 text-xs font-semibold text-[#02475B] bg-white border border-[#DCEAED] rounded-lg cursor-pointer hover:bg-[#F3F8F9]">
                  <Upload className="w-3.5 h-3.5 text-[#0F6E6E]" />
                  <span>{resubmitFile || 'Select Rx File'}</span>
                  <input
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png"
                    className="sr-only"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) setResubmitFile(f.name);
                    }}
                  />
                </label>
                <button
                  type="submit"
                  disabled={!resubmitFile || actionBusy}
                  className="px-4 h-10 text-xs font-semibold text-white bg-[#02475B] hover:bg-[#013849] disabled:bg-slate-300 rounded-lg transition-colors"
                >
                  Resubmit Rx
                </button>
              </div>
            </form>
          )}

          {/* Payment & Transaction Details */}
          <section className="border border-[#DCEAED] rounded-xl p-5 sm:p-6 bg-white space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-[#0F6E6E]" />
                <h2 className="font-display text-base font-bold text-[#02475B]">
                  Payment &amp; Transaction Details
                </h2>
              </div>
              <OrderStatusLabel status={order.paymentStatus} />
            </div>

            {order.payment ? (
              <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs p-4 rounded-xl bg-[#F6FAFB] border border-[#DCEAED]">
                <div>
                  <dt className="text-slate-500">Transaction ID</dt>
                  <dd className="mt-1 flex items-center gap-2 font-mono font-semibold text-[#02475B]">
                    <span>{order.payment.transactionId}</span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(order.payment!.transactionId);
                        setCopiedTx(true);
                        setTimeout(() => setCopiedTx(false), 2000);
                      }}
                      title="Copy Transaction ID"
                      className="text-slate-500 hover:text-[#02475B]"
                    >
                      {copiedTx ? <Check className="w-3.5 h-3.5 text-[#0F6E6E]" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Payment Method</dt>
                  <dd className="mt-1 font-medium text-slate-900">
                    {order.payment.method} · {order.payment.maskedReference}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Transaction Amount</dt>
                  <dd className="mt-1 font-mono font-semibold text-[#02475B] tabular-nums">
                    ${Number(order.payment.amount).toFixed(2)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Recorded At</dt>
                  <dd className="mt-1 font-mono text-slate-700">{order.payment.createdAt}</dd>
                </div>
              </dl>
            ) : (
              <p className="text-xs text-slate-600">
                No completed transaction recorded for this order yet. Select a payment option below to generate a transaction.
              </p>
            )}

            {order.paymentStatus !== 'SUCCESS' && order.orderStatus !== 'CANCELLED' && (
              <div className="p-4 rounded-xl border border-[#B7D8DE] bg-[#EBF5F6]/50 space-y-3">
                <p className="text-xs font-semibold text-[#02475B]">
                  Select Payment Option to Complete Transaction
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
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
                      onClick={() => setPayMethod(opt.id)}
                      className={`h-10 px-3 text-xs font-semibold rounded-lg border text-left transition-colors ${
                        payMethod === opt.id
                          ? 'border-[#02475B] bg-white text-[#02475B] shadow-xs'
                          : 'border-[#DCEAED] bg-white/80 text-slate-700 hover:border-[#0F6E6E]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
                  {payMethod !== 'COD' && (
                    <input
                      type="text"
                      maxLength={24}
                      value={payAccountHint}
                      onChange={(e) => setPayAccountHint(e.target.value)}
                      placeholder={payMethod === 'UPI' ? 'UPI ID (e.g. clinic@okbank)' : 'Last 4 digits / Bank Ref'}
                      className="h-10 px-3.5 text-xs bg-white border border-[#DCEAED] rounded-lg sm:w-64 focus:outline-none focus:ring-2 focus:ring-[#02475B]"
                    />
                  )}
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={handleRetryPayment}
                    className="inline-flex items-center justify-center gap-1.5 px-5 h-10 text-xs font-semibold text-white bg-[#02475B] hover:bg-[#0F6E6E] disabled:bg-slate-400 rounded-lg transition-colors"
                  >
                    <CreditCard className="w-3.5 h-3.5" />
                    {actionBusy ? 'Processing Transaction...' : 'Pay Now & Get Transaction'}
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* Delivery Shipment Details */}
          {order.shipment && (
            <section className="border border-[#DCEAED] rounded-xl p-5 sm:p-6 bg-white">
              <h2 className="font-display text-base font-bold text-[#02475B] mb-3">
                Active Delivery Shipment
              </h2>
              <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                <div>
                  <dt className="text-slate-500">Shipment #</dt>
                  <dd className="mt-1 font-mono font-semibold text-[#02475B]">{order.shipment.shipment_number}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Delivery Partner</dt>
                  <dd className="mt-1 font-medium text-slate-900">{order.shipment.delivery_partner_name}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Shipment Status</dt>
                  <dd className="mt-1">
                    <OrderStatusLabel status={order.shipment.status} />
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Proof of Delivery</dt>
                  <dd className="mt-1 font-mono text-slate-900">{order.shipment.proof_of_delivery || 'Pending Delivery'}</dd>
                </div>
              </dl>
            </section>
          )}

          {/* Timeline */}
          <section className="border border-[#DCEAED] rounded-xl p-5 sm:p-6 bg-white">
            <h2 className="font-display text-base font-bold text-[#02475B] mb-4">Fulfillment Timeline</h2>
            <ol className="space-y-4">
              {order.timeline.map((step) => (
                <li key={step.id} className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2 pb-3 border-b border-[#EBF5F6] last:border-0 last:pb-0">
                  <div>
                    <OrderStatusLabel status={step.status} />
                    <p className="text-sm text-slate-700 mt-1">{step.note}</p>
                  </div>
                  <span className="font-mono text-xs text-slate-500 tabular-nums shrink-0">
                    {step.createdAt}
                  </span>
                </li>
              ))}
            </ol>
          </section>

          {/* Line Items & Invoice */}
          <section className="border border-[#DCEAED] rounded-xl overflow-hidden bg-white">
            <div className="px-5 sm:px-6 py-4 bg-[#EBF5F6]/70 border-b border-[#DCEAED] flex flex-wrap justify-between items-center gap-2">
              <h2 className="font-display text-base font-bold text-[#02475B]">Invoice &amp; Batch Allocations</h2>
              <span className="text-xs text-[#0F6E6E] font-medium">
                Rx Status: {order.prescriptionStatus}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#DCEAED] text-slate-500">
                  <tr>
                    <th className="py-3 px-5 sm:px-6 font-medium">Medicine</th>
                    <th className="py-3 px-4 font-medium">FEFO Batch</th>
                    <th className="py-3 px-4 font-medium text-right">Qty</th>
                    <th className="py-3 px-4 font-medium text-right">Unit Price</th>
                    <th className="py-3 px-5 sm:px-6 font-medium text-right">Line Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EBF5F6]">
                  {order.items.map((item) => (
                    <tr key={item.id}>
                      <td className="py-3 px-5 sm:px-6 font-medium text-slate-900">{item.medicineName}</td>
                      <td className="py-3 px-4 font-mono text-slate-600">{item.batchNumber}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right">{item.quantity}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right">${item.unitPrice.toFixed(2)}</td>
                      <td className="py-3 px-5 sm:px-6 font-mono tabular-nums text-right font-semibold text-[#02475B]">${item.lineTotal.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="p-5 sm:p-6 bg-[#F6FAFB] border-t border-[#DCEAED] flex flex-col sm:flex-row justify-between gap-6 text-xs">
              <div>
                <p className="font-semibold text-[#02475B]">Delivery Destination</p>
                <p className="text-slate-600 mt-1">
                  {order.deliveryAddress.recipientName} · {order.deliveryAddress.phone}
                </p>
                <p className="text-slate-600">
                  {order.deliveryAddress.line1}, {order.deliveryAddress.city}, {order.deliveryAddress.state} {order.deliveryAddress.postalCode}
                </p>
                {order.payment && (
                  <p className="mt-2 text-slate-600 font-mono">
                    Receipt: {order.payment.transactionId} ({order.payment.maskedReference})
                  </p>
                )}
              </div>
              <dl className="space-y-1.5 min-w-[200px]">
                <div className="flex justify-between">
                  <dt className="text-slate-600">Subtotal</dt>
                  <dd className="font-mono tabular-nums">${order.subtotal.toFixed(2)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-600">Tax</dt>
                  <dd className="font-mono tabular-nums">${order.tax.toFixed(2)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-600">Shipping</dt>
                  <dd className="font-mono tabular-nums">${order.shippingFee.toFixed(2)}</dd>
                </div>
                <div className="flex justify-between pt-2 border-t border-[#DCEAED] text-sm font-bold text-[#02475B]">
                  <dt>Total</dt>
                  <dd className="font-mono tabular-nums">${order.totalAmount.toFixed(2)}</dd>
                </div>
              </dl>
            </div>
          </section>

          {/* Return Request Form for Delivered Orders */}
          {order.orderStatus === 'DELIVERED' && (
            <form onSubmit={handleSubmitReturn} className="border border-[#DCEAED] rounded-xl p-5 sm:p-6 bg-white space-y-4">
              <div className="flex items-center gap-2">
                <RotateCcw className="w-4 h-4 text-[#0F6E6E]" />
                <h2 className="font-display text-base font-bold text-[#02475B]">
                  Request Return or Replacement (Delivered Order)
                </h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <select
                  value={returnMedId}
                  onChange={(e) => setReturnMedId(Number(e.target.value))}
                  className="h-10 px-3 text-xs border border-[#DCEAED] rounded-lg sm:col-span-2 focus:outline-none focus:ring-2 focus:ring-[#02475B]"
                >
                  {order.items.map((item) => (
                    <option key={item.id} value={item.medicineId}>
                      {item.medicineName} (Ordered: {item.quantity})
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  value={returnQty}
                  onChange={(e) => setReturnQty(Number(e.target.value))}
                  className="h-10 px-3 text-xs border border-[#DCEAED] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#02475B]"
                  placeholder="Return Qty"
                />
                <input
                  type="text"
                  value={returnEvidence}
                  onChange={(e) => setReturnEvidence(e.target.value)}
                  className="h-10 px-3 text-xs border border-[#DCEAED] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#02475B]"
                  placeholder="Photo filename (optional)"
                />
                <input
                  type="text"
                  required
                  value={returnReason}
                  onChange={(e) => setReturnReason(e.target.value)}
                  className="h-10 px-3 text-xs border border-[#DCEAED] rounded-lg sm:col-span-3 focus:outline-none focus:ring-2 focus:ring-[#02475B]"
                  placeholder="Describe issue (damaged cold pack, wrong item, seal broken)"
                />
                <button
                  type="submit"
                  disabled={actionBusy}
                  className="h-10 px-4 text-xs font-semibold text-white bg-[#02475B] hover:bg-[#013849] rounded-lg transition-colors"
                >
                  Submit Return
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Public Tracking Lookup Result */}
      {!loading && !order && publicTrack && (
        <div className="mt-8 border border-[#DCEAED] rounded-xl p-5 sm:p-6 bg-white space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#DCEAED]">
            <div>
              <p className="font-mono text-xs text-slate-500">
                {publicTrack.orderNumber} · {publicTrack.trackingNumber}
              </p>
              <div className="mt-2">
                <OrderStatusLabel status={publicTrack.orderStatus} />
              </div>
            </div>
            <div className="text-xs text-slate-600 sm:text-right">
              <p>Carrier: {publicTrack.carrier}</p>
              <p className="font-mono">Est. Delivery: {publicTrack.estimatedDelivery}</p>
            </div>
          </div>

          <ol className="space-y-3">
            {publicTrack.timeline.map((t: any, idx: number) => (
              <li key={idx} className="flex flex-col sm:flex-row sm:justify-between sm:items-baseline gap-2 text-sm pb-2 border-b border-[#EBF5F6] last:border-0">
                <div>
                  <OrderStatusLabel status={t.status} />
                  <p className="text-slate-700 mt-1 text-xs">{t.note}</p>
                </div>
                <span className="font-mono text-xs text-slate-500 tabular-nums">{t.created_at}</span>
              </li>
            ))}
          </ol>
        </div>
      )}

      {!loading && !order && !publicTrack && !error && (
        <div className="mt-10 border border-[#DCEAED] rounded-xl p-8 sm:p-10 text-center bg-[#EBF5F6]/50">
          <p className="font-display text-base font-semibold text-[#02475B]">
            Enter a Tracking Number or Order ID above
          </p>
          <p className="text-xs text-slate-600 mt-1">
            Try sample shipment <span className="font-mono font-semibold text-[#02475B]">APX-TRK-904101</span> or{' '}
            <Link to="/profile" className="text-[#0F6E6E] font-semibold hover:text-[#02475B] hover:underline">
              view your order history
            </Link>
            .
          </p>
        </div>
      )}
    </div>
  );
}
