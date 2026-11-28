import crypto from 'crypto';
import { db, runInTransaction } from '../db.ts';
import { notifyRole } from './notificationService.ts';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface BatchRow {
  id: number;
  medicine_id: number;
  batch_number: string;
  manufacturing_date: string;
  expiry_date: string;
  total_quantity: number;
  reserved_quantity: number;
  warehouse_location: string;
  quality_status: 'APPROVED' | 'QUARANTINED' | 'RECALLED' | 'DISPOSED';
  version: number;
  created_at: string;
}

export interface MedicineView {
  id: number;
  name: string;
  genericName: string;
  brand: string;
  category: string;
  description: string;
  manufacturer: string;
  dosagePackaging: string;
  unitPrice: number;
  minStockLevel: number;
  prescriptionRequired: boolean;
  imageUrl: string;
  active: boolean;
  totalQuantity: number;
  reservedQuantity: number;
  availableQuantity: number;
  expiredQuantity: number;
  quarantinedQuantity: number;
  earliestExpiryDate: string | null;
  warehouseLocations: string[];
  stockStatus: 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK' | 'EXPIRED';
  batches?: Array<{
    id: number;
    batchNumber: string;
    manufacturingDate: string;
    expiryDate: string;
    totalQuantity: number;
    reservedQuantity: number;
    availableQuantity: number;
    warehouseLocation: string;
    qualityStatus: string;
    isExpired: boolean;
    version: number;
  }>;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function buildMedicineView(row: any, includeBatchDetails = true): MedicineView {
  const today = todayIso();
  const batches = db
    .prepare('SELECT * FROM medicine_batches WHERE medicine_id = ? ORDER BY expiry_date ASC')
    .all(row.id) as unknown as BatchRow[];

  let totalEligible = 0;
  let reservedEligible = 0;
  let expiredQty = 0;
  let quarantinedQty = 0;
  let earliestExpiry: string | null = null;
  const warehouses = new Set<string>();

  const mappedBatches = batches.map((b) => {
    const isExpired = b.expiry_date <= today;
    const isApproved = (b.quality_status || 'APPROVED') === 'APPROVED';
    const avail = Math.max(0, b.total_quantity - b.reserved_quantity);
    if (isExpired) {
      expiredQty += b.total_quantity;
    } else if (!isApproved) {
      quarantinedQty += b.total_quantity;
    } else {
      totalEligible += b.total_quantity;
      reservedEligible += b.reserved_quantity;
      if (!earliestExpiry && avail > 0) {
        earliestExpiry = b.expiry_date;
      }
      warehouses.add(b.warehouse_location);
    }
    return {
      id: b.id,
      batchNumber: b.batch_number,
      manufacturingDate: b.manufacturing_date,
      expiryDate: b.expiry_date,
      totalQuantity: b.total_quantity,
      reservedQuantity: b.reserved_quantity,
      availableQuantity: isExpired || !isApproved ? 0 : avail,
      warehouseLocation: b.warehouse_location,
      qualityStatus: b.quality_status || 'APPROVED',
      isExpired,
      version: b.version,
    };
  });

  const availableQuantity = Math.max(0, totalEligible - reservedEligible);
  let stockStatus: MedicineView['stockStatus'] = 'IN_STOCK';
  if (availableQuantity === 0 && expiredQty > 0 && totalEligible === 0) {
    stockStatus = 'EXPIRED';
  } else if (availableQuantity === 0) {
    stockStatus = 'OUT_OF_STOCK';
  } else if (availableQuantity <= row.min_stock_level) {
    stockStatus = 'LOW_STOCK';
  }

  const view: MedicineView = {
    id: row.id,
    name: row.name,
    genericName: row.generic_name,
    brand: row.brand,
    category: row.category,
    description: row.description,
    manufacturer: row.manufacturer,
    dosagePackaging: row.dosage_packaging,
    unitPrice: row.unit_price,
    minStockLevel: row.min_stock_level,
    prescriptionRequired: row.prescription_required === 1,
    imageUrl: row.image_url,
    active: row.active === 1,
    totalQuantity: totalEligible,
    reservedQuantity: reservedEligible,
    availableQuantity,
    expiredQuantity: expiredQty,
    quarantinedQuantity: quarantinedQty,
    earliestExpiryDate: earliestExpiry,
    warehouseLocations: Array.from(warehouses),
    stockStatus,
  };

  if (includeBatchDetails) {
    view.batches = mappedBatches;
  }

  return view;
}

export function listMedicines(filters?: {
  search?: string;
  category?: string;
  rx?: string;
  stockStatus?: string;
  includeInactive?: boolean;
  includeBatches?: boolean;
}): MedicineView[] {
  let sql = 'SELECT * FROM medicines WHERE 1=1';
  const params: Array<string | number> = [];

  if (!filters?.includeInactive) {
    sql += ' AND active = 1';
  }
  if (filters?.category && filters.category !== 'ALL') {
    sql += ' AND category = ?';
    params.push(filters.category);
  }
  if (filters?.rx === 'true') {
    sql += ' AND prescription_required = 1';
  } else if (filters?.rx === 'false') {
    sql += ' AND prescription_required = 0';
  }
  if (filters?.search && filters.search.trim()) {
    const q = `%${filters.search.trim()}%`;
    sql += ' AND (name LIKE ? OR generic_name LIKE ? OR brand LIKE ? OR manufacturer LIKE ? OR category LIKE ?)';
    params.push(q, q, q, q, q);
  }

  sql += ' ORDER BY id ASC';
  const rows = db.prepare(sql).all(...params) as any[];
  let views = rows.map((r) => buildMedicineView(r, filters?.includeBatches ?? false));

  if (filters?.stockStatus && filters.stockStatus !== 'ALL') {
    views = views.filter((v) => v.stockStatus === filters.stockStatus);
  }
  return views;
}

export function getMedicineById(id: number, includeBatches = false): MedicineView {
  const row = db.prepare('SELECT * FROM medicines WHERE id = ?').get(id) as any;
  if (!row) {
    throw new ApiError(404, `Medicine #${id} not found.`);
  }
  return buildMedicineView(row, includeBatches);
}

export interface ReservationAllocation {
  reservationId: string;
  medicineId: number;
  medicineName: string;
  batchId: number;
  batchNumber: string;
  quantity: number;
  unitPrice: number;
  prescriptionRequired: boolean;
}

/**
 * Atomic FEFO stock reservation inside an active BEGIN IMMEDIATE transaction.
 * Excludes expired, quarantined, recalled, and disposed batches.
 */
export function reserveMedicineInCurrentTx(
  medicineId: number,
  requestedQty: number,
  idempotencyKey: string,
  orderId: number | null,
  actorEmail: string
): ReservationAllocation[] {
  if (!Number.isInteger(requestedQty) || requestedQty <= 0) {
    throw new ApiError(400, 'Requested quantity must be a positive integer.');
  }
  if (!idempotencyKey) {
    throw new ApiError(400, 'Idempotency key is required for stock reservation.');
  }

  const med = db.prepare('SELECT * FROM medicines WHERE id = ? AND active = 1').get(medicineId) as any;
  if (!med) {
    throw new ApiError(404, `Medicine #${medicineId} not found or inactive.`);
  }

  const existing = db
    .prepare(
      `SELECT sr.*, mb.batch_number
       FROM stock_reservations sr
       JOIN medicine_batches mb ON mb.id = sr.batch_id
       WHERE sr.idempotency_key = ? AND sr.medicine_id = ? AND sr.status IN ('RESERVED', 'CONFIRMED')`
    )
    .all(idempotencyKey, medicineId) as any[];

  if (existing.length > 0) {
    return existing.map((e) => ({
      reservationId: e.id,
      medicineId: e.medicine_id,
      medicineName: med.name,
      batchId: e.batch_id,
      batchNumber: e.batch_number,
      quantity: e.quantity,
      unitPrice: med.unit_price,
      prescriptionRequired: med.prescription_required === 1,
    }));
  }

  const today = todayIso();
  // FEFO + Quality filter: only non-expired, APPROVED batches
  const validBatches = db
    .prepare(
      `SELECT * FROM medicine_batches
       WHERE medicine_id = ? AND expiry_date > ? AND quality_status = 'APPROVED' AND (total_quantity - reserved_quantity) > 0
       ORDER BY expiry_date ASC, id ASC`
    )
    .all(medicineId, today) as unknown as BatchRow[];

  const totalValidAvailable = validBatches.reduce(
    (sum, b) => sum + (b.total_quantity - b.reserved_quantity),
    0
  );

  if (totalValidAvailable < requestedQty) {
    const blockedCheck = db
      .prepare(
        `SELECT COALESCE(SUM(total_quantity), 0) as blockedQty
         FROM medicine_batches
         WHERE medicine_id = ? AND (expiry_date <= ? OR quality_status != 'APPROVED')`
      )
      .get(medicineId, today) as { blockedQty: number };

    if (totalValidAvailable === 0 && blockedCheck.blockedQty > 0) {
      throw new ApiError(
        409,
        `Cannot fulfill ${med.name}: remaining ${blockedCheck.blockedQty} units are expired, quarantined, or recalled.`
      );
    }
    throw new ApiError(
      409,
      `Insufficient stock for ${med.name}. Requested ${requestedQty} units, but only ${totalValidAvailable} eligible units are available.`
    );
  }

  let remainingToReserve = requestedQty;
  const allocations: ReservationAllocation[] = [];

  for (const batch of validBatches) {
    if (remainingToReserve <= 0) break;
    const batchAvailable = batch.total_quantity - batch.reserved_quantity;
    if (batchAvailable <= 0) continue;

    const take = Math.min(remainingToReserve, batchAvailable);

    const upd = db
      .prepare(
        `UPDATE medicine_batches
         SET reserved_quantity = reserved_quantity + ?, version = version + 1
         WHERE id = ? AND version = ? AND quality_status = 'APPROVED' AND (total_quantity - reserved_quantity) >= ?`
      )
      .run(take, batch.id, batch.version, take);

    if (upd.changes !== 1) {
      throw new ApiError(409, `Concurrent inventory conflict detected on batch ${batch.batch_number}. Please retry.`);
    }

    const reservationId = `RES-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    db.prepare(
      `INSERT INTO stock_reservations (id, idempotency_key, order_id, medicine_id, batch_id, quantity, status)
       VALUES (?, ?, ?, ?, ?, ?, 'RESERVED')`
    ).run(reservationId, idempotencyKey, orderId, medicineId, batch.id, take);

    db.prepare(
      `INSERT INTO inventory_movements (medicine_id, batch_id, movement_type, quantity_delta, warehouse_location, reference_id, actor_email, reason_code, note)
       VALUES (?, ?, 'RESERVE', ?, ?, ?, ?, 'ORDER_RESERVATION', ?)`
    ).run(
      medicineId,
      batch.id,
      -take,
      batch.warehouse_location,
      reservationId,
      actorEmail,
      `FEFO reservation from batch ${batch.batch_number} (exp ${batch.expiry_date})`
    );

    allocations.push({
      reservationId,
      medicineId,
      medicineName: med.name,
      batchId: batch.id,
      batchNumber: batch.batch_number,
      quantity: take,
      unitPrice: med.unit_price,
      prescriptionRequired: med.prescription_required === 1,
    });

    remainingToReserve -= take;
  }

  // Trigger Low Stock Admin Alert if available stock drops to or below minimum threshold
  const remainingAfter = totalValidAvailable - requestedQty;
  if (remainingAfter <= med.min_stock_level) {
    notifyRole(
      'ADMIN',
      `Low Stock Alert: ${med.name}`,
      `Available stock (${remainingAfter}) reached minimum threshold (${med.min_stock_level}).`,
      'LOW_STOCK'
    );
  }

  return allocations;
}

export function reserveMedicineStandalone(
  medicineId: number,
  quantity: number,
  idempotencyKey: string,
  actorEmail: string
): ReservationAllocation[] {
  return runInTransaction(() =>
    reserveMedicineInCurrentTx(medicineId, quantity, idempotencyKey, null, actorEmail)
  );
}

export function confirmOrderReservationsInTx(orderId: number, actorEmail: string): void {
  const reservations = db
    .prepare(
      `SELECT sr.*, mb.warehouse_location, mb.batch_number
       FROM stock_reservations sr
       JOIN medicine_batches mb ON mb.id = sr.batch_id
       WHERE sr.order_id = ? AND sr.status = 'RESERVED'`
    )
    .all(orderId) as any[];

  for (const res of reservations) {
    const upd = db
      .prepare(
        `UPDATE medicine_batches
         SET total_quantity = total_quantity - ?,
             reserved_quantity = reserved_quantity - ?,
             version = version + 1
         WHERE id = ? AND total_quantity >= ? AND reserved_quantity >= ?`
      )
      .run(res.quantity, res.quantity, res.batch_id, res.quantity, res.quantity);

    if (upd.changes !== 1) {
      throw new ApiError(409, `Failed to confirm deduction on batch ${res.batch_number}.`);
    }

    db.prepare(`UPDATE stock_reservations SET status = 'CONFIRMED', updated_at = datetime('now') WHERE id = ?`).run(
      res.id
    );

    db.prepare(
      `INSERT INTO inventory_movements (medicine_id, batch_id, movement_type, quantity_delta, warehouse_location, reference_id, actor_email, reason_code, note)
       VALUES (?, ?, 'CONFIRM_DEDUCTION', ?, ?, ?, ?, 'PAYMENT_CONFIRMED', ?)`
    ).run(
      res.medicine_id,
      res.batch_id,
      -res.quantity,
      res.warehouse_location,
      res.id,
      actorEmail,
      `Payment confirmed deduction for order #${orderId}`
    );
  }
}

