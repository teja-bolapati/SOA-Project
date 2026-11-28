import { CheckCircle2, FilePlus2, PackageCheck, ShieldCheck, Truck, XCircle } from 'lucide-react';
import { useState } from 'react';
import { api, extractApiError } from '../../api/client';
import { OrderStatusLabel } from '../StatusText';
import type { Medicine, PurchaseOrder, PurchaseRequest, Supplier, Warehouse } from '../../types';

interface Props {
  suppliers: Supplier[];
  purchaseRequests: PurchaseRequest[];
  purchaseOrders: PurchaseOrder[];
  medicines: Medicine[];
  warehouses: Warehouse[];
  userRole: string;
  onRefresh: () => void;
  notify: (type: 'ok' | 'err', text: string) => void;
  viewMode?: 'suppliers' | 'procurement' | 'receiving' | 'supplier-portal';
}

export function SupplierProcurementPanels({
  suppliers,
  purchaseRequests,
  purchaseOrders,
  medicines,
  warehouses,
  userRole,
  onRefresh,
  notify,
  viewMode = 'procurement',
}: Props) {
  // Supplier creation state
  const [supForm, setSupForm] = useState({
    companyName: '',
    contactPerson: '',
    email: '',
    phone: '',
    address: '',
    licenseNumber: '',
  });
  const [verifyRemark, setVerifyRemark] = useState<Record<number, string>>({});

  // Purchase Request form
  const [prForm, setPrForm] = useState({
    medicineId: String(medicines[0]?.id || ''),
    warehouseId: String(warehouses[0]?.id || ''),
    requestedQty: '50',
    requiredDeliveryDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    notes: 'Reorder threshold restock',
  });

  // Purchase Order form
  const [poForm, setPoForm] = useState({
    supplierId: String(suppliers.find((s) => s.verificationStatus === 'APPROVED')?.id || suppliers[0]?.id || ''),
    warehouseId: String(warehouses[0]?.id || ''),
    medicineId: String(medicines[0]?.id || ''),
    orderedQty: '80',
    unitCost: '12.50',
    expectedDeliveryDate: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10),
    purchaseRequestId: '',
  });

  // Receiving Goods state
  const [receiveTarget, setReceiveTarget] = useState<{ po: PurchaseOrder; itemId: number; medName: string; remaining: number } | null>(null);
  const [recvForm, setRecvForm] = useState({
    receivedQty: '0',
    damagedQty: '0',
    batchNumber: '',
    manufacturingDate: new Date().toISOString().slice(0, 10),
    expiryDate: '2028-11-30',
    qualityPassed: true,
  });

  // Supplier dispatch info input
  const [dispatchNote, setDispatchNote] = useState<Record<number, string>>({});

  const handleCreateSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/suppliers', supForm);
      setSupForm({ companyName: '', contactPerson: '', email: '', phone: '', address: '', licenseNumber: '' });
      notify('ok', 'Supplier onboarded in PENDING verification queue.');
      onRefresh();
    } catch (err) {
      notify('err', extractApiError(err, 'Failed to create supplier.'));
    }
  };

  const handleVerifySupplier = async (supplierId: number, status: 'APPROVED' | 'REJECTED') => {
    try {
      await api.put(`/suppliers/${supplierId}/verify`, {
        status,
        remarks: verifyRemark[supplierId] || `Marked ${status} by administrator`,
      });
      notify('ok', `Supplier marked ${status}.`);
      onRefresh();
    } catch (err) {
      notify('err', extractApiError(err, 'Verification update failed.'));
    }
  };

  const handleCreatePR = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/procurement/requests', {
        medicineId: Number(prForm.medicineId || medicines[0]?.id),
        warehouseId: Number(prForm.warehouseId || warehouses[0]?.id),
        requestedQty: Number(prForm.requestedQty),
        requiredDeliveryDate: prForm.requiredDeliveryDate,
        notes: prForm.notes,
      });
      notify('ok', 'Purchase Request submitted for procurement.');
      onRefresh();
    } catch (err) {
      notify('err', extractApiError(err, 'Failed to create purchase request.'));
    }
  };

  const handleCreatePO = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/procurement/orders', {
        supplierId: Number(poForm.supplierId),
        warehouseId: Number(poForm.warehouseId || warehouses[0]?.id),
        expectedDeliveryDate: poForm.expectedDeliveryDate,
        purchaseRequestId: poForm.purchaseRequestId ? Number(poForm.purchaseRequestId) : undefined,
        submitForApproval: true,
        items: [
          {
            medicineId: Number(poForm.medicineId || medicines[0]?.id),
            orderedQty: Number(poForm.orderedQty),
            unitCost: Number(poForm.unitCost),
          },
        ],
      });
      notify('ok', 'Purchase Order created and queued for approval.');
      setPoForm((p) => ({ ...p, purchaseRequestId: '' }));
      onRefresh();
    } catch (err) {
      notify('err', extractApiError(err, 'Failed to create purchase order.'));
    }
  };

  const handlePoStatus = async (poId: number, status: string) => {
    try {
      await api.put(`/procurement/orders/${poId}/status`, { status });
      notify('ok', `Purchase Order status updated to ${status}.`);
      onRefresh();
    } catch (err) {
      notify('err', extractApiError(err, 'Failed to update PO status.'));
    }
  };

  const handleSupplierAck = async (poId: number, ackStatus: 'ACKNOWLEDGED' | 'DISPATCHED' | 'REJECTED') => {
    try {
      await api.put(`/procurement/orders/${poId}/ack`, {
        ackStatus,
        dispatchInfo: dispatchNote[poId] || `Updated to ${ackStatus} on ${new Date().toISOString().slice(0, 10)}`,
      });
      notify('ok', `Supplier acknowledgment marked ${ackStatus}.`);
      onRefresh();
    } catch (err) {
      notify('err', extractApiError(err, 'Failed to update supplier acknowledgment.'));
    }
  };

  const handleReceiveGoods = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!receiveTarget) return;
    try {
      const res = await api.post('/warehouses/receive-po', {
        poId: receiveTarget.po.id,
        poItemId: receiveTarget.itemId,
        receivedQty: Number(recvForm.receivedQty),
        damagedQty: Number(recvForm.damagedQty),
        batchNumber: recvForm.batchNumber || `BCH-PO-${Date.now().toString().slice(-4)}`,
        manufacturingDate: recvForm.manufacturingDate,
        expiryDate: recvForm.expiryDate,
        qualityPassed: recvForm.qualityPassed,
      });
      notify('ok', `Received ${res.data.acceptedQty} accepted units (${res.data.damagedQty} damaged excluded).`);
      setReceiveTarget(null);
      onRefresh();
    } catch (err) {
      notify('err', extractApiError(err, 'PO receiving failed.'));
    }
  };

  return (
    <div className="space-y-8">
      {/* SUPPLIER DIRECTORY & VERIFICATION */}
      {(viewMode === 'suppliers' || viewMode === 'supplier-portal') && (
        <div className="space-y-6">
          {userRole === 'ADMIN' && (
            <form onSubmit={handleCreateSupplier} className="bg-white border border-[#DCEAED] rounded-xl p-5 sm:p-6 space-y-4">
              <h2 className="font-display text-sm font-bold text-[#02475B]">Onboard Pharmaceutical Supplier</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input required placeholder="Company Name" value={supForm.companyName} onChange={(e) => setSupForm({ ...supForm, companyName: e.target.value })} className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg" />
                <input required placeholder="Contact Person" value={supForm.contactPerson} onChange={(e) => setSupForm({ ...supForm, contactPerson: e.target.value })} className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg" />
                <input required type="email" placeholder="Official Email" value={supForm.email} onChange={(e) => setSupForm({ ...supForm, email: e.target.value })} className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg" />
                <input required placeholder="Phone" value={supForm.phone} onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })} className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg" />
                <input required placeholder="License # (e.g. DEA-FDA-8821)" value={supForm.licenseNumber} onChange={(e) => setSupForm({ ...supForm, licenseNumber: e.target.value })} className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg" />
                <input required placeholder="Facility Address" value={supForm.address} onChange={(e) => setSupForm({ ...supForm, address: e.target.value })} className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg" />
              </div>
              <div className="flex justify-end">
                <button type="submit" className="px-4 h-9 text-xs font-semibold text-white bg-[#02475B] hover:bg-[#013849] rounded-lg transition-colors">
                  Register Supplier
                </button>
              </div>
            </form>
          )}

          <div className="bg-white border border-[#DCEAED] rounded-xl overflow-hidden">
            <div className="px-5 sm:px-6 py-4 bg-[#EBF5F6]/70 border-b border-[#DCEAED]">
              <h2 className="font-display text-sm font-bold text-[#02475B]">
                Supplier Directory, License Verification &amp; Performance KPIs
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#DCEAED] text-slate-600">
                  <tr>
                    <th className="py-3 px-5 font-medium">Supplier</th>
                    <th className="py-3 px-4 font-medium">License #</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium text-right">POs</th>
                    <th className="py-3 px-4 font-medium text-right">On-Time %</th>
                    <th className="py-3 px-4 font-medium text-right">Delayed / Rej</th>
                    {userRole === 'ADMIN' && <th className="py-3 px-5 font-medium text-right">License Decision</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EBF5F6]">
                  {suppliers.map((s) => (
                    <tr key={s.id} className="hover:bg-[#F6FAFB]">
                      <td className="py-3 px-5">
                        <p className="font-semibold text-[#02475B]">{s.companyName}</p>
                        <p className="text-slate-500">{s.contactPerson} · {s.email}</p>
                        {s.verifications?.[0] && (
                          <p className="text-[11px] text-slate-400 mt-0.5">
                            Last review: {s.verifications[0].remarks}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-700">{s.licenseNumber}</td>
                      <td className="py-3 px-4">
                        <OrderStatusLabel status={s.verificationStatus} />
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right">{s.performance.totalOrders}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right font-semibold text-[#0F6E6E]">
                        {s.performance.onTimeRate}%
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-600">
                        {s.performance.delayedDeliveries} / {s.performance.rejectedDeliveries}
                      </td>
                      {userRole === 'ADMIN' && (
                        <td className="py-3 px-5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <input
                              type="text"
                              placeholder="Remarks"
                              value={verifyRemark[s.id] || ''}
                              onChange={(e) => setVerifyRemark({ ...verifyRemark, [s.id]: e.target.value })}
                              className="h-7 w-28 px-2 text-[11px] border border-[#DCEAED] rounded"
                            />
                            <button
                              type="button"
                              onClick={() => handleVerifySupplier(s.id, 'APPROVED')}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#02475B] bg-[#EBF5F6] hover:bg-[#DCEAED] border border-[#B7D8DE] rounded"
                            >
                              <ShieldCheck className="w-3 h-3" /> Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => handleVerifySupplier(s.id, 'REJECTED')}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-rose-800 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded"
                            >
                              <XCircle className="w-3 h-3" /> Reject
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* PURCHASE REQUESTS & PURCHASE ORDERS CREATION */}
      {viewMode === 'procurement' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form onSubmit={handleCreatePR} className="bg-white border border-[#DCEAED] rounded-xl p-5 sm:p-6 space-y-3">
            <h2 className="font-display text-sm font-bold text-[#02475B] flex items-center gap-2">
              <FilePlus2 className="w-4 h-4 text-[#0F6E6E]" /> Raise Purchase Request (PR)
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                value={prForm.medicineId || medicines[0]?.id || ''}
                onChange={(e) => setPrForm({ ...prForm, medicineId: e.target.value })}
                className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg sm:col-span-2 bg-white"
              >
                {medicines.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} (Avail: {m.availableQuantity} / Min: {m.minStockLevel})
                  </option>
                ))}
              </select>
              <select
                value={prForm.warehouseId || warehouses[0]?.id || ''}
                onChange={(e) => setPrForm({ ...prForm, warehouseId: e.target.value })}
                className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg bg-white"
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>{w.code} — {w.city}</option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                required
                value={prForm.requestedQty}
                onChange={(e) => setPrForm({ ...prForm, requestedQty: e.target.value })}
                placeholder="Requested Qty"
                className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg"
              />
              <input
                type="date"
                required
                value={prForm.requiredDeliveryDate}
                onChange={(e) => setPrForm({ ...prForm, requiredDeliveryDate: e.target.value })}
                className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg"
              />
              <input
                type="text"
                value={prForm.notes}
                onChange={(e) => setPrForm({ ...prForm, notes: e.target.value })}
                placeholder="Justification note"
                className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg"
              />
            </div>
            <button type="submit" className="px-4 h-9 text-xs font-semibold text-white bg-[#0F6E6E] hover:bg-[#0B5656] rounded-lg transition-colors">
              Submit Purchase Request
            </button>
          </form>

          {userRole === 'ADMIN' && (
            <form onSubmit={handleCreatePO} className="bg-white border border-[#DCEAED] rounded-xl p-5 sm:p-6 space-y-3">
              <h2 className="font-display text-sm font-bold text-[#02475B]">
                Create Purchase Order (Verified Suppliers Only)
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  value={poForm.supplierId}
                  onChange={(e) => setPoForm({ ...poForm, supplierId: e.target.value })}
                  className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg sm:col-span-2 bg-white"
                >
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.companyName} ({s.verificationStatus})
                    </option>
                  ))}
                </select>
                <select
                  value={poForm.medicineId || medicines[0]?.id || ''}
                  onChange={(e) => setPoForm({ ...poForm, medicineId: e.target.value })}
                  className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg sm:col-span-2 bg-white"
                >
                  {medicines.map((m) => (
                    <option key={m.id} value={m.id}>{m.name}</option>
                  ))}
                </select>
                <select
                  value={poForm.warehouseId || warehouses[0]?.id || ''}
                  onChange={(e) => setPoForm({ ...poForm, warehouseId: e.target.value })}
                  className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg bg-white"
                >
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>{w.code}</option>
                  ))}
                </select>
                <input
                  type="date"
                  required
                  value={poForm.expectedDeliveryDate}
                  onChange={(e) => setPoForm({ ...poForm, expectedDeliveryDate: e.target.value })}
                  className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg"
                />
                <input
                  type="number"
                  min={1}
                  required
                  value={poForm.orderedQty}
                  onChange={(e) => setPoForm({ ...poForm, orderedQty: e.target.value })}
                  placeholder="Order Qty"
                  className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg"
                />
                <input
                  type="number"
                  step="0.01"
                  min={0.1}
                  required
                  value={poForm.unitCost}
                  onChange={(e) => setPoForm({ ...poForm, unitCost: e.target.value })}
                  placeholder="Unit Cost ($)"
                  className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg"
                />
              </div>
              <button type="submit" className="px-4 h-9 text-xs font-semibold text-white bg-[#02475B] hover:bg-[#013849] rounded-lg transition-colors">
                Issue Purchase Order
              </button>
            </form>
          )}
        </div>
      )}

      {/* OPEN PURCHASE REQUESTS TABLE */}
      {viewMode === 'procurement' && purchaseRequests.length > 0 && (
        <div className="bg-white border border-[#DCEAED] rounded-xl overflow-hidden">
          <div className="px-5 sm:px-6 py-4 bg-[#EBF5F6]/70 border-b border-[#DCEAED]">
            <h2 className="font-display text-sm font-bold text-[#02475B]">Purchase Requests Queue</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#DCEAED] text-slate-600">
                <tr>
                  <th className="py-3 px-5 font-medium">Request #</th>
                  <th className="py-3 px-4 font-medium">Medicine</th>
                  <th className="py-3 px-4 font-medium">Vault</th>
                  <th className="py-3 px-4 font-medium text-right">Qty</th>
                  <th className="py-3 px-4 font-medium">Due Date</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  {userRole === 'ADMIN' && <th className="py-3 px-5 font-medium text-right">Convert</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EBF5F6]">
                {purchaseRequests.map((pr) => (
                  <tr key={pr.id} className="hover:bg-[#F6FAFB]">
                    <td className="py-3 px-5 font-mono font-semibold text-[#02475B]">{pr.request_number}</td>
                    <td className="py-3 px-4 text-slate-900">{pr.medicine_name}</td>
                    <td className="py-3 px-4 font-mono text-slate-600">{pr.warehouse_code}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right">{pr.requested_qty}</td>
                    <td className="py-3 px-4 font-mono tabular-nums">{pr.required_delivery_date}</td>
                    <td className="py-3 px-4">
                      <OrderStatusLabel status={pr.status} />
                    </td>
                    {userRole === 'ADMIN' && (
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        {pr.status === 'OPEN' && (
                          <button
                            type="button"
                            onClick={() =>
                              setPoForm((p) => ({
                                ...p,
                                medicineId: String(pr.medicine_id),
                                warehouseId: String(pr.warehouse_id),
                                orderedQty: String(pr.requested_qty),
                                expectedDeliveryDate: pr.required_delivery_date,
                                purchaseRequestId: String(pr.id),
                              }))
                            }
                            className="text-[#0F6E6E] font-semibold hover:text-[#02475B] hover:underline"
                          >
                            Load into PO Form
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* PO RECEIVING MODAL/PANEL */}
      {receiveTarget && (
        <form onSubmit={handleReceiveGoods} className="bg-[#EBF5F6] border border-[#B7D8DE] rounded-xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-[#02475B] flex items-center gap-2">
              <PackageCheck className="w-4 h-4 text-[#0F6E6E]" />
              Receive Goods: {receiveTarget.po.po_number} · {receiveTarget.medName}
            </h2>
            <button type="button" onClick={() => setReceiveTarget(null)} className="text-xs text-slate-600 hover:text-[#02475B]">
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-[#02475B] mb-1">Total Received Qty</label>
              <input type="number" min={1} required value={recvForm.receivedQty} onChange={(e) => setRecvForm({ ...recvForm, receivedQty: e.target.value })} className="w-full h-9 px-3 text-xs border border-[#DCEAED] rounded-lg bg-white" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#02475B] mb-1">Damaged / Rejected Qty</label>
              <input type="number" min={0} required value={recvForm.damagedQty} onChange={(e) => setRecvForm({ ...recvForm, damagedQty: e.target.value })} className="w-full h-9 px-3 text-xs border border-[#DCEAED] rounded-lg bg-white" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#02475B] mb-1">Batch Number</label>
              <input required placeholder="BCH-2026-RX1" value={recvForm.batchNumber} onChange={(e) => setRecvForm({ ...recvForm, batchNumber: e.target.value })} className="w-full h-9 px-3 text-xs border border-[#DCEAED] rounded-lg bg-white" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#02475B] mb-1">Mfg Date</label>
              <input type="date" required value={recvForm.manufacturingDate} onChange={(e) => setRecvForm({ ...recvForm, manufacturingDate: e.target.value })} className="w-full h-9 px-3 text-xs border border-[#DCEAED] rounded-lg bg-white" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#02475B] mb-1">Expiry Date</label>
              <input type="date" required value={recvForm.expiryDate} onChange={(e) => setRecvForm({ ...recvForm, expiryDate: e.target.value })} className="w-full h-9 px-3 text-xs border border-[#DCEAED] rounded-lg bg-white" />
            </div>
            <label className="flex items-center gap-2 text-xs font-semibold text-[#02475B] sm:pt-5">
              <input type="checkbox" checked={recvForm.qualityPassed} onChange={(e) => setRecvForm({ ...recvForm, qualityPassed: e.target.checked })} />
              QC Inspection Passed
            </label>
          </div>
          <button type="submit" className="px-5 h-9 text-xs font-semibold text-white bg-[#0F6E6E] hover:bg-[#0B5656] rounded-lg transition-colors">
            Confirm Vault Receipt
          </button>
        </form>
      )}

      {/* PURCHASE ORDERS TABLE */}
      {(viewMode === 'procurement' || viewMode === 'receiving' || viewMode === 'supplier-portal') && (
        <div className="bg-white border border-[#DCEAED] rounded-xl overflow-hidden">
          <div className="px-5 sm:px-6 py-4 bg-[#EBF5F6]/70 border-b border-[#DCEAED]">
            <h2 className="font-display text-sm font-bold text-[#02475B]">Purchase Orders &amp; Fulfillment</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#DCEAED] text-slate-600">
                <tr>
                  <th className="py-3 px-5 font-medium">PO #</th>
                  <th className="py-3 px-4 font-medium">Supplier</th>
                  <th className="py-3 px-4 font-medium">Vault</th>
                  <th className="py-3 px-4 font-medium">Line Items</th>
                  <th className="py-3 px-4 font-medium">PO Status</th>
                  <th className="py-3 px-4 font-medium">Supplier Ack</th>
                  <th className="py-3 px-4 font-medium text-right">Amount</th>
                  <th className="py-3 px-5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EBF5F6]">
                {purchaseOrders.map((po) => (
                  <tr key={po.id} className="hover:bg-[#F6FAFB] align-top">
                    <td className="py-3 px-5 font-mono font-semibold text-[#02475B] whitespace-nowrap">
                      {po.po_number}
                      <p className="text-[11px] font-normal text-slate-500 mt-0.5">ETA: {po.expected_delivery_date}</p>
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900">{po.supplier_name}</p>
                      <p className="text-[11px] text-slate-500">{po.dispatch_info || 'No dispatch ref'}</p>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-600">{po.warehouse_code}</td>
                    <td className="py-3 px-4 space-y-1">
                      {po.items.map((it) => (
                        <div key={it.id} className="flex items-center justify-between gap-2">
                          <span>
                            {it.medicine_name} ({it.received_qty}/{it.ordered_qty})
                          </span>
                          {(userRole === 'ADMIN' || userRole === 'WAREHOUSE_MANAGER') &&
                            ['APPROVED', 'ORDERED', 'PARTIALLY_RECEIVED'].includes(po.status) &&
                            it.received_qty < it.ordered_qty && (
                              <button
                                type="button"
                                onClick={() => {
                                  const rem = Math.max(1, it.ordered_qty - it.received_qty);
                                  setReceiveTarget({ po, itemId: it.id, medName: it.medicine_name, remaining: rem });
                                  setRecvForm((f) => ({ ...f, receivedQty: String(rem), damagedQty: '0' }));
                                }}
                                className="px-2 py-0.5 text-[11px] font-semibold text-[#02475B] bg-[#EBF5F6] border border-[#B7D8DE] rounded hover:bg-[#DCEAED]"
                              >
                                Receive
                              </button>
                            )}
                        </div>
                      ))}
                    </td>
                    <td className="py-3 px-4">
                      <OrderStatusLabel status={po.status} />
                    </td>
                    <td className="py-3 px-4">
                      <OrderStatusLabel status={po.supplier_ack_status} />
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right font-semibold">
                      ${Number(po.total_amount).toFixed(2)}
                    </td>
                    <td className="py-3 px-5 text-right space-y-1.5">
                      {userRole === 'ADMIN' && po.status === 'PENDING_APPROVAL' && (
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handlePoStatus(po.id, 'APPROVED')}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-white bg-[#02475B] rounded hover:bg-[#013849]"
                          >
                            <CheckCircle2 className="w-3 h-3" /> Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => handlePoStatus(po.id, 'CANCELLED')}
                            className="px-2 py-1 text-[11px] font-semibold text-rose-700 bg-rose-50 rounded"
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                      {userRole === 'ADMIN' && po.status === 'APPROVED' && (
                        <button
                          type="button"
                          onClick={() => handlePoStatus(po.id, 'ORDERED')}
                          className="px-2.5 py-1 text-[11px] font-semibold text-[#02475B] bg-[#EBF5F6] border border-[#B7D8DE] rounded"
                        >
                          Send to Supplier
                        </button>
                      )}
                      {(userRole === 'SUPPLIER' || userRole === 'ADMIN') &&
                        ['APPROVED', 'ORDERED', 'PARTIALLY_RECEIVED'].includes(po.status) && (
                          <div className="flex flex-col items-end gap-1">
                            <input
                              type="text"
                              placeholder="Dispatch tracking / ETA"
                              value={dispatchNote[po.id] || ''}
                              onChange={(e) => setDispatchNote({ ...dispatchNote, [po.id]: e.target.value })}
                              className="h-7 w-40 px-2 text-[11px] border border-[#DCEAED] rounded"
                            />
                            <div className="flex gap-1">
                              <button
                                type="button"
                                onClick={() => handleSupplierAck(po.id, 'ACKNOWLEDGED')}
                                className="px-2 py-0.5 text-[11px] font-semibold bg-[#EBF5F6] hover:bg-[#DCEAED] text-[#02475B] rounded"
                              >
                                Ack
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSupplierAck(po.id, 'DISPATCHED')}
                                className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-white bg-[#0F6E6E] hover:bg-[#0B5656] rounded"
                              >
                                <Truck className="w-3 h-3" /> Dispatch
                              </button>
                            </div>
                          </div>
                        )}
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
