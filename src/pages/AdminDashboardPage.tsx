import {
  Activity,
  AlertOctagon,
  ArrowRightLeft,
  Bell,
  Boxes,
  Building2,
  ClipboardCheck,
  ClipboardList,
  CreditCard,
  FileSpreadsheet,
  LayoutDashboard,
  Pill,
  Plus,
  RefreshCw,
  RotateCcw,
  ScrollText,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Truck,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api, extractApiError } from '../api/client';
import { AdminGovernancePanels } from '../components/ops/AdminGovernancePanels';
import { FulfillmentPanels } from '../components/ops/FulfillmentPanels';
import { SupplierProcurementPanels } from '../components/ops/SupplierProcurementPanels';
import { WarehouseBatchPanels } from '../components/ops/WarehouseBatchPanels';
import { StockStatusLabel } from '../components/StatusText';
import { useAuth } from '../context/AuthContext';
import type {
  AdminAnalytics,
  Medicine,
  MedicineRecall,
  NotificationItem,
  Order,
  PurchaseOrder,
  PurchaseRequest,
  ReturnRequest,
  ShipmentRecord,
  Supplier,
  Warehouse,
  WarehouseTransfer,
} from '../types';

type AdminTab =
  | 'overview'
  | 'medicines'
  | 'suppliers'
  | 'procurement'
  | 'warehouses'
  | 'batches'
  | 'transfers'
  | 'recalls'
  | 'prescriptions'
  | 'orders'
  | 'deliveries'
  | 'returns'
  | 'users'
  | 'payments'
  | 'reports'
  | 'notifications'
  | 'audit'
  | 'lab';

const CHART_COLORS = ['#02475B', '#0F6E6E', '#FC9918', '#0A6A6C', '#14B8A6', '#D97706'];

const STUDIO_IMAGES = [
  { label: 'Capsules & Blister Carton', url: '/src/assets/images/med_antibiotic_capsules_1795870816954.jpg' },
  { label: 'Sterile Cold-Chain Vial', url: '/src/assets/images/med_insulin_vial_1795870817814.jpg' },
  { label: 'Amber Rx Bottle & Tablets', url: '/src/assets/images/med_cardiac_tablets_1795870817998.jpg' },
  { label: 'Metered Respiratory Inhaler', url: '/src/assets/images/med_inhaler_respiratory_1795870818300.jpg' },
];

