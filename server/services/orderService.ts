import crypto from 'crypto';
import { db, runInTransaction } from '../db.ts';
import {
  ApiError,
  confirmOrderReservationsInTx,
  releaseOrderReservationsInTx,
  reserveMedicineInCurrentTx,
  type ReservationAllocation,
} from './medicineService.ts';
import { notifyRole, notifyUser } from './notificationService.ts';

export interface PlaceOrderInput {
  customerId: number;
  customerEmail: string;
  idempotencyKey: string;
  items: Array<{ medicineId: number; quantity: number }>;
  deliveryAddress: {
    recipientName: string;
    phone: string;
    line1: string;
    city: string;
    state: string;
    postalCode: string;
  };
  prescriptionFileName?: string;
}

const ALLOWED_RX_EXT = ['.pdf', '.jpg', '.jpeg', '.png'];

export function validatePrescriptionFileName(fileName: string): void {
  const lower = fileName.trim().toLowerCase();
  const valid = ALLOWED_RX_EXT.some((ext) => lower.endsWith(ext));
  if (!valid) {
    throw new ApiError(400, 'Prescription file must be a PDF, JPG, or PNG document.');
  }
}

export function formatOrder(orderRow: any) {
  const items = db
    .prepare(
      `SELECT oi.*, m.image_url, m.brand, m.generic_name
       FROM order_items oi
       JOIN medicines m ON m.id = oi.medicine_id
       WHERE oi.order_id = ?`
    )
    .all(orderRow.id) as any[];

  const timeline = db
    .prepare('SELECT * FROM order_timeline WHERE order_id = ? ORDER BY id ASC')
    .all(orderRow.id) as any[];

  const payment = db
    .prepare('SELECT * FROM payments WHERE order_id = ? ORDER BY id DESC LIMIT 1')
    .get(orderRow.id) as any;

  const rxReviews = db
    .prepare('SELECT * FROM prescription_reviews WHERE order_id = ? ORDER BY id DESC')
    .all(orderRow.id) as any[];

  const shipment = db
    .prepare('SELECT * FROM shipments WHERE order_id = ? LIMIT 1')
    .get(orderRow.id) as any;

  const customer = db
    .prepare('SELECT id, name, email, phone FROM users WHERE id = ?')
    .get(orderRow.customer_id) as any;

  let deliveryAddress = {};
  try {
    deliveryAddress = JSON.parse(orderRow.delivery_address_json || '{}');
  } catch {
    deliveryAddress = {};
  }

  return {
    id: orderRow.id,
    orderNumber: orderRow.order_number,
    customerId: orderRow.customer_id,
    customerName: customer?.name || 'Customer',
    customerEmail: customer?.email || '',
    idempotencyKey: orderRow.idempotency_key,
    subtotal: orderRow.subtotal,
    tax: orderRow.tax,
    shippingFee: orderRow.shipping_fee,
    totalAmount: orderRow.total_amount,
    paymentStatus: orderRow.payment_status,
    orderStatus: orderRow.order_status,
    deliveryAddress,
    prescriptionFileName: orderRow.prescription_file_name || '',
    prescriptionStatus: orderRow.prescription_status || (orderRow.prescription_verified === 1 ? 'APPROVED' : 'PENDING'),
    prescriptionRemarks: orderRow.prescription_remarks || '',
    prescriptionVerified: orderRow.prescription_verified === 1,
    prescriptionVerifiedBy: orderRow.prescription_verified_by || '',
    prescriptionReviews: rxReviews,
    shipment: shipment || null,
    trackingNumber: orderRow.tracking_number,
    carrier: orderRow.carrier,
    estimatedDelivery: orderRow.estimated_delivery,
    createdAt: orderRow.created_at,
    updatedAt: orderRow.updated_at,
    items: items.map((i) => ({
      id: i.id,
      medicineId: i.medicine_id,
      medicineName: i.medicine_name,
      brand: i.brand,
      genericName: i.generic_name,
      imageUrl: i.image_url,
      batchId: i.batch_id,
      batchNumber: i.batch_number,
      quantity: i.quantity,
      unitPrice: i.unit_price,
      lineTotal: Number((i.quantity * i.unit_price).toFixed(2)),
      prescriptionRequired: i.prescription_required === 1,
    })),
    timeline: timeline.map((t) => ({
      id: t.id,
      status: t.status,
      note: t.note,
      actor: t.actor,
      createdAt: t.created_at,
    })),
    payment: payment
      ? {
          id: payment.id,
          transactionId: payment.transaction_id,
          amount: payment.amount,
          method: payment.method,
          status: payment.status,
          maskedReference: payment.masked_reference,
          failureReason: payment.failure_reason,
          createdAt: payment.created_at,
        }
      : null,
  };
}

