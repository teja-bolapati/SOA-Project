import { CheckCircle2, ClipboardCheck, RotateCcw, Truck, XCircle } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, extractApiError } from '../../api/client';
import { OrderStatusLabel } from '../StatusText';
import type { Order, ReturnRequest, ShipmentRecord } from '../../types';

interface Props {
  orders: Order[];
  shipments: ShipmentRecord[];
  deliveryPartners: Array<{ id: number; name: string; email: string; phone: string }>;
  returns: ReturnRequest[];
  userRole: string;
  onRefresh: () => void;
  notify: (type: 'ok' | 'err', text: string) => void;
  viewMode: 'prescriptions' | 'orders' | 'deliveries' | 'returns';
}

export function FulfillmentPanels({
  orders,
  shipments,
  deliveryPartners,
  returns,
  userRole,
  onRefresh,
  notify,
  viewMode,
}: Props) {
  const [rxFilter, setRxFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'RESUBMISSION_REQUIRED'>('ALL');
  const [rxRemarks, setRxRemarks] = useState<Record<number, string>>({});

  // Create Shipment form
  const [shipOrderId, setShipOrderId] = useState<string>('');
  const [shipPartnerId, setShipPartnerId] = useState<string>(String(deliveryPartners[0]?.id || ''));
  const [shipDetails, setShipDetails] = useState('Insulated Cold-Chain Pharmaceutical Parcel');

  // Proof of delivery notes
  const [podNotes, setPodNotes] = useState<Record<number, string>>({});
  // Return resolution notes
  const [retNotes, setRetNotes] = useState<Record<number, string>>({});

  const handleVerifyRx = async (orderId: number, decision: 'APPROVED' | 'REJECTED' | 'RESUBMISSION_REQUIRED') => {
    try {
      await api.put(`/orders/${orderId}/verify-rx`, {
        decision,
        remarks: rxRemarks[orderId] || (decision === 'APPROVED' ? 'Verified against clinical formulary' : 'Clarification required'),
      });
      notify('ok', `Prescription marked ${decision}.`);
      onRefresh();
    } catch (err) {
      notify('err', extractApiError(err, 'Failed to review prescription.'));
    }
  };

  const handleStatusChange = async (orderId: number, status: string) => {
    try {
      await api.put(`/orders/${orderId}/status`, { status });
      notify('ok', `Order status updated to ${status}.`);
      onRefresh();
    } catch (err) {
      notify('err', extractApiError(err, 'Failed to update order status.'));
    }
  };

  const handleCancelOrder = async (orderId: number) => {
    try {
      await api.put(`/orders/${orderId}/cancel`, { reason: 'Cancelled by operations team' });
      notify('ok', 'Order cancelled and inventory/payment compensated.');
      onRefresh();
    } catch (err) {
      notify('err', extractApiError(err, 'Failed to cancel order.'));
    }
  };

  const handleCreateShipment = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetId = Number(shipOrderId || eligibleOrders[0]?.id);
    if (!targetId) return;
    try {
      await api.post('/deliveries', {
        orderId: targetId,
        deliveryPartnerId: shipPartnerId ? Number(shipPartnerId) : undefined,
        packageDetails: shipDetails,
      });
      notify('ok', 'Shipment created and assigned for delivery.');
      setShipOrderId('');
      onRefresh();
    } catch (err) {
      notify('err', extractApiError(err, 'Failed to create shipment.'));
    }
  };

  const handleAssignPartner = async (shipmentId: number, partnerId: number) => {
    try {
      await api.put(`/deliveries/${shipmentId}/assign`, { deliveryPartnerId: partnerId });
      notify('ok', 'Delivery partner reassigned.');
      onRefresh();
    } catch (err) {
      notify('err', extractApiError(err, 'Failed to assign partner.'));
    }
  };

  const handleShipmentStatus = async (shipmentId: number, status: string) => {
    try {
      await api.put(`/deliveries/${shipmentId}/status`, {
        status,
        proofOfDelivery: podNotes[shipmentId] || (status === 'DELIVERED' ? 'Signed by clinic reception' : ''),
      });
      notify('ok', `Shipment status updated to ${status}.`);
      onRefresh();
    } catch (err) {
      notify('err', extractApiError(err, 'Failed to update shipment status.'));
    }
  };

  const handleReturnDecision = async (returnId: number, status: 'APPROVED' | 'REJECTED' | 'COMPLETED') => {
    try {
      await api.put(`/returns/${returnId}/status`, {
        status,
        resolutionNote: retNotes[returnId] || `Marked ${status} by operations`,
      });
      notify('ok', `Return request marked ${status}.`);
      onRefresh();
    } catch (err) {
      notify('err', extractApiError(err, 'Failed to update return request.'));
    }
  };

  const rxOrders = orders.filter((o) => {
    const hasRx = o.prescriptionFileName || o.items.some((i) => i.prescriptionRequired);
    if (!hasRx) return false;
    if (rxFilter !== 'ALL' && o.prescriptionStatus !== rxFilter) return false;
    return true;
  });

  const eligibleOrders = orders.filter(
    (o) => ['CONFIRMED', 'PROCESSING', 'PACKED'].includes(o.orderStatus) && !o.shipment
  );

  return (
    <div className="space-y-6">
      {/* PRESCRIPTION VERIFICATION */}
      {viewMode === 'prescriptions' && (
        <div className="space-y-4">
          <div className="w-full overflow-x-auto pb-1">
            <div className="inline-flex items-center gap-1.5 p-1 bg-white border border-[#DCEAED] rounded-lg min-w-max">
              {(['ALL', 'PENDING', 'APPROVED', 'RESUBMISSION_REQUIRED', 'REJECTED'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setRxFilter(st)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap transition-colors ${
                    rxFilter === st ? 'bg-[#02475B] text-white' : 'text-slate-600 hover:bg-[#EBF5F6] hover:text-[#02475B]'
                  }`}
                >
                  {st.replace(/_/g, ' ')}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white border border-[#DCEAED] rounded-xl overflow-hidden">
            <div className="px-5 sm:px-6 py-4 bg-[#EBF5F6]/70 border-b border-[#DCEAED]">
              <h2 className="font-display text-sm font-bold text-[#02475B] flex items-center gap-2">
                <ClipboardCheck className="w-4 h-4 text-[#0F6E6E]" /> Pharmacist Prescription Verification Queue
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#DCEAED] text-slate-600">
                  <tr>
                    <th className="py-3 px-5 font-medium">Order #</th>
                    <th className="py-3 px-4 font-medium">Patient / Customer</th>
                    <th className="py-3 px-4 font-medium">Rx Medicines</th>
                    <th className="py-3 px-4 font-medium">Document</th>
                    <th className="py-3 px-4 font-medium">Rx Status</th>
                    <th className="py-3 px-5 font-medium text-right">Pharmacist Review</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EBF5F6]">
                  {rxOrders.map((o) => (
                    <tr key={o.id} className="align-top hover:bg-[#F6FAFB]">
                      <td className="py-3 px-5 font-mono font-semibold text-[#02475B] whitespace-nowrap">
                        <Link to={`/orders/${o.id}`} className="text-[#0F6E6E] hover:text-[#02475B] hover:underline">{o.orderNumber}</Link>
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-900">{o.customerName}</p>
                        <p className="text-slate-500">{o.customerEmail}</p>
                      </td>
                      <td className="py-3 px-4 space-y-0.5">
                        {o.items.filter((i) => i.prescriptionRequired).map((i) => (
                          <div key={i.id}>{i.medicineName} × {i.quantity}</div>
                        ))}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-700">
                        {o.prescriptionFileName || 'None'}
                        {o.prescriptionRemarks && (
                          <p className="font-sans text-[11px] text-slate-500 mt-1">{o.prescriptionRemarks}</p>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <OrderStatusLabel status={o.prescriptionStatus} />
                      </td>
                      <td className="py-3 px-5 text-right space-y-1.5">
                        <input
                          type="text"
                          placeholder="Pharmacist remarks"
                          value={rxRemarks[o.id] || ''}
                          onChange={(e) => setRxRemarks({ ...rxRemarks, [o.id]: e.target.value })}
                          className="h-7 w-48 px-2 text-[11px] border border-[#DCEAED] rounded"
                        />
                        <div className="flex justify-end gap-1">
                          <button type="button" onClick={() => handleVerifyRx(o.id, 'APPROVED')} className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#02475B] bg-[#EBF5F6] border border-[#B7D8DE] rounded hover:bg-[#DCEAED]">
                            <CheckCircle2 className="w-3 h-3" /> Approve
                          </button>
                          <button type="button" onClick={() => handleVerifyRx(o.id, 'RESUBMISSION_REQUIRED')} className="px-2 py-1 text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded hover:bg-amber-100">
                            Resubmit
                          </button>
                          <button type="button" onClick={() => handleVerifyRx(o.id, 'REJECTED')} className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-rose-800 bg-rose-50 border border-rose-200 rounded hover:bg-rose-100">
                            <XCircle className="w-3 h-3" /> Reject
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ORDERS & PICKING/PACKING */}
      {viewMode === 'orders' && (
        <div className="bg-white border border-[#DCEAED] rounded-xl overflow-hidden">
          <div className="px-5 sm:px-6 py-4 bg-[#EBF5F6]/70 border-b border-[#DCEAED]">
            <h2 className="font-display text-sm font-bold text-[#02475B]">Orders &amp; Warehouse Fulfillment</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#DCEAED] bg-[#F6FAFB] text-slate-600">
                <tr>
                  <th className="py-3 px-5 font-medium">Order #</th>
                  <th className="py-3 px-4 font-medium">Customer</th>
                  <th className="py-3 px-4 font-medium">Rx Status</th>
                  <th className="py-3 px-4 font-medium">Order Status</th>
                  <th className="py-3 px-4 font-medium">Payment</th>
                  <th className="py-3 px-4 font-medium text-right">Total</th>
                  <th className="py-3 px-5 font-medium text-right">Fulfillment Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EBF5F6]">
                {orders.map((o) => (
                  <tr key={o.id} className="hover:bg-[#F6FAFB]">
                    <td className="py-3 px-5 font-mono font-semibold text-[#02475B] whitespace-nowrap">
                      <Link to={`/orders/${o.id}`} className="text-[#0F6E6E] hover:text-[#02475B] hover:underline">{o.orderNumber}</Link>
                    </td>
                    <td className="py-3 px-4">
                      <p className="text-slate-900 font-medium">{o.customerName}</p>
                      <p className="text-slate-500">{o.customerEmail}</p>
                    </td>
                    <td className="py-3 px-4">
                      <OrderStatusLabel status={o.prescriptionStatus} />
                    </td>
                    <td className="py-3 px-4">
                      <OrderStatusLabel status={o.orderStatus} />
                    </td>
                    <td className="py-3 px-4">{o.paymentStatus}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right font-semibold">${o.totalAmount.toFixed(2)}</td>
                    <td className="py-3 px-5 text-right space-x-2 whitespace-nowrap">
                      {!['CANCELLED', 'FAILED', 'DELIVERED'].includes(o.orderStatus) && (
                        <select
                          aria-label={`Update status for ${o.orderNumber}`}
                          value={o.orderStatus}
                          onChange={(e) => handleStatusChange(o.id, e.target.value)}
                          className="h-8 px-2 text-xs border border-[#DCEAED] rounded bg-white"
                        >
                          <option value={o.orderStatus}>{o.orderStatus}</option>
                          {['PROCESSING', 'PACKED', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED'].map((st) => (
                            <option key={st} value={st}>{st}</option>
                          ))}
                        </select>
                      )}
                      {['ADMIN', 'WAREHOUSE_MANAGER'].includes(userRole) &&
                        !['SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'].includes(o.orderStatus) && (
                          <button
                            type="button"
                            onClick={() => handleCancelOrder(o.id)}
                            className="px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 rounded"
                          >
                            Cancel
                          </button>
                        )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* DELIVERIES & SHIPMENTS */}
      {viewMode === 'deliveries' && (
        <div className="space-y-6">
          {(userRole === 'ADMIN' || userRole === 'WAREHOUSE_MANAGER') && (
            <form onSubmit={handleCreateShipment} className="bg-white border border-[#DCEAED] rounded-xl p-5 sm:p-6 space-y-4">
              <h2 className="font-display text-sm font-bold text-[#02475B] flex items-center gap-2">
                <Truck className="w-4 h-4 text-[#0F6E6E]" /> Dispatch Shipment &amp; Assign Delivery Partner
              </h2>
              {eligibleOrders.length === 0 ? (
                <p className="text-xs text-slate-500">No confirmed/packed orders awaiting shipment dispatch.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <select
                    value={shipOrderId || String(eligibleOrders[0]?.id || '')}
                    onChange={(e) => setShipOrderId(e.target.value)}
                    className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg bg-white"
                  >
                    {eligibleOrders.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.orderNumber} — {o.customerName} ({o.orderStatus})
                      </option>
                    ))}
                  </select>
                  <select
                    value={shipPartnerId}
                    onChange={(e) => setShipPartnerId(e.target.value)}
                    className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg bg-white"
                  >
                    <option value="">Default Simulated Fleet</option>
                    {deliveryPartners.map((p) => (
                      <option key={p.id} value={p.id}>{p.name} ({p.email})</option>
                    ))}
                  </select>
                  <input
                    value={shipDetails}
                    onChange={(e) => setShipDetails(e.target.value)}
                    placeholder="Package details"
                    className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg"
                  />
                  <button type="submit" className="h-9 px-4 text-xs font-semibold text-white bg-[#02475B] hover:bg-[#013849] rounded-lg transition-colors">
                    Create Shipment
                  </button>
                </div>
              )}
            </form>
          )}

          <div className="bg-white border border-[#DCEAED] rounded-xl overflow-hidden">
            <div className="px-5 sm:px-6 py-4 bg-[#EBF5F6]/70 border-b border-[#DCEAED]">
              <h2 className="font-display text-sm font-bold text-[#02475B]">Active &amp; Completed Shipments</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#DCEAED] text-slate-600">
                  <tr>
                    <th className="py-3 px-5 font-medium">Shipment / Order</th>
                    <th className="py-3 px-4 font-medium">Recipient &amp; Address</th>
                    <th className="py-3 px-4 font-medium">Delivery Partner</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium">Proof of Delivery</th>
                    <th className="py-3 px-5 font-medium text-right">Update Milestone</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EBF5F6]">
                  {shipments.map((s) => (
                    <tr key={s.id} className="align-top hover:bg-[#F6FAFB]">
                      <td className="py-3 px-5 font-mono whitespace-nowrap">
                        <p className="font-semibold text-[#02475B]">{s.shipment_number}</p>
                        <p className="text-slate-500">{s.order_number} · {s.tracking_number}</p>
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-900">{s.customer_name}</p>
                        <p className="text-slate-500">
                          {s.deliveryAddress?.line1}, {s.deliveryAddress?.city} {s.deliveryAddress?.postalCode}
                        </p>
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-900">{s.delivery_partner_name}</p>
                        {userRole === 'ADMIN' && deliveryPartners.length > 0 && (
                          <select
                            aria-label={`Assign partner for ${s.shipment_number}`}
                            value={s.delivery_partner_id || ''}
                            onChange={(e) => e.target.value && handleAssignPartner(s.id, Number(e.target.value))}
                            className="mt-1 h-7 px-2 text-[11px] border border-[#DCEAED] rounded bg-white"
                          >
                            <option value="">Reassign Partner...</option>
                            {deliveryPartners.map((dp) => (
                              <option key={dp.id} value={dp.id}>{dp.name}</option>
                            ))}
                          </select>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <OrderStatusLabel status={s.status} />
                      </td>
                      <td className="py-3 px-4">
                        <input
                          type="text"
                          placeholder={s.proof_of_delivery || 'POD signature / note'}
                          value={podNotes[s.id] ?? ''}
                          onChange={(e) => setPodNotes({ ...podNotes, [s.id]: e.target.value })}
                          className="h-7 w-40 px-2 text-[11px] border border-[#DCEAED] rounded"
                        />
                        {s.proof_of_delivery && (
                          <p className="text-[11px] text-[#0F6E6E] mt-0.5">{s.proof_of_delivery}</p>
                        )}
                      </td>
                      <td className="py-3 px-5 text-right">
                        <select
                          aria-label={`Delivery status for ${s.shipment_number}`}
                          value={s.status}
                          onChange={(e) => handleShipmentStatus(s.id, e.target.value)}
                          className="h-8 px-2 text-xs border border-[#DCEAED] rounded bg-white"
                        >
                          {['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'DELIVERY_FAILED'].map((st) => (
                            <option key={st} value={st}>{st}</option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* RETURNS MANAGEMENT */}
      {viewMode === 'returns' && (
        <div className="bg-white border border-[#DCEAED] rounded-xl overflow-hidden">
          <div className="px-5 sm:px-6 py-4 bg-[#EBF5F6]/70 border-b border-[#DCEAED]">
            <h2 className="font-display text-sm font-bold text-[#02475B] flex items-center gap-2">
              <RotateCcw className="w-4 h-4 text-[#0F6E6E]" /> Customer Return &amp; Replacement Requests
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#DCEAED] text-slate-600">
                <tr>
                  <th className="py-3 px-5 font-medium">Return #</th>
                  <th className="py-3 px-4 font-medium">Order / Medicine</th>
                  <th className="py-3 px-4 font-medium text-right">Qty</th>
                  <th className="py-3 px-4 font-medium">Reason</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-5 font-medium text-right">Resolution Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EBF5F6]">
                {returns.map((r) => (
                  <tr key={r.id} className="hover:bg-[#F6FAFB]">
                    <td className="py-3 px-5 font-mono font-semibold text-[#02475B]">{r.return_number}</td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900">{r.medicine_name}</p>
                      <p className="font-mono text-slate-500">{r.order_number || r.order_id}</p>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right">{r.quantity}</td>
                    <td className="py-3 px-4 text-slate-700">{r.reason}</td>
                    <td className="py-3 px-4"><OrderStatusLabel status={r.status} /></td>
                    <td className="py-3 px-5 text-right space-x-1.5 whitespace-nowrap">
                      <input
                        type="text"
                        placeholder="Resolution note"
                        value={retNotes[r.id] || ''}
                        onChange={(e) => setRetNotes({ ...retNotes, [r.id]: e.target.value })}
                        className="h-7 w-36 px-2 text-[11px] border border-[#DCEAED] rounded"
                      />
                      <button type="button" onClick={() => handleReturnDecision(r.id, 'APPROVED')} className="px-2 py-1 text-[11px] font-semibold text-[#0F6E6E] bg-[#EBF5F6] border border-[#B7D8DE] rounded">
                        Approve
                      </button>
                      <button type="button" onClick={() => handleReturnDecision(r.id, 'COMPLETED')} className="px-2 py-1 text-[11px] font-semibold text-white bg-[#02475B] rounded">
                        Complete
                      </button>
                      <button type="button" onClick={() => handleReturnDecision(r.id, 'REJECTED')} className="px-2 py-1 text-[11px] font-semibold text-rose-800 bg-rose-50 border border-rose-200 rounded">
                        Reject
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
