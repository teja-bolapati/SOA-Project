import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';

const testDbPath = path.resolve(process.cwd(), `test-apothecary-${Date.now()}.db`);
process.env.APOTHECARY_DB_PATH = testDbPath;

const { createApp } = await import('../server.ts');

let server: http.Server;
let baseUrl = '';
let adminToken = '';
let customerToken = '';
let customerId = 0;

async function req(
  pathname: string,
  options: { method?: string; body?: unknown; token?: string } = {}
) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  const res = await fetch(`${baseUrl}${pathname}`, {
    method: options.method || 'GET',
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, data: json };
}

test.before(async () => {
  const app = createApp();
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const addr = server.address() as { port: number };
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

test.after(() => {
  server.close();
  for (const suffix of ['', '-wal', '-shm']) {
    if (fs.existsSync(`${testDbPath}${suffix}`)) {
      fs.unlinkSync(`${testDbPath}${suffix}`);
    }
  }
});

test('1-3. User registration, login, JWT validation, and unauthorized access rejection', async () => {
  const unauth = await req('/api/users/profile');
  assert.equal(unauth.status, 401);

  const boot = await req('/api/users/bootstrap-admin', {
    method: 'POST',
    body: { name: 'QA Admin', email: 'admin@apothecary.test', password: 'StrongPassword123!' },
  });
  assert.equal(boot.status, 201);
  adminToken = boot.data.token;

  const reg = await req('/api/users/register', {
    method: 'POST',
    body: {
      name: 'Customer One',
      email: 'cust1@apothecary.test',
      password: 'CustomerPass123!',
      phone: '+1-555-0101',
    },
  });
  assert.equal(reg.status, 201);
  customerId = reg.data.user.id;

  const login = await req('/api/users/login', {
    method: 'POST',
    body: { email: 'cust1@apothecary.test', password: 'CustomerPass123!' },
  });
  assert.equal(login.status, 200);
  customerToken = login.data.token;

  const profile = await req('/api/users/profile', { token: customerToken });
  assert.equal(profile.status, 200);
  assert.equal(profile.data.email, 'cust1@apothecary.test');

  const forbiddenAdmin = await req('/api/users', { token: customerToken });
  assert.equal(forbiddenAdmin.status, 403);
});

test('4-6. Medicine listing, search, stock update, and US-027 customer batch privacy', async () => {
  const list = await req('/api/medicines');
  assert.equal(list.status, 200);
  assert.ok(list.data.length >= 10);

  // US-027: Public and customer responses must hide internal FEFO batch details
  const publicDetail = await req('/api/medicines/5');
  assert.equal(publicDetail.status, 200);
  assert.equal(publicDetail.data.batches, undefined);

  const custDetail = await req('/api/medicines/5', { token: customerToken });
  assert.equal(custDetail.status, 200);
  assert.equal(custDetail.data.batches, undefined);

  const adminDetail = await req('/api/medicines/5', { token: adminToken });
  assert.equal(adminDetail.status, 200);
  assert.ok(Array.isArray(adminDetail.data.batches) && adminDetail.data.batches.length >= 1);

  const search = await req('/api/medicines/search?q=Semaglutide');
  assert.equal(search.status, 200);
  assert.equal(search.data.length, 1);

  const updateStock = await req('/api/medicines/5/stock', {
    method: 'PUT',
    token: adminToken,
    body: {
      batchNumber: 'ACT-TEST-NEW',
      expiryDate: '2029-01-01',
      quantityDelta: 20,
      warehouseLocation: 'WH-CENTRAL-C1',
    },
  });
  assert.equal(updateStock.status, 200);
  assert.equal(updateStock.data.availableQuantity, 200);
});

test('7-13. Order placement, payment success, payment failure stock release, cancellation, and tracking', async () => {
  // Place OTC order (Medicine #5 Acetaminophen, 10 units)
  const order1 = await req('/api/orders', {
    method: 'POST',
    token: customerToken,
    body: {
      idempotencyKey: 'idem-success-1',
      items: [{ medicineId: 5, quantity: 10 }],
      deliveryAddress: {
        recipientName: 'Customer One',
        phone: '555-0100',
        line1: '100 Main St',
        city: 'Austin',
        state: 'TX',
        postalCode: '78701',
      },
    },
  });
  assert.equal(order1.status, 201);
  assert.equal(order1.data.orderStatus, 'PAYMENT_PENDING');

  // Duplicate request prevention (same idempotencyKey returns exact same order without double reserving)
  const order1Dup = await req('/api/orders', {
    method: 'POST',
    token: customerToken,
    body: {
      idempotencyKey: 'idem-success-1',
      items: [{ medicineId: 5, quantity: 10 }],
      deliveryAddress: {
        recipientName: 'Customer One',
        phone: '555-0100',
        line1: '100 Main St',
        city: 'Austin',
        state: 'TX',
        postalCode: '78701',
      },
    },
  });
  assert.equal(order1Dup.status, 201);
  assert.equal(order1Dup.data.id, order1.data.id);

  // Payment success confirms stock deduction
  const payOk = await req('/api/payments', {
    method: 'POST',
    token: customerToken,
    body: { orderId: order1.data.id, method: 'UPI', accountHint: 'cust@upi' },
  });
  assert.equal(payOk.status, 200);
  assert.equal(payOk.data.order.orderStatus, 'CONFIRMED');

  const med5AfterSuccess = await req('/api/medicines/5');
  assert.equal(med5AfterSuccess.data.availableQuantity, 190);
  assert.equal(med5AfterSuccess.data.reservedQuantity, 0);

  // Order tracking lookup
  const track = await req(`/api/orders/${order1.data.id}/tracking`, { token: customerToken });
  assert.equal(track.status, 200);
  assert.equal(track.data.orderStatus, 'CONFIRMED');

  // Order #2: Payment failure must release reserved stock back to 190
  const order2 = await req('/api/orders', {
    method: 'POST',
    token: customerToken,
    body: {
      idempotencyKey: 'idem-fail-2',
      items: [{ medicineId: 5, quantity: 15 }],
      deliveryAddress: {
        recipientName: 'Customer One',
        phone: '555-0100',
        line1: '100 Main St',
        city: 'Austin',
        state: 'TX',
        postalCode: '78701',
      },
    },
  });
  assert.equal(order2.status, 201);

  const med5DuringReserve = await req('/api/medicines/5');
  assert.equal(med5DuringReserve.data.availableQuantity, 175);
  assert.equal(med5DuringReserve.data.reservedQuantity, 15);

  const payFail = await req('/api/payments', {
    method: 'POST',
    token: customerToken,
    body: { orderId: order2.data.id, method: 'CREDIT_CARD', simulateFailure: true },
  });
  assert.equal(payFail.status, 200);
  assert.equal(payFail.data.order.orderStatus, 'FAILED');

  const med5AfterRelease = await req('/api/medicines/5');
  assert.equal(med5AfterRelease.data.availableQuantity, 190);
  assert.equal(med5AfterRelease.data.reservedQuantity, 0);

  // Order #1 cancellation refunds payment and restores 10 units back to 200
  const cancelled = await req(`/api/orders/${order1.data.id}/cancel`, {
    method: 'PUT',
    token: customerToken,
    body: { reason: 'Unit test cancellation' },
  });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.data.orderStatus, 'CANCELLED');
  assert.equal(cancelled.data.paymentStatus, 'REFUNDED');

  const med5AfterCancel = await req('/api/medicines/5');
  assert.equal(med5AfterCancel.data.availableQuantity, 200);
});

test('14. CRITICAL CONCURRENCY TEST: 10 units available, Customer A orders 7 simultaneously with Customer B ordering 5', async () => {
  // Medicine #6 (Azithromycin 500mg USP) has exactly 10 available units in seed data
  const med6Initial = await req('/api/medicines/6');
  assert.equal(med6Initial.data.availableQuantity, 10);

  const custBReg = await req('/api/users/register', {
    method: 'POST',
    body: {
      name: 'Customer B',
      email: 'custb@apothecary.test',
      password: 'CustomerBPass123!',
      phone: '+1-555-0102',
    },
  });
  assert.equal(custBReg.status, 201);
  const custBToken = custBReg.data.token;

  const [resA, resB] = await Promise.all([
    req('/api/orders', {
      method: 'POST',
      token: customerToken,
      body: {
        idempotencyKey: 'conc-order-A',
        items: [{ medicineId: 6, quantity: 7 }],
        prescriptionFileName: 'rx-custA.pdf',
        deliveryAddress: {
          recipientName: 'Customer A',
          phone: '555-0001',
          line1: '1 Alpha Way',
          city: 'Austin',
          state: 'TX',
          postalCode: '78701',
        },
      },
    }),
    req('/api/orders', {
      method: 'POST',
      token: custBToken,
      body: {
        idempotencyKey: 'conc-order-B',
        items: [{ medicineId: 6, quantity: 5 }],
        prescriptionFileName: 'rx-custB.pdf',
        deliveryAddress: {
          recipientName: 'Customer B',
          phone: '555-0002',
          line1: '2 Beta Way',
          city: 'Austin',
          state: 'TX',
          postalCode: '78701',
        },
      },
    }),
  ]);

  const statuses = [resA.status, resB.status].sort();
  assert.deepEqual(statuses, [201, 409]);

  const med6After = await req('/api/medicines/6');
  assert.ok(med6After.data.reservedQuantity <= 10);
  assert.ok(med6After.data.availableQuantity >= 0);
  assert.equal(med6After.data.totalQuantity - med6After.data.reservedQuantity, med6After.data.availableQuantity);
});

test('15-19. Expired medicine rejection, Rx bypass rejection, gateway health & 8-service discovery', async () => {
  // Create medicine with ONLY an expired batch
  const expMed = await req('/api/medicines', {
    method: 'POST',
    token: adminToken,
    body: {
      name: 'Expired Test Compound',
      genericName: 'Expired',
      brand: 'QA',
      category: 'Antibiotics',
      description: 'Expired test lot',
      manufacturer: 'QA Labs',
      unitPrice: 15,
      prescriptionRequired: false,
      initialBatch: {
        batchNumber: 'EXP-ONLY-01',
        expiryDate: '2024-01-01',
        quantity: 25,
        warehouseLocation: 'WH-QUARANTINE',
      },
    },
  });
  assert.equal(expMed.status, 201);
  assert.equal(expMed.data.availableQuantity, 0);

  const expOrder = await req('/api/orders', {
    method: 'POST',
    token: customerToken,
    body: {
      idempotencyKey: 'idem-expired-check',
      items: [{ medicineId: expMed.data.id, quantity: 1 }],
      deliveryAddress: {
        recipientName: 'Customer A',
        phone: '555-0001',
        line1: '1 Alpha Way',
        city: 'Austin',
        state: 'TX',
        postalCode: '78701',
      },
    },
  });
  assert.equal(expOrder.status, 409);

  // Rx bypass check: Medicine #1 requires prescription
  const rxBypass = await req('/api/orders', {
    method: 'POST',
    token: customerToken,
    body: {
      idempotencyKey: 'idem-rx-bypass',
      items: [{ medicineId: 1, quantity: 1 }],
      prescriptionFileName: '',
      deliveryAddress: {
        recipientName: 'Customer A',
        phone: '555-0001',
        line1: '1 Alpha Way',
        city: 'Austin',
        state: 'TX',
        postalCode: '78701',
      },
    },
  });
  assert.equal(rxBypass.status, 400);

  const health = await req('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.status, 'UP');

  const discovery = await req('/api/discovery/services');
  assert.equal(discovery.status, 200);
  assert.equal(discovery.data.services.length, 8);
});

test('20-35. PS007 Supply Chain: Staff RBAC, Supplier Verify/PR/PO Receive, Warehouse Transfer, Recall Quarantine, Rx Resubmission, Delivery, Returns, Reports, Notifications & Audit', async () => {
  // 1. Provision staff accounts for PHARMACIST, WAREHOUSE_MANAGER, SUPPLIER, DELIVERY_PARTNER
  const staffPayload = (name: string, email: string, role: string, phone: string) => ({
    method: 'POST',
    token: adminToken,
    body: { name, email, password: 'StaffSecurePass123!', phone, role },
  });

  const pharRes = await req('/api/users/staff', staffPayload('Dr. Priya', 'pharm@apothecary.test', 'PHARMACIST', '+1-555-0201'));
  assert.equal(pharRes.status, 201);
  const whRes = await req('/api/users/staff', staffPayload('Marcus Vance', 'wh@apothecary.test', 'WAREHOUSE_MANAGER', '+1-555-0202'));
  assert.equal(whRes.status, 201);
  const delRes = await req('/api/users/staff', staffPayload('Devon Brooks', 'driver@apothecary.test', 'DELIVERY_PARTNER', '+1-555-0203'));
  assert.equal(delRes.status, 201);
  const supUserRes = await req('/api/users/staff', staffPayload('Supplier Rep', 'suprep@apothecary.test', 'SUPPLIER', '+1-555-0204'));
  assert.equal(supUserRes.status, 201);

  const pharmToken = (await req('/api/users/login', { method: 'POST', body: { email: 'pharm@apothecary.test', password: 'StaffSecurePass123!' } })).data.token;
  const whToken = (await req('/api/users/login', { method: 'POST', body: { email: 'wh@apothecary.test', password: 'StaffSecurePass123!' } })).data.token;
  const driverToken = (await req('/api/users/login', { method: 'POST', body: { email: 'driver@apothecary.test', password: 'StaffSecurePass123!' } })).data.token;
  const supToken = (await req('/api/users/login', { method: 'POST', body: { email: 'suprep@apothecary.test', password: 'StaffSecurePass123!' } })).data.token;

  // 2. Supplier onboarding -> unverified PO blocked (403) -> verify APPROVED -> PR -> PO -> Receive (damaged excluded)
  const supCreate = await req('/api/suppliers', {
    method: 'POST',
    token: adminToken,
    body: {
      companyName: 'Vanguard Pharma Distributors',
      contactPerson: 'Elena Rostova',
      email: 'orders@vanguardpharma.test',
      phone: '+1-555-0300',
      address: '800 BioPark Blvd',
      licenseNumber: 'DEA-DIST-9988',
      medicinesSupplied: ['Acetaminophen'],
      userId: supUserRes.data.id,
    },
  });
  assert.equal(supCreate.status, 201);
  const supplierId = supCreate.data.id;

  const warehouses = await req('/api/warehouses', { token: whToken });
  assert.equal(warehouses.status, 200);
  const wh1Id = warehouses.data[0].id;

  const blockedPo = await req('/api/procurement/orders', {
    method: 'POST',
    token: adminToken,
    body: {
      supplierId,
      warehouseId: wh1Id,
      expectedDeliveryDate: '2027-08-01',
      items: [{ medicineId: 5, orderedQty: 50, unitCost: 8.5 }],
    },
  });
  assert.equal(blockedPo.status, 403);

  const verifySup = await req(`/api/suppliers/${supplierId}/verify`, {
    method: 'PUT',
    token: adminToken,
    body: { status: 'APPROVED', remarks: 'GMP & DEA license validated' },
  });
  assert.equal(verifySup.status, 200);
  assert.equal(verifySup.data.verificationStatus, 'APPROVED');

  const prCreate = await req('/api/procurement/requests', {
    method: 'POST',
    token: whToken,
    body: { medicineId: 5, warehouseId: wh1Id, requestedQty: 50, requiredDeliveryDate: '2027-08-01', notes: 'QA restock' },
  });
  assert.equal(prCreate.status, 201);

  const poCreate = await req('/api/procurement/orders', {
    method: 'POST',
    token: adminToken,
    body: {
      supplierId,
      warehouseId: wh1Id,
      expectedDeliveryDate: '2027-08-01',
      purchaseRequestId: prCreate.data.id,
      items: [{ medicineId: 5, orderedQty: 50, unitCost: 8.5 }],
    },
  });
  assert.equal(poCreate.status, 201);
  const poId = poCreate.data.id;
  const poItemId = poCreate.data.items[0].id;

  const poApprove = await req(`/api/procurement/orders/${poId}/status`, {
    method: 'PUT',
    token: adminToken,
    body: { status: 'APPROVED' },
  });
  assert.equal(poApprove.status, 200);

  const poAck = await req(`/api/procurement/orders/${poId}/ack`, {
    method: 'PUT',
    token: supToken,
    body: { ackStatus: 'DISPATCHED', dispatchInfo: 'Air-chilled pallet A12' },
  });
  assert.equal(poAck.status, 200);
  assert.equal(poAck.data.supplier_ack_status, 'DISPATCHED');

  const med5BeforeReceive = (await req('/api/medicines/5')).data.availableQuantity;
  const poReceive = await req('/api/warehouses/receive-po', {
    method: 'POST',
    token: whToken,
    body: {
      poId,
      poItemId,
      receivedQty: 50,
      damagedQty: 4,
      batchNumber: 'PO-BCH-777',
      manufacturingDate: '2026-06-01',
      expiryDate: '2028-12-31',
      qualityPassed: true,
    },
  });
  assert.equal(poReceive.status, 200);
  assert.equal(poReceive.data.acceptedQty, 46);
  assert.equal(poReceive.data.damagedQty, 4);

  const med5AfterReceive = (await req('/api/medicines/5')).data.availableQuantity;
  assert.equal(med5AfterReceive, med5BeforeReceive + 46);

  // 3. Warehouse Transfer conserving total physical stock across hubs
  const batchesRes = await req('/api/warehouses/batches', { token: whToken });
  const receivedBatch = batchesRes.data.find((b: any) => b.batchNumber === 'PO-BCH-777');
  assert.ok(receivedBatch);
  const destWh = warehouses.data.find((w: any) => w.code !== receivedBatch.warehouseLocation);
  assert.ok(destWh);

  const trfCreate = await req('/api/warehouses/transfers', {
    method: 'POST',
    token: whToken,
    body: { sourceBatchId: receivedBatch.id, destWarehouse: destWh.code, quantity: 16 },
  });
  assert.equal(trfCreate.status, 201);

  const trfDispatch = await req(`/api/warehouses/transfers/${trfCreate.data.id}/dispatch`, { method: 'PUT', token: whToken });
  assert.equal(trfDispatch.status, 200);
  assert.equal(trfDispatch.data.status, 'DISPATCHED');

  const trfReceive = await req(`/api/warehouses/transfers/${trfCreate.data.id}/receive`, { method: 'PUT', token: whToken });
  assert.equal(trfReceive.status, 200);
  assert.equal(trfReceive.data.status, 'RECEIVED');

  // Total available across vaults stays equal after roundtrip transfer
  const med5AfterTransfer = (await req('/api/medicines/5')).data.availableQuantity;
  assert.equal(med5AfterTransfer, med5AfterReceive);

  // 4. Recall Quarantine & Expiry Report
  const recallMed = await req('/api/medicines', {
    method: 'POST',
    token: adminToken,
    body: {
      name: 'Recall Test Vial',
      genericName: 'Recall Compound',
      brand: 'QA Recall',
      category: 'Endocrinology',
      description: 'Compound for recall isolation test',
      manufacturer: 'QA Labs',
      unitPrice: 40,
      prescriptionRequired: false,
      initialBatch: {
        batchNumber: 'RCL-BCH-01',
        expiryDate: '2028-09-01',
        quantity: 20,
        warehouseLocation: warehouses.data[0].code,
      },
    },
  });
  assert.equal(recallMed.status, 201);
  const recallBatchId = recallMed.data.batches[0].id;

  const recallInit = await req('/api/recalls', {
    method: 'POST',
    token: whToken,
    body: { batchId: recallBatchId, severity: 'CLASS_I', reason: 'Packaging integrity deviation' },
  });
  assert.equal(recallInit.status, 201);

  const recalledOrder = await req('/api/orders', {
    method: 'POST',
    token: customerToken,
    body: {
      idempotencyKey: 'idem-recalled-block',
      items: [{ medicineId: recallMed.data.id, quantity: 1 }],
      deliveryAddress: {
        recipientName: 'Customer One',
        phone: '555-0100',
        line1: '100 Main St',
        city: 'Austin',
        state: 'TX',
        postalCode: '78701',
      },
    },
  });
  assert.equal(recalledOrder.status, 409);

  const expiryReport = await req('/api/warehouses/expiry-report', { token: whToken });
  assert.equal(expiryReport.status, 200);
  assert.ok(Array.isArray(expiryReport.data.expired));
  assert.ok(Array.isArray(expiryReport.data.within30Days));
  assert.ok(Array.isArray(expiryReport.data.within60Days));
  assert.ok(Array.isArray(expiryReport.data.within90Days));

  // 5. Pharmacist Rx Review -> RESUBMISSION_REQUIRED blocks PROCESSING (409) -> Resubmit -> APPROVED -> Delivery -> Return
  const rxOrder = await req('/api/orders', {
    method: 'POST',
    token: customerToken,
    body: {
      idempotencyKey: 'idem-rx-workflow-1',
      items: [{ medicineId: 1, quantity: 1 }],
      prescriptionFileName: 'blurry-rx.jpg',
      deliveryAddress: {
        recipientName: 'Customer One',
        phone: '555-0100',
        line1: '100 Main St',
        city: 'Austin',
        state: 'TX',
        postalCode: '78701',
      },
    },
  });
  assert.equal(rxOrder.status, 201);
  const rxOrderId = rxOrder.data.id;

  const rxPay = await req('/api/payments', {
    method: 'POST',
    token: customerToken,
    body: { orderId: rxOrderId, method: 'UPI', accountHint: 'cust@upi' },
  });
  assert.equal(rxPay.status, 200);

  const rxResubReq = await req(`/api/orders/${rxOrderId}/verify-rx`, {
    method: 'PUT',
    token: pharmToken,
    body: { decision: 'RESUBMISSION_REQUIRED', remarks: 'Prescriber signature cropped' },
  });
  assert.equal(rxResubReq.status, 200);
  assert.equal(rxResubReq.data.prescriptionStatus, 'RESUBMISSION_REQUIRED');

  const blockedProcessing = await req(`/api/orders/${rxOrderId}/status`, {
    method: 'PUT',
    token: whToken,
    body: { status: 'PROCESSING' },
  });
  assert.equal(blockedProcessing.status, 409);

  const resubmitted = await req(`/api/orders/${rxOrderId}/resubmit-rx`, {
    method: 'PUT',
    token: customerToken,
    body: { prescriptionFileName: 'clear-signed-rx.pdf' },
  });
  assert.equal(resubmitted.status, 200);
  assert.equal(resubmitted.data.prescriptionStatus, 'PENDING');

  const rxApproved = await req(`/api/orders/${rxOrderId}/verify-rx`, {
    method: 'PUT',
    token: pharmToken,
    body: { decision: 'APPROVED', remarks: 'Clear PDF verified' },
  });
  assert.equal(rxApproved.status, 200);
  assert.equal(rxApproved.data.prescriptionStatus, 'APPROVED');

  const processingOk = await req(`/api/orders/${rxOrderId}/status`, {
    method: 'PUT',
    token: whToken,
    body: { status: 'PROCESSING' },
  });
  assert.equal(processingOk.status, 200);

  // Delivery shipment create, partner assign, progress to DELIVERED
  const shipmentCreate = await req('/api/deliveries', {
    method: 'POST',
    token: whToken,
    body: { orderId: rxOrderId, deliveryPartnerId: delRes.data.id, packageDetails: 'Insulated Rx Box' },
  });
  assert.equal(shipmentCreate.status, 201);
  const shipId = shipmentCreate.data.id;

  const shipDeliver = await req(`/api/deliveries/${shipId}/status`, {
    method: 'PUT',
    token: driverToken,
    body: { status: 'DELIVERED', proofOfDelivery: 'Signed by Customer One at porch' },
  });
  assert.equal(shipDeliver.status, 200);
  assert.equal(shipDeliver.data.status, 'DELIVERED');

  // Customer Return Request for delivered item
  const returnReq = await req('/api/returns', {
    method: 'POST',
    token: customerToken,
    body: { orderId: rxOrderId, medicineId: 1, quantity: 1, reason: 'Outer blister foil slightly torn' },
  });
  assert.equal(returnReq.status, 201);
  assert.equal(returnReq.data.status, 'REQUESTED');

  // CSV Report, Notifications & Audit Logs
  const csvRes = await fetch(`${baseUrl}/api/admin/reports/inventory?format=csv`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(csvRes.status, 200);
  const csvBody = await csvRes.text();
  assert.ok(csvBody.includes('medicine_name') || csvBody.includes('name'));

  const notifs = await req('/api/notifications', { token: customerToken });
  assert.equal(notifs.status, 200);
  assert.ok(Array.isArray(notifs.data) && notifs.data.length > 0);

  const audits = await req('/api/admin/audit-logs', { token: adminToken });
  assert.equal(audits.status, 200);
  assert.ok(Array.isArray(audits.data) && audits.data.length > 0);
});