export function releaseOrderReservationsInTx(orderId: number, actorEmail: string, reason: string): void {
  const reservations = db
    .prepare(
      `SELECT sr.*, mb.warehouse_location, mb.batch_number
       FROM stock_reservations sr
       JOIN medicine_batches mb ON mb.id = sr.batch_id
       WHERE sr.order_id = ? AND sr.status = 'RESERVED'`
    )
    .all(orderId) as any[];

  for (const res of reservations) {
    db.prepare(
      `UPDATE medicine_batches
       SET reserved_quantity = MAX(0, reserved_quantity - ?),
           version = version + 1
       WHERE id = ?`
    ).run(res.quantity, res.batch_id);

    db.prepare(`UPDATE stock_reservations SET status = 'RELEASED', updated_at = datetime('now') WHERE id = ?`).run(
      res.id
    );

    db.prepare(
      `INSERT INTO inventory_movements (medicine_id, batch_id, movement_type, quantity_delta, warehouse_location, reference_id, actor_email, reason_code, note)
       VALUES (?, ?, 'RELEASE', ?, ?, ?, ?, 'RESERVATION_RELEASED', ?)`
    ).run(
      res.medicine_id,
      res.batch_id,
      res.quantity,
      res.warehouse_location,
      res.id,
      actorEmail,
      reason
    );
  }
}

