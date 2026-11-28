import crypto from 'crypto';
import { db, runInTransaction } from '../db.ts';
import {
  ApiError,
  confirmOrderReservationsInTx,
  releaseOrderReservationsInTx,
  reserveMedicineInCurrentTx,
} from './medicineService.ts';
import { notifyRole, notifyUser } from './notificationService.ts';
import { formatOrder } from './orderService.ts';

export type PaymentMethod = 'UPI' | 'DEBIT_CARD' | 'CREDIT_CARD' | 'NET_BANKING' | 'COD';

function buildMaskedReference(method: PaymentMethod, accountHint?: string): string {
  const cleanDigits = (accountHint || '').replace(/[^a-zA-Z0-9@._-]/g, '').slice(-4) || '8842';
  switch (method) {
    case 'UPI':
      return `UPI •••• ${cleanDigits} (Sandbox)`;
    case 'DEBIT_CARD':
      return `DEBIT •••• ${cleanDigits} (Sandbox)`;
    case 'CREDIT_CARD':
      return `CREDIT •••• ${cleanDigits} (Sandbox)`;
    case 'NET_BANKING':
      return `NETBANK •••• ${cleanDigits} (Sandbox)`;
    case 'COD':
      return 'Cash on Delivery (Verified)';
  }
}

export function processPayment(input: {
  orderId: number;
  customerId: number;
  customerEmail: string;
  method: PaymentMethod;
  accountHint?: string;
  simulateFailure?: boolean;
}) {
  const allowedMethods: PaymentMethod[] = ['UPI', 'DEBIT_CARD', 'CREDIT_CARD', 'NET_BANKING', 'COD'];
  if (!allowedMethods.includes(input.method)) {
    throw new ApiError(400, `Unsupported payment method: ${input.method}`);
  }

  return runInTransaction(() => {
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(input.orderId) as any;
    if (!order) {
      throw new ApiError(404, `Order #${input.orderId} not found.`);
    }
    if (order.customer_id !== input.customerId) {
      throw new ApiError(403, 'You can only pay for your own orders.');
    }
    if (order.payment_status === 'SUCCESS') {
      const existingPay = db
        .prepare(`SELECT * FROM payments WHERE order_id = ? AND status = 'SUCCESS' ORDER BY id DESC LIMIT 1`)
        .get(input.orderId) as any;
      return { payment: existingPay, order: formatOrder(order) };
    }
    if (order.order_status === 'CANCELLED') {
      throw new ApiError(409, 'Cannot process payment for a cancelled order.');
    }

    if (input.method === 'COD') {
      const settings = db.prepare('SELECT cod_enabled FROM payment_settings WHERE id = 1').get() as { cod_enabled: number };
      if (!settings || settings.cod_enabled !== 1) {
        throw new ApiError(403, 'Cash on Delivery is currently disabled by administrator.');
      }
    }

    if (order.order_status === 'FAILED') {
      const items = db.prepare('SELECT medicine_id, quantity FROM order_items WHERE order_id = ?').all(order.id) as Array<{
        medicine_id: number;
        quantity: number;
      }>;
      const retryIdemKey = `${order.idempotency_key}-retry-${Date.now()}`;
      for (const item of items) {
        reserveMedicineInCurrentTx(item.medicine_id, item.quantity, retryIdemKey, order.id, input.customerEmail);
      }
    }

    const txnId = `TXN-${Date.now().toString(36).toUpperCase()}-${crypto.randomInt(1000, 9999)}`;
    const maskedRef = buildMaskedReference(input.method, input.accountHint);

    if (input.simulateFailure) {
      const reason = 'Gateway declined transaction (sandbox failure simulation)';
      const pRes = db
        .prepare(
          `INSERT INTO payments (transaction_id, order_id, customer_id, amount, method, status, masked_reference, failure_reason, is_sandbox)
           VALUES (?, ?, ?, ?, ?, 'FAILED', ?, ?, 1)`
        )
        .run(txnId, order.id, input.customerId, order.total_amount, input.method, maskedRef, reason);

      releaseOrderReservationsInTx(order.id, input.customerEmail, `Payment ${txnId} failed: releasing reserved stock`);

      db.prepare(
        `UPDATE orders SET payment_status = 'FAILED', order_status = 'FAILED', updated_at = datetime('now') WHERE id = ?`
      ).run(order.id);

      db.prepare(
        `INSERT INTO order_timeline (order_id, status, note, actor) VALUES (?, 'FAILED', ?, 'payment-service')`
      ).run(order.id, `Payment ${txnId} failed — reserved stock released back to warehouse`);

      notifyUser(
        order.customer_id,
        `Payment Failed: ${order.order_number}`,
        `Transaction ${txnId} declined. Reserved inventory released; you can retry payment anytime.`,
        'PAYMENT'
      );
      notifyRole('ADMIN', `Payment Failed: ${order.order_number}`, `Transaction ${txnId} ($${order.total_amount.toFixed(2)}) failed.`, 'PAYMENT');

      const paymentRow = db.prepare('SELECT * FROM payments WHERE id = ?').get(Number(pRes.lastInsertRowid));
      const updatedOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id);
      return { payment: paymentRow, order: formatOrder(updatedOrder) };
    }

    const pRes = db
      .prepare(
        `INSERT INTO payments (transaction_id, order_id, customer_id, amount, method, status, masked_reference, is_sandbox)
         VALUES (?, ?, ?, ?, ?, 'SUCCESS', ?, 1)`
      )
      .run(txnId, order.id, input.customerId, order.total_amount, input.method, maskedRef);

    confirmOrderReservationsInTx(order.id, input.customerEmail);

    db.prepare(
      `UPDATE orders SET payment_status = 'SUCCESS', order_status = 'CONFIRMED', updated_at = datetime('now') WHERE id = ?`
    ).run(order.id);

    db.prepare(
      `INSERT INTO order_timeline (order_id, status, note, actor) VALUES (?, 'CONFIRMED', ?, 'payment-service')`
    ).run(order.id, `Payment ${txnId} authorized (${maskedRef}) — stock deduction confirmed`);

    notifyUser(
      order.customer_id,
      `Order Confirmed: ${order.order_number}`,
      `Payment ${txnId} ($${order.total_amount.toFixed(2)}) succeeded.`,
      'PAYMENT'
    );

    const paymentRow = db.prepare('SELECT * FROM payments WHERE id = ?').get(Number(pRes.lastInsertRowid));
    const updatedOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id);
    return { payment: paymentRow, order: formatOrder(updatedOrder) };
  });
}

