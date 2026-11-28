import { db } from '../db.ts';
import { listMedicines } from './medicineService.ts';

export function getAdminAnalytics() {
  const medicines = listMedicines({ includeInactive: true, includeBatches: true });
  const totalMedicines = medicines.length;
  const availableStock = medicines.reduce((sum, m) => sum + m.availableQuantity, 0);
  const reservedStock = medicines.reduce((sum, m) => sum + m.reservedQuantity, 0);
  const lowStockMedicines = medicines.filter((m) => m.stockStatus === 'LOW_STOCK' || m.stockStatus === 'OUT_OF_STOCK').length;

  const soonDate = new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10);
  const expiringAgg = db
    .prepare(`SELECT COUNT(DISTINCT medicine_id) as cnt FROM medicine_batches WHERE expiry_date <= ?`)
    .get(soonDate) as { cnt: number };

  const orderAgg = db
    .prepare(
      `SELECT
        COUNT(*) as totalOrders,
        SUM(CASE WHEN order_status IN ('PENDING', 'STOCK_RESERVED', 'PAYMENT_PENDING', 'PROCESSING') THEN 1 ELSE 0 END) as pendingOrders
       FROM orders`
    )
    .get() as { totalOrders: number; pendingOrders: number | null };

  const revenueAgg = db
    .prepare(`SELECT COALESCE(SUM(amount), 0) as totalRevenue FROM payments WHERE status = 'SUCCESS'`)
    .get() as { totalRevenue: number };

  const custAgg = db
    .prepare(`SELECT COUNT(*) as totalCustomers FROM users WHERE role = 'CUSTOMER'`)
    .get() as { totalCustomers: number };

  const supAgg = db.prepare(`SELECT COUNT(*) as totalSuppliers FROM suppliers`).get() as { totalSuppliers: number };
  const whAgg = db.prepare(`SELECT COUNT(*) as totalWarehouses FROM warehouses WHERE active = 1`).get() as { totalWarehouses: number };
  const poAgg = db
    .prepare(`SELECT COUNT(*) as pendingPurchaseOrders, COALESCE(SUM(total_amount), 0) as totalProcurementCost FROM purchase_orders WHERE status IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'ORDERED')`)
    .get() as { pendingPurchaseOrders: number; totalProcurementCost: number };
  const totalProcCost = db
    .prepare(`SELECT COALESCE(SUM(total_amount), 0) as cost FROM purchase_orders WHERE status != 'CANCELLED'`)
    .get() as { cost: number };

  const dailyOrdersRows = db
    .prepare(
      `SELECT substr(created_at, 1, 10) as date,
              COUNT(*) as orders,
              COALESCE(SUM(CASE WHEN payment_status = 'SUCCESS' THEN total_amount ELSE 0 END), 0) as revenue
       FROM orders
       GROUP BY substr(created_at, 1, 10)
       ORDER BY date ASC
       LIMIT 14`
    )
    .all() as Array<{ date: string; orders: number; revenue: number }>;

  const monthlyRevenueRows = db
    .prepare(
      `SELECT substr(created_at, 1, 7) as month,
              COALESCE(SUM(amount), 0) as revenue,
              COUNT(*) as transactions
       FROM payments
       WHERE status = 'SUCCESS'
       GROUP BY substr(created_at, 1, 7)
       ORDER BY month ASC`
    )
    .all() as Array<{ month: string; revenue: number; transactions: number }>;

  const topSellingRows = db
    .prepare(
      `SELECT oi.medicine_name as name, SUM(oi.quantity) as unitsSold, SUM(oi.quantity * oi.unit_price) as revenue
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       WHERE o.order_status NOT IN ('CANCELLED', 'FAILED')
       GROUP BY oi.medicine_id
       ORDER BY unitsSold DESC
       LIMIT 6`
    )
    .all() as Array<{ name: string; unitsSold: number; revenue: number }>;

  const paymentRatesRows = db
    .prepare(`SELECT status, COUNT(*) as count FROM payments GROUP BY status`)
    .all() as Array<{ status: string; count: number }>;

  const warehouseStockRows = db
    .prepare(
      `SELECT warehouse_location as warehouse,
              COALESCE(SUM(total_quantity - reserved_quantity), 0) as available,
              COALESCE(SUM(reserved_quantity), 0) as reserved
       FROM medicine_batches
       GROUP BY warehouse_location`
    )
    .all() as Array<{ warehouse: string; available: number; reserved: number }>;

  const categoryMap = new Map<string, { category: string; medicines: number; availableStock: number }>();
  for (const m of medicines) {
    const prev = categoryMap.get(m.category) || { category: m.category, medicines: 0, availableStock: 0 };
    prev.medicines += 1;
    prev.availableStock += m.availableQuantity;
    categoryMap.set(m.category, prev);
  }

  const orderStatusRows = db
    .prepare(`SELECT order_status as status, COUNT(*) as count FROM orders GROUP BY order_status`)
    .all() as Array<{ status: string; count: number }>;

  const inventoryAvailability = medicines.slice(0, 8).map((m) => ({
    name: m.name.length > 18 ? m.name.slice(0, 18) + '…' : m.name,
    available: m.availableQuantity,
    reserved: m.reservedQuantity,
    expired: m.expiredQuantity,
  }));

  return {
    summary: {
      totalMedicines,
      totalCustomers: custAgg.totalCustomers || 0,
      totalSuppliers: supAgg.totalSuppliers || 0,
      totalWarehouses: whAgg.totalWarehouses || 0,
      totalOrders: orderAgg.totalOrders || 0,
      pendingOrders: orderAgg.pendingOrders || 0,
      availableStock,
      reservedStock,
      lowStockMedicines,
      expiringMedicines: expiringAgg.cnt || 0,
      totalRevenue: Number((revenueAgg.totalRevenue || 0).toFixed(2)),
      pendingPurchaseOrders: poAgg.pendingPurchaseOrders || 0,
      totalProcurementCost: Number((totalProcCost.cost || 0).toFixed(2)),
    },
    charts: {
      dailyOrders: dailyOrdersRows.map((d) => ({
        date: d.date.slice(5),
        orders: d.orders,
        revenue: Number(d.revenue.toFixed(2)),
      })),
      monthlyRevenue: monthlyRevenueRows.map((m) => ({
        month: m.month,
        revenue: Number(m.revenue.toFixed(2)),
        transactions: m.transactions,
      })),
      categoryDistribution: Array.from(categoryMap.values()),
      inventoryAvailability,
      orderStatusDistribution: orderStatusRows,
      topSellingMedicines: topSellingRows.map((t) => ({
        name: t.name.length > 18 ? t.name.slice(0, 18) + '…' : t.name,
        unitsSold: t.unitsSold,
        revenue: Number(t.revenue.toFixed(2)),
      })),
      paymentRates: paymentRatesRows,
      warehouseStock: warehouseStockRows,
    },
  };
}