export function AdminDashboardPage() {
  const { user, isAuthenticated } = useAuth();
  const [tab, setTab] = useState<AdminTab>('overview');
  const [analytics, setAnalytics] = useState<AdminAnalytics | null>(null);
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [purchaseRequests, setPurchaseRequests] = useState<PurchaseRequest[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [batches, setBatches] = useState<any[]>([]);
  const [movements, setMovements] = useState<any[]>([]);
  const [transfers, setTransfers] = useState<WarehouseTransfer[]>([]);
  const [recalls, setRecalls] = useState<MedicineRecall[]>([]);
  const [expiryReport, setExpiryReport] = useState<any | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [shipments, setShipments] = useState<ShipmentRecord[]>([]);
  const [deliveryPartners, setDeliveryPartners] = useState<any[]>([]);
  const [returns, setReturns] = useState<ReturnRequest[]>([]);
  const [usersList, setUsersList] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [codEnabled, setCodEnabled] = useState(true);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [discovery, setDiscovery] = useState<any | null>(null);

  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [loading, setLoading] = useState(true);

  const [showAddMed, setShowAddMed] = useState(false);
  const [newMed, setNewMed] = useState({
    name: '',
    genericName: '',
    brand: '',
    category: 'Antibiotics',
    description: '',
    manufacturer: '',
    dosagePackaging: '30 Tablets · Clinical Pack',
    unitPrice: '25.00',
    minStockLevel: '20',
    prescriptionRequired: true,
    imageUrl: STUDIO_IMAGES[0].url,
    batchNumber: '',
    expiryDate: '2028-06-30',
    quantity: '50',
    warehouseLocation: 'WH-NORTH-A1',
  });

  const notify = (type: 'ok' | 'err', text: string) => {
    setNotice({ type, text });
    setTimeout(() => setNotice(null), 4500);
  };

  const loadAll = useCallback(async () => {
    if (!user || user.role !== 'ADMIN') return;
    setLoading(true);
    try {
      const [
        anRes,
        medRes,
        supRes,
        prRes,
        poRes,
        whRes,
        batchRes,
        moveRes,
        trfRes,
        recRes,
        expRes,
        ordRes,
        shpRes,
        dpRes,
        retRes,
        usrRes,
        payRes,
        codRes,
        notRes,
        audRes,
        discRes,
      ] = await Promise.all([
        api.get<AdminAnalytics>('/admin/analytics'),
        api.get<Medicine[]>('/medicines?includeInactive=true'),
        api.get<Supplier[]>('/suppliers'),
        api.get<PurchaseRequest[]>('/procurement/requests'),
        api.get<PurchaseOrder[]>('/procurement/orders'),
        api.get<Warehouse[]>('/warehouses'),
        api.get('/warehouses/batches'),
        api.get('/warehouses/movements'),
        api.get<WarehouseTransfer[]>('/warehouses/transfers'),
        api.get<MedicineRecall[]>('/recalls'),
        api.get('/warehouses/expiry-report'),
        api.get<Order[]>('/orders'),
        api.get<ShipmentRecord[]>('/deliveries'),
        api.get('/deliveries/partners'),
        api.get<ReturnRequest[]>('/returns'),
        api.get('/users'),
        api.get('/payments'),
        api.get('/payments/settings/cod'),
        api.get<NotificationItem[]>('/notifications'),
        api.get('/admin/audit-logs'),
        api.get('/discovery/services'),
      ]);

      setAnalytics(anRes.data);
      setMedicines(medRes.data);
      setSuppliers(supRes.data);
      setPurchaseRequests(prRes.data);
      setPurchaseOrders(poRes.data);
      setWarehouses(whRes.data);
      setBatches(batchRes.data);
      setMovements(moveRes.data);
      setTransfers(trfRes.data);
      setRecalls(recRes.data);
      setExpiryReport(expRes.data);
      setOrders(ordRes.data);
      setShipments(shpRes.data);
      setDeliveryPartners(dpRes.data);
      setReturns(retRes.data);
      setUsersList(usrRes.data);
      setPayments(payRes.data);
      setCodEnabled(codRes.data.codEnabled);
      setNotifications(notRes.data);
      setAuditLogs(audRes.data);
      setDiscovery(discRes.data);
    } catch (err) {
      notify('err', extractApiError(err, 'Failed to load admin console telemetry.'));
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  if (!isAuthenticated || user?.role !== 'ADMIN') {
    return (
      <div className="max-w-lg mx-4 sm:mx-auto px-5 sm:px-6 py-16 sm:py-20 text-center border border-[#DCEAED] rounded-xl my-12 bg-white">
        <ShieldCheck className="w-9 h-9 text-[#02475B] mx-auto mb-3" />
        <h1 className="font-display text-2xl font-bold text-[#02475B]">
          Administrator Console Restricted
        </h1>
        <p className="text-sm text-slate-600 mt-2 leading-relaxed">
          Sign in with an Administrator account—or claim the initial Administrator account during first-run setup.
        </p>
        <Link
          to="/auth"
          state={{ from: '/admin' }}
          className="mt-6 inline-flex items-center px-6 h-11 text-sm font-semibold text-white bg-[#02475B] hover:bg-[#013849] rounded-lg transition-colors"
        >
          Sign In / Claim Admin Account
        </Link>
      </div>
    );
  }

  const handleCreateMedicine = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/medicines', {
        name: newMed.name,
        genericName: newMed.genericName,
        brand: newMed.brand,
        category: newMed.category,
        description: newMed.description,
        manufacturer: newMed.manufacturer,
        dosagePackaging: newMed.dosagePackaging,
        unitPrice: Number(newMed.unitPrice),
        minStockLevel: Number(newMed.minStockLevel),
        prescriptionRequired: newMed.prescriptionRequired,
        imageUrl: newMed.imageUrl,
        initialBatch: {
          batchNumber: newMed.batchNumber || `BCH-${Date.now().toString().slice(-5)}`,
          expiryDate: newMed.expiryDate,
          quantity: Number(newMed.quantity),
          warehouseLocation: newMed.warehouseLocation,
        },
      });
      setShowAddMed(false);
      notify('ok', 'Medicine and initial FEFO batch added to catalog.');
      loadAll();
    } catch (err) {
      notify('err', extractApiError(err, 'Failed to add medicine.'));
    }
  };

  const handleDeleteMedicine = async (id: number) => {
    try {
      const res = await api.delete(`/medicines/${id}`);
      notify('ok', res.data.message || 'Medicine removed from active catalog.');
      loadAll();
    } catch (err) {
      notify('err', extractApiError(err, 'Failed to remove medicine.'));
    }
  };

  const navItems: Array<{ id: AdminTab; label: string; icon: any }> = [
    { id: 'overview', label: 'Dashboard & Analytics', icon: LayoutDashboard },
    { id: 'medicines', label: 'Medicines', icon: Pill },
    { id: 'suppliers', label: 'Suppliers & Licenses', icon: Building2 },
    { id: 'procurement', label: 'Procurement (PR/PO)', icon: ShoppingBag },
    { id: 'warehouses', label: 'Warehouses', icon: Boxes },
    { id: 'batches', label: 'Batches, QC & Expiry', icon: Boxes },
    { id: 'transfers', label: 'Stock Transfers', icon: ArrowRightLeft },
    { id: 'recalls', label: 'Recall Management', icon: AlertOctagon },
    { id: 'prescriptions', label: 'Prescription Queue', icon: ClipboardCheck },
    { id: 'orders', label: 'Customer Orders', icon: ClipboardList },
    { id: 'deliveries', label: 'Shipping & Delivery', icon: Truck },
    { id: 'returns', label: 'Returns', icon: RotateCcw },
    { id: 'users', label: 'Users & Staff', icon: Users },
    { id: 'payments', label: 'Payments & Refunds', icon: CreditCard },
    { id: 'reports', label: 'Reports (CSV/PDF)', icon: FileSpreadsheet },
    { id: 'notifications', label: 'Notifications', icon: Bell },
    { id: 'audit', label: 'Audit Logs', icon: ScrollText },
    { id: 'lab', label: 'Concurrency & Registry', icon: Activity },
  ];

  const summary = analytics?.summary;

  return (
    <div className="min-h-[calc(100vh-4rem)] flex flex-col lg:flex-row bg-[#F6FAFB]">
      {/* 240px Sidebar */}
      <aside className="w-full lg:w-64 shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-[#DCEAED] p-4">
        <div className="px-2 pb-4 border-b border-[#DCEAED] mb-3">
          <p className="text-xs font-semibold text-[#0F6E6E]">Admin Console</p>
          <p className="font-display text-sm font-bold text-[#02475B] mt-0.5 truncate">{user.name}</p>
          <p className="text-xs text-slate-600 font-medium">{user.role}</p>
        </div>
        <nav className="flex lg:flex-col gap-1 overflow-x-auto pb-1 lg:pb-0">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex items-center gap-2.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  active ? 'bg-[#EBF5F6] text-[#02475B] border border-[#B7D8DE]' : 'text-slate-600 hover:bg-[#F3F8F9] hover:text-[#02475B] border border-transparent'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {item.label}
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 max-w-[1440px]">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 sm:pb-6 border-b border-[#DCEAED]">
          <div>
            <p className="text-xs text-[#0F6E6E] font-medium">
              Admin Operations / {navItems.find((n) => n.id === tab)?.label}
            </p>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-[#02475B] mt-0.5">
              {navItems.find((n) => n.id === tab)?.label}
            </h1>
          </div>
          <button
            type="button"
            onClick={loadAll}
            className="inline-flex items-center gap-1.5 px-3.5 h-9 text-xs font-semibold text-[#02475B] bg-white border border-[#DCEAED] hover:bg-[#EBF5F6] rounded-lg transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh Data
          </button>
        </div>

        {notice && (
          <div
            className={`mt-5 p-3.5 rounded-lg border text-xs font-medium ${
              notice.type === 'ok'
                ? 'bg-[#EBF5F6] border-[#B7D8DE] text-[#02475B]'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {notice.text}
          </div>
        )}

        {/* TAB: OVERVIEW (12 KPIs + Full Supply-Chain Charts) */}
        {tab === 'overview' && summary && analytics && (
          <div className="mt-6 space-y-8">
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 gap-3 sm:gap-4">
              {[
                { label: 'Total Medicines', val: summary.totalMedicines },
                { label: 'Total Customers', val: summary.totalCustomers },
                { label: 'Total Suppliers', val: summary.totalSuppliers },
                { label: 'Active Warehouses', val: summary.totalWarehouses },
                { label: 'Total Orders', val: summary.totalOrders },
                { label: 'Pending Orders', val: summary.pendingOrders },
                { label: 'Available Stock', val: summary.availableStock },
                { label: 'Reserved Stock', val: summary.reservedStock },
                { label: 'Low Stock Alerts', val: summary.lowStockMedicines, alert: summary.lowStockMedicines > 0 },
                { label: 'Expiring ≤90d', val: summary.expiringMedicines, alert: summary.expiringMedicines > 0 },
                { label: 'Total Revenue', val: `$${summary.totalRevenue.toFixed(2)}` },
                { label: 'Pending POs / Cost', val: `${summary.pendingPurchaseOrders} ($${summary.totalProcurementCost.toFixed(0)})` },
              ].map((kpi) => (
                <div key={kpi.label} className="bg-white border border-[#DCEAED] rounded-xl p-4">
                  <p className="text-[11px] text-slate-500">{kpi.label}</p>
                  <p
                    className={`mt-1.5 font-mono text-lg sm:text-xl font-bold tabular-nums ${
                      kpi.alert ? 'text-[#B45309]' : 'text-[#02475B]'
                    }`}
                  >
                    {kpi.val}
                  </p>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white border border-[#DCEAED] rounded-xl p-4 sm:p-5">
                <h2 className="font-display text-sm font-bold text-[#02475B] mb-4">Daily Orders Volume</h2>
                <div className="h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={analytics.charts.dailyOrders}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#DCEAED" />
                      <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Line type="monotone" dataKey="orders" stroke="#02475B" strokeWidth={2} name="Orders" />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="bg-white border border-[#DCEAED] rounded-xl p-4 sm:p-5">
                <h2 className="font-display text-sm font-bold text-[#02475B] mb-4">Monthly Revenue ($)</h2>
                <div className="h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics.charts.monthlyRevenue}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#DCEAED" />
                      <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="revenue" fill="#0F6E6E" radius={[4, 4, 0, 0]} name="Revenue ($)" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="bg-white border border-[#DCEAED] rounded-xl p-4 sm:p-5">
                <h2 className="font-display text-sm font-bold text-[#02475B] mb-4">
                  Warehouse Stock Comparison (Available vs Reserved)
                </h2>
                <div className="h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics.charts.warehouseStock}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#DCEAED" />
                      <XAxis dataKey="warehouse" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="available" fill="#02475B" name="Available" />
                      <Bar dataKey="reserved" fill="#FC9918" name="Reserved" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="bg-white border border-[#DCEAED] rounded-xl p-4 sm:p-5">
                <h2 className="font-display text-sm font-bold text-[#02475B] mb-4">
                  Top-Selling Medicines (Units)
                </h2>
                <div className="h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics.charts.topSellingMedicines}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#DCEAED" />
                      <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="unitsSold" fill="#0A6A6C" radius={[4, 4, 0, 0]} name="Units Sold" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="bg-white border border-[#DCEAED] rounded-xl p-4 sm:p-5">
                <h2 className="font-display text-sm font-bold text-[#02475B] mb-4">
                  Inventory Availability (Available vs Reserved vs Expired)
                </h2>
                <div className="h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics.charts.inventoryAvailability}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#DCEAED" />
                      <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="available" fill="#02475B" name="Available" />
                      <Bar dataKey="reserved" fill="#FC9918" name="Reserved" />
                      <Bar dataKey="expired" fill="#DC2626" name="Expired" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                <div className="bg-white border border-[#DCEAED] rounded-xl p-4 sm:p-5">
                  <h2 className="font-display text-sm font-bold text-[#02475B] mb-4">Category Stock</h2>
                  <div className="h-52">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={analytics.charts.categoryDistribution} dataKey="availableStock" nameKey="category" innerRadius={36} outerRadius={64}>
                          {analytics.charts.categoryDistribution.map((_, idx) => (
                            <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="bg-white border border-[#DCEAED] rounded-xl p-4 sm:p-5">
                  <h2 className="font-display text-sm font-bold text-[#02475B] mb-4">Order Statuses</h2>
                  <div className="h-52">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={analytics.charts.orderStatusDistribution} dataKey="count" nameKey="status" innerRadius={36} outerRadius={64}>
                          {analytics.charts.orderStatusDistribution.map((_, idx) => (
                            <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB: MEDICINES */}
        {tab === 'medicines' && (
          <div className="mt-6 space-y-6">
            <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
              <p className="text-xs text-slate-600">
                Manage catalog formulary, pricing, prescription controls, and minimum stock thresholds.
              </p>
              <button
                type="button"
                onClick={() => setShowAddMed((v) => !v)}
                className="inline-flex items-center justify-center gap-1.5 px-4 h-9 text-xs font-semibold text-white bg-[#02475B] hover:bg-[#013849] rounded-lg transition-colors self-start sm:self-auto"
              >
                <Plus className="w-3.5 h-3.5" /> {showAddMed ? 'Close Form' : 'Add Medicine'}
              </button>
            </div>

            {showAddMed && (
              <form onSubmit={handleCreateMedicine} className="bg-white border border-[#DCEAED] rounded-xl p-5 sm:p-6 grid grid-cols-1 sm:grid-cols-3 gap-4">
                <input required placeholder="Medicine Name" value={newMed.name} onChange={(e) => setNewMed({ ...newMed, name: e.target.value })} className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg" />
                <input required placeholder="Generic Name" value={newMed.genericName} onChange={(e) => setNewMed({ ...newMed, genericName: e.target.value })} className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg" />
                <input required placeholder="Brand" value={newMed.brand} onChange={(e) => setNewMed({ ...newMed, brand: e.target.value })} className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg" />
                <input required placeholder="Category" value={newMed.category} onChange={(e) => setNewMed({ ...newMed, category: e.target.value })} className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg" />
                <input required placeholder="Manufacturer" value={newMed.manufacturer} onChange={(e) => setNewMed({ ...newMed, manufacturer: e.target.value })} className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg" />
                <input required type="number" step="0.01" placeholder="Unit Price ($)" value={newMed.unitPrice} onChange={(e) => setNewMed({ ...newMed, unitPrice: e.target.value })} className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg" />
                <input placeholder="Initial Batch #" value={newMed.batchNumber} onChange={(e) => setNewMed({ ...newMed, batchNumber: e.target.value })} className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg" />
                <input type="date" value={newMed.expiryDate} onChange={(e) => setNewMed({ ...newMed, expiryDate: e.target.value })} className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg" />
                <input type="number" placeholder="Initial Qty" value={newMed.quantity} onChange={(e) => setNewMed({ ...newMed, quantity: e.target.value })} className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg" />
                <select value={newMed.imageUrl} onChange={(e) => setNewMed({ ...newMed, imageUrl: e.target.value })} className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg">
                  {STUDIO_IMAGES.map((img) => (
                    <option key={img.url} value={img.url}>{img.label}</option>
                  ))}
                </select>
                <input placeholder="Warehouse Vault" value={newMed.warehouseLocation} onChange={(e) => setNewMed({ ...newMed, warehouseLocation: e.target.value })} className="h-9 px-3 text-xs border border-[#DCEAED] rounded-lg" />
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                  <input type="checkbox" checked={newMed.prescriptionRequired} onChange={(e) => setNewMed({ ...newMed, prescriptionRequired: e.target.checked })} />
                  Prescription Required
                </label>
                <textarea required placeholder="Clinical description" value={newMed.description} onChange={(e) => setNewMed({ ...newMed, description: e.target.value })} className="sm:col-span-3 p-3 text-xs border border-[#DCEAED] rounded-lg" rows={2} />
                <div className="sm:col-span-3 flex justify-end">
                  <button type="submit" className="px-5 h-9 text-xs font-semibold text-white bg-[#02475B] hover:bg-[#013849] rounded-lg transition-colors">
                    Save Medicine &amp; Batch
                  </button>
                </div>
              </form>
            )}

            <div className="bg-white border border-[#DCEAED] rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#DCEAED] bg-[#EBF5F6]/70 text-slate-600">
                    <tr>
                      <th className="py-3 px-5 font-medium">Medicine</th>
                      <th className="py-3 px-4 font-medium">Category</th>
                      <th className="py-3 px-4 font-medium">Type</th>
                      <th className="py-3 px-4 font-medium text-right">Price</th>
                      <th className="py-3 px-4 font-medium text-right">Available</th>
                      <th className="py-3 px-4 font-medium text-right">Reserved</th>
                      <th className="py-3 px-4 font-medium">Status</th>
                      <th className="py-3 px-5 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EBF5F6]">
                    {medicines.map((m) => (
                      <tr key={m.id} className="hover:bg-[#F6FAFB]">
                        <td className="py-3 px-5">
                          <p className="font-semibold text-[#02475B]">{m.name}</p>
                          <p className="text-slate-500">{m.genericName}</p>
                        </td>
                        <td className="py-3 px-4 text-slate-600">{m.category}</td>
                        <td className="py-3 px-4 font-semibold text-[#0F6E6E]">{m.prescriptionRequired ? 'Rx' : 'OTC'}</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-right">${m.unitPrice.toFixed(2)}</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-right font-semibold">{m.availableQuantity}</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-right text-amber-700">{m.reservedQuantity}</td>
                        <td className="py-3 px-4"><StockStatusLabel status={m.stockStatus} available={m.availableQuantity} /></td>
                        <td className="py-3 px-5 text-right">
                          <button type="button" onClick={() => handleDeleteMedicine(m.id)} className="p-1.5 text-slate-400 hover:text-rose-700" title="Delete / Archive Medicine">
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* SUPPLIERS & PROCUREMENT */}
        {(tab === 'suppliers' || tab === 'procurement') && (
          <div className="mt-6">
            <SupplierProcurementPanels
              suppliers={suppliers}
              purchaseRequests={purchaseRequests}
              purchaseOrders={purchaseOrders}
              medicines={medicines}
              warehouses={warehouses}
              userRole={user.role}
              onRefresh={loadAll}
              notify={notify}
              viewMode={tab}
            />
          </div>
        )}

        {/* WAREHOUSES, BATCHES, TRANSFERS, RECALLS */}
        {(tab === 'warehouses' || tab === 'batches' || tab === 'transfers' || tab === 'recalls') && (
          <div className="mt-6">
            <WarehouseBatchPanels
              warehouses={warehouses}
              medicines={medicines}
              batches={batches}
              movements={movements}
              transfers={transfers}
              recalls={recalls}
              expiryReport={expiryReport}
              userRole={user.role}
              onRefresh={loadAll}
              notify={notify}
              section={tab}
            />
          </div>
        )}

        {/* FULFILLMENT: PRESCRIPTIONS, ORDERS, DELIVERIES, RETURNS */}
        {(tab === 'prescriptions' || tab === 'orders' || tab === 'deliveries' || tab === 'returns') && (
          <div className="mt-6">
            <FulfillmentPanels
              orders={orders}
              shipments={shipments}
              deliveryPartners={deliveryPartners}
              returns={returns}
              userRole={user.role}
              onRefresh={loadAll}
              notify={notify}
              viewMode={tab}
            />
          </div>
        )}

        {/* GOVERNANCE: USERS, PAYMENTS, REPORTS, NOTIFICATIONS, AUDIT, LAB */}
        {(tab === 'users' || tab === 'payments' || tab === 'reports' || tab === 'notifications' || tab === 'audit' || tab === 'lab') && (
          <div className="mt-6">
            <AdminGovernancePanels
              usersList={usersList}
              suppliers={suppliers}
              payments={payments}
              codEnabled={codEnabled}
              notifications={notifications}
              auditLogs={auditLogs}
              discovery={discovery}
              onRefresh={loadAll}
              notify={notify}
              section={tab}
            />
          </div>
        )}
      </main>
    </div>
  );
}
