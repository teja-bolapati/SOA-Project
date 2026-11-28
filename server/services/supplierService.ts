import crypto from 'crypto';
import { db, runInTransaction } from '../db.ts';
import { ApiError, listMedicines } from './medicineService.ts';
import { notifyRole } from './notificationService.ts';

export function listSuppliers() {
  const rows = db.prepare('SELECT * FROM suppliers ORDER BY id ASC').all() as any[];
  return rows.map((s) => {
    const verifications = db
      .prepare('SELECT * FROM supplier_verifications WHERE supplier_id = ? ORDER BY id DESC')
      .all(s.id);
    const poStats = db
      .prepare(
        `SELECT
          COUNT(*) as totalOrders,
          SUM(CASE WHEN status = 'RECEIVED' THEN 1 ELSE 0 END) as completedOrders,
          SUM(CASE WHEN supplier_ack_status = 'REJECTED' OR status = 'CANCELLED' THEN 1 ELSE 0 END) as rejectedDeliveries,
          SUM(CASE WHEN actual_delivery_date != '' AND actual_delivery_date > expected_delivery_date THEN 1 ELSE 0 END) as delayedDeliveries
         FROM purchase_orders WHERE supplier_id = ?`
      )
      .get(s.id) as any;

    return {
      id: s.id,
      userId: s.user_id,
      companyName: s.company_name,
      contactPerson: s.contact_person,
      email: s.email,
      phone: s.phone,
      address: s.address,
      licenseNumber: s.license_number,
      verificationStatus: s.verification_status,
      medicinesSupplied: JSON.parse(s.medicines_supplied_json || '[]'),
      isDemo: s.is_demo === 1,
      active: s.active === 1,
      createdAt: s.created_at,
      verifications,
      performance: {
        totalOrders: poStats?.totalOrders || 0,
        completedOrders: poStats?.completedOrders || 0,
        delayedDeliveries: poStats?.delayedDeliveries || 0,
        rejectedDeliveries: poStats?.rejectedDeliveries || 0,
        onTimeRate:
          poStats?.completedOrders > 0
            ? Math.round(((poStats.completedOrders - (poStats.delayedDeliveries || 0)) / poStats.completedOrders) * 100)
            : 100,
      },
    };
  });
}

export function createSupplier(input: {
  companyName: string;
  contactPerson: string;
  email: string;
  phone: string;
  address: string;
  licenseNumber: string;
  medicinesSupplied?: string[];
  userId?: number | null;
}) {
  if (!input.companyName || !input.contactPerson || !input.email || !input.licenseNumber) {
    throw new ApiError(400, 'Company name, contact person, email, and license number are required.');
  }
  const existing = db.prepare('SELECT id FROM suppliers WHERE email = ?').get(input.email.trim().toLowerCase());
  if (existing) {
    throw new ApiError(409, 'Supplier with this email already exists.');
  }

  return runInTransaction(() => {
    const ins = db
      .prepare(
        `INSERT INTO suppliers (user_id, company_name, contact_person, email, phone, address, license_number, verification_status, medicines_supplied_json, is_demo)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, 0)`
      )
      .run(
        input.userId ?? null,
        input.companyName.trim(),
        input.contactPerson.trim(),
        input.email.trim().toLowerCase(),
        (input.phone || '').trim(),
        (input.address || '').trim(),
        input.licenseNumber.trim(),
        JSON.stringify(input.medicinesSupplied || [])
      );
    const id = Number(ins.lastInsertRowid);
    db.prepare(
      `INSERT INTO supplier_verifications (supplier_id, status, remarks, reviewed_by) VALUES (?, 'PENDING', 'Supplier submitted for license verification', 'system')`
    ).run(id);
    return listSuppliers().find((s) => s.id === id);
  });
}

