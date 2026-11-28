import { AlertOctagon, ArrowRightLeft, Building2, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { api, extractApiError } from '../../api/client';
import { OrderStatusLabel } from '../StatusText';
import type { Medicine, MedicineRecall, Warehouse, WarehouseTransfer } from '../../types';

interface Props {
  warehouses: Warehouse[];
  medicines: Medicine[];
  batches: any[];
  movements: any[];
  transfers: WarehouseTransfer[];
  recalls: MedicineRecall[];
  expiryReport: { expired: any[]; within30Days: any[]; within60Days: any[]; within90Days: any[] } | null;
  userRole: string;
  onRefresh: () => void;
  notify: (type: 'ok' | 'err', text: string) => void;
  section?: 'warehouses' | 'batches' | 'transfers' | 'recalls' | 'all';
}

export function WarehouseBatchPanels({
  warehouses,
  medicines,
  batches,
  movements,
  transfers,
  recalls,
  expiryReport,
  userRole,
  onRefresh,
  notify,
  section = 'all',
}: Props) {
  const [whForm, setWhForm] = useState({
    code: '',
    name: '',
    address: '',
    city: '',
    managerName: '',
    capacity: '8000',
    contactPhone: '',
  });

  const [stockForm, setStockForm] = useState({
    medicineId: String(medicines[0]?.id || '1'),
    batchNumber: '',
    expiryDate: '2028-09-30',
    quantityDelta: '40',
    warehouseLocation: warehouses[0]?.code || 'WH-NORTH-A1',
    note: 'Direct warehouse stock receipt',
  });

  const [adjustReason, setAdjustReason] = useState<Record<number, string>>({});

  const [transferForm, setTransferForm] = useState({
    sourceBatchId: String(batches.find((b) => b.availableQuantity > 0)?.id || ''),
    destWarehouse: warehouses[1]?.code || warehouses[0]?.code || 'WH-EAST-B2',
    quantity: '10',
  });

  const [recallForm, setRecallForm] = useState({
    batchId: String(batches[0]?.id || ''),
    severity: 'CLASS_I' as 'CLASS_I' | 'CLASS_II' | 'CLASS_III',
    reason: 'Stability assay deviation detected by manufacturer',
  });

  const handleCreateWarehouse = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/warehouses', { ...whForm, capacity: Number(whForm.capacity) });
      setWhForm({ code: '', name: '', address: '', city: '', managerName: '', capacity: '8000', contactPhone: '' });
      notify('ok', 'Warehouse facility added.');
      onRefresh();
    } catch (err) {
      notify('err', extractApiError(err, 'Failed to create warehouse.'));
    }
  };

  const handleReceiveBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.put(`/medicines/${stockForm.medicineId || medicines[0]?.id}/stock`, {
        batchNumber: stockForm.batchNumber || `BCH-${Date.now().toString().slice(-5)}`,
        expiryDate: stockForm.expiryDate,
        quantityDelta: Number(stockForm.quantityDelta),
        warehouseLocation: stockForm.warehouseLocation,
        note: stockForm.note,
      });
      notify('ok', 'New warehouse batch received into FEFO inventory.');
      setStockForm((s) => ({ ...s, batchNumber: '' }));
      onRefresh();
    } catch (err) {
      notify('err', extractApiError(err, 'Failed to receive batch.'));
    }
  };

  const handleAdjustBatch = async (medicineId: number, batchId: number, delta: number) => {
    const reasonCode = adjustReason[batchId] || 'STOCK_DISCREPANCY';
    try {
      await api.put(`/medicines/${medicineId}/stock`, {
        batchId,
        quantityDelta: delta,
        reasonCode,
        note: `Adjustment (${reasonCode}: ${delta > 0 ? '+' : ''}${delta})`,
      });
      notify('ok', `Batch adjusted (${reasonCode}).`);
      onRefresh();
    } catch (err) {
      notify('err', extractApiError(err, 'Failed to adjust stock.'));
    }
  };

  const handleBatchQc = async (batchId: number, qualityStatus: 'APPROVED' | 'QUARANTINED' | 'DISPOSED') => {
    try {
      await api.put(`/warehouses/batches/${batchId}/quality`, {
        qualityStatus,
        reason: `Warehouse QC status set to ${qualityStatus}`,
      });
      notify('ok', `Batch QC marked ${qualityStatus}.`);
      onRefresh();
    } catch (err) {
      notify('err', extractApiError(err, 'Failed to update batch quality status.'));
    }
  };

  const handleCreateTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/warehouses/transfers', {
        sourceBatchId: Number(transferForm.sourceBatchId || batches[0]?.id),
        destWarehouse: transferForm.destWarehouse,
        quantity: Number(transferForm.quantity),
      });
      notify('ok', 'Warehouse transfer request created.');
      onRefresh();
    } catch (err) {
      notify('err', extractApiError(err, 'Failed to create transfer.'));
    }
  };

  const handleTransferProgress = async (id: number, action: 'dispatch' | 'receive') => {
    try {
      await api.put(`/warehouses/transfers/${id}/${action}`);
      notify('ok', `Transfer ${action}ed.`);
      onRefresh();
    } catch (err) {
      notify('err', extractApiError(err, `Transfer ${action} failed.`));
    }
  };

  const handleInitiateRecall = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/recalls', {
        batchId: Number(recallForm.batchId || batches[0]?.id),
        severity: recallForm.severity,
        reason: recallForm.reason,
      });
      notify('ok', 'Batch recall initiated and stock quarantined.');
      onRefresh();
    } catch (err) {
      notify('err', extractApiError(err, 'Failed to initiate recall.'));
    }
  };

  const handleResolveRecall = async (id: number) => {
    try {
      await api.put(`/recalls/${id}/resolve`, {
        resolutionNotes: 'Quarantined inventory verified and isolated for disposal',
      });
      notify('ok', 'Recall marked RESOLVED.');
      onRefresh();
    } catch (err) {
      notify('err', extractApiError(err, 'Failed to resolve recall.'));
    }
  };

  const showWarehouses = section === 'all' || section === 'warehouses';
  const showBatches = section === 'all' || section === 'batches';
  const showTransfers = section === 'all' || section === 'transfers';
  const showRecalls = section === 'all' || section === 'recalls';

  return (
    <div className="space-y-8">
      {/* WAREHOUSES */}
      {showWarehouses && (
        <div className="space-y-6">
          {userRole === 'ADMIN' && (
            <form onSubmit={handleCreateWarehouse} className="bg-white border border-[#DCEAED] rounded-xl p-5 sm:p-6 space-y-4">
              <h2 className="font-display text-sm font-bold text-[#02475B] flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[#0F6E6E]" /> Register Pharmaceutical Warehouse Vault
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <input required placeholder="Code (WH-WEST-D1)" value={whForm.code} onChange={(e) => setWhForm({ ...whForm, code: e.target.value })} className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg" />
                <input required placeholder="Facility Name" value={whForm.name} onChange={(e) => setWhForm({ ...whForm, name: e.target.value })} className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg" />
                <input required placeholder="City" value={whForm.city} onChange={(e) => setWhForm({ ...whForm, city: e.target.value })} className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg" />
                <input required placeholder="Manager Name" value={whForm.managerName} onChange={(e) => setWhForm({ ...whForm, managerName: e.target.value })} className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg" />
                <input required placeholder="Address" value={whForm.address} onChange={(e) => setWhForm({ ...whForm, address: e.target.value })} className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg sm:col-span-2" />
                <input type="number" placeholder="Capacity" value={whForm.capacity} onChange={(e) => setWhForm({ ...whForm, capacity: e.target.value })} className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg" />
                <button type="submit" className="h-9 px-4 text-xs font-semibold text-white bg-[#02475B] hover:bg-[#013849] rounded-lg transition-colors">
                  Add Warehouse
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {warehouses.map((w) => (
              <div key={w.id} className="bg-white border border-[#DCEAED] rounded-xl p-5">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-bold text-[#0F6E6E]">{w.code}</span>
                  <span className="text-[11px] font-mono text-slate-500">{w.batchCount} batches</span>
                </div>
                <h3 className="font-display text-base font-bold text-[#02475B] mt-1">{w.name}</h3>
                <p className="text-xs text-slate-600 mt-0.5">{w.address} · {w.city}</p>
                <p className="text-xs text-slate-500 mt-1">Manager: {w.manager_name}</p>
                <div className="mt-4 pt-3 border-t border-[#EBF5F6] flex justify-between text-xs font-mono tabular-nums">
                  <span>Stock: <strong>{w.physicalStock}</strong> / {w.capacity}</span>
                  <span className="text-amber-700">Reserved: {w.reservedStock}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* RECEIVE BATCH + BATCH FEFO/QC MONITOR + EXPIRY ALERTS */}
      {showBatches && (
        <div className="space-y-8">
          <form onSubmit={handleReceiveBatch} className="bg-white border border-[#DCEAED] rounded-xl p-5 sm:p-6">
            <h2 className="font-display text-sm font-bold text-[#02475B] mb-4">
              Receive Direct Warehouse Stock Batch
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
              <select
                value={stockForm.medicineId || medicines[0]?.id || ''}
                onChange={(e) => setStockForm({ ...stockForm, medicineId: e.target.value })}
                className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg sm:col-span-2 bg-white"
              >
                {medicines.map((m) => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </select>
              <input
                required
                placeholder="Batch # (e.g. AMX-2026-Z1)"
                value={stockForm.batchNumber}
                onChange={(e) => setStockForm({ ...stockForm, batchNumber: e.target.value })}
                className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg"
              />
              <input
                required
                type="date"
                value={stockForm.expiryDate}
                onChange={(e) => setStockForm({ ...stockForm, expiryDate: e.target.value })}
                className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg"
              />
              <input
                required
                type="number"
                min={1}
                placeholder="Qty"
                value={stockForm.quantityDelta}
                onChange={(e) => setStockForm({ ...stockForm, quantityDelta: e.target.value })}
                className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg"
              />
              <select
                value={stockForm.warehouseLocation}
                onChange={(e) => setStockForm({ ...stockForm, warehouseLocation: e.target.value })}
                className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg sm:col-span-2 bg-white"
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.code}>{w.code} — {w.city}</option>
                ))}
              </select>
              <input
                placeholder="Receipt note"
                value={stockForm.note}
                onChange={(e) => setStockForm({ ...stockForm, note: e.target.value })}
                className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg sm:col-span-2"
              />
              <button type="submit" className="h-9 px-4 text-xs font-semibold text-white bg-[#0F6E6E] hover:bg-[#0B5656] rounded-lg transition-colors">
                Receive Batch
              </button>
            </div>
          </form>

          {/* Expiry 30 / 60 / 90 Summary */}
          {expiryReport && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
              {[
                { label: 'Already Expired', count: expiryReport.expired.length, tone: 'text-rose-700' },
                { label: 'Expiring ≤ 30 Days', count: expiryReport.within30Days.length, tone: 'text-amber-700' },
                { label: 'Expiring 31–60 Days', count: expiryReport.within60Days.length, tone: 'text-amber-700' },
                { label: 'Expiring 61–90 Days', count: expiryReport.within90Days.length, tone: 'text-[#0F6E6E]' },
              ].map((card) => (
                <div key={card.label} className="bg-white border border-[#DCEAED] rounded-xl p-4">
                  <p className="text-xs text-slate-500">{card.label}</p>
                  <p className={`mt-1 font-mono text-xl sm:text-2xl font-bold tabular-nums ${card.tone}`}>{card.count}</p>
                </div>
              ))}
            </div>
          )}

          {/* Batch Table with QC + Reason-Coded Adjustments */}
          <div className="bg-white border border-[#DCEAED] rounded-xl overflow-hidden">
            <div className="px-5 sm:px-6 py-4 border-b border-[#DCEAED] bg-[#EBF5F6]/70">
              <h2 className="font-display text-sm font-bold text-[#02475B]">
                Batch-Level FEFO &amp; Quality Control Monitor
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#DCEAED] text-slate-600">
                  <tr>
                    <th className="py-3 px-5 font-medium">Medicine</th>
                    <th className="py-3 px-4 font-medium">Batch #</th>
                    <th className="py-3 px-4 font-medium">Location</th>
                    <th className="py-3 px-4 font-medium">Expiry</th>
                    <th className="py-3 px-4 font-medium">QC Status</th>
                    <th className="py-3 px-4 font-medium text-right">Avail / Res</th>
                    <th className="py-3 px-5 font-medium text-right">Adjust &amp; QC Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EBF5F6]">
                  {batches.map((b) => (
                    <tr key={b.id} className={b.isExpired || b.qualityStatus !== 'APPROVED' ? 'bg-rose-50/30' : 'hover:bg-[#F6FAFB]'}>
                      <td className="py-3 px-5 font-medium text-[#02475B]">{b.medicineName}</td>
                      <td className="py-3 px-4 font-mono text-slate-700">{b.batchNumber}</td>
                      <td className="py-3 px-4 font-mono text-slate-600">{b.warehouseLocation}</td>
                      <td className="py-3 px-4 font-mono tabular-nums">
                        {b.expiryDate}{' '}
                        {b.isExpired && <span className="text-rose-700 font-semibold">(EXPIRED)</span>}
                      </td>
                      <td className="py-3 px-4">
                        <OrderStatusLabel status={b.qualityStatus || 'APPROVED'} />
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right font-semibold">
                        {b.availableQuantity} / <span className="text-amber-700">{b.reservedQuantity}</span>
                      </td>
                      <td className="py-3 px-5 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1">
                          <select
                            aria-label={`Adjustment reason for ${b.batchNumber}`}
                            value={adjustReason[b.id] || 'STOCK_DISCREPANCY'}
                            onChange={(e) => setAdjustReason({ ...adjustReason, [b.id]: e.target.value })}
                            className="h-7 px-1.5 text-[11px] border border-[#DCEAED] rounded bg-white"
                          >
                            <option value="STOCK_DISCREPANCY">Discrepancy</option>
                            <option value="DAMAGED_STOCK">Damaged</option>
                            <option value="EXPIRED_STOCK">Expired</option>
                            <option value="QUALITY_REJECTION">QC Reject</option>
                          </select>
                          <button type="button" onClick={() => handleAdjustBatch(b.medicineId, b.id, 10)} className="px-2 py-1 text-[11px] font-mono bg-[#EBF5F6] hover:bg-[#DCEAED] text-[#02475B] rounded">+10</button>
                          <button type="button" onClick={() => handleAdjustBatch(b.medicineId, b.id, -5)} className="px-2 py-1 text-[11px] font-mono bg-[#EBF5F6] hover:bg-[#DCEAED] text-[#02475B] rounded">-5</button>
                          {b.qualityStatus === 'APPROVED' ? (
                            <button type="button" onClick={() => handleBatchQc(b.id, 'QUARANTINED')} className="px-2 py-1 text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded">
                              Quarantine
                            </button>
                          ) : (
                            <button type="button" onClick={() => handleBatchQc(b.id, 'APPROVED')} className="px-2 py-1 text-[11px] font-semibold text-[#02475B] bg-[#EBF5F6] border border-[#B7D8DE] rounded">
                              Release QC
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Movement History */}
          <div className="bg-white border border-[#DCEAED] rounded-xl overflow-hidden">
            <div className="px-5 sm:px-6 py-4 border-b border-[#DCEAED] bg-[#EBF5F6]/70">
              <h2 className="font-display text-sm font-bold text-[#02475B]">Inventory Movement &amp; Reason Audit Ledger</h2>
            </div>
            <div className="overflow-x-auto max-h-72">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#DCEAED] text-slate-600">
                  <tr>
                    <th className="py-2.5 px-5 font-medium">Type</th>
                    <th className="py-2.5 px-4 font-medium">Medicine</th>
                    <th className="py-2.5 px-4 font-medium">Batch</th>
                    <th className="py-2.5 px-4 font-medium">Reason Code</th>
                    <th className="py-2.5 px-4 font-medium text-right">Delta</th>
                    <th className="py-2.5 px-5 font-medium">Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EBF5F6]">
                  {movements.slice(0, 30).map((m) => (
                    <tr key={m.id} className="hover:bg-[#F6FAFB]">
                      <td className="py-2.5 px-5 font-mono font-semibold text-[#02475B]">{m.movement_type}</td>
                      <td className="py-2.5 px-4 text-slate-900">{m.medicine_name}</td>
                      <td className="py-2.5 px-4 font-mono text-slate-600">{m.batch_number || '-'}</td>
                      <td className="py-2.5 px-4 font-mono text-slate-600">{m.reason_code || '-'}</td>
                      <td className={`py-2.5 px-4 font-mono tabular-nums text-right font-semibold ${m.quantity_delta >= 0 ? 'text-[#0F6E6E]' : 'text-[#02475B]'}`}>
                        {m.quantity_delta > 0 ? `+${m.quantity_delta}` : m.quantity_delta}
                      </td>
                      <td className="py-2.5 px-5 text-slate-500">{m.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* WAREHOUSE TRANSFERS */}
      {showTransfers && (
        <div className="space-y-6">
          <form onSubmit={handleCreateTransfer} className="bg-white border border-[#DCEAED] rounded-xl p-5 sm:p-6 space-y-4">
            <h2 className="font-display text-sm font-bold text-[#02475B] flex items-center gap-2">
              <ArrowRightLeft className="w-4 h-4 text-[#0F6E6E]" /> Initiate Inter-Warehouse Stock Transfer
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <select
                value={transferForm.sourceBatchId}
                onChange={(e) => setTransferForm({ ...transferForm, sourceBatchId: e.target.value })}
                className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg sm:col-span-2 bg-white"
              >
                {batches
                  .filter((b) => b.availableQuantity > 0)
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.medicineName} · {b.batchNumber} ({b.warehouseLocation}, Avail: {b.availableQuantity})
                    </option>
                  ))}
              </select>
              <select
                value={transferForm.destWarehouse}
                onChange={(e) => setTransferForm({ ...transferForm, destWarehouse: e.target.value })}
                className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg bg-white"
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.code}>To: {w.code}</option>
                ))}
              </select>
              <div className="flex gap-2">
                <input
                  type="number"
                  min={1}
                  required
                  value={transferForm.quantity}
                  onChange={(e) => setTransferForm({ ...transferForm, quantity: e.target.value })}
                  className="w-24 h-9 px-3 text-xs border border-[#DCEAED] rounded-lg"
                />
                <button type="submit" className="flex-1 h-9 px-3 text-xs font-semibold text-white bg-[#02475B] hover:bg-[#013849] rounded-lg transition-colors">
                  Create Transfer
                </button>
              </div>
            </div>
          </form>

          <div className="bg-white border border-[#DCEAED] rounded-xl overflow-hidden">
            <div className="px-5 sm:px-6 py-4 bg-[#EBF5F6]/70 border-b border-[#DCEAED]">
              <h2 className="font-display text-sm font-bold text-[#02475B]">Warehouse Stock Transfers</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#DCEAED] text-slate-600">
                  <tr>
                    <th className="py-3 px-5 font-medium">Transfer #</th>
                    <th className="py-3 px-4 font-medium">Medicine &amp; Batch</th>
                    <th className="py-3 px-4 font-medium">Route</th>
                    <th className="py-3 px-4 font-medium text-right">Qty</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-5 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EBF5F6]">
                  {transfers.map((tr) => (
                    <tr key={tr.id} className="hover:bg-[#F6FAFB]">
                      <td className="py-3 px-5 font-mono font-semibold text-[#02475B]">{tr.transfer_number}</td>
                      <td className="py-3 px-4">{tr.medicine_name} · <span className="font-mono text-slate-500">{tr.batch_number}</span></td>
                      <td className="py-3 px-4 font-mono text-slate-700">{tr.source_warehouse} → {tr.dest_warehouse}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right font-semibold">{tr.quantity}</td>
                      <td className="py-3 px-4"><OrderStatusLabel status={tr.status} /></td>
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        {tr.status === 'REQUESTED' && (
                          <button type="button" onClick={() => handleTransferProgress(tr.id, 'dispatch')} className="px-3 py-1 text-xs font-semibold text-white bg-[#02475B] rounded hover:bg-[#013849]">
                            Dispatch
                          </button>
                        )}
                        {tr.status === 'DISPATCHED' && (
                          <button type="button" onClick={() => handleTransferProgress(tr.id, 'receive')} className="px-3 py-1 text-xs font-semibold text-white bg-[#0F6E6E] rounded hover:bg-[#0B5656]">
                            Receive at Dest
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* RECALL MANAGEMENT */}
      {showRecalls && (
        <div className="space-y-6">
          <form onSubmit={handleInitiateRecall} className="bg-white border border-rose-200 rounded-xl p-5 sm:p-6 space-y-4">
            <h2 className="font-display text-sm font-bold text-[#02475B] flex items-center gap-2">
              <AlertOctagon className="w-4 h-4 text-rose-700" /> Initiate Batch Recall &amp; Quarantine
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <select
                value={recallForm.batchId}
                onChange={(e) => setRecallForm({ ...recallForm, batchId: e.target.value })}
                className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg sm:col-span-2 bg-white"
              >
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.medicineName} · {b.batchNumber} ({b.warehouseLocation})
                  </option>
                ))}
              </select>
              <select
                value={recallForm.severity}
                onChange={(e) => setRecallForm({ ...recallForm, severity: e.target.value as any })}
                className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg bg-white"
              >
                <option value="CLASS_I">CLASS I (Critical Safety)</option>
                <option value="CLASS_II">CLASS II (Moderate Risk)</option>
                <option value="CLASS_III">CLASS III (Advisory)</option>
              </select>
              <button type="submit" className="h-9 px-4 text-xs font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded-lg inline-flex items-center justify-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5" /> Recall Batch
              </button>
              <input
                required
                value={recallForm.reason}
                onChange={(e) => setRecallForm({ ...recallForm, reason: e.target.value })}
                placeholder="Regulatory or quality recall reason"
                className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg sm:col-span-4"
              />
            </div>
          </form>

          <div className="bg-white border border-[#DCEAED] rounded-xl overflow-hidden">
            <div className="px-5 sm:px-6 py-4 bg-[#EBF5F6]/70 border-b border-[#DCEAED]">
              <h2 className="font-display text-sm font-bold text-[#02475B]">Active &amp; Historical Recalls</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#DCEAED] text-slate-600">
                  <tr>
                    <th className="py-3 px-5 font-medium">Recall #</th>
                    <th className="py-3 px-4 font-medium">Medicine / Batch</th>
                    <th className="py-3 px-4 font-medium">Severity</th>
                    <th className="py-3 px-4 font-medium">Reason</th>
                    <th className="py-3 px-4 font-medium text-right">Impacted Orders</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-5 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EBF5F6]">
                  {recalls.map((rc) => (
                    <tr key={rc.id} className="hover:bg-[#F6FAFB]">
                      <td className="py-3 px-5 font-mono font-semibold text-[#02475B]">{rc.recall_number}</td>
                      <td className="py-3 px-4">{rc.medicine_name} · <span className="font-mono">{rc.batch_number}</span></td>
                      <td className="py-3 px-4 font-mono text-rose-700 font-semibold">{rc.severity}</td>
                      <td className="py-3 px-4 text-slate-700">{rc.reason}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right">{rc.affected_orders_count}</td>
                      <td className="py-3 px-4"><OrderStatusLabel status={rc.status} /></td>
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        {rc.status === 'ACTIVE' && (
                          <button type="button" onClick={() => handleResolveRecall(rc.id)} className="px-3 py-1 text-xs font-semibold text-[#02475B] bg-[#EBF5F6] border border-[#B7D8DE] rounded hover:bg-[#DCEAED]">
                            Mark Resolved
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
