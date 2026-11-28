import { Activity, Bell, Check, CheckCircle2, Download, FileSpreadsheet, Printer, ShieldAlert, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { api, extractApiError } from '../../api/client';
import { OrderStatusLabel } from '../StatusText';
import type { NotificationItem, Supplier, UserRole } from '../../types';

interface Props {
  usersList: any[];
  suppliers: Supplier[];
  payments: any[];
  codEnabled: boolean;
  notifications: NotificationItem[];
  auditLogs: any[];
  discovery: any | null;
  onRefresh: () => void;
  notify: (type: 'ok' | 'err', text: string) => void;
  section: 'users' | 'payments' | 'reports' | 'notifications' | 'audit' | 'lab';
}

const REPORT_TYPES = [
  { id: 'inventory', label: 'Inventory Valuation & Status' },
  { id: 'sales', label: 'Medicine Sales Summary' },
  { id: 'orders', label: 'Customer Orders Report' },
  { id: 'payments', label: 'Payments & Transactions' },
  { id: 'suppliers', label: 'Supplier Directory' },
  { id: 'procurement', label: 'Procurement Purchase Orders' },
  { id: 'expiry', label: 'Batch Expiry Ledger' },
  { id: 'warehouses', label: 'Warehouse Utilization' },
  { id: 'deliveries', label: 'Delivery & Shipment Log' },
];

export function AdminGovernancePanels({
  usersList,
  suppliers,
  payments,
  codEnabled,
  notifications,
  auditLogs,
  discovery,
  onRefresh,
  notify,
  section,
}: Props) {
  // Users state
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState('ALL');
  const [staffForm, setStaffForm] = useState({
    name: '',
    email: '',
    phone: '',
    password: '',
    role: 'PHARMACIST' as UserRole,
    supplierId: '',
  });
  const [selectedActivity, setSelectedActivity] = useState<{ email: string; logs: any[] } | null>(null);

  // Reports state
  const [reportType, setReportType] = useState('inventory');
  const [reportRows, setReportRows] = useState<Array<Record<string, any>>>([]);
  const [loadingReport, setLoadingReport] = useState(false);

  // Concurrency lab
  const [concurrencyResult, setConcurrencyResult] = useState<any | null>(null);
  const [runningConcTest, setRunningConcTest] = useState(false);

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/users/staff', {
        ...staffForm,
        supplierId: staffForm.role === 'SUPPLIER' && staffForm.supplierId ? Number(staffForm.supplierId) : undefined,
      });
      setStaffForm({ name: '', email: '', phone: '', password: '', role: 'PHARMACIST', supplierId: '' });
      notify('ok', 'Staff / partner account created.');
      onRefresh();
    } catch (err) {
      notify('err', extractApiError(err, 'Failed to create account.'));
    }
  };

  const handleRoleChange = async (userId: number, role: UserRole) => {
    try {
      await api.put(`/users/${userId}/role`, { role });
      notify('ok', `User role updated to ${role}.`);
      onRefresh();
    } catch (err) {
      notify('err', extractApiError(err, 'Failed to update role.'));
    }
  };

  const handleToggleUserActive = async (userId: number, active: boolean) => {
    try {
      await api.put(`/users/${userId}/status`, { active });
      notify('ok', `Account ${active ? 'activated' : 'deactivated'}.`);
      onRefresh();
    } catch (err) {
      notify('err', extractApiError(err, 'Failed to update account status.'));
    }
  };

  const handleViewUserActivity = async (userId: number, email: string) => {
    try {
      const res = await api.get(`/users/${userId}/activity`);
      setSelectedActivity({ email, logs: res.data });
    } catch (err) {
      notify('err', extractApiError(err, 'Failed to fetch user activity.'));
    }
  };

  const handleToggleCod = async () => {
    try {
      const res = await api.put('/payments/settings/cod', { codEnabled: !codEnabled });
      notify('ok', `Cash on Delivery ${res.data.codEnabled ? 'enabled' : 'disabled'}.`);
      onRefresh();
    } catch (err) {
      notify('err', extractApiError(err, 'Failed to update COD setting.'));
    }
  };

  const handleRefund = async (paymentId: number) => {
    try {
      await api.post(`/payments/${paymentId}/refund`);
      notify('ok', 'Payment refunded and stock restored.');
      onRefresh();
    } catch (err) {
      notify('err', extractApiError(err, 'Failed to process refund.'));
    }
  };

  const handlePreviewReport = async (type = reportType) => {
    setLoadingReport(true);
    try {
      const res = await api.get(`/admin/reports/${type}`);
      setReportRows(res.data.rows || []);
    } catch (err) {
      notify('err', extractApiError(err, 'Failed to generate report.'));
    } finally {
      setLoadingReport(false);
    }
  };

  const handleDownloadCsv = async () => {
    try {
      const res = await api.get(`/admin/reports/${reportType}?format=csv`, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `apothecary-${reportType}-report.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      notify('err', extractApiError(err, 'CSV export failed.'));
    }
  };

  const handleMarkNotifRead = async (id: number) => {
    await api.put(`/notifications/${id}/read`);
    onRefresh();
  };

  const handleRunConcurrencyTest = async () => {
    setRunningConcTest(true);
    try {
      const res = await api.post('/admin/concurrency-test');
      setConcurrencyResult(res.data);
    } catch (err) {
      notify('err', extractApiError(err, 'Concurrency verification failed.'));
    } finally {
      setRunningConcTest(false);
    }
  };

  const filteredUsers = usersList.filter((u) => {
    if (userRoleFilter !== 'ALL' && u.role !== userRoleFilter) return false;
    if (userSearch.trim()) {
      const q = userSearch.trim().toLowerCase();
      if (!`${u.name} ${u.email}`.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  return (
    <div className="space-y-6">
      {/* USERS & ROLES */}
      {section === 'users' && (
        <div className="space-y-6">
          <form onSubmit={handleCreateStaff} className="bg-white border border-[#DCEAED] rounded-xl p-5 sm:p-6 space-y-4">
            <h2 className="font-display text-sm font-bold text-[#02475B] flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-[#0F6E6E]" /> Provision Staff, Supplier, or Delivery Partner Account
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input required placeholder="Full Name" value={staffForm.name} onChange={(e) => setStaffForm({ ...staffForm, name: e.target.value })} className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg" />
              <input required type="email" placeholder="Email Address" value={staffForm.email} onChange={(e) => setStaffForm({ ...staffForm, email: e.target.value })} className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg" />
              <input placeholder="Phone" value={staffForm.phone} onChange={(e) => setStaffForm({ ...staffForm, phone: e.target.value })} className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg" />
              <input required type="password" minLength={8} placeholder="Temporary Password (min 8)" value={staffForm.password} onChange={(e) => setStaffForm({ ...staffForm, password: e.target.value })} className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg" />
              <select value={staffForm.role} onChange={(e) => setStaffForm({ ...staffForm, role: e.target.value as UserRole })} className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg bg-white">
                <option value="PHARMACIST">PHARMACIST</option>
                <option value="WAREHOUSE_MANAGER">WAREHOUSE_MANAGER</option>
                <option value="SUPPLIER">SUPPLIER</option>
                <option value="DELIVERY_PARTNER">DELIVERY_PARTNER</option>
                <option value="ADMIN">ADMIN</option>
                <option value="CUSTOMER">CUSTOMER</option>
              </select>
              {staffForm.role === 'SUPPLIER' ? (
                <select value={staffForm.supplierId} onChange={(e) => setStaffForm({ ...staffForm, supplierId: e.target.value })} className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg bg-white">
                  <option value="">Link Supplier Org (Optional)</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>{s.companyName}</option>
                  ))}
                </select>
              ) : (
                <button type="submit" className="h-9 px-4 text-xs font-semibold text-white bg-[#02475B] hover:bg-[#013849] rounded-lg transition-colors">
                  Create Account
                </button>
              )}
              {staffForm.role === 'SUPPLIER' && (
                <button type="submit" className="h-9 px-4 text-xs font-semibold text-white bg-[#02475B] hover:bg-[#013849] rounded-lg sm:col-span-3 transition-colors">
                  Create Linked Supplier Account
                </button>
              )}
            </div>
          </form>

          <div className="flex flex-wrap items-center gap-3">
            <input
              type="text"
              placeholder="Search users by name or email..."
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              className="h-9 w-full sm:w-64 px-3 text-xs bg-white border border-[#DCEAED] rounded-lg"
            />
            <select
              value={userRoleFilter}
              onChange={(e) => setUserRoleFilter(e.target.value)}
              className="h-9 px-3 text-xs bg-white border border-[#DCEAED] rounded-lg"
            >
              <option value="ALL">All 6 Roles</option>
              <option value="ADMIN">ADMIN</option>
              <option value="CUSTOMER">CUSTOMER</option>
              <option value="PHARMACIST">PHARMACIST</option>
              <option value="WAREHOUSE_MANAGER">WAREHOUSE_MANAGER</option>
              <option value="SUPPLIER">SUPPLIER</option>
              <option value="DELIVERY_PARTNER">DELIVERY_PARTNER</option>
            </select>
          </div>

          <div className="bg-white border border-[#DCEAED] rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#DCEAED] bg-[#EBF5F6]/70 text-slate-600">
                  <tr>
                    <th className="py-3 px-5 font-medium">Name</th>
                    <th className="py-3 px-4 font-medium">Email / Phone</th>
                    <th className="py-3 px-4 font-medium">Role</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-5 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EBF5F6]">
                  {filteredUsers.map((u) => (
                    <tr key={u.id} className="hover:bg-[#F6FAFB]">
                      <td className="py-3 px-5 font-medium text-[#02475B]">{u.name}</td>
                      <td className="py-3 px-4 text-slate-600">{u.email} {u.phone ? `· ${u.phone}` : ''}</td>
                      <td className="py-3 px-4">
                        <select
                          aria-label={`Role for ${u.email}`}
                          value={u.role}
                          onChange={(e) => handleRoleChange(u.id, e.target.value as UserRole)}
                          className="h-8 px-2 text-xs border border-[#DCEAED] rounded bg-white"
                        >
                          <option value="CUSTOMER">CUSTOMER</option>
                          <option value="PHARMACIST">PHARMACIST</option>
                          <option value="WAREHOUSE_MANAGER">WAREHOUSE_MANAGER</option>
                          <option value="SUPPLIER">SUPPLIER</option>
                          <option value="DELIVERY_PARTNER">DELIVERY_PARTNER</option>
                          <option value="ADMIN">ADMIN</option>
                        </select>
                      </td>
                      <td className="py-3 px-4">
                        <span className={u.active ? 'text-[#0F6E6E] font-semibold' : 'text-rose-700 font-semibold'}>
                          {u.active ? 'Active' : 'Deactivated'}
                        </span>
                      </td>
                      <td className="py-3 px-5 text-right space-x-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleViewUserActivity(u.id, u.email)}
                          className="px-2.5 py-1 text-xs font-semibold text-[#0F6E6E] hover:text-[#02475B] hover:underline"
                        >
                          Activity
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleUserActive(u.id, !u.active)}
                          className="px-3 py-1 text-xs font-semibold border border-[#DCEAED] rounded hover:bg-[#EBF5F6]"
                        >
                          {u.active ? 'Deactivate' : 'Activate'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {selectedActivity && (
            <div className="bg-white border border-[#B7D8DE] rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-bold text-[#02475B]">
                  Recent Audit Activity: {selectedActivity.email}
                </h3>
                <button type="button" onClick={() => setSelectedActivity(null)} className="text-xs text-slate-500 hover:text-[#02475B]">
                  Close
                </button>
              </div>
              {selectedActivity.logs.length === 0 ? (
                <p className="text-xs text-slate-500">No recorded events for this account yet.</p>
              ) : (
                <ul className="divide-y divide-[#EBF5F6] text-xs">
                  {selectedActivity.logs.map((l) => (
                    <li key={l.id} className="py-2 flex flex-col sm:flex-row sm:justify-between gap-2">
                      <span><strong>{l.action}</strong> · {l.entity_type} #{l.entity_id} {l.details ? `— ${l.details}` : ''}</span>
                      <span className="font-mono text-slate-400">{l.created_at}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}

      {/* PAYMENTS & REFUNDS */}
      {section === 'payments' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#DCEAED] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-sm font-bold text-[#02475B]">Cash on Delivery (COD) Policy</p>
              <p className="text-xs text-slate-600">Enable or disable Cash on Delivery during customer checkout.</p>
            </div>
            <button
              type="button"
              onClick={handleToggleCod}
              className={`px-4 h-9 text-xs font-semibold rounded-lg self-start sm:self-center ${
                codEnabled ? 'bg-[#0F6E6E] text-white' : 'bg-[#EBF5F6] text-[#02475B]'
              }`}
            >
              {codEnabled ? 'COD Enabled (Click to Disable)' : 'COD Disabled (Click to Enable)'}
            </button>
          </div>

          <div className="bg-white border border-[#DCEAED] rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#DCEAED] bg-[#EBF5F6]/70 text-slate-600">
                  <tr>
                    <th className="py-3 px-5 font-medium">Transaction ID</th>
                    <th className="py-3 px-4 font-medium">Order</th>
                    <th className="py-3 px-4 font-medium">Customer</th>
                    <th className="py-3 px-4 font-medium">Method / Ref</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium text-right">Amount</th>
                    <th className="py-3 px-5 font-medium text-right">Refund</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EBF5F6]">
                  {payments.map((p) => (
                    <tr key={p.id} className="hover:bg-[#F6FAFB]">
                      <td className="py-3 px-5 font-mono font-semibold text-[#02475B]">{p.transaction_id}</td>
                      <td className="py-3 px-4 font-mono text-slate-700">{p.order_number}</td>
                      <td className="py-3 px-4">{p.customer_name}</td>
                      <td className="py-3 px-4 text-slate-600">{p.masked_reference}</td>
                      <td className="py-3 px-4"><OrderStatusLabel status={p.status} /></td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right font-semibold">${Number(p.amount).toFixed(2)}</td>
                      <td className="py-3 px-5 text-right">
                        {p.status === 'SUCCESS' && (
                          <button type="button" onClick={() => handleRefund(p.id)} className="px-3 py-1 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded">
                            Refund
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

      {/* REPORTS (9 REPORT TYPES + CSV + PDF PRINT) */}
      {section === 'reports' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#DCEAED] rounded-xl p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <FileSpreadsheet className="w-5 h-5 text-[#0F6E6E]" />
              <select
                value={reportType}
                onChange={(e) => {
                  setReportType(e.target.value);
                  handlePreviewReport(e.target.value);
                }}
                className="h-9 px-3 text-xs font-semibold border border-[#DCEAED] rounded-lg bg-white"
              >
                {REPORT_TYPES.map((r) => (
                  <option key={r.id} value={r.id}>{r.label}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => handlePreviewReport(reportType)}
                className="h-9 px-4 text-xs font-semibold text-white bg-[#02475B] hover:bg-[#013849] rounded-lg transition-colors"
              >
                {loadingReport ? 'Loading...' : 'Generate Preview'}
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadCsv}
                className="inline-flex items-center gap-1.5 h-9 px-4 text-xs font-semibold text-[#02475B] bg-[#EBF5F6] border border-[#B7D8DE] hover:bg-[#DCEAED] rounded-lg"
              >
                <Download className="w-3.5 h-3.5" /> Export CSV
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 h-9 px-4 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                <Printer className="w-3.5 h-3.5" /> Print / Save PDF
              </button>
            </div>
          </div>

          <div className="bg-white border border-[#DCEAED] rounded-xl overflow-hidden">
            {reportRows.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Select a report category and click Generate Preview or Export CSV.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#DCEAED] bg-[#EBF5F6]/70 text-slate-600">
                    <tr>
                      {Object.keys(reportRows[0]).map((col) => (
                        <th key={col} className="py-3 px-4 font-medium font-mono">{col}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EBF5F6]">
                    {reportRows.map((row, idx) => (
                      <tr key={idx} className="hover:bg-[#F6FAFB]">
                        {Object.keys(reportRows[0]).map((col) => (
                          <td key={col} className="py-2.5 px-4 font-mono text-slate-700">
                            {String(row[col] ?? '')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* IN-APP NOTIFICATIONS */}
      {section === 'notifications' && (
        <div className="bg-white border border-[#DCEAED] rounded-xl overflow-hidden">
          <div className="px-5 sm:px-6 py-4 bg-[#EBF5F6]/70 border-b border-[#DCEAED] flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-[#02475B] flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#0F6E6E]" /> Operational Alerts &amp; Notifications
            </h2>
            <span className="text-xs text-slate-600">
              {notifications.filter((n) => n.is_read === 0).length} unread
            </span>
          </div>
          <ul className="divide-y divide-[#EBF5F6]">
            {notifications.map((n) => (
              <li key={n.id} className={`px-5 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3 ${n.is_read === 0 ? 'bg-[#EBF5F6]/45' : ''}`}>
                <div>
                  <p className="text-xs font-semibold text-[#02475B]">{n.title}</p>
                  <p className="text-xs text-slate-600 mt-1">{n.message}</p>
                  <p className="text-[11px] font-mono text-slate-400 mt-1">
                    {n.category} · {n.target_role || 'USER'} · {n.created_at}
                  </p>
                </div>
                {n.is_read === 0 && (
                  <button
                    type="button"
                    onClick={() => handleMarkNotifRead(n.id)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#02475B] bg-white border border-[#DCEAED] rounded hover:bg-[#EBF5F6] shrink-0 self-start"
                  >
                    <Check className="w-3 h-3" /> Mark Read
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* AUDIT LOGS */}
      {section === 'audit' && (
        <div className="bg-white border border-[#DCEAED] rounded-xl overflow-hidden">
          <div className="px-5 sm:px-6 py-4 bg-[#EBF5F6]/70 border-b border-[#DCEAED]">
            <h2 className="font-display text-sm font-bold text-[#02475B]">Immutable Security &amp; Supply-Chain Audit Logs</h2>
          </div>
          <div className="overflow-x-auto max-h-[540px]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#DCEAED] text-slate-600">
                <tr>
                  <th className="py-3 px-5 font-medium">Timestamp</th>
                  <th className="py-3 px-4 font-medium">Actor</th>
                  <th className="py-3 px-4 font-medium">Role</th>
                  <th className="py-3 px-4 font-medium">Action</th>
                  <th className="py-3 px-4 font-medium">Target</th>
                  <th className="py-3 px-5 font-medium">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EBF5F6]">
                {auditLogs.map((l) => (
                  <tr key={l.id} className="hover:bg-[#F6FAFB]">
                    <td className="py-2.5 px-5 font-mono text-slate-500 whitespace-nowrap">{l.created_at}</td>
                    <td className="py-2.5 px-4 text-slate-900">{l.actor_email}</td>
                    <td className="py-2.5 px-4 font-mono text-[#0F6E6E]">{l.actor_role}</td>
                    <td className="py-2.5 px-4 font-mono font-semibold text-[#02475B]">{l.action}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-600">{l.entity_type} #{l.entity_id}</td>
                    <td className="py-2.5 px-5 text-slate-600">{l.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* CONCURRENCY LAB & MICROSERVICES */}
      {section === 'lab' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#DCEAED] rounded-xl p-5 sm:p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-base font-bold text-[#02475B]">
                  Live Atomic Concurrency Verification (10 Units · 7 vs 5 Simultaneous Orders)
                </h2>
                <p className="text-xs text-slate-600 mt-1">
                  Executes two simultaneous reservation requests inside isolated SQLite BEGIN IMMEDIATE transactions.
                </p>
              </div>
              <button
                type="button"
                disabled={runningConcTest}
                onClick={handleRunConcurrencyTest}
                className="inline-flex items-center justify-center gap-2 px-5 h-10 text-xs font-semibold text-white bg-[#02475B] hover:bg-[#013849] rounded-lg shrink-0 transition-colors"
              >
                <Activity className="w-4 h-4" />
                {runningConcTest ? 'Running Parallel Transactions...' : 'Run Concurrency Verification'}
              </button>
            </div>

            {concurrencyResult && (
              <div className="mt-5 p-4 rounded-lg border border-[#DCEAED] bg-[#F6FAFB] space-y-3 text-xs">
                <div className="flex flex-wrap items-center gap-2 font-semibold">
                  {concurrencyResult.passed ? (
                    <span className="inline-flex items-center gap-1.5 text-[#0F6E6E]">
                      <CheckCircle2 className="w-4 h-4" /> PASSED — Zero Overselling Verified
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-rose-700">
                      <ShieldAlert className="w-4 h-4" /> FAILED
                    </span>
                  )}
                  <span className="text-slate-500 font-mono">
                    (Final Reserved: {concurrencyResult.finalReserved} · Remaining: {concurrencyResult.finalRemainingAvailable})
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {concurrencyResult.results.map((r: any, idx: number) => (
                    <div key={idx} className="p-3 bg-white border border-[#DCEAED] rounded-lg font-mono">
                      <p className="font-semibold text-[#02475B]">{r.customer} (Requested: {r.requested})</p>
                      <p className={r.outcome === 'RESERVED' ? 'text-[#0F6E6E] mt-1' : 'text-amber-700 mt-1'}>
                        Outcome: {r.outcome} (HTTP {r.status})
                      </p>
                      {r.reason && <p className="text-slate-500 mt-1">{r.reason}</p>}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {discovery && (
            <div className="bg-white border border-[#DCEAED] rounded-xl overflow-hidden">
              <div className="px-5 sm:px-6 py-4 bg-[#EBF5F6]/70 border-b border-[#DCEAED] flex flex-wrap justify-between items-center gap-2">
                <h2 className="font-display text-sm font-bold text-[#02475B]">
                  Microservices Service Discovery Registry ({discovery.registry})
                </h2>
                <a href="/api/openapi.json" target="_blank" rel="noreferrer" className="text-xs font-semibold text-[#0F6E6E] hover:text-[#02475B] hover:underline">
                  View OpenAPI 3.0 Spec
                </a>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#DCEAED] text-slate-600">
                    <tr>
                      <th className="py-3 px-5 font-medium">Service Name</th>
                      <th className="py-3 px-4 font-medium">Gateway Route</th>
                      <th className="py-3 px-4 font-medium">Microservice Port</th>
                      <th className="py-3 px-5 font-medium">Registry Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EBF5F6]">
                    {discovery.services.map((s: any) => (
                      <tr key={s.name} className="hover:bg-[#F6FAFB]">
                        <td className="py-3 px-5 font-mono font-semibold text-[#02475B]">{s.name}</td>
                        <td className="py-3 px-4 font-mono text-slate-600">{s.routePrefix}</td>
                        <td className="py-3 px-4 font-mono tabular-nums">{s.port}</td>
                        <td className="py-3 px-5 text-[#0F6E6E] font-semibold">{s.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