/**
 * US-051: Generate CSV/JSON report data for all 9 requested report types
 */
export function generateReportData(reportType: string) {
  switch (reportType) {
    case 'inventory':
      return listMedicines({ includeInactive: true }).map((m) => ({
        id: m.id,
        name: m.name,
        genericName: m.genericName,
        category: m.category,
        available: m.availableQuantity,
        reserved: m.reservedQuantity,
        expired: m.expiredQuantity,
        minStockLevel: m.minStockLevel,
        status: m.stockStatus,
      }));
    case 'sales':
      return db
        .prepare(
          `SELECT oi.medicine_name, SUM(oi.quantity) as units_sold, SUM(oi.quantity * oi.unit_price) as gross_sales
           FROM order_items oi JOIN orders o ON o.id = oi.order_id
           WHERE o.payment_status = 'SUCCESS'
           GROUP BY oi.medicine_id`
        )
        .all();
    case 'orders':
      return db
        .prepare(
          `SELECT order_number, order_status, payment_status, prescription_status, total_amount, tracking_number, created_at FROM orders ORDER BY id DESC`
        )
        .all();
    case 'payments':
      return db
        .prepare(
          `SELECT transaction_id, order_id, amount, method, status, masked_reference, created_at FROM payments ORDER BY id DESC`
        )
        .all();
    case 'suppliers':
      return db
        .prepare(
          `SELECT company_name, contact_person, email, license_number, verification_status, created_at FROM suppliers ORDER BY id ASC`
        )
        .all();
    case 'procurement':
      return db
        .prepare(
          `SELECT po.po_number, s.company_name, w.code as warehouse, po.status, po.supplier_ack_status, po.total_amount, po.expected_delivery_date
           FROM purchase_orders po JOIN suppliers s ON s.id = po.supplier_id JOIN warehouses w ON w.id = po.warehouse_id ORDER BY po.id DESC`
        )
        .all();
    case 'expiry':
      return db
        .prepare(
          `SELECT m.name as medicine_name, mb.batch_number, mb.warehouse_location, mb.expiry_date, mb.total_quantity, mb.quality_status
           FROM medicine_batches mb JOIN medicines m ON m.id = mb.medicine_id ORDER BY mb.expiry_date ASC`
        )
        .all();
    case 'warehouses':
      return db
        .prepare(
          `SELECT w.code, w.name, w.city, w.manager_name, w.capacity, COALESCE(SUM(mb.total_quantity), 0) as current_units
           FROM warehouses w LEFT JOIN medicine_batches mb ON mb.warehouse_location = w.code GROUP BY w.id`
        )
        .all();
    case 'deliveries':
      return db
        .prepare(
          `SELECT shipment_number, tracking_number, delivery_partner_name, status, dispatch_date, delivered_at, proof_of_delivery
           FROM shipments ORDER BY id DESC`
        )
        .all();
    default:
      return [];
  }
}