export function releaseByReservationId(reservationId: string, actorEmail: string): void {
  runInTransaction(() => {
    const res = db
      .prepare(
        `SELECT sr.*, mb.warehouse_location
         FROM stock_reservations sr
         JOIN medicine_batches mb ON mb.id = sr.batch_id
         WHERE sr.id = ?`
      )
      .get(reservationId) as any;
    if (!res) throw new ApiError(404, 'Reservation not found.');
    if (res.status !== 'RESERVED') return;

    db.prepare(
      `UPDATE medicine_batches SET reserved_quantity = MAX(0, reserved_quantity - ?), version = version + 1 WHERE id = ?`
    ).run(res.quantity, res.batch_id);

    db.prepare(`UPDATE stock_reservations SET status = 'RELEASED', updated_at = datetime('now') WHERE id = ?`).run(
      reservationId
    );

    db.prepare(
      `INSERT INTO inventory_movements (medicine_id, batch_id, movement_type, quantity_delta, warehouse_location, reference_id, actor_email, reason_code, note)
       VALUES (?, ?, 'RELEASE', ?, ?, ?, ?, 'MANUAL_RELEASE', 'Manual reservation release')`
    ).run(res.medicine_id, res.batch_id, res.quantity, res.warehouse_location, reservationId, actorEmail);
  });
}