export function verifySupplier(
  supplierId: number,
  status: 'APPROVED' | 'REJECTED',
  remarks: string,
  reviewedBy: string
) {
  if (!['APPROVED', 'REJECTED'].includes(status)) {
    throw new ApiError(400, 'Verification status must be APPROVED or REJECTED.');
  }
  return runInTransaction(() => {
    const sup = db.prepare('SELECT id, company_name FROM suppliers WHERE id = ?').get(supplierId) as any;
    if (!sup) throw new ApiError(404, 'Supplier not found.');
    db.prepare('UPDATE suppliers SET verification_status = ? WHERE id = ?').run(status, supplierId);
    db.prepare(
      `INSERT INTO supplier_verifications (supplier_id, status, remarks, reviewed_by) VALUES (?, ?, ?, ?)`
    ).run(supplierId, status, remarks || `Marked ${status}`, reviewedBy);
    return listSuppliers().find((s) => s.id === supplierId);
  });
}

export function listPurchaseRequests() {
  return db
    .prepare(
      `SELECT pr.*, m.name as medicine_name, w.code as warehouse_code, w.name as warehouse_name
       FROM purchase_requests pr
       JOIN medicines m ON m.id = pr.medicine_id
       JOIN warehouses w ON w.id = pr.warehouse_id
       ORDER BY pr.id DESC`
    )
    .all();
}

export function createPurchaseRequest(input: {
  medicineId: number;
  warehouseId: number;
  requestedQty: number;
  requiredDeliveryDate: string;
  notes?: string;
  actorEmail: string;
}) {
  if (!Number.isInteger(input.requestedQty) || input.requestedQty <= 0) {
    throw new ApiError(400, 'Requested quantity must be positive.');
  }
  const meds = listMedicines({ includeInactive: true });
  const med = meds.find((m) => m.id === Number(input.medicineId));
  if (!med) throw new ApiError(404, 'Medicine not found.');
  const wh = db.prepare('SELECT id FROM warehouses WHERE id = ?').get(Number(input.warehouseId));
  if (!wh) throw new ApiError(404, 'Warehouse not found.');

  const reqNum = `PR-${new Date().getFullYear()}-${crypto.randomInt(1000, 9999)}`;
  const ins = db
    .prepare(
      `INSERT INTO purchase_requests (request_number, medicine_id, warehouse_id, requested_qty, current_stock, required_delivery_date, status, requested_by, notes)
       VALUES (?, ?, ?, ?, ?, ?, 'OPEN', ?, ?)`
    )
    .run(
      reqNum,
      med.id,
      Number(input.warehouseId),
      input.requestedQty,
      med.availableQuantity,
      input.requiredDeliveryDate,
      input.actorEmail,
      input.notes || ''
    );

  notifyRole(
    'ADMIN',
    `New Purchase Request: ${reqNum}`,
    `${med.name} requested (${input.requestedQty} units) due ${input.requiredDeliveryDate}.`,
    'PROCUREMENT'
  );

  return db.prepare('SELECT * FROM purchase_requests WHERE id = ?').get(Number(ins.lastInsertRowid));
}

export function listPurchaseOrders(supplierIdFilter?: number) {
  let sql = `
    SELECT po.*, s.company_name as supplier_name, s.verification_status as supplier_verification,
           w.code as warehouse_code, w.name as warehouse_name
    FROM purchase_orders po
    JOIN suppliers s ON s.id = po.supplier_id
    JOIN warehouses w ON w.id = po.warehouse_id
  `;
  const params: any[] = [];
  if (supplierIdFilter) {
    sql += ' WHERE po.supplier_id = ?';
    params.push(supplierIdFilter);
  }
  sql += ' ORDER BY po.id DESC';
  const pos = db.prepare(sql).all(...params) as any[];
  return pos.map((po) => ({
    ...po,
    items: db.prepare('SELECT * FROM purchase_order_items WHERE po_id = ?').all(po.id),
  }));
}