export function refundPayment(paymentId: number, actorEmail: string) {
  return runInTransaction(() => {
    const payment = db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId) as any;
    if (!payment) throw new ApiError(404, `Payment #${paymentId} not found.`);
    if (payment.status !== 'SUCCESS') {
      throw new ApiError(409, `Only successful payments can be refunded (current: ${payment.status}).`);
    }

    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(payment.order_id) as any;
    if (order && !['CANCELLED', 'FAILED', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED'].includes(order.order_status)) {
      const confirmedRes = db
        .prepare(`SELECT sr.*, mb.warehouse_location FROM stock_reservations sr JOIN medicine_batches mb ON mb.id = sr.batch_id WHERE sr.order_id = ? AND sr.status = 'CONFIRMED'`)
        .all(order.id) as any[];
      for (const res of confirmedRes) {
        db.prepare(`UPDATE medicine_batches SET total_quantity = total_quantity + ?, version = version + 1 WHERE id = ?`).run(
          res.quantity,
          res.batch_id
        );
        db.prepare(`UPDATE stock_reservations SET status = 'RELEASED', updated_at = datetime('now') WHERE id = ?`).run(res.id);
        db.prepare(
          `INSERT INTO inventory_movements (medicine_id, batch_id, movement_type, quantity_delta, warehouse_location, reference_id, actor_email, reason_code, note)
           VALUES (?, ?, 'RELEASE', ?, ?, ?, ?, 'REFUND_RESTORE', 'Stock restored on refund')`
        ).run(res.medicine_id, res.batch_id, res.quantity, res.warehouse_location, res.id, actorEmail);
      }
      db.prepare(`UPDATE orders SET order_status = 'CANCELLED', updated_at = datetime('now') WHERE id = ?`).run(order.id);
    }

    db.prepare(`UPDATE payments SET status = 'REFUNDED' WHERE id = ?`).run(paymentId);
    if (order) {
      db.prepare(`UPDATE orders SET payment_status = 'REFUNDED', updated_at = datetime('now') WHERE id = ?`).run(order.id);
      db.prepare(
        `INSERT INTO order_timeline (order_id, status, note, actor) VALUES (?, 'CANCELLED', ?, ?)`
      ).run(order.id, `Payment ${payment.transaction_id} refunded ($${payment.amount.toFixed(2)})`, actorEmail);
      notifyUser(
        order.customer_id,
        `Refund Processed: ${order.order_number}`,
        `Refund of $${payment.amount.toFixed(2)} issued for transaction ${payment.transaction_id}.`,
        'PAYMENT'
      );
    }

    return db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId);
  });
}
