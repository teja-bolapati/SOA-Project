import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  hashPassword,
  logAudit,
  optionalAuth,
  requireAuth,
  requireRole,
  signToken,
  verifyPassword,
  type AuthenticatedRequest,
  type UserRole,
} from './server/auth.ts';
import { db, initSchema, runInTransaction, seedInitialData } from './server/db.ts';
import { openApiSpec } from './server/openapi.ts';
import { generateReportData, getAdminAnalytics } from './server/services/analyticsService.ts';
import {
  assignDeliveryPartner,
  createShipment,
  listShipments,
  updateShipmentStatus,
  type ShipmentStatus,
} from './server/services/deliveryService.ts';
import {
  ApiError,
  confirmByReservationId,
  getMedicineById,
  listMedicines,
  releaseByReservationId,
  reserveMedicineStandalone,
} from './server/services/medicineService.ts';
import { listNotificationsForUser, markNotificationRead } from './server/services/notificationService.ts';
import {
  advanceOrderStatus,
  cancelOrderSaga,
  createReturnRequest,
  formatOrder,
  placeOrderSaga,
  resubmitPrescription,
  reviewOrderPrescription,
} from './server/services/orderService.ts';
import { processPayment, refundPayment, type PaymentMethod } from './server/services/paymentService.ts';
import {
  createPurchaseOrder,
  createPurchaseRequest,
  createSupplier,
  listPurchaseOrders,
  listPurchaseRequests,
  listSuppliers,
  updatePurchaseOrderStatus,
  updateSupplierPoAck,
  verifySupplier,
} from './server/services/supplierService.ts';
import {
  createTransfer,
  createWarehouse,
  getExpiryReport,
  initiateRecall,
  listRecalls,
  listTransfers,
  listWarehouses,
  progressTransfer,
  receivePurchaseOrderItem,
  resolveRecall,
  updateBatchQualityStatus,
} from './server/services/warehouseService.ts';

dotenv.config();