export function createPurchaseOrder(input: {
  supplierId: number;
  warehouseId: number;
  expectedDeliveryDate: string;
  purchaseRequestId?: number;
  submitForApproval?: boolean;
  items: Array<{ medicineId: number; orderedQty: number; unitCost: number }>;
  actorEmail: string;
}) {
  if (!input.items || input.items.length === 0) {
    throw new ApiError(400, 'Purchase order must include at least one medicine item.');
  }

  return runInTransaction(() => {
    const supplier = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(Number(input.supplierId)) as any;
    if (!supplier) throw new ApiError(404, 'Supplier not found.');
    // US-008: Block unverified suppliers from fulfilling purchase orders
    if (supplier.verification_status !== 'APPROVED') {
      throw new ApiError(
        403,
        `Supplier "${supplier.company_name}" is ${supplier.verification_status}. Only APPROVED suppliers can receive purchase orders.`
      );
    }

    const wh = db.prepare('SELECT id FROM warehouses WHERE id = ?').get(Number(input.warehouseId));
    if (!wh) throw new ApiError(404, 'Warehouse not found.');

    let totalAmount = 0;
    const resolvedItems: Array<{ medicineId: number; name: string; qty: number; cost: number }> = [];
    for (const item of input.items) {
      const med = db.prepare('SELECT id, name FROM medicines WHERE id = ?').get(Number(item.medicineId)) as any;
      if (!med) throw new ApiError(404, `Medicine #${item.medicineId} not found.`);
      if (!Number.isInteger(item.orderedQty) || item.orderedQty <= 0 || Number(item.unitCost) < 0) {
        throw new ApiError(400, 'Invalid item quantity or unit cost.');
      }
      totalAmount += item.orderedQty * Number(item.unitCost);
      resolvedItems.push({ medicineId: med.id, name: med.name, qty: item.orderedQty, cost: Number(item.unitCost) });
    }

    const poNum = `PO-${new Date().getFullYear()}-${crypto.randomInt(1000, 9999)}`;
    const initialStatus = input.submitForApproval === false ? 'DRAFT' : 'PENDING_APPROVAL';

    const ins = db
      .prepare(
        `INSERT INTO purchase_orders (po_number, supplier_id, warehouse_id, status, total_amount, expected_delivery_date, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        poNum,
        supplier.id,
        Number(input.warehouseId),
        initialStatus,
        Number(totalAmount.toFixed(2)),
        input.expectedDeliveryDate,
        input.actorEmail
      );
    const poId = Number(ins.lastInsertRowid);

    const insItem = db.prepare(
      `INSERT INTO purchase_order_items (po_id, medicine_id, medicine_name, ordered_qty, unit_cost) VALUES (?, ?, ?, ?, ?)`
    );
    for (const it of resolvedItems) {
      insItem.run(poId, it.medicineId, it.name, it.qty, it.cost);
    }

    if (input.purchaseRequestId) {
      db.prepare(`UPDATE purchase_requests SET status = 'CONVERTED' WHERE id = ?`).run(Number(input.purchaseRequestId));
    }

    notifyRole('ADMIN', `PO ${poNum} Created`, `Purchase order for ${supplier.company_name} ($${totalAmount.toFixed(2)}) awaiting approval.`, 'PROCUREMENT');

    return listPurchaseOrders().find((p) => p.id === poId);
  });
}

export function updatePurchaseOrderStatus(
  poId: number,
  status: 'PENDING_APPROVAL' | 'APPROVED' | 'ORDERED' | 'CANCELLED',
  actorEmail: string
) {
  const allowed = ['PENDING_APPROVAL', 'APPROVED', 'ORDERED', 'CANCELLED'];
  if (!allowed.includes(status)) throw new ApiError(400, 'Invalid PO status.');
  const po = db.prepare('SELECT * FROM purchase_orders WHERE id = ?').get(poId) as any;
  if (!po) throw new ApiError(404, 'Purchase order not found.');

  db.prepare(
    `UPDATE purchase_orders SET status = ?, approved_by = CASE WHEN ? IN ('APPROVED', 'ORDERED') THEN ? ELSE approved_by END, updated_at = datetime('now') WHERE id = ?`
  ).run(status, status, actorEmail, poId);

  return listPurchaseOrders().find((p) => p.id === poId);
}

export function updateSupplierPoAck(
  poId: number,
  ackStatus: 'ACKNOWLEDGED' | 'DISPATCHED' | 'REJECTED',
  dispatchInfo: string
) {
  const po = db.prepare('SELECT * FROM purchase_orders WHERE id = ?').get(poId) as any;
  if (!po) throw new ApiError(404, 'Purchase order not found.');
  db.prepare(
    `UPDATE purchase_orders SET supplier_ack_status = ?, dispatch_info = ?, updated_at = datetime('now') WHERE id = ?`
  ).run(ackStatus, dispatchInfo || po.dispatch_info, poId);
  return listPurchaseOrders().find((p) => p.id === poId);
}