export function confirmByReservationId(reservationId: string, actorEmail: string): void {
  runInTransaction(() => {
    const res = db
      .prepare(
        `SELECT sr.*, mb.warehouse_location
         FROM stock_reservations sr
         JOIN medicine_batches mb ON mb.id = sr.batch_id
         WHERE sr.id = ?`
      )
      .get(reservationId) as any;
    if (!res) throw new ApiError(404, 'Reservation not found.');
    if (res.status !== 'RESERVED') return;

    const upd = db
      .prepare(
        `UPDATE medicine_batches
         SET total_quantity = total_quantity - ?, reserved_quantity = reserved_quantity - ?, version = version + 1
         WHERE id = ? AND total_quantity >= ? AND reserved_quantity >= ?`
      )
      .run(res.quantity, res.quantity, res.batch_id, res.quantity, res.quantity);

    if (upd.changes !== 1) {
      throw new ApiError(409, 'Failed to confirm stock deduction.');
    }

    db.prepare(`UPDATE stock_reservations SET status = 'CONFIRMED', updated_at = datetime('now') WHERE id = ?`).run(
      reservationId
    );

    db.prepare(
      `INSERT INTO inventory_movements (medicine_id, batch_id, movement_type, quantity_delta, warehouse_location, reference_id, actor_email, reason_code, note)
       VALUES (?, ?, 'CONFIRM_DEDUCTION', ?, ?, ?, ?, 'CONFIRMED', 'Confirmed stock deduction')`
    ).run(res.medicine_id, res.batch_id, -res.quantity, res.warehouse_location, reservationId, actorEmail);
  });
}
