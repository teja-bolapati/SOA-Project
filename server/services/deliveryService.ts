import crypto from 'crypto';
import { db, runInTransaction } from '../db.ts';
import { ApiError } from './medicineService.ts';
import { notifyUser } from './notificationService.ts';

export type ShipmentStatus =
  | 'ASSIGNED'
  | 'PICKED_UP'
  | 'IN_TRANSIT'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'DELIVERY_FAILED';

export function listShipments(partnerIdFilter?: number) {
  let sql = `
    SELECT s.*, o.order_number, o.customer_id, o.delivery_address_json, o.order_status, o.total_amount,
           u.name as customer_name, u.phone as customer_phone
    FROM shipments s
    JOIN orders o ON o.id = s.order_id
    JOIN users u ON u.id = o.customer_id
  `;
  const params: any[] = [];
  if (partnerIdFilter) {
    sql += ' WHERE s.delivery_partner_id = ?';
    params.push(partnerIdFilter);
  }
  sql += ' ORDER BY s.id DESC';
  return (db.prepare(sql).all(...params) as any[]).map((row) => ({
    ...row,
    deliveryAddress: JSON.parse(row.delivery_address_json || '{}'),
    isSimulated: row.is_simulated === 1,
  }));
}

export function createShipment(input: {
  orderId: number;
  deliveryPartnerId?: number;
  packageDetails?: string;
  actorEmail: string;
}) {
  return runInTransaction(() => {
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(input.orderId)) as any;
    if (!order) throw new ApiError(404, 'Order not found.');
    if (!['CONFIRMED', 'PROCESSING', 'PACKED'].includes(order.order_status)) {
      throw new ApiError(409, `Order ${order.order_number} must be CONFIRMED, PROCESSING, or PACKED before creating a shipment.`);
    }

    const existing = db.prepare('SELECT id FROM shipments WHERE order_id = ?').get(order.id);
    if (existing) {
      throw new ApiError(409, `Shipment already exists for order ${order.order_number}.`);
    }

    let partnerId: number | null = null;
    let partnerName = 'Apothecary Fleet (Simulated)';
    if (input.deliveryPartnerId) {
      const partner = db
        .prepare(`SELECT id, name FROM users WHERE id = ? AND role = 'DELIVERY_PARTNER'`)
        .get(Number(input.deliveryPartnerId)) as any;
      if (!partner) throw new ApiError(404, 'Delivery partner user not found.');
      partnerId = partner.id;
      partnerName = partner.name;
    }

    const shipmentNumber = `SHP-${new Date().getFullYear()}-${crypto.randomInt(1000, 9999)}`;
    const ins = db
      .prepare(
        `INSERT INTO shipments (shipment_number, order_id, tracking_number, delivery_partner_id, delivery_partner_name, package_details, dispatch_date, status, is_simulated)
         VALUES (?, ?, ?, ?, ?, ?, date('now'), 'ASSIGNED', 1)`
      )
      .run(
        shipmentNumber,
        order.id,
        order.tracking_number,
        partnerId,
        partnerName,
        input.packageDetails || 'Sealed Cold-Chain Pharmaceutical Parcel'
      );

    db.prepare(`UPDATE orders SET order_status = 'SHIPPED', updated_at = datetime('now') WHERE id = ?`).run(order.id);
    db.prepare(
      `INSERT INTO order_timeline (order_id, status, note, actor) VALUES (?, 'SHIPPED', ?, ?)`
    ).run(order.id, `Shipment ${shipmentNumber} created and assigned to ${partnerName}`, input.actorEmail);

    notifyUser(
      order.customer_id,
      `Order ${order.order_number} Shipped`,
      `Shipment ${shipmentNumber} dispatched via ${partnerName}. Tracking: ${order.tracking_number}`,
      'SHIPPING'
    );

    return listShipments().find((s) => s.id === Number(ins.lastInsertRowid));
  });
}

export function assignDeliveryPartner(shipmentId: number, partnerId: number, actorEmail: string) {
  const partner = db
    .prepare(`SELECT id, name FROM users WHERE id = ? AND role = 'DELIVERY_PARTNER'`)
    .get(partnerId) as any;
  if (!partner) throw new ApiError(404, 'Delivery partner not found.');

  const ship = db.prepare('SELECT * FROM shipments WHERE id = ?').get(shipmentId) as any;
  if (!ship) throw new ApiError(404, 'Shipment not found.');

  db.prepare(
    `UPDATE shipments SET delivery_partner_id = ?, delivery_partner_name = ?, updated_at = datetime('now') WHERE id = ?`
  ).run(partner.id, partner.name, shipmentId);

  db.prepare(`INSERT INTO order_timeline (order_id, status, note, actor) VALUES (?, 'SHIPPED', ?, ?)`).run(
    ship.order_id,
    `Shipment ${ship.shipment_number} assigned to delivery partner ${partner.name}`,
    actorEmail
  );

  return listShipments().find((s) => s.id === shipmentId);
}

export function updateShipmentStatus(
  shipmentId: number,
  status: ShipmentStatus,
  proofOfDelivery: string,
  actorEmail: string,
  actorId: number,
  actorRole: string
) {
  const allowed: ShipmentStatus[] = [
    'ASSIGNED',
    'PICKED_UP',
    'IN_TRANSIT',
    'OUT_FOR_DELIVERY',
    'DELIVERED',
    'DELIVERY_FAILED',
  ];
  if (!allowed.includes(status)) throw new ApiError(400, 'Invalid shipment status.');

  return runInTransaction(() => {
    const ship = db.prepare('SELECT * FROM shipments WHERE id = ?').get(shipmentId) as any;
    if (!ship) throw new ApiError(404, 'Shipment not found.');
    if (actorRole === 'DELIVERY_PARTNER' && ship.delivery_partner_id && ship.delivery_partner_id !== actorId) {
      throw new ApiError(403, 'You can only update shipments assigned to you.');
    }

    const deliveredAt = status === 'DELIVERED' ? new Date().toISOString() : ship.delivered_at;
    db.prepare(
      `UPDATE shipments SET status = ?, proof_of_delivery = COALESCE(NULLIF(?, ''), proof_of_delivery), delivered_at = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(status, proofOfDelivery || '', deliveredAt, shipmentId);

    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(ship.order_id) as any;
    if (order) {
      let mappedOrderStatus = order.order_status;
      if (status === 'OUT_FOR_DELIVERY') mappedOrderStatus = 'OUT_FOR_DELIVERY';
      else if (status === 'DELIVERED') mappedOrderStatus = 'DELIVERED';
      else if (status === 'PICKED_UP' || status === 'IN_TRANSIT') mappedOrderStatus = 'SHIPPED';

      db.prepare(`UPDATE orders SET order_status = ?, updated_at = datetime('now') WHERE id = ?`).run(
        mappedOrderStatus,
        order.id
      );
      db.prepare(`INSERT INTO order_timeline (order_id, status, note, actor) VALUES (?, ?, ?, ?)`).run(
        order.id,
        mappedOrderStatus,
        `Delivery status: ${status}${proofOfDelivery ? ` (${proofOfDelivery})` : ''}`,
        actorEmail
      );

      notifyUser(
        order.customer_id,
        `Delivery Update: ${order.order_number}`,
        `Shipment ${ship.shipment_number} is now ${status.replace(/_/g, ' ')}.`,
        'DELIVERY'
      );
    }

    return listShipments().find((s) => s.id === shipmentId);
  });
}
