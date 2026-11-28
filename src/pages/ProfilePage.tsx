import { Bell, Check, LogOut, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, extractApiError } from '../api/client';
import { OrderStatusLabel } from '../components/StatusText';
import { roleHomeRoute, roleLabel, useAuth } from '../context/AuthContext';
import type { NotificationItem, Order, PaymentRecord, ReturnRequest, SavedAddress } from '../types';

type ProfileTab = 'overview' | 'orders' | 'prescriptions' | 'returns' | 'payments' | 'notifications';

export function ProfilePage() {
  const { user, isAuthenticated, updateLocalUser, logout } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const initialTab = searchParams.get('tab') as ProfileTab | null;
  const validTabs: ProfileTab[] = ['overview', 'orders', 'prescriptions', 'returns', 'payments', 'notifications'];
  const [tab, setTab] = useState<ProfileTab>(
    initialTab && validTabs.includes(initialTab) ? initialTab : 'overview'
  );
  const [name, setName] = useState(user?.name || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [addresses, setAddresses] = useState<SavedAddress[]>(user?.savedAddresses || []);
  const [newLabel, setNewLabel] = useState('');
  const [newLine1, setNewLine1] = useState('');
  const [newCity, setNewCity] = useState('');
  const [newState, setNewState] = useState('');
  const [newPostal, setNewPostal] = useState('');

  const [orders, setOrders] = useState<Order[]>([]);
  const [returns, setReturns] = useState<ReturnRequest[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [payments, setPayments] = useState<Array<PaymentRecord & { order_id?: number; order_number?: string; transaction_id?: string; masked_reference?: string; created_at?: string }>>([]);
  const [notice, setNotice] = useState<string | null>(null);

  const loadAccountData = async (uid: number) => {
    const [oRes, pRes, rRes, nRes] = await Promise.allSettled([
      api.get<Order[]>(`/orders/user/${uid}`),
      api.get('/payments/my'),
      api.get<ReturnRequest[]>('/returns'),
      api.get<NotificationItem[]>('/notifications'),
    ]);
    if (oRes.status === 'fulfilled') setOrders(oRes.value.data);
    if (pRes.status === 'fulfilled') setPayments(pRes.value.data);
    if (rRes.status === 'fulfilled') setReturns(rRes.value.data);
    if (nRes.status === 'fulfilled') setNotifications(nRes.value.data);
  };

  useEffect(() => {
    if (!isAuthenticated || !user) return;
    setName(user.name);
    setPhone(user.phone || '');
    setAddresses(user.savedAddresses || []);
    loadAccountData(user.id);
  }, [isAuthenticated, user]);

  if (!isAuthenticated || !user) {
    return (
      <div className="max-w-lg mx-auto px-4 sm:px-6 py-16 sm:py-20 text-center">
        <h1 className="font-display text-2xl font-bold text-[#02475B]">Sign In to View Account</h1>
        <Link
          to="/auth"
          state={{ from: '/profile' }}
          className="mt-5 inline-flex items-center px-6 h-11 text-sm font-semibold text-white bg-[#02475B] hover:bg-[#013849] rounded-lg transition-colors"
        >
          Sign In
        </Link>
      </div>
    );
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      const res = await api.put('/users/profile', { name, phone, savedAddresses: addresses });
      updateLocalUser(res.data);
      setNotice('Profile and saved addresses updated.');
    } catch (err) {
      setNotice(extractApiError(err, 'Failed to update profile.'));
    }
  };

  const handleAddAddress = () => {
    if (!newLabel.trim() || !newLine1.trim() || !newCity.trim()) return;
    const next: SavedAddress[] = [
      ...addresses,
      {
        id: `addr-${Date.now()}`,
        label: newLabel.trim(),
        line1: newLine1.trim(),
        city: newCity.trim(),
        state: newState.trim(),
        postalCode: newPostal.trim(),
      },
    ];
    setAddresses(next);
    setNewLabel('');
    setNewLine1('');
    setNewCity('');
    setNewState('');
    setNewPostal('');
  };

  const handleMarkRead = async (notifId: number) => {
    await api.put(`/notifications/${notifId}/read`);
    setNotifications((prev) => prev.map((n) => (n.id === notifId ? { ...n, is_read: 1 } : n)));
  };

  const unreadCount = notifications.filter((n) => n.is_read === 0).length;
  const rxOrders = orders.filter((o) => o.prescriptionFileName || o.prescriptionStatus !== 'NONE');

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6 sm:space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[#DCEAED]">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#02475B]">{user.name}</h1>
          <p className="text-xs text-slate-600 mt-1">
            {user.email} · {user.phone || 'No phone'} · Role:{' '}
            <span className="font-semibold text-[#0F6E6E]">{user.role}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {user.role !== 'CUSTOMER' && (
            <Link
              to={roleHomeRoute(user.role)}
              className="inline-flex items-center px-4 h-10 text-xs font-semibold text-white bg-[#02475B] hover:bg-[#013849] rounded-lg transition-colors"
            >
              Open {roleLabel(user.role)}
            </Link>
          )}
          <button
            type="button"
            onClick={() => {
              logout();
              navigate('/');
            }}
            className="inline-flex items-center gap-1.5 px-4 h-10 text-xs font-semibold text-[#02475B] bg-[#EBF5F6] hover:bg-[#DCEAED] rounded-lg transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
        </div>
      </div>

      {/* Section Navigation */}
      <div className="w-full overflow-x-auto pb-1">
        <div className="inline-flex items-center gap-1.5 p-1 bg-[#EBF5F6] border border-[#DCEAED] rounded-lg min-w-max">
          {(
            [
              { id: 'overview', label: 'Profile & Addresses' },
              { id: 'orders', label: `Orders (${orders.length})` },
              { id: 'prescriptions', label: `My Prescriptions (${rxOrders.length})` },
              { id: 'returns', label: `Returns (${returns.length})` },
              { id: 'payments', label: `Payments (${payments.length})` },
              { id: 'notifications', label: `Notifications (${unreadCount})` },
            ] as Array<{ id: ProfileTab; label: string }>
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                tab === item.id ? 'bg-white text-[#02475B] shadow-xs' : 'text-slate-600 hover:text-[#02475B]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {notice && (
        <div className="p-3.5 rounded-lg bg-[#EBF5F6] border border-[#B7D8DE] text-xs font-medium text-[#02475B]">
          {notice}
        </div>
      )}

      {tab === 'overview' && (
        <form onSubmit={handleSaveProfile} className="max-w-2xl border border-[#DCEAED] rounded-xl p-5 sm:p-6 bg-white space-y-5">
          <h2 className="font-display text-lg font-bold text-[#02475B]">Personal Information &amp; Addresses</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#02475B] mb-1">Full Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full h-11 px-3.5 text-sm border border-[#DCEAED] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#02475B]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#02475B] mb-1">Phone</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full h-11 px-3.5 text-sm border border-[#DCEAED] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#02475B]"
              />
            </div>
          </div>

          <div className="pt-3 border-t border-[#DCEAED]">
            <p className="text-xs font-semibold text-[#02475B] mb-2">Saved Delivery Addresses</p>
            <div className="space-y-2">
              {addresses.map((addr) => (
                <div key={addr.id} className="flex items-start justify-between gap-2 p-3 rounded-lg bg-[#F6FAFB] border border-[#DCEAED] text-xs">
                  <div>
                    <p className="font-semibold text-[#02475B]">{addr.label}</p>
                    <p className="text-slate-600">{addr.line1}, {addr.city} {addr.state} {addr.postalCode}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAddresses((prev) => prev.filter((a) => a.id !== addr.id))}
                    className="text-slate-400 hover:text-rose-700 p-1"
                    aria-label={`Remove ${addr.label}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>

            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                placeholder="Label (Clinic/Home)"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                className="h-10 px-3 text-xs border border-[#DCEAED] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#02475B]"
              />
              <input
                type="text"
                placeholder="Street line"
                value={newLine1}
                onChange={(e) => setNewLine1(e.target.value)}
                className="h-10 px-3 text-xs border border-[#DCEAED] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#02475B]"
              />
              <input
                type="text"
                placeholder="City"
                value={newCity}
                onChange={(e) => setNewCity(e.target.value)}
                className="h-10 px-3 text-xs border border-[#DCEAED] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#02475B]"
              />
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="State"
                  value={newState}
                  onChange={(e) => setNewState(e.target.value)}
                  className="w-1/2 h-10 px-3 text-xs border border-[#DCEAED] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#02475B]"
                />
                <input
                  type="text"
                  placeholder="Zip"
                  value={newPostal}
                  onChange={(e) => setNewPostal(e.target.value)}
                  className="w-1/2 h-10 px-3 text-xs border border-[#DCEAED] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#02475B]"
                />
              </div>
            </div>
            <button
              type="button"
              onClick={handleAddAddress}
              className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[#0F6E6E] hover:text-[#02475B] hover:underline"
            >
              <Plus className="w-3.5 h-3.5" /> Add Address
            </button>
          </div>

          <button
            type="submit"
            className="px-6 h-11 text-xs font-semibold text-white bg-[#02475B] hover:bg-[#013849] rounded-lg transition-colors"
          >
            Save Profile Changes
          </button>
        </form>
      )}

      {tab === 'orders' && (
        <section className="border border-[#DCEAED] rounded-xl overflow-hidden bg-white">
          <div className="px-5 sm:px-6 py-4 bg-[#EBF5F6]/70 border-b border-[#DCEAED]">
            <h2 className="font-display text-base font-bold text-[#02475B]">Order History</h2>
          </div>
          {orders.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No orders placed yet.{' '}
              <Link to="/catalog" className="text-[#0F6E6E] font-semibold hover:underline">
                Browse medicines
              </Link>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#DCEAED] text-slate-500">
                  <tr>
                    <th className="py-3 px-5 font-medium">Order #</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium">Rx Status</th>
                    <th className="py-3 px-4 font-medium">Payment</th>
                    <th className="py-3 px-4 font-medium">Transaction ID</th>
                    <th className="py-3 px-4 font-medium text-right">Total</th>
                    <th className="py-3 px-5 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EBF5F6]">
                  {orders.map((o) => (
                    <tr key={o.id} className="hover:bg-[#F6FAFB]">
                      <td className="py-3 px-5 font-mono font-semibold text-[#02475B] whitespace-nowrap">{o.orderNumber}</td>
                      <td className="py-3 px-4">
                        <OrderStatusLabel status={o.orderStatus} />
                      </td>
                      <td className="py-3 px-4 text-slate-700">{o.prescriptionStatus}</td>
                      <td className="py-3 px-4 text-slate-700">{o.paymentStatus}</td>
                      <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">
                        {o.payment?.transactionId || '—'}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right font-semibold">${o.totalAmount.toFixed(2)}</td>
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        <Link to={`/orders/${o.id}`} className="text-[#0F6E6E] font-semibold hover:text-[#02475B] hover:underline">
                          {o.paymentStatus !== 'SUCCESS' && o.orderStatus !== 'CANCELLED'
                            ? 'Pay / Get Transaction'
                            : 'Track / Invoice / Return'}
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === 'prescriptions' && (
        <section className="border border-[#DCEAED] rounded-xl overflow-hidden bg-white">
          <div className="px-5 sm:px-6 py-4 bg-[#EBF5F6]/70 border-b border-[#DCEAED]">
            <h2 className="font-display text-base font-bold text-[#02475B]">My Prescriptions</h2>
          </div>
          {rxOrders.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">No prescription submissions found.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#DCEAED] text-slate-500">
                  <tr>
                    <th className="py-3 px-5 font-medium">Order #</th>
                    <th className="py-3 px-4 font-medium">Document</th>
                    <th className="py-3 px-4 font-medium">Pharmacist Decision</th>
                    <th className="py-3 px-4 font-medium">Remarks</th>
                    <th className="py-3 px-5 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EBF5F6]">
                  {rxOrders.map((o) => (
                    <tr key={o.id} className="hover:bg-[#F6FAFB]">
                      <td className="py-3 px-5 font-mono font-semibold text-[#02475B]">{o.orderNumber}</td>
                      <td className="py-3 px-4 font-mono text-slate-700">{o.prescriptionFileName || '—'}</td>
                      <td className="py-3 px-4">
                        <OrderStatusLabel status={o.prescriptionStatus} />
                      </td>
                      <td className="py-3 px-4 text-slate-600">{o.prescriptionRemarks || 'Awaiting clinical review'}</td>
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        <Link to={`/orders/${o.id}`} className="text-[#0F6E6E] font-semibold hover:text-[#02475B] hover:underline">
                          {o.prescriptionStatus === 'RESUBMISSION_REQUIRED' ? 'Resubmit Rx' : 'Inspect'}
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === 'returns' && (
        <section className="border border-[#DCEAED] rounded-xl overflow-hidden bg-white">
          <div className="px-5 sm:px-6 py-4 bg-[#EBF5F6]/70 border-b border-[#DCEAED]">
            <h2 className="font-display text-base font-bold text-[#02475B]">My Return Requests</h2>
          </div>
          {returns.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No return requests submitted. Delivered orders can request returns from their Order Tracking page.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#DCEAED] text-slate-500">
                  <tr>
                    <th className="py-3 px-5 font-medium">Return #</th>
                    <th className="py-3 px-4 font-medium">Order #</th>
                    <th className="py-3 px-4 font-medium">Medicine</th>
                    <th className="py-3 px-4 font-medium text-right">Qty</th>
                    <th className="py-3 px-4 font-medium">Reason</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-5 font-medium">Resolution</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EBF5F6]">
                  {returns.map((r) => (
                    <tr key={r.id} className="hover:bg-[#F6FAFB]">
                      <td className="py-3 px-5 font-mono font-semibold text-[#02475B]">{r.return_number}</td>
                      <td className="py-3 px-4 font-mono text-slate-600">{r.order_number || r.order_id}</td>
                      <td className="py-3 px-4 text-slate-900">{r.medicine_name}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right">{r.quantity}</td>
                      <td className="py-3 px-4 text-slate-600">{r.reason}</td>
                      <td className="py-3 px-4">
                        <OrderStatusLabel status={r.status} />
                      </td>
                      <td className="py-3 px-5 text-slate-600">{r.resolution_note || 'Pending review'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === 'payments' && (
        <section className="border border-[#DCEAED] rounded-xl overflow-hidden bg-white">
          <div className="px-5 sm:px-6 py-4 bg-[#EBF5F6]/70 border-b border-[#DCEAED]">
            <h2 className="font-display text-base font-bold text-[#02475B]">Payment History</h2>
          </div>
          {payments.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">No payment transactions recorded.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#DCEAED] text-slate-500">
                  <tr>
                    <th className="py-3 px-5 font-medium">Transaction ID</th>
                    <th className="py-3 px-4 font-medium">Order #</th>
                    <th className="py-3 px-4 font-medium">Method &amp; Reference</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-5 font-medium text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EBF5F6]">
                  {payments.map((p) => (
                    <tr key={p.id} className="hover:bg-[#F6FAFB]">
                      <td className="py-3 px-5 font-mono text-[#02475B] whitespace-nowrap">{p.transaction_id || p.transactionId}</td>
                      <td className="py-3 px-4 font-mono whitespace-nowrap">
                        {p.order_id ? (
                          <Link to={`/orders/${p.order_id}`} className="text-[#0F6E6E] font-semibold hover:underline">
                            {p.order_number || `#${p.order_id}`}
                          </Link>
                        ) : (
                          p.order_number || '—'
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-600">{p.masked_reference || p.maskedReference}</td>
                      <td className="py-3 px-4">
                        <OrderStatusLabel status={p.status} />
                      </td>
                      <td className="py-3 px-5 font-mono tabular-nums text-right font-semibold">${Number(p.amount).toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === 'notifications' && (
        <section className="border border-[#DCEAED] rounded-xl overflow-hidden bg-white">
          <div className="px-5 sm:px-6 py-4 bg-[#EBF5F6]/70 border-b border-[#DCEAED] flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-[#02475B] flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#0F6E6E]" /> In-App Notifications
            </h2>
            <span className="text-xs text-slate-600">{unreadCount} unread</span>
          </div>
          {notifications.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">No notifications recorded.</div>
          ) : (
            <ul className="divide-y divide-[#EBF5F6]">
              {notifications.map((n) => (
                <li key={n.id} className={`px-5 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3 ${n.is_read === 0 ? 'bg-[#EBF5F6]/45' : ''}`}>
                  <div>
                    <p className="text-xs font-semibold text-[#02475B]">{n.title}</p>
                    <p className="text-xs text-slate-600 mt-1">{n.message}</p>
                    <p className="text-[11px] font-mono text-slate-400 mt-1">
                      {n.category} · {n.created_at}
                    </p>
                  </div>
                  {n.is_read === 0 && (
                    <button
                      type="button"
                      onClick={() => handleMarkRead(n.id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#02475B] bg-white border border-[#DCEAED] rounded-md hover:bg-[#EBF5F6] shrink-0 self-start"
                    >
                      <Check className="w-3 h-3" /> Mark Read
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
