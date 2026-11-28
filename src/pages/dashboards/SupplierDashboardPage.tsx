import { Bell, Building2, LayoutDashboard, RefreshCw, ShieldCheck, ShoppingBag, Truck } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, extractApiError } from '../../api/client';
import { SupplierProcurementPanels } from '../../components/ops/SupplierProcurementPanels';
import { useAuth } from '../../context/AuthContext';
import type { NotificationItem, PurchaseOrder, Supplier } from '../../types';

type SupTab = 'overview' | 'profile' | 'orders' | 'history' | 'notifications';

export function SupplierDashboardPage() {
  const { user, isAuthenticated } = useAuth();
  const [tab, setTab] = useState<SupTab>('overview');
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [loading, setLoading] = useState(true);

  const allowed = Boolean(user && ['SUPPLIER', 'ADMIN'].includes(user.role));

  const notify = (type: 'ok' | 'err', text: string) => {
    setNotice({ type, text });
    setTimeout(() => setNotice(null), 4000);
  };

  const loadAll = useCallback(async () => {
    if (!allowed) return;
    setLoading(true);
    try {
      const [supRes, poRes, notRes] = await Promise.all([
        api.get<Supplier[]>('/suppliers'),
        api.get<PurchaseOrder[]>('/procurement/orders'),
        api.get<NotificationItem[]>('/notifications'),
      ]);
      setSuppliers(supRes.data);
      setPurchaseOrders(poRes.data);
      setNotifications(notRes.data);
    } catch (err) {
      notify('err', extractApiError(err, 'Failed to load supplier portal.'));
    } finally {
      setLoading(false);
    }
  }, [allowed]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  if (!isAuthenticated || !allowed) {
    return (
      <div className="max-w-lg mx-4 sm:mx-auto px-5 sm:px-6 py-16 sm:py-20 text-center border border-[#DCEAED] rounded-xl my-12 bg-white">
        <ShieldCheck className="w-9 h-9 text-[#02475B] mx-auto mb-3" />
        <h1 className="font-display text-2xl font-bold text-[#02475B]">Supplier Portal Restricted</h1>
        <p className="text-sm text-slate-600 mt-2">Sign in with a Verified Supplier or Administrator account.</p>
        <Link to="/auth" className="mt-6 inline-flex items-center px-6 h-11 text-sm font-semibold text-white bg-[#02475B] hover:bg-[#013849] rounded-lg transition-colors">
          Sign In
        </Link>
      </div>
    );
  }

  const activeSupplier = suppliers[0];
  const openPos = purchaseOrders.filter((p) => !['RECEIVED', 'CANCELLED'].includes(p.status));
  const completedPos = purchaseOrders.filter((p) => p.status === 'RECEIVED');

  const navItems: Array<{ id: SupTab; label: string; icon: any }> = [
    { id: 'overview', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'profile', label: 'Company & Verification', icon: Building2 },
    { id: 'orders', label: `Purchase Orders (${openPos.length})`, icon: ShoppingBag },
    { id: 'history', label: `Delivery History (${completedPos.length})`, icon: Truck },
    { id: 'notifications', label: `Alerts (${notifications.filter((n) => n.is_read === 0).length})`, icon: Bell },
  ];

  return (
    <div className="min-h-[calc(100vh-4rem)] flex flex-col lg:flex-row bg-[#F6FAFB]">
      <aside className="w-full lg:w-64 shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-[#DCEAED] p-4">
        <div className="px-2 pb-4 border-b border-[#DCEAED] mb-3">
          <p className="text-xs font-semibold text-[#0F6E6E]">Supplier Portal</p>
          <p className="font-display text-sm font-bold text-[#02475B] mt-0.5 truncate">
            {activeSupplier?.companyName || user?.name}
          </p>
          <p className="text-xs text-slate-600 font-medium">
            License: {activeSupplier?.verificationStatus || user?.role}
          </p>
        </div>
        <nav className="flex lg:flex-col gap-1 overflow-x-auto pb-1 lg:pb-0">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex items-center gap-2.5 px-3 py-2 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                  tab === item.id ? 'bg-[#EBF5F6] text-[#02475B] border border-[#B7D8DE]' : 'text-slate-600 hover:bg-[#F3F8F9] hover:text-[#02475B] border border-transparent'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {item.label}
              </button>
            );
          })}
        </nav>
      </aside>

      <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 max-w-[1400px]">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 sm:pb-6 border-b border-[#DCEAED]">
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#02475B]">
            {navItems.find((n) => n.id === tab)?.label}
          </h1>
          <button
            type="button"
            onClick={loadAll}
            className="inline-flex items-center gap-1.5 px-3.5 h-9 text-xs font-semibold text-[#02475B] bg-white border border-[#DCEAED] hover:bg-[#EBF5F6] rounded-lg transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>

        {notice && (
          <div className={`mt-5 p-3.5 rounded-lg border text-xs font-medium ${notice.type === 'ok' ? 'bg-[#EBF5F6] border-[#B7D8DE] text-[#02475B]' : 'bg-rose-50 border-rose-200 text-rose-800'}`}>
            {notice.text}
          </div>
        )}

        {tab === 'overview' && (
          <div className="mt-6 space-y-6">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
              {[
                { label: 'Verification Status', val: activeSupplier?.verificationStatus || 'N/A' },
                { label: 'Active Purchase Orders', val: openPos.length },
                { label: 'Completed Deliveries', val: completedPos.length },
                { label: 'On-Time Performance', val: `${activeSupplier?.performance.onTimeRate ?? 100}%` },
              ].map((k) => (
                <div key={k.label} className="bg-white border border-[#DCEAED] rounded-xl p-4">
                  <p className="text-xs text-slate-500">{k.label}</p>
                  <p className="mt-1.5 font-mono text-xl sm:text-2xl font-bold text-[#02475B] tabular-nums">{k.val}</p>
                </div>
              ))}
            </div>
            <SupplierProcurementPanels
              suppliers={suppliers}
              purchaseRequests={[]}
              purchaseOrders={openPos}
              medicines={[]}
              warehouses={[]}
              userRole={user!.role}
              onRefresh={loadAll}
              notify={notify}
              viewMode="supplier-portal"
            />
          </div>
        )}

        {tab === 'profile' && (
          <div className="mt-6">
            <SupplierProcurementPanels
              suppliers={suppliers}
              purchaseRequests={[]}
              purchaseOrders={[]}
              medicines={[]}
              warehouses={[]}
              userRole={user!.role}
              onRefresh={loadAll}
              notify={notify}
              viewMode="suppliers"
            />
          </div>
        )}

        {tab === 'orders' && (
          <div className="mt-6">
            <SupplierProcurementPanels
              suppliers={suppliers}
              purchaseRequests={[]}
              purchaseOrders={openPos}
              medicines={[]}
              warehouses={[]}
              userRole={user!.role}
              onRefresh={loadAll}
              notify={notify}
              viewMode="receiving"
            />
          </div>
        )}

        {tab === 'history' && (
          <div className="mt-6">
            <SupplierProcurementPanels
              suppliers={suppliers}
              purchaseRequests={[]}
              purchaseOrders={completedPos}
              medicines={[]}
              warehouses={[]}
              userRole={user!.role}
              onRefresh={loadAll}
              notify={notify}
              viewMode="receiving"
            />
          </div>
        )}

        {tab === 'notifications' && (
          <div className="mt-6 bg-white border border-[#DCEAED] rounded-xl overflow-hidden">
            <ul className="divide-y divide-[#EBF5F6]">
              {notifications.map((n) => (
                <li key={n.id} className="px-5 sm:px-6 py-4 flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3 text-xs">
                  <div>
                    <p className="font-semibold text-[#02475B]">{n.title}</p>
                    <p className="text-slate-600 mt-0.5">{n.message}</p>
                  </div>
                  {n.is_read === 0 && (
                    <button
                      type="button"
                      onClick={async () => {
                        await api.put(`/notifications/${n.id}/read`);
                        loadAll();
                      }}
                      className="px-3 py-1.5 font-semibold text-[#02475B] border border-[#DCEAED] hover:bg-[#EBF5F6] rounded self-start sm:self-center shrink-0"
                    >
                      Mark Read
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </main>
    </div>
  );
}