export function placeOrderSaga(input: PlaceOrderInput) {
  if (!input.items || input.items.length === 0) {
    throw new ApiError(400, 'Order must contain at least one medicine.');
  }
  if (!input.idempotencyKey) {
    throw new ApiError(400, 'Idempotency key is required.');
  }
  if (!input.deliveryAddress?.recipientName || !input.deliveryAddress?.line1 || !input.deliveryAddress?.city || !input.deliveryAddress?.postalCode) {
    throw new ApiError(400, 'Complete delivery address is required.');
  }

  return runInTransaction(() => {
    const existingOrder = db
      .prepare('SELECT * FROM orders WHERE idempotency_key = ?')
      .get(input.idempotencyKey) as any;

    if (existingOrder) {
      return formatOrder(existingOrder);
    }

    const qtyByMed = new Map<number, number>();
    for (const item of input.items) {
      if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
        throw new ApiError(400, 'All item quantities must be positive integers.');
      }
      qtyByMed.set(item.medicineId, (qtyByMed.get(item.medicineId) || 0) + item.quantity);
    }

    let hasRx = false;
    for (const [medId] of qtyByMed) {
      const med = db.prepare('SELECT id, name, prescription_required, active FROM medicines WHERE id = ?').get(medId) as any;
      if (!med || med.active !== 1) {
        throw new ApiError(404, `Medicine #${medId} not found.`);
      }
      if (med.prescription_required === 1) {
        hasRx = true;
      }
    }

    if (hasRx) {
      if (!input.prescriptionFileName || !input.prescriptionFileName.trim()) {
        throw new ApiError(
          400,
          'Prescription verification document (PDF, JPG, or PNG) is required for prescription-only medicines.'
        );
      }
      validatePrescriptionFileName(input.prescriptionFileName);
    }

    const allAllocations: ReservationAllocation[] = [];
    for (const [medId, qty] of qtyByMed) {
      const allocs = reserveMedicineInCurrentTx(
        medId,
        qty,
        input.idempotencyKey,
        null,
        input.customerEmail
      );
      allAllocations.push(...allocs);
    }

    const subtotal = Number(
      allAllocations.reduce((sum, a) => sum + a.quantity * a.unitPrice, 0).toFixed(2)
    );
    const tax = Number((subtotal * 0.05).toFixed(2));
    const shippingFee = subtotal >= 100 ? 0 : 8.5;
    const totalAmount = Number((subtotal + tax + shippingFee).toFixed(2));

    const orderNumber = `ORD-${new Date().getFullYear()}-${crypto.randomInt(100000, 999999)}`;
    const trackingNumber = `APX-TRK-${crypto.randomInt(100000, 999999)}`;
    const estDelivery = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);

    const oRes = db
      .prepare(
        `INSERT INTO orders (
          order_number, customer_id, idempotency_key, subtotal, tax, shipping_fee, total_amount,
          payment_status, order_status, delivery_address_json, prescription_file_name,
          prescription_status, prescription_verified, tracking_number, estimated_delivery
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', 'PAYMENT_PENDING', ?, ?, ?, ?, ?, ?)`
      )
      .run(
        orderNumber,
        input.customerId,
        input.idempotencyKey,
        subtotal,
        tax,
        shippingFee,
        totalAmount,
        JSON.stringify(input.deliveryAddress),
        input.prescriptionFileName || '',
        hasRx ? 'PENDING' : 'NONE',
        hasRx ? 0 : 1,
        trackingNumber,
        estDelivery
      );

    const orderId = Number(oRes.lastInsertRowid);

    for (const alloc of allAllocations) {
      db.prepare('UPDATE stock_reservations SET order_id = ? WHERE id = ?').run(orderId, alloc.reservationId);
      db.prepare(
        `INSERT INTO order_items (order_id, medicine_id, medicine_name, batch_id, batch_number, quantity, unit_price, prescription_required)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        orderId,
        alloc.medicineId,
        alloc.medicineName,
        alloc.batchId,
        alloc.batchNumber,
        alloc.quantity,
        alloc.unitPrice,
        alloc.prescriptionRequired ? 1 : 0
      );
    }

    db.prepare(
      `INSERT INTO order_timeline (order_id, status, note, actor) VALUES (?, 'PENDING', 'Order validated and submitted to fulfillment gateway', ?)`
    ).run(orderId, input.customerEmail);

    db.prepare(
      `INSERT INTO order_timeline (order_id, status, note, actor) VALUES (?, 'STOCK_RESERVED', 'Atomic FEFO batch stock reserved across warehouse vaults', 'medicine-service')`
    ).run(orderId);

    db.prepare(
      `INSERT INTO order_timeline (order_id, status, note, actor) VALUES (?, 'PAYMENT_PENDING', 'Awaiting payment authorization', 'order-service')`
    ).run(orderId);

    if (hasRx) {
      notifyRole(
        'PHARMACIST',
        `New Rx Review: ${orderNumber}`,
        `Customer uploaded ${input.prescriptionFileName} requiring pharmacist verification.`,
        'PRESCRIPTION'
      );
    }

    const created = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as any;
    return formatOrder(created);
  });
}

export function reviewOrderPrescription(
  orderId: number,
  decision: 'APPROVED' | 'REJECTED' | 'RESUBMISSION_REQUIRED',
  remarks: string,
  reviewerEmail: string
) {
  if (!['APPROVED', 'REJECTED', 'RESUBMISSION_REQUIRED'].includes(decision)) {
    throw new ApiError(400, 'Invalid prescription review decision.');
  }
  return runInTransaction(() => {
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as any;
    if (!order) throw new ApiError(404, 'Order not found.');

    const verifiedFlag = decision === 'APPROVED' ? 1 : 0;
    db.prepare(
      `UPDATE orders SET prescription_status = ?, prescription_remarks = ?, prescription_verified = ?, prescription_verified_by = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(decision, remarks || '', verifiedFlag, reviewerEmail, orderId);

    db.prepare(
      `INSERT INTO prescription_reviews (order_id, status, remarks, reviewed_by) VALUES (?, ?, ?, ?)`
    ).run(orderId, decision, remarks || `Marked ${decision}`, reviewerEmail);

    db.prepare(
      `INSERT INTO order_timeline (order_id, status, note, actor) VALUES (?, ?, ?, ?)`
    ).run(orderId, order.order_status, `Pharmacist Rx review: ${decision}${remarks ? ` — ${remarks}` : ''}`, reviewerEmail);

    notifyUser(
      order.customer_id,
      `Prescription ${decision.replace(/_/g, ' ')}: ${order.order_number}`,
      remarks || `Your prescription has been marked ${decision.replace(/_/g, ' ')}.`,
      'PRESCRIPTION'
    );

    return formatOrder(db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId));
  });
}