initSchema();
seedInitialData();

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '5mb' }));

  // Gateway CORS
  app.use((req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    const host = req.headers.host;
    const appUrl = process.env.APP_URL;
    const isAllowed =
      !origin ||
      origin.includes('localhost') ||
      origin.includes('127.0.0.1') ||
      (host && origin.includes(host)) ||
      (appUrl && origin.startsWith(appUrl));

    if (origin && isAllowed) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Idempotency-Key');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Gateway rate limiter
  const rateBucket = new Map<string, { count: number; resetAt: number }>();
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip || 'local'}:${req.path.startsWith('/users/login') ? 'auth' : 'api'}`;
    const limit = req.path.startsWith('/users/login') ? 40 : 400;
    const now = Date.now();
    const entry = rateBucket.get(key);
    if (!entry || entry.resetAt < now) {
      rateBucket.set(key, { count: 1, resetAt: now + 60_000 });
    } else {
      entry.count += 1;
      if (entry.count > limit) {
        res.status(429).json({ error: 'Rate limit exceeded. Please wait before retrying.' });
        return;
      }
    }
    next();
  });

  // =========================================================================
  // GATEWAY & EUREKA DISCOVERY HEALTH ENDPOINTS
  // =========================================================================
  app.get('/api/health', (_req, res) => {
    try {
      db.prepare('SELECT 1').get();
      res.json({
        status: 'UP',
        gateway: 'API-GATEWAY:3000',
        database: 'CONNECTED',
        timestamp: new Date().toISOString(),
      });
    } catch (err: any) {
      res.status(500).json({ status: 'DOWN', error: err.message });
    }
  });

  app.get('/api/openapi.json', (_req, res) => {
    res.json(openApiSpec);
  });

  app.get('/api/discovery/services', (_req, res) => {
    res.json({
      registry: 'EUREKA-DISCOVERY-SERVER',
      status: 'UP',
      services: [
        { name: 'API-GATEWAY', routePrefix: '/api/**', port: 8080, runtimePort: 3000, status: 'UP' },
        { name: 'USER-SERVICE', routePrefix: '/api/users/**', port: 8081, runtimePort: 3000, status: 'UP' },
        { name: 'MEDICINE-SERVICE', routePrefix: '/api/medicines/**', port: 8082, runtimePort: 3000, status: 'UP' },
        { name: 'ORDER-SERVICE', routePrefix: '/api/orders/**', port: 8083, runtimePort: 3000, status: 'UP' },
        { name: 'PAYMENT-SERVICE', routePrefix: '/api/payments/**', port: 8084, runtimePort: 3000, status: 'UP' },
        { name: 'SUPPLIER-SERVICE', routePrefix: '/api/suppliers/**, /api/procurement/**', port: 8085, runtimePort: 3000, status: 'UP' },
        { name: 'WAREHOUSE-SERVICE', routePrefix: '/api/warehouses/**, /api/recalls/**', port: 8086, runtimePort: 3000, status: 'UP' },
        { name: 'DELIVERY-SERVICE', routePrefix: '/api/deliveries/**', port: 8087, runtimePort: 3000, status: 'UP' },
      ],
    });
  });

  // =========================================================================
  // USER SERVICE (/api/users/**)
  // =========================================================================
  app.get('/api/users/admin-status', (_req, res) => {
    const adminRow = db.prepare(`SELECT COUNT(*) as cnt FROM users WHERE role = 'ADMIN'`).get() as { cnt: number };
    const hasEnvPasscode = Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
    res.json({
      adminClaimed: adminRow.cnt > 0,
      envPasscodeConfigured: hasEnvPasscode,
    });
  });

  app.post('/api/users/bootstrap-admin', (req, res, next) => {
    try {
      const { name, email, password, passcode } = req.body || {};
      const configuredPasscode = process.env.ADMIN_PASSCODE?.trim();

      if (configuredPasscode && passcode !== configuredPasscode) {
        throw new ApiError(403, 'Invalid server administrator passcode.');
      }
      if (!name || typeof name !== 'string' || name.trim().length < 2) {
        throw new ApiError(400, 'Administrator name is required.');
      }
      if (!email || typeof email !== 'string' || !email.includes('@')) {
        throw new ApiError(400, 'Valid email address is required.');
      }
      if (!password || typeof password !== 'string' || password.length < 8) {
        throw new ApiError(400, 'Password must be at least 8 characters.');
      }

      const normalizedEmail = email.trim().toLowerCase();
      const result = runInTransaction(() => {
        const existingAdmin = db.prepare(`SELECT id FROM users WHERE role = 'ADMIN' LIMIT 1`).get();
        if (existingAdmin && !configuredPasscode) {
          throw new ApiError(409, 'Initial administrator account has already been claimed. Please sign in.');
        }
        const existingEmail = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
        if (existingEmail) {
          throw new ApiError(409, 'An account with this email already exists.');
        }

        const hash = hashPassword(password);
        const ins = db
          .prepare(
            `INSERT INTO users (name, email, password_hash, role, phone, active)
             VALUES (?, ?, ?, 'ADMIN', '', 1)`
          )
          .run(name.trim(), normalizedEmail, hash);

        const userId = Number(ins.lastInsertRowid);
        return { id: userId, name: name.trim(), email: normalizedEmail, role: 'ADMIN' as UserRole };
      });

      const token = signToken({
        userId: result.id,
        email: result.email,
        role: result.role,
        name: result.name,
      });

      logAudit({ id: result.id, email: result.email, role: result.role }, 'ADMIN_BOOTSTRAP', 'USER', result.id, 'Initial admin claimed');

      res.status(201).json({
        token,
        user: {
          id: result.id,
          name: result.name,
          email: result.email,
          role: result.role,
          phone: '',
          savedAddresses: [],
        },
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/users/register', (req, res, next) => {
    try {
      const { name, email, password, phone } = req.body || {};
      if (!name || typeof name !== 'string' || name.trim().length < 2) {
        throw new ApiError(400, 'Full name must be at least 2 characters.');
      }
      if (!email || typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        throw new ApiError(400, 'Valid email address is required.');
      }
      if (!password || typeof password !== 'string' || password.length < 8) {
        throw new ApiError(400, 'Password must be at least 8 characters.');
      }
      const normalizedPhone = (phone || '').toString().trim();
      if (!normalizedPhone || normalizedPhone.length < 7) {
        throw new ApiError(400, 'A valid phone number is required.');
      }

      const normalizedEmail = email.trim().toLowerCase();
      const existingEmail = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
      if (existingEmail) {
        throw new ApiError(409, 'An account with this email already exists.');
      }
      const existingPhone = db.prepare(`SELECT id FROM users WHERE phone = ? AND phone != ''`).get(normalizedPhone);
      if (existingPhone) {
        throw new ApiError(409, 'An account with this phone number already exists.');
      }

      const hash = hashPassword(password);
      const ins = db
        .prepare(
          `INSERT INTO users (name, email, password_hash, role, phone, active)
           VALUES (?, ?, ?, 'CUSTOMER', ?, 1)`
        )
        .run(name.trim(), normalizedEmail, hash, normalizedPhone);

      const userId = Number(ins.lastInsertRowid);
      const token = signToken({
        userId,
        email: normalizedEmail,
        role: 'CUSTOMER',
        name: name.trim(),
      });

      logAudit({ id: userId, email: normalizedEmail, role: 'CUSTOMER' }, 'REGISTER', 'USER', userId);

      res.status(201).json({
        token,
        user: {
          id: userId,
          name: name.trim(),
          email: normalizedEmail,
          role: 'CUSTOMER',
          phone: normalizedPhone,
          savedAddresses: [],
        },
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/users/login', (req, res, next) => {
    try {
      const { email, password } = req.body || {};
      if (!email || !password) {
        throw new ApiError(400, 'Email and password are required.');
      }
      const normalizedEmail = String(email).trim().toLowerCase();
      const user = db.prepare('SELECT * FROM users WHERE email = ?').get(normalizedEmail) as any;

      if (!user || !verifyPassword(String(password), user.password_hash)) {
        logAudit({ id: user?.id ?? null, email: normalizedEmail, role: user?.role || 'UNKNOWN' }, 'LOGIN_FAILED', 'USER', user?.id ?? 0, 'Invalid credentials');
        throw new ApiError(401, 'Invalid email or password.');
      }
      if (user.active !== 1) {
        throw new ApiError(403, 'This account has been deactivated by an administrator.');
      }

      const token = signToken({
        userId: user.id,
        email: user.email,
        role: user.role,
        name: user.name,
      });

      let savedAddresses = [];
      try {
        savedAddresses = JSON.parse(user.saved_addresses_json || '[]');
      } catch {
        savedAddresses = [];
      }

      logAudit({ id: user.id, email: user.email, role: user.role }, 'LOGIN', 'USER', user.id);

      res.json({
        token,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          phone: user.phone || '',
          savedAddresses,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/users/staff', requireAuth, requireRole('ADMIN'), (req: AuthenticatedRequest, res, next) => {
    try {
      const { name, email, password, phone, role, supplierId } = req.body || {};
      const validRoles: UserRole[] = ['ADMIN', 'CUSTOMER', 'PHARMACIST', 'WAREHOUSE_MANAGER', 'SUPPLIER', 'DELIVERY_PARTNER'];
      if (!validRoles.includes(role)) throw new ApiError(400, 'Invalid role.');
      if (!name || !email || !password || String(password).length < 8) {
        throw new ApiError(400, 'Name, valid email, and password (min 8 chars) are required.');
      }
      const normalizedEmail = String(email).trim().toLowerCase();
      if (db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail)) {
        throw new ApiError(409, 'User with this email already exists.');
      }

      const hash = hashPassword(String(password));
      const ins = db
        .prepare(
          `INSERT INTO users (name, email, password_hash, role, phone, active) VALUES (?, ?, ?, ?, ?, 1)`
        )
        .run(String(name).trim(), normalizedEmail, hash, role, String(phone || '').trim());

      const newUserId = Number(ins.lastInsertRowid);
      if (role === 'SUPPLIER' && supplierId) {
        db.prepare('UPDATE suppliers SET user_id = ? WHERE id = ?').run(newUserId, Number(supplierId));
      }

      logAudit({ id: req.user!.userId, email: req.user!.email, role: req.user!.role }, 'CREATE_STAFF_USER', 'USER', newUserId, `Role: ${role}`);

      res.status(201).json({
        id: newUserId,
        name: String(name).trim(),
        email: normalizedEmail,
        role,
        phone: String(phone || '').trim(),
        active: true,
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/users/profile', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const user = db
        .prepare('SELECT id, name, email, role, phone, saved_addresses_json, active, created_at FROM users WHERE id = ?')
        .get(req.user!.userId) as any;
      if (!user) throw new ApiError(404, 'User not found.');
      res.json({
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        phone: user.phone || '',
        savedAddresses: JSON.parse(user.saved_addresses_json || '[]'),
        active: user.active === 1,
        createdAt: user.created_at,
      });
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/users/profile', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const { name, phone, savedAddresses } = req.body || {};
      const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.userId) as any;
      if (!existing) throw new ApiError(404, 'User not found.');

      const nextName = typeof name === 'string' && name.trim().length >= 2 ? name.trim() : existing.name;
      const nextPhone = typeof phone === 'string' ? phone.trim() : existing.phone;
      const nextAddressesJson = Array.isArray(savedAddresses)
        ? JSON.stringify(savedAddresses)
        : existing.saved_addresses_json;

      db.prepare('UPDATE users SET name = ?, phone = ?, saved_addresses_json = ? WHERE id = ?').run(
        nextName,
        nextPhone,
        nextAddressesJson,
        req.user!.userId
      );

      logAudit({ id: req.user!.userId, email: req.user!.email, role: req.user!.role }, 'UPDATE_PROFILE', 'USER', req.user!.userId);

      res.json({
        id: existing.id,
        name: nextName,
        email: existing.email,
        role: existing.role,
        phone: nextPhone,
        savedAddresses: JSON.parse(nextAddressesJson),
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/users', requireAuth, requireRole('ADMIN'), (req, res) => {
    const { search, role } = req.query as Record<string, string>;
    let sql = 'SELECT id, name, email, role, phone, active, created_at FROM users WHERE 1=1';
    const params: any[] = [];
    if (role && role !== 'ALL') {
      sql += ' AND role = ?';
      params.push(role);
    }
    if (search && search.trim()) {
      sql += ' AND (name LIKE ? OR email LIKE ?)';
      params.push(`%${search.trim()}%`, `%${search.trim()}%`);
    }
    sql += ' ORDER BY id ASC';
    const rows = db.prepare(sql).all(...params) as any[];
    res.json(
      rows.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        phone: u.phone || '',
        active: u.active === 1,
        createdAt: u.created_at,
      }))
    );
  });

  app.get('/api/users/:id/activity', requireAuth, requireRole('ADMIN'), (req, res) => {
    const rows = db
      .prepare('SELECT * FROM audit_logs WHERE actor_id = ? ORDER BY id DESC LIMIT 30')
      .all(Number(req.params.id));
    res.json(rows);
  });

  app.get('/api/users/:id', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const targetId = Number(req.params.id);
      if (req.user!.role !== 'ADMIN' && req.user!.userId !== targetId) {
        throw new ApiError(403, 'Forbidden.');
      }
      const user = db
        .prepare('SELECT id, name, email, role, phone, saved_addresses_json, active, created_at FROM users WHERE id = ?')
        .get(targetId) as any;
      if (!user) throw new ApiError(404, 'User not found.');
      res.json({
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        phone: user.phone || '',
        savedAddresses: JSON.parse(user.saved_addresses_json || '[]'),
        active: user.active === 1,
        createdAt: user.created_at,
      });
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/users/:id/role', requireAuth, requireRole('ADMIN'), (req: AuthenticatedRequest, res, next) => {
    try {
      const targetId = Number(req.params.id);
      const { role } = req.body || {};
      const validRoles: UserRole[] = ['ADMIN', 'CUSTOMER', 'PHARMACIST', 'WAREHOUSE_MANAGER', 'SUPPLIER', 'DELIVERY_PARTNER'];
      if (!validRoles.includes(role)) {
        throw new ApiError(400, 'Invalid role.');
      }
      const upd = db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, targetId);
      if (upd.changes === 0) throw new ApiError(404, 'User not found.');
      logAudit({ id: req.user!.userId, email: req.user!.email, role: req.user!.role }, 'UPDATE_ROLE', 'USER', targetId, `New role: ${role}`);
      res.json({ id: targetId, role });
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/users/:id/status', requireAuth, requireRole('ADMIN'), (req: AuthenticatedRequest, res, next) => {
    try {
      const targetId = Number(req.params.id);
      if (targetId === req.user!.userId) {
        throw new ApiError(400, 'Administrators cannot deactivate their own active account.');
      }
      const { active } = req.body || {};
      const upd = db.prepare('UPDATE users SET active = ? WHERE id = ?').run(active ? 1 : 0, targetId);
      if (upd.changes === 0) throw new ApiError(404, 'User not found.');
      logAudit({ id: req.user!.userId, email: req.user!.email, role: req.user!.role }, 'UPDATE_USER_STATUS', 'USER', targetId, `Active: ${Boolean(active)}`);
      res.json({ id: targetId, active: Boolean(active) });
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // MEDICINE SERVICE (/api/medicines/**)
  // =========================================================================
  app.get('/api/medicines', optionalAuth, (req: AuthenticatedRequest, res) => {
    const { search, category, rx, stockStatus, includeInactive } = req.query as Record<string, string>;
    const isStaff = Boolean(req.user && ['ADMIN', 'WAREHOUSE_MANAGER', 'PHARMACIST'].includes(req.user.role));
    res.json(
      listMedicines({
        search,
        category,
        rx,
        stockStatus,
        includeInactive: isStaff && includeInactive === 'true',
        includeBatches: isStaff,
      })
    );
  });

  app.get('/api/medicines/search', optionalAuth, (req: AuthenticatedRequest, res) => {
    const { q, category, rx } = req.query as Record<string, string>;
    const isStaff = Boolean(req.user && ['ADMIN', 'WAREHOUSE_MANAGER', 'PHARMACIST'].includes(req.user.role));
    res.json(listMedicines({ search: q, category, rx, includeBatches: isStaff }));
  });

  app.get('/api/medicines/:id', optionalAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const isStaff = Boolean(req.user && ['ADMIN', 'WAREHOUSE_MANAGER', 'PHARMACIST'].includes(req.user.role));
      res.json(getMedicineById(Number(req.params.id), isStaff));
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/medicines/:id/stock', requireAuth, requireRole('ADMIN', 'WAREHOUSE_MANAGER', 'PHARMACIST'), (req, res, next) => {
    try {
      const med = getMedicineById(Number(req.params.id), true);
      res.json({
        medicineId: med.id,
        name: med.name,
        totalQuantity: med.totalQuantity,
        reservedQuantity: med.reservedQuantity,
        availableQuantity: med.availableQuantity,
        expiredQuantity: med.expiredQuantity,
        stockStatus: med.stockStatus,
        batches: med.batches,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/medicines', requireAuth, requireRole('ADMIN', 'WAREHOUSE_MANAGER'), (req: AuthenticatedRequest, res, next) => {
    try {
      const {
        name,
        genericName,
        brand,
        category,
        description,
        manufacturer,
        dosagePackaging,
        unitPrice,
        minStockLevel,
        prescriptionRequired,
        imageUrl,
        initialBatch,
      } = req.body || {};

      if (!name || !genericName || !brand || !category || !manufacturer || Number(unitPrice) <= 0) {
        throw new ApiError(400, 'Name, generic name, brand, category, manufacturer, and positive price are required.');
      }

      const safeImage =
        typeof imageUrl === 'string' && imageUrl.startsWith('/src/assets/images/')
          ? imageUrl
          : '/src/assets/images/med_cardiac_tablets_1795870817998.jpg';

      const createdId = runInTransaction(() => {
        const ins = db
          .prepare(
            `INSERT INTO medicines (
              name, generic_name, brand, category, description, manufacturer,
              dosage_packaging, unit_price, min_stock_level, prescription_required, image_url
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            String(name).trim(),
            String(genericName).trim(),
            String(brand).trim(),
            String(category).trim(),
            String(description || '').trim(),
            String(manufacturer).trim(),
            String(dosagePackaging || '30 Units · Clinical Pack').trim(),
            Number(unitPrice),
            Number(minStockLevel || 20),
            prescriptionRequired ? 1 : 0,
            safeImage
          );
        const medId = Number(ins.lastInsertRowid);

        if (initialBatch && Number(initialBatch.quantity) > 0) {
          const bIns = db
            .prepare(
              `INSERT INTO medicine_batches (
                medicine_id, batch_number, manufacturing_date, expiry_date,
                total_quantity, reserved_quantity, warehouse_location, quality_status
              ) VALUES (?, ?, ?, ?, ?, 0, ?, 'APPROVED')`
            )
            .run(
              medId,
              String(initialBatch.batchNumber || `BCH-${medId}-${Date.now().toString().slice(-4)}`),
              String(initialBatch.manufacturingDate || new Date().toISOString().slice(0, 10)),
              String(initialBatch.expiryDate || '2028-01-01'),
              Number(initialBatch.quantity),
              String(initialBatch.warehouseLocation || 'WH-CENTRAL-C1')
            );
          db.prepare(
            `INSERT INTO inventory_movements (medicine_id, batch_id, movement_type, quantity_delta, warehouse_location, reference_id, actor_email, reason_code, note)
             VALUES (?, ?, 'RECEIVE', ?, ?, 'NEW-MEDICINE', ?, 'INITIAL_RECEIPT', 'Initial batch received on catalog creation')`
          ).run(
            medId,
            Number(bIns.lastInsertRowid),
            Number(initialBatch.quantity),
            String(initialBatch.warehouseLocation || 'WH-CENTRAL-C1'),
            req.user!.email
          );
        }

        return medId;
      });

      logAudit({ id: req.user!.userId, email: req.user!.email, role: req.user!.role }, 'CREATE_MEDICINE', 'MEDICINE', createdId, name);
      res.status(201).json(getMedicineById(createdId, true));
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/medicines/:id', requireAuth, requireRole('ADMIN', 'WAREHOUSE_MANAGER'), (req: AuthenticatedRequest, res, next) => {
    try {
      const medId = Number(req.params.id);
      const existing = db.prepare('SELECT * FROM medicines WHERE id = ?').get(medId) as any;
      if (!existing) throw new ApiError(404, 'Medicine not found.');

      const {
        name,
        genericName,
        brand,
        category,
        description,
        manufacturer,
        dosagePackaging,
        unitPrice,
        minStockLevel,
        prescriptionRequired,
        imageUrl,
        active,
      } = req.body || {};

      const safeImage =
        typeof imageUrl === 'string' && imageUrl.startsWith('/src/assets/images/')
          ? imageUrl
          : existing.image_url;

      db.prepare(
        `UPDATE medicines SET
          name = ?, generic_name = ?, brand = ?, category = ?, description = ?,
          manufacturer = ?, dosage_packaging = ?, unit_price = ?, min_stock_level = ?,
          prescription_required = ?, image_url = ?, active = ?, version = version + 1
         WHERE id = ?`
      ).run(
        name ?? existing.name,
        genericName ?? existing.generic_name,
        brand ?? existing.brand,
        category ?? existing.category,
        description ?? existing.description,
        manufacturer ?? existing.manufacturer,
        dosagePackaging ?? existing.dosage_packaging,
        unitPrice !== undefined ? Number(unitPrice) : existing.unit_price,
        minStockLevel !== undefined ? Number(minStockLevel) : existing.min_stock_level,
        prescriptionRequired !== undefined ? (prescriptionRequired ? 1 : 0) : existing.prescription_required,
        safeImage,
        active !== undefined ? (active ? 1 : 0) : existing.active,
        medId
      );

      logAudit({ id: req.user!.userId, email: req.user!.email, role: req.user!.role }, 'UPDATE_MEDICINE', 'MEDICINE', medId);
      res.json(getMedicineById(medId, true));
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/medicines/:id', requireAuth, requireRole('ADMIN'), (req: AuthenticatedRequest, res, next) => {
    try {
      const medId = Number(req.params.id);
      const activeOrderRefs = db
        .prepare('SELECT COUNT(*) as cnt FROM order_items WHERE medicine_id = ?')
        .get(medId) as { cnt: number };
      if (activeOrderRefs.cnt > 0) {
        db.prepare('UPDATE medicines SET active = 0 WHERE id = ?').run(medId);
        logAudit({ id: req.user!.userId, email: req.user!.email, role: req.user!.role }, 'DEACTIVATE_MEDICINE', 'MEDICINE', medId, 'Archived');
        res.json({ deleted: false, deactivated: true, message: 'Medicine archived (existing order history preserved).' });
        return;
      }
      const del = db.prepare('DELETE FROM medicines WHERE id = ?').run(medId);
      if (del.changes === 0) throw new ApiError(404, 'Medicine not found.');
      logAudit({ id: req.user!.userId, email: req.user!.email, role: req.user!.role }, 'DELETE_MEDICINE', 'MEDICINE', medId);
      res.json({ deleted: true });
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/medicines/:id/stock', requireAuth, requireRole('ADMIN', 'WAREHOUSE_MANAGER'), (req: AuthenticatedRequest, res, next) => {
    try {
      const medId = Number(req.params.id);
      const { batchId, batchNumber, manufacturingDate, expiryDate, quantityDelta, warehouseLocation, reasonCode, note } = req.body || {};

      runInTransaction(() => {
        const med = db.prepare('SELECT id, name FROM medicines WHERE id = ?').get(medId) as any;
        if (!med) throw new ApiError(404, 'Medicine not found.');

        if (batchId) {
          const batch = db.prepare('SELECT * FROM medicine_batches WHERE id = ? AND medicine_id = ?').get(Number(batchId), medId) as any;
          if (!batch) throw new ApiError(404, 'Batch not found.');
          const delta = Number(quantityDelta);
          if (!Number.isInteger(delta) || delta === 0) throw new ApiError(400, 'Non-zero integer quantityDelta required.');
          const validReasons = ['DAMAGED_STOCK', 'EXPIRED_STOCK', 'STOCK_DISCREPANCY', 'QUALITY_REJECTION', 'MANUAL_CORRECTION'];
          const reason = validReasons.includes(reasonCode) ? reasonCode : 'MANUAL_CORRECTION';
          const nextTotal = batch.total_quantity + delta;
          if (nextTotal < batch.reserved_quantity || nextTotal < 0) {
            throw new ApiError(409, `Cannot reduce batch below reserved quantity (${batch.reserved_quantity}).`);
          }
          db.prepare('UPDATE medicine_batches SET total_quantity = ?, version = version + 1 WHERE id = ?').run(nextTotal, batch.id);
          db.prepare(
            `INSERT INTO inventory_movements (medicine_id, batch_id, movement_type, quantity_delta, warehouse_location, reference_id, actor_email, reason_code, note)
             VALUES (?, ?, 'ADJUST', ?, ?, ?, ?, ?, ?)`
          ).run(medId, batch.id, delta, batch.warehouse_location, batch.batch_number, req.user!.email, reason, note || `Adjustment (${reason})`);
        } else {
          const qty = Number(quantityDelta);
          if (!Number.isInteger(qty) || qty <= 0) {
            throw new ApiError(400, 'Positive integer quantityDelta required when receiving a new batch.');
          }
          if (!batchNumber || !expiryDate || !warehouseLocation) {
            throw new ApiError(400, 'batchNumber, expiryDate, and warehouseLocation are required for new batch receipt.');
          }
          const ins = db
            .prepare(
              `INSERT INTO medicine_batches (medicine_id, batch_number, manufacturing_date, expiry_date, total_quantity, reserved_quantity, warehouse_location, quality_status)
               VALUES (?, ?, ?, ?, ?, 0, ?, 'APPROVED')`
            )
            .run(
              medId,
              String(batchNumber).trim(),
              String(manufacturingDate || new Date().toISOString().slice(0, 10)),
              String(expiryDate).trim(),
              qty,
              String(warehouseLocation).trim()
            );
          db.prepare(
            `INSERT INTO inventory_movements (medicine_id, batch_id, movement_type, quantity_delta, warehouse_location, reference_id, actor_email, reason_code, note)
             VALUES (?, ?, 'RECEIVE', ?, ?, ?, ?, 'DIRECT_RECEIPT', ?)`
          ).run(medId, Number(ins.lastInsertRowid), qty, String(warehouseLocation).trim(), String(batchNumber).trim(), req.user!.email, note || 'New warehouse batch received');
        }
      });

      logAudit({ id: req.user!.userId, email: req.user!.email, role: req.user!.role }, 'UPDATE_STOCK', 'MEDICINE', medId, note || reasonCode || '');
      res.json(getMedicineById(medId, true));
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/medicines/:id/reserve', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const medId = Number(req.params.id);
      const { quantity, idempotencyKey } = req.body || {};
      const key = String(idempotencyKey || req.headers['x-idempotency-key'] || '');
      const allocations = reserveMedicineStandalone(medId, Number(quantity), key, req.user!.email);
      res.json({ reserved: true, allocations });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/medicines/:id/release', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const { reservationId } = req.body || {};
      if (!reservationId) throw new ApiError(400, 'reservationId is required.');
      releaseByReservationId(String(reservationId), req.user!.email);
      res.json({ released: true, reservationId });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/medicines/:id/confirm-deduction', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const { reservationId } = req.body || {};
      if (!reservationId) throw new ApiError(400, 'reservationId is required.');
      confirmByReservationId(String(reservationId), req.user!.email);
      res.json({ confirmed: true, reservationId });
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // SUPPLIER & PROCUREMENT SERVICE (/api/suppliers/**, /api/procurement/**)
  // =========================================================================
  app.get('/api/suppliers', requireAuth, requireRole('ADMIN', 'WAREHOUSE_MANAGER', 'SUPPLIER'), (req: AuthenticatedRequest, res) => {
    const all = listSuppliers();
    if (req.user!.role === 'SUPPLIER') {
      const mine = all.filter((s) => s.userId === req.user!.userId || s.email === req.user!.email);
      res.json(mine.length > 0 ? mine : all.slice(0, 1));
      return;
    }
    res.json(all);
  });

  app.post('/api/suppliers', requireAuth, requireRole('ADMIN'), (req: AuthenticatedRequest, res, next) => {
    try {
      const created = createSupplier(req.body || {});
      logAudit({ id: req.user!.userId, email: req.user!.email, role: req.user!.role }, 'CREATE_SUPPLIER', 'SUPPLIER', created?.id || 0, created?.companyName || '');
      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/suppliers/:id/verify', requireAuth, requireRole('ADMIN'), (req: AuthenticatedRequest, res, next) => {
    try {
      const { status, remarks } = req.body || {};
      const updated = verifySupplier(Number(req.params.id), status, remarks, req.user!.email);
      logAudit({ id: req.user!.userId, email: req.user!.email, role: req.user!.role }, 'VERIFY_SUPPLIER', 'SUPPLIER', req.params.id, `${status}: ${remarks || ''}`);
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/procurement/requests', requireAuth, requireRole('ADMIN', 'WAREHOUSE_MANAGER'), (_req, res) => {
    res.json(listPurchaseRequests());
  });

  app.post('/api/procurement/requests', requireAuth, requireRole('ADMIN', 'WAREHOUSE_MANAGER'), (req: AuthenticatedRequest, res, next) => {
    try {
      const created = createPurchaseRequest({ ...(req.body || {}), actorEmail: req.user!.email });
      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/procurement/orders', requireAuth, requireRole('ADMIN', 'WAREHOUSE_MANAGER', 'SUPPLIER'), (req: AuthenticatedRequest, res) => {
    if (req.user!.role === 'SUPPLIER') {
      const sup = db.prepare('SELECT id FROM suppliers WHERE user_id = ? OR email = ?').get(req.user!.userId, req.user!.email) as { id: number } | undefined;
      res.json(listPurchaseOrders(sup?.id));
      return;
    }
    res.json(listPurchaseOrders());
  });

  app.post('/api/procurement/orders', requireAuth, requireRole('ADMIN'), (req: AuthenticatedRequest, res, next) => {
    try {
      const created = createPurchaseOrder({ ...(req.body || {}), actorEmail: req.user!.email });
      logAudit({ id: req.user!.userId, email: req.user!.email, role: req.user!.role }, 'CREATE_PO', 'PURCHASE_ORDER', created?.id || 0, created?.po_number || '');
      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/procurement/orders/:id/status', requireAuth, requireRole('ADMIN'), (req: AuthenticatedRequest, res, next) => {
    try {
      const updated = updatePurchaseOrderStatus(Number(req.params.id), req.body?.status, req.user!.email);
      logAudit({ id: req.user!.userId, email: req.user!.email, role: req.user!.role }, 'UPDATE_PO_STATUS', 'PURCHASE_ORDER', req.params.id, req.body?.status || '');
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/procurement/orders/:id/ack', requireAuth, requireRole('SUPPLIER', 'ADMIN'), (req: AuthenticatedRequest, res, next) => {
    try {
      const updated = updateSupplierPoAck(Number(req.params.id), req.body?.ackStatus, req.body?.dispatchInfo || '');
      logAudit({ id: req.user!.userId, email: req.user!.email, role: req.user!.role }, 'SUPPLIER_PO_ACK', 'PURCHASE_ORDER', req.params.id, req.body?.ackStatus || '');
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // WAREHOUSE, QUALITY CONTROL & RECALL SERVICE (/api/warehouses/**, /api/recalls/**)
  // =========================================================================
  app.get('/api/warehouses', requireAuth, requireRole('ADMIN', 'WAREHOUSE_MANAGER', 'PHARMACIST'), (_req, res) => {
    res.json(listWarehouses());
  });

  app.post('/api/warehouses', requireAuth, requireRole('ADMIN'), (req: AuthenticatedRequest, res, next) => {
    try {
      const created = createWarehouse(req.body || {});
      logAudit({ id: req.user!.userId, email: req.user!.email, role: req.user!.role }, 'CREATE_WAREHOUSE', 'WAREHOUSE', created?.id || 0, created?.code || '');
      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/warehouses/receive-po', requireAuth, requireRole('ADMIN', 'WAREHOUSE_MANAGER'), (req: AuthenticatedRequest, res, next) => {
    try {
      const result = receivePurchaseOrderItem({ ...(req.body || {}), actorEmail: req.user!.email });
      logAudit({ id: req.user!.userId, email: req.user!.email, role: req.user!.role }, 'RECEIVE_PO', 'PURCHASE_ORDER', req.body?.poId || 0, `Accepted ${result.acceptedQty}, Damaged ${result.damagedQty}`);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/warehouses/batches', requireAuth, requireRole('ADMIN', 'WAREHOUSE_MANAGER', 'PHARMACIST'), (_req, res) => {
    const today = new Date().toISOString().slice(0, 10);
    const rows = db
      .prepare(
        `SELECT mb.*, m.name as medicine_name, m.generic_name, m.min_stock_level
         FROM medicine_batches mb
         JOIN medicines m ON m.id = mb.medicine_id
         ORDER BY mb.expiry_date ASC`
      )
      .all() as any[];

    res.json(
      rows.map((b) => ({
        id: b.id,
        medicineId: b.medicine_id,
        medicineName: b.medicine_name,
        genericName: b.generic_name,
        batchNumber: b.batch_number,
        manufacturingDate: b.manufacturing_date,
        expiryDate: b.expiry_date,
        totalQuantity: b.total_quantity,
        reservedQuantity: b.reserved_quantity,
        availableQuantity:
          b.expiry_date <= today || (b.quality_status || 'APPROVED') !== 'APPROVED'
            ? 0
            : Math.max(0, b.total_quantity - b.reserved_quantity),
        warehouseLocation: b.warehouse_location,
        qualityStatus: b.quality_status || 'APPROVED',
        isExpired: b.expiry_date <= today,
        isLowStock: b.total_quantity - b.reserved_quantity <= b.min_stock_level,
        version: b.version,
      }))
    );
  });

  app.put('/api/warehouses/batches/:id/quality', requireAuth, requireRole('ADMIN', 'WAREHOUSE_MANAGER'), (req: AuthenticatedRequest, res, next) => {
    try {
      const updated = updateBatchQualityStatus(
        Number(req.params.id),
        req.body?.qualityStatus,
        req.body?.reason || '',
        req.user!.email
      );
      logAudit({ id: req.user!.userId, email: req.user!.email, role: req.user!.role }, 'BATCH_QC_UPDATE', 'BATCH', req.params.id, req.body?.qualityStatus || '');
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/warehouses/expiry-report', requireAuth, requireRole('ADMIN', 'WAREHOUSE_MANAGER', 'PHARMACIST'), (_req, res) => {
    res.json(getExpiryReport());
  });

  app.get('/api/warehouses/movements', requireAuth, requireRole('ADMIN', 'WAREHOUSE_MANAGER', 'PHARMACIST'), (_req, res) => {
    const rows = db
      .prepare(
        `SELECT im.*, m.name as medicine_name, mb.batch_number
         FROM inventory_movements im
         JOIN medicines m ON m.id = im.medicine_id
         LEFT JOIN medicine_batches mb ON mb.id = im.batch_id
         ORDER BY im.id DESC LIMIT 120`
      )
      .all() as any[];
    res.json(rows);
  });

  app.get('/api/warehouses/transfers', requireAuth, requireRole('ADMIN', 'WAREHOUSE_MANAGER'), (_req, res) => {
    res.json(listTransfers());
  });

  app.post('/api/warehouses/transfers', requireAuth, requireRole('ADMIN', 'WAREHOUSE_MANAGER'), (req: AuthenticatedRequest, res, next) => {
    try {
      const trf = createTransfer({ ...(req.body || {}), actorEmail: req.user!.email });
      res.status(201).json(trf);
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/warehouses/transfers/:id/dispatch', requireAuth, requireRole('ADMIN', 'WAREHOUSE_MANAGER'), (req: AuthenticatedRequest, res, next) => {
    try {
      res.json(progressTransfer(Number(req.params.id), 'DISPATCH', req.user!.email));
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/warehouses/transfers/:id/receive', requireAuth, requireRole('ADMIN', 'WAREHOUSE_MANAGER'), (req: AuthenticatedRequest, res, next) => {
    try {
      res.json(progressTransfer(Number(req.params.id), 'RECEIVE', req.user!.email));
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/recalls', requireAuth, requireRole('ADMIN', 'WAREHOUSE_MANAGER', 'PHARMACIST'), (_req, res) => {
    res.json(listRecalls());
  });

  app.post('/api/recalls', requireAuth, requireRole('ADMIN', 'WAREHOUSE_MANAGER'), (req: AuthenticatedRequest, res, next) => {
    try {
      const recall = initiateRecall({ ...(req.body || {}), actorEmail: req.user!.email });
      logAudit({ id: req.user!.userId, email: req.user!.email, role: req.user!.role }, 'INITIATE_RECALL', 'RECALL', Number(recall?.id || 0), String(recall?.batch_number || ''));
      res.status(201).json(recall);
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/recalls/:id/resolve', requireAuth, requireRole('ADMIN', 'WAREHOUSE_MANAGER'), (req: AuthenticatedRequest, res, next) => {
    try {
      const resolved = resolveRecall(Number(req.params.id), req.body?.resolutionNotes || '', req.user!.email);
      logAudit({ id: req.user!.userId, email: req.user!.email, role: req.user!.role }, 'RESOLVE_RECALL', 'RECALL', req.params.id);
      res.json(resolved);
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // ORDER, PRESCRIPTION & RETURN SERVICE (/api/orders/**, /api/returns/**)
  // =========================================================================
  app.post('/api/orders', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const { items, deliveryAddress, prescriptionFileName, idempotencyKey } = req.body || {};
      const key = String(idempotencyKey || req.headers['x-idempotency-key'] || crypto.randomUUID());

      const order = placeOrderSaga({
        customerId: req.user!.userId,
        customerEmail: req.user!.email,
        idempotencyKey: key,
        items,
        deliveryAddress,
        prescriptionFileName,
      });

      logAudit({ id: req.user!.userId, email: req.user!.email, role: req.user!.role }, 'PLACE_ORDER', 'ORDER', order.id, order.orderNumber);
      res.status(201).json(order);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/orders', requireAuth, (req: AuthenticatedRequest, res) => {
    const isStaff = ['ADMIN', 'PHARMACIST', 'WAREHOUSE_MANAGER'].includes(req.user!.role);
    const rows = isStaff
      ? (db.prepare('SELECT * FROM orders ORDER BY id DESC').all() as any[])
      : (db.prepare('SELECT * FROM orders WHERE customer_id = ? ORDER BY id DESC').all(req.user!.userId) as any[]);
    res.json(rows.map(formatOrder));
  });

  app.get('/api/orders/user/:userId', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const userId = Number(req.params.userId);
      const isStaff = ['ADMIN', 'PHARMACIST', 'WAREHOUSE_MANAGER'].includes(req.user!.role);
      if (!isStaff && req.user!.userId !== userId) {
        throw new ApiError(403, 'Access denied.');
      }
      const rows = db.prepare('SELECT * FROM orders WHERE customer_id = ? ORDER BY id DESC').all(userId) as any[];
      res.json(rows.map(formatOrder));
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/orders/track/:code', (req, res, next) => {
    try {
      const code = String(req.params.code || '').trim().toUpperCase();
      const row = db
        .prepare('SELECT * FROM orders WHERE UPPER(tracking_number) = ? OR UPPER(order_number) = ?')
        .get(code, code) as any;
      if (!row) {
        throw new ApiError(404, `No shipment found for reference "${code}".`);
      }
      const timeline = db.prepare('SELECT status, note, created_at FROM order_timeline WHERE order_id = ? ORDER BY id ASC').all(row.id);
      const items = db.prepare('SELECT medicine_name, quantity FROM order_items WHERE order_id = ?').all(row.id);

      res.json({
        orderNumber: row.order_number,
        trackingNumber: row.tracking_number,
        carrier: row.carrier,
        orderStatus: row.order_status,
        paymentStatus: row.payment_status,
        estimatedDelivery: row.estimated_delivery,
        prescriptionVerified: row.prescription_verified === 1,
        items,
        timeline,
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/orders/:id', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const orderId = Number(req.params.id);
      const row = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as any;
      if (!row) throw new ApiError(404, 'Order not found.');
      const isStaff = ['ADMIN', 'PHARMACIST', 'WAREHOUSE_MANAGER', 'DELIVERY_PARTNER'].includes(req.user!.role);
      if (!isStaff && row.customer_id !== req.user!.userId) {
        throw new ApiError(403, 'Access denied.');
      }
      res.json(formatOrder(row));
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/orders/:id/tracking', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const orderId = Number(req.params.id);
      const row = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as any;
      if (!row) throw new ApiError(404, 'Order not found.');
      const isStaff = ['ADMIN', 'PHARMACIST', 'WAREHOUSE_MANAGER', 'DELIVERY_PARTNER'].includes(req.user!.role);
      if (!isStaff && row.customer_id !== req.user!.userId) {
        throw new ApiError(403, 'Access denied.');
      }
      const order = formatOrder(row);
      res.json({
        orderId: order.id,
        orderNumber: order.orderNumber,
        trackingNumber: order.trackingNumber,
        carrier: order.carrier,
        orderStatus: order.orderStatus,
        paymentStatus: order.paymentStatus,
        estimatedDelivery: order.estimatedDelivery,
        timeline: order.timeline,
        shipment: order.shipment,
      });
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/orders/:id/verify-rx', requireAuth, requireRole('ADMIN', 'PHARMACIST'), (req: AuthenticatedRequest, res, next) => {
    try {
      const orderId = Number(req.params.id);
      const decision = (req.body?.decision || 'APPROVED') as 'APPROVED' | 'REJECTED' | 'RESUBMISSION_REQUIRED';
      const remarks = String(req.body?.remarks || '');
      const updated = reviewOrderPrescription(orderId, decision, remarks, req.user!.email);
      logAudit({ id: req.user!.userId, email: req.user!.email, role: req.user!.role }, 'VERIFY_RX', 'ORDER', orderId, `${decision}: ${remarks}`);
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/orders/:id/resubmit-rx', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const updated = resubmitPrescription(Number(req.params.id), req.user!.userId, String(req.body?.prescriptionFileName || ''));
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/orders/:id/status', requireAuth, requireRole('ADMIN', 'WAREHOUSE_MANAGER', 'PHARMACIST'), (req: AuthenticatedRequest, res, next) => {
    try {
      const orderId = Number(req.params.id);
      const { status } = req.body || {};
      const updated = advanceOrderStatus(orderId, String(status), req.user!.email, req.user!.role);
      logAudit({ id: req.user!.userId, email: req.user!.email, role: req.user!.role }, 'UPDATE_ORDER_STATUS', 'ORDER', orderId, status);
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/orders/:id/cancel', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const orderId = Number(req.params.id);
      const row = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as any;
      if (!row) throw new ApiError(404, 'Order not found.');
      const isStaff = ['ADMIN', 'WAREHOUSE_MANAGER'].includes(req.user!.role);
      if (!isStaff && row.customer_id !== req.user!.userId) {
        throw new ApiError(403, 'Access denied.');
      }
      const cancelled = cancelOrderSaga(orderId, req.user!.email, req.user!.role, req.body?.reason || 'Cancelled');
      logAudit({ id: req.user!.userId, email: req.user!.email, role: req.user!.role }, 'CANCEL_ORDER', 'ORDER', orderId);
      res.json(cancelled);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/returns', requireAuth, (req: AuthenticatedRequest, res) => {
    const isStaff = ['ADMIN', 'WAREHOUSE_MANAGER'].includes(req.user!.role);
    const rows = isStaff
      ? db.prepare(`SELECT r.*, o.order_number FROM return_requests r JOIN orders o ON o.id = r.order_id ORDER BY r.id DESC`).all()
      : db.prepare(`SELECT r.*, o.order_number FROM return_requests r JOIN orders o ON o.id = r.order_id WHERE r.customer_id = ? ORDER BY r.id DESC`).all(req.user!.userId);
    res.json(rows);
  });

  app.post('/api/returns', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const created = createReturnRequest({ ...(req.body || {}), customerId: req.user!.userId });
      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/returns/:id/status', requireAuth, requireRole('ADMIN', 'WAREHOUSE_MANAGER'), (req: AuthenticatedRequest, res, next) => {
    try {
      const { status, resolutionNote } = req.body || {};
      if (!['APPROVED', 'REJECTED', 'COMPLETED'].includes(status)) {
        throw new ApiError(400, 'Invalid return status.');
      }
      db.prepare('UPDATE return_requests SET status = ?, resolution_note = ? WHERE id = ?').run(
        status,
        resolutionNote || '',
        Number(req.params.id)
      );
      res.json(db.prepare('SELECT * FROM return_requests WHERE id = ?').get(Number(req.params.id)));
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // DELIVERY SERVICE (/api/deliveries/**)
  // =========================================================================
  app.get('/api/deliveries/partners', requireAuth, requireRole('ADMIN', 'WAREHOUSE_MANAGER'), (_req, res) => {
    const rows = db.prepare(`SELECT id, name, email, phone FROM users WHERE role = 'DELIVERY_PARTNER' AND active = 1`).all();
    res.json(rows);
  });

  app.get('/api/deliveries', requireAuth, requireRole('ADMIN', 'WAREHOUSE_MANAGER', 'DELIVERY_PARTNER'), (req: AuthenticatedRequest, res) => {
    const filterId = req.user!.role === 'DELIVERY_PARTNER' ? req.user!.userId : undefined;
    res.json(listShipments(filterId));
  });

  app.post('/api/deliveries', requireAuth, requireRole('ADMIN', 'WAREHOUSE_MANAGER'), (req: AuthenticatedRequest, res, next) => {
    try {
      const created = createShipment({ ...(req.body || {}), actorEmail: req.user!.email });
      logAudit({ id: req.user!.userId, email: req.user!.email, role: req.user!.role }, 'CREATE_SHIPMENT', 'SHIPMENT', created?.id || 0, created?.shipment_number || '');
      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/deliveries/:id/assign', requireAuth, requireRole('ADMIN'), (req: AuthenticatedRequest, res, next) => {
    try {
      const updated = assignDeliveryPartner(Number(req.params.id), Number(req.body?.deliveryPartnerId), req.user!.email);
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/deliveries/:id/status', requireAuth, requireRole('ADMIN', 'WAREHOUSE_MANAGER', 'DELIVERY_PARTNER'), (req: AuthenticatedRequest, res, next) => {
    try {
      const updated = updateShipmentStatus(
        Number(req.params.id),
        req.body?.status as ShipmentStatus,
        String(req.body?.proofOfDelivery || ''),
        req.user!.email,
        req.user!.userId,
        req.user!.role
      );
      logAudit({ id: req.user!.userId, email: req.user!.email, role: req.user!.role }, 'UPDATE_DELIVERY', 'SHIPMENT', req.params.id, req.body?.status || '');
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // PAYMENT SERVICE (/api/payments/**)
  // =========================================================================
  app.get('/api/payments/settings/cod', (_req, res) => {
    const row = db.prepare('SELECT cod_enabled FROM payment_settings WHERE id = 1').get() as { cod_enabled: number };
    res.json({ codEnabled: row?.cod_enabled === 1 });
  });

  app.put('/api/payments/settings/cod', requireAuth, requireRole('ADMIN'), (req: AuthenticatedRequest, res) => {
    const enabled = Boolean(req.body?.codEnabled);
    db.prepare(`UPDATE payment_settings SET cod_enabled = ?, updated_at = datetime('now') WHERE id = 1`).run(enabled ? 1 : 0);
    logAudit({ id: req.user!.userId, email: req.user!.email, role: req.user!.role }, 'TOGGLE_COD', 'PAYMENT_SETTINGS', 1, String(enabled));
    res.json({ codEnabled: enabled });
  });

  app.post('/api/payments', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const { orderId, method, accountHint, simulateFailure } = req.body || {};
      const result = processPayment({
        orderId: Number(orderId),
        customerId: req.user!.userId,
        customerEmail: req.user!.email,
        method: method as PaymentMethod,
        accountHint,
        simulateFailure: Boolean(simulateFailure),
      });
      logAudit(
        { id: req.user!.userId, email: req.user!.email, role: req.user!.role },
        result.payment.status === 'SUCCESS' ? 'PAYMENT_SUCCESS' : 'PAYMENT_FAILED',
        'PAYMENT',
        result.payment.transaction_id
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/payments/my', requireAuth, (req: AuthenticatedRequest, res) => {
    const rows = db
      .prepare(
        `SELECT p.*, o.order_number FROM payments p
         JOIN orders o ON o.id = p.order_id
         WHERE p.customer_id = ?
         ORDER BY p.id DESC`
      )
      .all(req.user!.userId);
    res.json(rows);
  });

  app.get('/api/payments', requireAuth, requireRole('ADMIN'), (_req, res) => {
    const rows = db
      .prepare(
        `SELECT p.*, o.order_number, o.order_status, u.name as customer_name, u.email as customer_email
         FROM payments p
         JOIN orders o ON o.id = p.order_id
         JOIN users u ON u.id = p.customer_id
         ORDER BY p.id DESC`
      )
      .all();
    res.json(rows);
  });

  app.get('/api/payments/order/:orderId', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const orderId = Number(req.params.orderId);
      const order = db.prepare('SELECT customer_id FROM orders WHERE id = ?').get(orderId) as any;
      if (!order) throw new ApiError(404, 'Order not found.');
      if (req.user!.role !== 'ADMIN' && order.customer_id !== req.user!.userId) {
        throw new ApiError(403, 'Access denied.');
      }
      const rows = db.prepare('SELECT * FROM payments WHERE order_id = ? ORDER BY id DESC').all(orderId);
      res.json(rows);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/payments/:id', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const p = db.prepare('SELECT * FROM payments WHERE id = ?').get(Number(req.params.id)) as any;
      if (!p) throw new ApiError(404, 'Payment not found.');
      if (req.user!.role !== 'ADMIN' && p.customer_id !== req.user!.userId) {
        throw new ApiError(403, 'Access denied.');
      }
      res.json(p);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/payments/:id/status', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const p = db.prepare('SELECT id, transaction_id, status, amount, method, created_at, customer_id FROM payments WHERE id = ?').get(Number(req.params.id)) as any;
      if (!p) throw new ApiError(404, 'Payment not found.');
      if (req.user!.role !== 'ADMIN' && p.customer_id !== req.user!.userId) {
        throw new ApiError(403, 'Access denied.');
      }
      res.json(p);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/payments/:id/refund', requireAuth, requireRole('ADMIN'), (req: AuthenticatedRequest, res, next) => {
    try {
      const refunded = refundPayment(Number(req.params.id), req.user!.email);
      logAudit({ id: req.user!.userId, email: req.user!.email, role: req.user!.role }, 'REFUND_PAYMENT', 'PAYMENT', req.params.id);
      res.json(refunded);
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // NOTIFICATIONS, ANALYTICS, REPORTS & CONCURRENCY LAB
  // =========================================================================
  app.get('/api/notifications', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json(listNotificationsForUser(req.user!.userId, req.user!.role));
  });

  app.put('/api/notifications/:id/read', requireAuth, (req: AuthenticatedRequest, res) => {
    markNotificationRead(Number(req.params.id), req.user!.userId, req.user!.role);
    res.json({ read: true });
  });

  app.get('/api/admin/analytics', requireAuth, requireRole('ADMIN', 'PHARMACIST', 'WAREHOUSE_MANAGER'), (_req, res) => {
    res.json(getAdminAnalytics());
  });

  app.get('/api/admin/reports/:type', requireAuth, requireRole('ADMIN', 'WAREHOUSE_MANAGER'), (req, res) => {
    const type = String(req.params.type);
    const format = String(req.query.format || 'json');
    const rows = generateReportData(type) as Array<Record<string, any>>;

    if (format === 'csv') {
      if (rows.length === 0) {
        res.setHeader('Content-Type', 'text/csv');
        res.send('');
        return;
      }
      const headers = Object.keys(rows[0]);
      const escape = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const csv = [headers.join(','), ...rows.map((r) => headers.map((h) => escape(r[h])).join(','))].join('\n');
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename="apothecary-${type}-report.csv"`);
      res.send(csv);
      return;
    }

    res.json({ type, rows });
  });

  app.get('/api/admin/audit-logs', requireAuth, requireRole('ADMIN'), (_req, res) => {
    const rows = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 150').all();
    res.json(rows);
  });

  app.post('/api/admin/concurrency-test', requireAuth, requireRole('ADMIN'), async (_req: AuthenticatedRequest, res, next) => {
    try {
      const testIdemA = `CONC-A-${Date.now()}`;
      const testIdemB = `CONC-B-${Date.now()}`;
      let testMedId = 0;
      let testBatchId = 0;

      runInTransaction(() => {
        const insMed = db
          .prepare(
            `INSERT INTO medicines (name, generic_name, brand, category, description, manufacturer, dosage_packaging, unit_price, min_stock_level, prescription_required, image_url, active)
             VALUES ('Concurrency Verification Compound', 'Atomicity Test', 'ApothecaryQA', 'Antibiotics', 'Transient verification record', 'QA Lab', '10 Units', 10.0, 2, 0, '/src/assets/images/med_antibiotic_capsules_1795870816954.jpg', 0)`
          )
          .run();
        testMedId = Number(insMed.lastInsertRowid);
        const insBatch = db
          .prepare(
            `INSERT INTO medicine_batches (medicine_id, batch_number, manufacturing_date, expiry_date, total_quantity, reserved_quantity, warehouse_location, quality_status)
             VALUES (?, ?, '2026-01-01', '2028-12-31', 10, 0, 'WH-QA-ISOLATED', 'APPROVED')`
          )
          .run(testMedId, `QA-CONC-${Date.now()}`);
        testBatchId = Number(insBatch.lastInsertRowid);
      });

      const attemptReservation = async (label: string, qty: number, key: string) => {
        await new Promise((r) => setTimeout(r, 5));
        try {
          const allocs = reserveMedicineStandalone(testMedId, qty, key, `${label}@concurrency-lab`);
          return { customer: label, requested: qty, outcome: 'RESERVED', status: 200, reservationId: allocs[0]?.reservationId };
        } catch (e: any) {
          return { customer: label, requested: qty, outcome: 'REJECTED', status: e.status || 409, reason: e.message };
        }
      };

      const results = await Promise.all([
        attemptReservation('Customer A', 7, testIdemA),
        attemptReservation('Customer B', 5, testIdemB),
      ]);

      const finalBatch = db
        .prepare('SELECT total_quantity, reserved_quantity FROM medicine_batches WHERE id = ?')
        .get(testBatchId) as { total_quantity: number; reserved_quantity: number };

      const passed =
        results.filter((r) => r.outcome === 'RESERVED').length === 1 &&
        results.filter((r) => r.outcome === 'REJECTED').length === 1 &&
        finalBatch.reserved_quantity <= 10 &&
        finalBatch.total_quantity - finalBatch.reserved_quantity >= 0;

      runInTransaction(() => {
        db.prepare('DELETE FROM inventory_movements WHERE medicine_id = ?').run(testMedId);
        db.prepare('DELETE FROM stock_reservations WHERE medicine_id = ?').run(testMedId);
        db.prepare('DELETE FROM medicine_batches WHERE id = ?').run(testBatchId);
        db.prepare('DELETE FROM medicines WHERE id = ?').run(testMedId);
      });

      res.json({
        scenario: '10 units available · Customer A orders 7 simultaneously with Customer B ordering 5',
        passed,
        initialAvailable: 10,
        finalReserved: finalBatch.reserved_quantity,
        finalRemainingAvailable: finalBatch.total_quantity - finalBatch.reserved_quantity,
        results,
      });
    } catch (err) {
      next(err);
    }
  });

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err instanceof ApiError ? err.status : 500;
    const message = err?.message || 'Internal gateway error';
    if (status >= 500) {
      console.error('[API Gateway Error]', err);
    }
    res.status(status).json({ error: message, status });
  });

  return app;
}

async function startServer() {
  const app = createApp();
  const port = Number(process.env.PORT || 3000);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Apothecary Express Gateway running on http://0.0.0.0:${port}`);
  });
}

if (process.argv[1] && process.argv[1].endsWith('server.ts')) {
  startServer();
}
