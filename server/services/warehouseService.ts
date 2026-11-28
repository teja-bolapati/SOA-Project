import crypto from 'crypto';
import { db, runInTransaction } from '../db.ts';
import { ApiError } from './medicineService.ts';
import { notifyRole } from './notificationService.ts';

export function listWarehouses() {
  const rows = db.prepare('SELECT * FROM warehouses ORDER BY id ASC').all() as any[];
  return rows.map((w) => {
    const stockAgg = db
      .prepare(
        `SELECT COALESCE(SUM(total_quantity), 0) as physicalStock, COALESCE(SUM(reserved_quantity), 0) as reservedStock, COUNT(*) as batchCount
         FROM medicine_batches WHERE warehouse_location = ?`
      )
      .get(w.code) as any;
    return {
      ...w,
      active: w.active === 1,
      physicalStock: stockAgg?.physicalStock || 0,
      reservedStock: stockAgg?.reservedStock || 0,
      batchCount: stockAgg?.batchCount || 0,
    };
  });
}

export function createWarehouse(input: {
  code: string;
  name: string;
  address: string;
  city: string;
  managerName: string;
  capacity: number;
  contactPhone: string;
}) {
  if (!input.code || !input.name || !input.city) {
    throw new ApiError(400, 'Warehouse code, name, and city are required.');
  }
  const ins = db
    .prepare(
      `INSERT INTO warehouses (code, name, address, city, manager_name, capacity, contact_phone, active)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
    )
    .run(
      input.code.trim().toUpperCase(),
      input.name.trim(),
      (input.address || '').trim(),
      input.city.trim(),
      (input.managerName || 'Assigned Manager').trim(),
      Number(input.capacity || 5000),
      (input.contactPhone || '').trim()
    );
  return listWarehouses().find((w) => w.id === Number(ins.lastInsertRowid));
}

/**
 * US-015: Receive Medicines from Purchase Order into warehouse inventory.
 * Only verified & accepted quantities (received - damaged) enter saleable inventory.
 */
export function receivePurchaseOrderItem(input: {
  poId: number;
  poItemId: number;
  receivedQty: number;
  damagedQty: number;
  batchNumber: string;
  manufacturingDate: string;
  expiryDate: string;
  qualityPassed: boolean;
  actorEmail: string;
}) {
  if (!Number.isInteger(input.receivedQty) || input.receivedQty <= 0) {
    throw new ApiError(400, 'Received quantity must be a positive integer.');
  }
  if (!Number.isInteger(input.damagedQty) || input.damagedQty < 0 || input.damagedQty > input.receivedQty) {
    throw new ApiError(400, 'Damaged quantity cannot exceed received quantity.');
  }
  if (!input.batchNumber || !input.expiryDate) {
    throw new ApiError(400, 'Batch number and expiry date are required.');
  }

  return runInTransaction(() => {
    const po = db
      .prepare(
        `SELECT po.*, w.code as warehouse_code FROM purchase_orders po
         JOIN warehouses w ON w.id = po.warehouse_id WHERE po.id = ?`
      )
      .get(Number(input.poId)) as any;
    if (!po) throw new ApiError(404, 'Purchase order not found.');
    if (!['APPROVED', 'ORDERED', 'PARTIALLY_RECEIVED'].includes(po.status)) {
      throw new ApiError(409, `Purchase order ${po.po_number} is ${po.status} and cannot receive goods.`);
    }

    const item = db
      .prepare('SELECT * FROM purchase_order_items WHERE id = ? AND po_id = ?')
      .get(Number(input.poItemId), po.id) as any;
    if (!item) throw new ApiError(404, 'Purchase order line item not found.');

    const acceptedQty = input.qualityPassed ? input.receivedQty - input.damagedQty : 0;

    db.prepare(
      `UPDATE purchase_order_items SET received_qty = received_qty + ?, damaged_qty = damaged_qty + ? WHERE id = ?`
    ).run(input.receivedQty, input.damagedQty, item.id);

    if (acceptedQty > 0) {
      const existingBatch = db
        .prepare(
          `SELECT * FROM medicine_batches WHERE medicine_id = ? AND batch_number = ? AND warehouse_location = ?`
        )
        .get(item.medicine_id, input.batchNumber.trim(), po.warehouse_code) as any;

      let batchId: number;
      if (existingBatch) {
        db.prepare('UPDATE medicine_batches SET total_quantity = total_quantity + ?, version = version + 1 WHERE id = ?').run(
          acceptedQty,
          existingBatch.id
        );
        batchId = existingBatch.id;
      } else {
        const bIns = db
          .prepare(
            `INSERT INTO medicine_batches (medicine_id, batch_number, manufacturing_date, expiry_date, total_quantity, reserved_quantity, warehouse_location, quality_status)
             VALUES (?, ?, ?, ?, ?, 0, ?, 'APPROVED')`
          )
          .run(
            item.medicine_id,
            input.batchNumber.trim(),
            input.manufacturingDate || new Date().toISOString().slice(0, 10),
            input.expiryDate,
            acceptedQty,
            po.warehouse_code
          );
        batchId = Number(bIns.lastInsertRowid);
      }

      db.prepare(
        `INSERT INTO inventory_movements (medicine_id, batch_id, movement_type, quantity_delta, warehouse_location, reference_id, actor_email, reason_code, note)
         VALUES (?, ?, 'RECEIVE', ?, ?, ?, ?, 'PO_RECEIVING', ?)`
      ).run(
        item.medicine_id,
        batchId,
        acceptedQty,
        po.warehouse_code,
        po.po_number,
        input.actorEmail,
        `Received from ${po.po_number} (${input.damagedQty} damaged excluded)`
      );
    }

    const allItems = db.prepare('SELECT ordered_qty, received_qty FROM purchase_order_items WHERE po_id = ?').all(po.id) as any[];
    const allComplete = allItems.every((i) => i.received_qty >= i.ordered_qty);
    const nextPoStatus = allComplete ? 'RECEIVED' : 'PARTIALLY_RECEIVED';

    db.prepare(
      `UPDATE purchase_orders SET status = ?, actual_delivery_date = CASE WHEN ? = 'RECEIVED' THEN date('now') ELSE actual_delivery_date END, updated_at = datetime('now') WHERE id = ?`
    ).run(nextPoStatus, nextPoStatus, po.id);

    return { poNumber: po.po_number, poStatus: nextPoStatus, acceptedQty, damagedQty: input.damagedQty };
  });
}

/**
 * US-017: Reliable warehouse-to-warehouse transfer preserving total physical inventory.
 */
export function listTransfers() {
  return db
    .prepare(
      `SELECT wt.*, m.name as medicine_name
       FROM warehouse_transfers wt
       JOIN medicines m ON m.id = wt.medicine_id
       ORDER BY wt.id DESC`
    )
    .all();
}

export function createTransfer(input: {
  sourceBatchId: number;
  destWarehouse: string;
  quantity: number;
  actorEmail: string;
}) {
  if (!Number.isInteger(input.quantity) || input.quantity <= 0) {
    throw new ApiError(400, 'Transfer quantity must be positive.');
  }

  return runInTransaction(() => {
    const batch = db.prepare('SELECT * FROM medicine_batches WHERE id = ?').get(Number(input.sourceBatchId)) as any;
    if (!batch) throw new ApiError(404, 'Source batch not found.');
    if (batch.warehouse_location === input.destWarehouse) {
      throw new ApiError(400, 'Source and destination warehouses must be different.');
    }
    const available = batch.total_quantity - batch.reserved_quantity;
    if (available < input.quantity) {
      throw new ApiError(409, `Insufficient available stock in batch ${batch.batch_number} (available: ${available}).`);
    }

    const transferNum = `TRF-${new Date().getFullYear()}-${crypto.randomInt(1000, 9999)}`;
    const ins = db
      .prepare(
        `INSERT INTO warehouse_transfers (transfer_number, source_warehouse, dest_warehouse, medicine_id, source_batch_id, batch_number, quantity, status, requested_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'REQUESTED', ?)`
      )
      .run(
        transferNum,
        batch.warehouse_location,
        input.destWarehouse,
        batch.medicine_id,
        batch.id,
        batch.batch_number,
        input.quantity,
        input.actorEmail
      );

    return db.prepare('SELECT * FROM warehouse_transfers WHERE id = ?').get(Number(ins.lastInsertRowid));
  });
}

export function progressTransfer(transferId: number, action: 'DISPATCH' | 'RECEIVE', actorEmail: string) {
  return runInTransaction(() => {
    const trf = db.prepare('SELECT * FROM warehouse_transfers WHERE id = ?').get(transferId) as any;
    if (!trf) throw new ApiError(404, 'Transfer request not found.');

    if (action === 'DISPATCH') {
      if (trf.status !== 'REQUESTED') throw new ApiError(409, `Transfer is already ${trf.status}.`);
      const batch = db.prepare('SELECT * FROM medicine_batches WHERE id = ?').get(trf.source_batch_id) as any;
      const available = batch.total_quantity - batch.reserved_quantity;
      if (available < trf.quantity) {
        throw new ApiError(409, 'Insufficient available stock in source batch to dispatch transfer.');
      }
      db.prepare('UPDATE medicine_batches SET total_quantity = total_quantity - ?, version = version + 1 WHERE id = ?').run(
        trf.quantity,
        batch.id
      );
      db.prepare(`UPDATE warehouse_transfers SET status = 'DISPATCHED', dispatched_at = datetime('now') WHERE id = ?`).run(
        transferId
      );
      db.prepare(
        `INSERT INTO inventory_movements (medicine_id, batch_id, movement_type, quantity_delta, warehouse_location, reference_id, actor_email, reason_code, note)
         VALUES (?, ?, 'TRANSFER_OUT', ?, ?, ?, ?, 'WAREHOUSE_TRANSFER', ?)`
      ).run(
        trf.medicine_id,
        batch.id,
        -trf.quantity,
        trf.source_warehouse,
        trf.transfer_number,
        actorEmail,
        `Dispatched transfer to ${trf.dest_warehouse}`
      );
    } else {
      if (trf.status !== 'DISPATCHED') throw new ApiError(409, 'Transfer must be DISPATCHED before receipt.');
      const srcBatch = db.prepare('SELECT * FROM medicine_batches WHERE id = ?').get(trf.source_batch_id) as any;

      const destBatch = db
        .prepare(
          `SELECT * FROM medicine_batches WHERE medicine_id = ? AND batch_number = ? AND warehouse_location = ?`
        )
        .get(trf.medicine_id, trf.batch_number, trf.dest_warehouse) as any;

      let destBatchId: number;
      if (destBatch) {
        db.prepare('UPDATE medicine_batches SET total_quantity = total_quantity + ?, version = version + 1 WHERE id = ?').run(
          trf.quantity,
          destBatch.id
        );
        destBatchId = destBatch.id;
      } else {
        const bIns = db
          .prepare(
            `INSERT INTO medicine_batches (medicine_id, batch_number, manufacturing_date, expiry_date, total_quantity, reserved_quantity, warehouse_location, quality_status)
             VALUES (?, ?, ?, ?, ?, 0, ?, ?)`
          )
          .run(
            trf.medicine_id,
            trf.batch_number,
            srcBatch.manufacturing_date,
            srcBatch.expiry_date,
            trf.quantity,
            trf.dest_warehouse,
            srcBatch.quality_status || 'APPROVED'
          );
        destBatchId = Number(bIns.lastInsertRowid);
      }

      db.prepare(`UPDATE warehouse_transfers SET status = 'RECEIVED', received_at = datetime('now') WHERE id = ?`).run(
        transferId
      );
      db.prepare(
        `INSERT INTO inventory_movements (medicine_id, batch_id, movement_type, quantity_delta, warehouse_location, reference_id, actor_email, reason_code, note)
         VALUES (?, ?, 'TRANSFER_IN', ?, ?, ?, ?, 'WAREHOUSE_TRANSFER', ?)`
      ).run(
        trf.medicine_id,
        destBatchId,
        trf.quantity,
        trf.dest_warehouse,
        trf.transfer_number,
        actorEmail,
        `Received transfer from ${trf.source_warehouse}`
      );
    }

    return db.prepare('SELECT * FROM warehouse_transfers WHERE id = ?').get(transferId);
  });
}

/**
 * US-045: Quality Control quarantine / disposition
 */
export function updateBatchQualityStatus(
  batchId: number,
  qualityStatus: 'APPROVED' | 'QUARANTINED' | 'RECALLED' | 'DISPOSED',
  reason: string,
  actorEmail: string
) {
  return runInTransaction(() => {
    const batch = db.prepare('SELECT * FROM medicine_batches WHERE id = ?').get(batchId) as any;
    if (!batch) throw new ApiError(404, 'Batch not found.');
    db.prepare('UPDATE medicine_batches SET quality_status = ?, version = version + 1 WHERE id = ?').run(
      qualityStatus,
      batchId
    );
    db.prepare(
      `INSERT INTO inventory_movements (medicine_id, batch_id, movement_type, quantity_delta, warehouse_location, reference_id, actor_email, reason_code, note)
       VALUES (?, ?, 'QUARANTINE', 0, ?, ?, ?, ?, ?)`
    ).run(batch.medicine_id, batchId, batch.warehouse_location, batch.batch_number, actorEmail, qualityStatus, reason || `Batch marked ${qualityStatus}`);
    return db.prepare('SELECT * FROM medicine_batches WHERE id = ?').get(batchId);
  });
}

/**
 * US-046: Medicine Recall Management
 */
export function listRecalls() {
  return db
    .prepare(
      `SELECT mr.*, m.name as medicine_name, mb.warehouse_location, mb.total_quantity
       FROM medicine_recalls mr
       JOIN medicines m ON m.id = mr.medicine_id
       JOIN medicine_batches mb ON mb.id = mr.batch_id
       ORDER BY mr.id DESC`
    )
    .all();
}

export function initiateRecall(input: {
  batchId: number;
  reason: string;
  severity: 'CLASS_I' | 'CLASS_II' | 'CLASS_III';
  actorEmail: string;
}) {
  return runInTransaction(() => {
    const batch = db
      .prepare('SELECT mb.*, m.name as medicine_name FROM medicine_batches mb JOIN medicines m ON m.id = mb.medicine_id WHERE mb.id = ?')
      .get(Number(input.batchId)) as any;
    if (!batch) throw new ApiError(404, 'Batch not found.');

    db.prepare(`UPDATE medicine_batches SET quality_status = 'RECALLED', version = version + 1 WHERE id = ?`).run(batch.id);

    const affectedOrders = db
      .prepare(
        `SELECT COUNT(DISTINCT o.id) as cnt FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         WHERE oi.batch_id = ? AND o.order_status NOT IN ('DELIVERED', 'CANCELLED', 'FAILED')`
      )
      .get(batch.id) as { cnt: number };

    const recallNum = `RCL-${new Date().getFullYear()}-${crypto.randomInt(1000, 9999)}`;
    const ins = db
      .prepare(
        `INSERT INTO medicine_recalls (recall_number, medicine_id, batch_id, batch_number, reason, severity, status, affected_orders_count, initiated_by)
         VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)`
      )
      .run(
        recallNum,
        batch.medicine_id,
        batch.id,
        batch.batch_number,
        input.reason,
        input.severity || 'CLASS_I',
        affectedOrders.cnt || 0,
        input.actorEmail
      );

    db.prepare(
      `INSERT INTO inventory_movements (medicine_id, batch_id, movement_type, quantity_delta, warehouse_location, reference_id, actor_email, reason_code, note)
       VALUES (?, ?, 'RECALL', 0, ?, ?, ?, 'MEDICINE_RECALL', ?)`
    ).run(batch.medicine_id, batch.id, batch.warehouse_location, recallNum, input.actorEmail, input.reason);

    notifyRole(
      'ADMIN',
      `Medicine Recall Initiated: ${recallNum}`,
      `${batch.medicine_name} batch ${batch.batch_number} recalled (${affectedOrders.cnt || 0} unfulfilled orders impacted).`,
      'RECALL'
    );

    return listRecalls().find((r: any) => r.id === Number(ins.lastInsertRowid));
  });
}

export function resolveRecall(recallId: number, resolutionNotes: string, actorEmail: string) {
  db.prepare(
    `UPDATE medicine_recalls SET status = 'RESOLVED', resolution_notes = ?, resolved_by = ?, resolved_at = datetime('now') WHERE id = ?`
  ).run(resolutionNotes || 'Batch quarantined and disposed', actorEmail, recallId);
  return listRecalls().find((r: any) => r.id === recallId);
}

/**
 * US-023: Expiry report within 30 / 60 / 90 days or already expired
 */
export function getExpiryReport() {
  const today = new Date();
  const iso = (days: number) => new Date(today.getTime() + days * 86400000).toISOString().slice(0, 10);
  const todayStr = iso(0);
  const d30 = iso(30);
  const d60 = iso(60);
  const d90 = iso(90);

  const batches = db
    .prepare(
      `SELECT mb.*, m.name as medicine_name, m.generic_name
       FROM medicine_batches mb
       JOIN medicines m ON m.id = mb.medicine_id
       ORDER BY mb.expiry_date ASC`
    )
    .all() as any[];

  return {
    expired: batches.filter((b) => b.expiry_date <= todayStr),
    within30Days: batches.filter((b) => b.expiry_date > todayStr && b.expiry_date <= d30),
    within60Days: batches.filter((b) => b.expiry_date > d30 && b.expiry_date <= d60),
    within90Days: batches.filter((b) => b.expiry_date > d60 && b.expiry_date <= d90),
  };
}