export function resubmitPrescription(orderId: number, customerId: number, fileName: string) {
  validatePrescriptionFileName(fileName);
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as any;
  if (!order) throw new ApiError(404, 'Order not found.');
  if (order.customer_id !== customerId) throw new ApiError(403, 'Access denied.');

  db.prepare(
    `UPDATE orders SET prescription_file_name = ?, prescription_status = 'PENDING', prescription_verified = 0, prescription_remarks = 'Resubmitted by customer', updated_at = datetime('now') WHERE id = ?`
  ).run(fileName.trim(), orderId);

  db.prepare(
    `INSERT INTO prescription_reviews (order_id, status, remarks, reviewed_by) VALUES (?, 'PENDING', 'Customer uploaded updated prescription document', 'customer')`
  ).run(orderId);

  notifyRole('PHARMACIST', `Rx Resubmitted: ${order.order_number}`, `Updated file ${fileName} awaiting pharmacist review.`, 'PRESCRIPTION');

  return formatOrder(db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId));
}

export function cancelOrderSaga(orderId: number, actorEmail: string, actorRole: string, reason = 'Cancelled by request') {
  return runInTransaction(() => {
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as any;
    if (!order) {
      throw new ApiError(404, `Order #${orderId} not found.`);
    }
    if (['SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'].includes(order.order_status)) {
      throw new ApiError(409, `Order ${order.order_number} cannot be cancelled once ${order.order_status}.`);
    }

    // US-034: Release stock if still reserved (or restore pre-shipment confirmed allocation)
    releaseOrderReservationsInTx(orderId, actorEmail, `Order ${order.order_number} cancelled: ${reason}`);

    const confirmedRes = db
      .prepare(`SELECT sr.*, mb.warehouse_location FROM stock_reservations sr JOIN medicine_batches mb ON mb.id = sr.batch_id WHERE sr.order_id = ? AND sr.status = 'CONFIRMED'`)
      .all(orderId) as any[];

    for (const res of confirmedRes) {
      db.prepare(
        `UPDATE medicine_batches SET total_quantity = total_quantity + ?, version = version + 1 WHERE id = ?`
      ).run(res.quantity, res.batch_id);
      db.prepare(`UPDATE stock_reservations SET status = 'RELEASED', updated_at = datetime('now') WHERE id = ?`).run(res.id);
      db.prepare(
        `INSERT INTO inventory_movements (medicine_id, batch_id, movement_type, quantity_delta, warehouse_location, reference_id, actor_email, reason_code, note)
         VALUES (?, ?, 'RELEASE', ?, ?, ?, ?, 'ORDER_CANCELLED', ?)`
      ).run(res.medicine_id, res.batch_id, res.quantity, res.warehouse_location, res.id, actorEmail, `Stock restored upon cancellation of ${order.order_number}`);
    }

    let nextPaymentStatus = order.payment_status;
    if (order.payment_status === 'SUCCESS') {
      db.prepare(`UPDATE payments SET status = 'REFUNDED' WHERE order_id = ? AND status = 'SUCCESS'`).run(orderId);
      nextPaymentStatus = 'REFUNDED';
    }

    db.prepare(
      `UPDATE orders SET order_status = 'CANCELLED', payment_status = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(nextPaymentStatus, orderId);

    db.prepare(
      `INSERT INTO order_timeline (order_id, status, note, actor) VALUES (?, 'CANCELLED', ?, ?)`
    ).run(orderId, `${reason} (${actorRole})`, actorEmail);

    notifyUser(
      order.customer_id,
      `Order ${order.order_number} Cancelled`,
      nextPaymentStatus === 'REFUNDED'
        ? `Order cancelled and $${order.total_amount.toFixed(2)} refund initiated.`
        : 'Order cancelled and reserved stock released.',
      'ORDER'
    );

    const updated = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as any;
    return formatOrder(updated);
  });
}

export function advanceOrderStatus(orderId: number, nextStatus: string, actorEmail: string, actorRole: string) {
  const validStatuses = [
    'CONFIRMED',
    'PROCESSING',
    'PACKED',
    'SHIPPED',
    'OUT_FOR_DELIVERY',
    'DELIVERED',
  ];
  if (!validStatuses.includes(nextStatus)) {
    throw new ApiError(400, `Invalid fulfillment status: ${nextStatus}`);
  }

  return runInTransaction(() => {
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as any;
    if (!order) throw new ApiError(404, `Order #${orderId} not found.`);
    if (order.order_status === 'CANCELLED' || order.order_status === 'FAILED') {
      throw new ApiError(409, `Cannot advance ${order.order_status} order.`);
    }
    if (order.payment_status !== 'SUCCESS' && nextStatus !== 'CONFIRMED') {
      throw new ApiError(409, 'Payment must be completed before advancing fulfillment.');
    }

    const hasRxItem = db
      .prepare('SELECT COUNT(*) as cnt FROM order_items WHERE order_id = ? AND prescription_required = 1')
      .get(orderId) as { cnt: number };

    if (
      hasRxItem.cnt > 0 &&
      order.prescription_verified !== 1 &&
      ['PROCESSING', 'PACKED', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED'].includes(nextStatus)
    ) {
      throw new ApiError(
        409,
        'Pharmacist prescription approval is required before processing or shipping prescription orders.'
      );
    }

    if (nextStatus === 'CONFIRMED') {
      confirmOrderReservationsInTx(orderId, actorEmail);
    }

    db.prepare(`UPDATE orders SET order_status = ?, updated_at = datetime('now') WHERE id = ?`).run(nextStatus, orderId);
    db.prepare(
      `INSERT INTO order_timeline (order_id, status, note, actor) VALUES (?, ?, ?, ?)`
    ).run(orderId, nextStatus, `Fulfillment status updated to ${nextStatus} by ${actorRole}`, actorEmail);

    notifyUser(
      order.customer_id,
      `Order ${order.order_number}: ${nextStatus.replace(/_/g, ' ')}`,
      `Your order status progressed to ${nextStatus.replace(/_/g, ' ')}.`,
      'ORDER'
    );

    return formatOrder(db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId));
  });
}

export function createReturnRequest(input: {
  orderId: number;
  customerId: number;
  medicineId: number;
  quantity: number;
  reason: string;
  evidenceFileName?: string;
}) {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(input.orderId)) as any;
  if (!order) throw new ApiError(404, 'Order not found.');
  if (order.customer_id !== input.customerId) throw new ApiError(403, 'Access denied.');
  if (order.order_status !== 'DELIVERED') {
    throw new ApiError(409, 'Return requests can only be filed for delivered orders.');
  }
  const item = db
    .prepare('SELECT * FROM order_items WHERE order_id = ? AND medicine_id = ?')
    .get(order.id, Number(input.medicineId)) as any;
  if (!item) throw new ApiError(404, 'Medicine not found in this order.');
  if (!Number.isInteger(input.quantity) || input.quantity <= 0 || input.quantity > item.quantity) {
    throw new ApiError(400, 'Return quantity must be between 1 and ordered quantity.');
  }

  const retNum = `RET-${new Date().getFullYear()}-${crypto.randomInt(1000, 9999)}`;
  const ins = db
    .prepare(
      `INSERT INTO return_requests (return_number, order_id, customer_id, medicine_id, medicine_name, quantity, reason, evidence_file_name, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'REQUESTED')`
    )
    .run(
      retNum,
      order.id,
      input.customerId,
      item.medicine_id,
      item.medicine_name,
      input.quantity,
      input.reason,
      input.evidenceFileName || ''
    );

  notifyRole('ADMIN', `Return Request ${retNum}`, `Customer reported ${item.medicine_name} (${input.reason}).`, 'RETURN');

  return db.prepare('SELECT * FROM return_requests WHERE id = ?').get(Number(ins.lastInsertRowid));
}
