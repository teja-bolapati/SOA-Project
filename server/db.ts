import { DatabaseSync } from 'node:sqlite';
import path from 'path';

const dbPath = process.env.APOTHECARY_DB_PATH || path.resolve(process.cwd(), 'apothecary.db');
export const db = new DatabaseSync(dbPath);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA busy_timeout = 5000;');

export function runInTransaction<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback error if transaction was already closed
    }
    throw err;
  }
}

export function initSchema(): void {
  // Handle upgrade if existing table had narrower role check constraint
  const existingUsersSql = db
    .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'")
    .get() as { sql?: string } | undefined;

  if (existingUsersSql?.sql && !existingUsersSql.sql.includes('DELIVERY_PARTNER')) {
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec(`
      CREATE TABLE users_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('ADMIN', 'CUSTOMER', 'PHARMACIST', 'WAREHOUSE_MANAGER', 'SUPPLIER', 'DELIVERY_PARTNER')),
        phone TEXT DEFAULT '',
        saved_addresses_json TEXT NOT NULL DEFAULT '[]',
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO users_new (id, name, email, password_hash, role, phone, saved_addresses_json, active, created_at)
        SELECT id, name, email, password_hash, role, phone, saved_addresses_json, active, created_at FROM users;
      DROP TABLE users;
      ALTER TABLE users_new RENAME TO users;
    `);
    db.exec('PRAGMA foreign_keys = ON;');
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('ADMIN', 'CUSTOMER', 'PHARMACIST', 'WAREHOUSE_MANAGER', 'SUPPLIER', 'DELIVERY_PARTNER')),
      phone TEXT DEFAULT '',
      saved_addresses_json TEXT NOT NULL DEFAULT '[]',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS warehouses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      address TEXT NOT NULL,
      city TEXT NOT NULL,
      manager_name TEXT NOT NULL,
      capacity INTEGER NOT NULL DEFAULT 5000,
      contact_phone TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS suppliers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id),
      company_name TEXT NOT NULL,
      contact_person TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT NOT NULL,
      address TEXT NOT NULL,
      license_number TEXT NOT NULL,
      verification_status TEXT NOT NULL DEFAULT 'PENDING' CHECK(verification_status IN ('PENDING', 'APPROVED', 'REJECTED')),
      medicines_supplied_json TEXT NOT NULL DEFAULT '[]',
      is_demo INTEGER NOT NULL DEFAULT 1,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS supplier_verifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      supplier_id INTEGER NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
      status TEXT NOT NULL CHECK(status IN ('PENDING', 'APPROVED', 'REJECTED')),
      remarks TEXT NOT NULL,
      reviewed_by TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS medicines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      generic_name TEXT NOT NULL,
      brand TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      manufacturer TEXT NOT NULL,
      dosage_packaging TEXT NOT NULL DEFAULT '30 Tablets · Standard Blister Pack',
      unit_price REAL NOT NULL CHECK(unit_price >= 0),
      min_stock_level INTEGER NOT NULL DEFAULT 25,
      prescription_required INTEGER NOT NULL DEFAULT 0,
      image_url TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS medicine_batches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      medicine_id INTEGER NOT NULL REFERENCES medicines(id) ON DELETE CASCADE,
      batch_number TEXT NOT NULL,
      manufacturing_date TEXT NOT NULL,
      expiry_date TEXT NOT NULL,
      total_quantity INTEGER NOT NULL CHECK(total_quantity >= 0),
      reserved_quantity INTEGER NOT NULL DEFAULT 0 CHECK(reserved_quantity >= 0),
      warehouse_location TEXT NOT NULL,
      quality_status TEXT NOT NULL DEFAULT 'APPROVED' CHECK(quality_status IN ('APPROVED', 'QUARANTINED', 'RECALLED', 'DISPOSED')),
      version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(medicine_id, batch_number, warehouse_location)
    );

    CREATE TABLE IF NOT EXISTS purchase_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_number TEXT NOT NULL UNIQUE,
      medicine_id INTEGER NOT NULL REFERENCES medicines(id),
      warehouse_id INTEGER NOT NULL REFERENCES warehouses(id),
      requested_qty INTEGER NOT NULL CHECK(requested_qty > 0),
      current_stock INTEGER NOT NULL,
      required_delivery_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN', 'CONVERTED', 'REJECTED')),
      requested_by TEXT NOT NULL,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS purchase_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      po_number TEXT NOT NULL UNIQUE,
      supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
      warehouse_id INTEGER NOT NULL REFERENCES warehouses(id),
      status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'ORDERED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED')),
      supplier_ack_status TEXT NOT NULL DEFAULT 'PENDING' CHECK(supplier_ack_status IN ('PENDING', 'ACKNOWLEDGED', 'DISPATCHED', 'REJECTED')),
      dispatch_info TEXT DEFAULT '',
      total_amount REAL NOT NULL DEFAULT 0,
      expected_delivery_date TEXT NOT NULL,
      actual_delivery_date TEXT DEFAULT '',
      created_by TEXT NOT NULL,
      approved_by TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS purchase_order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      po_id INTEGER NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
      medicine_id INTEGER NOT NULL REFERENCES medicines(id),
      medicine_name TEXT NOT NULL,
      ordered_qty INTEGER NOT NULL CHECK(ordered_qty > 0),
      received_qty INTEGER NOT NULL DEFAULT 0,
      damaged_qty INTEGER NOT NULL DEFAULT 0,
      unit_cost REAL NOT NULL CHECK(unit_cost >= 0)
    );

    CREATE TABLE IF NOT EXISTS warehouse_transfers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transfer_number TEXT NOT NULL UNIQUE,
      source_warehouse TEXT NOT NULL,
      dest_warehouse TEXT NOT NULL,
      medicine_id INTEGER NOT NULL REFERENCES medicines(id),
      source_batch_id INTEGER NOT NULL REFERENCES medicine_batches(id),
      batch_number TEXT NOT NULL,
      quantity INTEGER NOT NULL CHECK(quantity > 0),
      status TEXT NOT NULL DEFAULT 'REQUESTED' CHECK(status IN ('REQUESTED', 'DISPATCHED', 'RECEIVED', 'CANCELLED')),
      requested_by TEXT NOT NULL,
      dispatched_at TEXT DEFAULT '',
      received_at TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS medicine_recalls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recall_number TEXT NOT NULL UNIQUE,
      medicine_id INTEGER NOT NULL REFERENCES medicines(id),
      batch_id INTEGER NOT NULL REFERENCES medicine_batches(id),
      batch_number TEXT NOT NULL,
      reason TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'CLASS_I' CHECK(severity IN ('CLASS_I', 'CLASS_II', 'CLASS_III')),
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE', 'RESOLVED')),
      affected_orders_count INTEGER NOT NULL DEFAULT 0,
      resolution_notes TEXT DEFAULT '',
      initiated_by TEXT NOT NULL,
      resolved_by TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      resolved_at TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS stock_reservations (
      id TEXT PRIMARY KEY,
      idempotency_key TEXT NOT NULL,
      order_id INTEGER,
      medicine_id INTEGER NOT NULL REFERENCES medicines(id),
      batch_id INTEGER NOT NULL REFERENCES medicine_batches(id),
      quantity INTEGER NOT NULL CHECK(quantity > 0),
      status TEXT NOT NULL CHECK(status IN ('RESERVED', 'CONFIRMED', 'RELEASED')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(idempotency_key, medicine_id, batch_id)
    );

    CREATE TABLE IF NOT EXISTS inventory_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      medicine_id INTEGER NOT NULL REFERENCES medicines(id),
      batch_id INTEGER REFERENCES medicine_batches(id),
      movement_type TEXT NOT NULL CHECK(movement_type IN ('RECEIVE', 'RESERVE', 'CONFIRM_DEDUCTION', 'RELEASE', 'ADJUST', 'TRANSFER_OUT', 'TRANSFER_IN', 'QUARANTINE', 'RECALL')),
      quantity_delta INTEGER NOT NULL,
      warehouse_location TEXT NOT NULL,
      reference_id TEXT DEFAULT '',
      actor_email TEXT NOT NULL,
      reason_code TEXT DEFAULT '',
      note TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_number TEXT NOT NULL UNIQUE,
      customer_id INTEGER NOT NULL REFERENCES users(id),
      idempotency_key TEXT NOT NULL UNIQUE,
      subtotal REAL NOT NULL,
      tax REAL NOT NULL,
      shipping_fee REAL NOT NULL,
      total_amount REAL NOT NULL,
      payment_status TEXT NOT NULL CHECK(payment_status IN ('PENDING', 'SUCCESS', 'FAILED', 'REFUNDED')),
      order_status TEXT NOT NULL CHECK(order_status IN (
        'PENDING', 'STOCK_RESERVED', 'PAYMENT_PENDING', 'CONFIRMED',
        'PROCESSING', 'PACKED', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED',
        'CANCELLED', 'FAILED'
      )),
      delivery_address_json TEXT NOT NULL,
      prescription_file_name TEXT DEFAULT '',
      prescription_status TEXT NOT NULL DEFAULT 'NONE' CHECK(prescription_status IN ('NONE', 'PENDING', 'APPROVED', 'REJECTED', 'RESUBMISSION_REQUIRED')),
      prescription_remarks TEXT DEFAULT '',
      prescription_verified INTEGER NOT NULL DEFAULT 0,
      prescription_verified_by TEXT DEFAULT '',
      tracking_number TEXT NOT NULL UNIQUE,
      carrier TEXT NOT NULL DEFAULT 'Apothecary Cold-Chain Express',
      estimated_delivery TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS prescription_reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      status TEXT NOT NULL,
      remarks TEXT NOT NULL,
      reviewed_by TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      medicine_id INTEGER NOT NULL REFERENCES medicines(id),
      medicine_name TEXT NOT NULL,
      batch_id INTEGER NOT NULL REFERENCES medicine_batches(id),
      batch_number TEXT NOT NULL,
      quantity INTEGER NOT NULL CHECK(quantity > 0),
      unit_price REAL NOT NULL,
      prescription_required INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS order_timeline (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      status TEXT NOT NULL,
      note TEXT NOT NULL,
      actor TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id TEXT NOT NULL UNIQUE,
      order_id INTEGER NOT NULL REFERENCES orders(id),
      customer_id INTEGER NOT NULL REFERENCES users(id),
      amount REAL NOT NULL,
      method TEXT NOT NULL CHECK(method IN ('UPI', 'DEBIT_CARD', 'CREDIT_CARD', 'NET_BANKING', 'COD')),
      status TEXT NOT NULL CHECK(status IN ('PENDING', 'SUCCESS', 'FAILED', 'REFUNDED')),
      masked_reference TEXT NOT NULL,
      failure_reason TEXT DEFAULT '',
      is_sandbox INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS shipments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      shipment_number TEXT NOT NULL UNIQUE,
      order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id),
      tracking_number TEXT NOT NULL UNIQUE,
      delivery_partner_id INTEGER REFERENCES users(id),
      delivery_partner_name TEXT DEFAULT 'Unassigned',
      package_details TEXT DEFAULT 'Sealed Clinical Cold-Chain Parcel',
      dispatch_date TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'ASSIGNED' CHECK(status IN ('ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'DELIVERY_FAILED')),
      proof_of_delivery TEXT DEFAULT '',
      delivered_at TEXT DEFAULT '',
      is_simulated INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS return_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      return_number TEXT NOT NULL UNIQUE,
      order_id INTEGER NOT NULL REFERENCES orders(id),
      customer_id INTEGER NOT NULL REFERENCES users(id),
      medicine_id INTEGER NOT NULL REFERENCES medicines(id),
      medicine_name TEXT NOT NULL,
      quantity INTEGER NOT NULL CHECK(quantity > 0),
      reason TEXT NOT NULL,
      evidence_file_name TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'REQUESTED' CHECK(status IN ('REQUESTED', 'APPROVED', 'REJECTED', 'COMPLETED')),
      resolution_note TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id),
      target_role TEXT DEFAULT '',
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'SYSTEM',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payment_settings (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      cod_enabled INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_id INTEGER,
      actor_email TEXT NOT NULL,
      role TEXT NOT NULL,
      action TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      resource_id TEXT NOT NULL,
      details TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Safe column additions for upgrades on existing apothecary.db
  const safeAddCol = (table: string, colDef: string) => {
    try {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${colDef}`);
    } catch {
      // Column already exists
    }
  };
  safeAddCol('medicine_batches', `quality_status TEXT NOT NULL DEFAULT 'APPROVED'`);
  safeAddCol('inventory_movements', `reason_code TEXT DEFAULT ''`);
  safeAddCol('orders', `prescription_status TEXT NOT NULL DEFAULT 'NONE'`);
  safeAddCol('orders', `prescription_remarks TEXT DEFAULT ''`);
  safeAddCol('payments', `is_sandbox INTEGER NOT NULL DEFAULT 1`);

  db.prepare(`INSERT OR IGNORE INTO payment_settings (id, cod_enabled) VALUES (1, 1)`).run();
}

export function seedInitialData(): void {
  // Always ensure warehouses & suppliers exist even when upgrading an existing DB
  const whCount = db.prepare('SELECT COUNT(*) as cnt FROM warehouses').get() as { cnt: number };
  if (whCount.cnt === 0) {
    const insWh = db.prepare(`
      INSERT INTO warehouses (code, name, address, city, manager_name, capacity, contact_phone, active)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1)
    `);
    insWh.run('WH-NORTH-A1', 'Northern Regional Distribution Hub', '1400 Pharma Logistics Pkwy', 'Seattle', 'Marcus Chen', 12000, '+1-206-555-0110');
    insWh.run('WH-CENTRAL-C1', 'Central Clinical Fulfillment Vault', '820 Meridian Bio Way', 'Chicago', 'Priya Nair', 18000, '+1-312-555-0142');
    insWh.run('WH-COLDCHAIN-01', 'Cryo & Cold-Chain Biologics Center', '210 Sterile Air Blvd', 'Boston', 'Hannah Brooks', 6500, '+1-617-555-0178');
    insWh.run('WH-SOUTH-D1', 'Southern Pharmaceutical Depot', '950 Medical Center Dr', 'Austin', 'Carlos Vega', 9500, '+1-512-555-0165');
  }

  const supCount = db.prepare('SELECT COUNT(*) as cnt FROM suppliers').get() as { cnt: number };
  if (supCount.cnt === 0) {
    const insSup = db.prepare(`
      INSERT INTO suppliers (company_name, contact_person, email, phone, address, license_number, verification_status, medicines_supplied_json, is_demo)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);
    const s1 = insSup.run(
      'Nordic BioPharma Supply (Demo Supplier)',
      'Henrik Lindqvist',
      'supply@nordicbiopharma.example',
      '+1-617-555-0191',
      '400 Kendall Sq, Cambridge, MA',
      'DEA-NBP-884120',
      'APPROVED',
      JSON.stringify(['Amoxicillin + Clavulanate 625mg', 'Semaglutide Sterile Injection 10mg/mL', 'Insulin Glargine 100U/mL'])
    );
    const s2 = insSup.run(
      'Meridian Clinical Distributors (Demo Supplier)',
      'Rachel Alvarez',
      'orders@meridianclinical.example',
      '+1-312-555-0133',
      '710 West Loop, Chicago, IL',
      'NABP-MCD-552910',
      'APPROVED',
      JSON.stringify(['Atorvastatin Calcium 20mg', 'Salbutamol 100mcg Metered Inhaler', 'Acetaminophen Clinical 500mg', 'Azithromycin 500mg USP'])
    );
    const s3 = insSup.run(
      'Vertex Generics Corp (Pending Demo Supplier)',
      'Devon Patel',
      'onboarding@vertexgenerics.example',
      '+1-415-555-0188',
      '120 Harbor Blvd, South San Francisco, CA',
      'FDA-VGC-109344',
      'PENDING',
      JSON.stringify(['Omeprazole Delayed-Release 20mg'])
    );

    const insVer = db.prepare(`INSERT INTO supplier_verifications (supplier_id, status, remarks, reviewed_by) VALUES (?, ?, ?, ?)`);
    insVer.run(Number(s1.lastInsertRowid), 'APPROVED', 'Verified DEA & cGMP cold-chain licensing', 'compliance-system');
    insVer.run(Number(s2.lastInsertRowid), 'APPROVED', 'Verified NABP VAWD wholesale accreditation', 'compliance-system');
    insVer.run(Number(s3.lastInsertRowid), 'PENDING', 'Awaiting compliance review of cGMP certificate', 'onboarding-queue');
  }

  const medCountRow = db.prepare('SELECT COUNT(*) as cnt FROM medicines').get() as { cnt: number };
  if (medCountRow.cnt > 0) {
    // Seed sample PO & notifications if missing on upgraded DB
    seedProcurementAndShipmentsIfEmpty();
    return;
  }

  runInTransaction(() => {
    const insertMed = db.prepare(`
      INSERT INTO medicines (
        name, generic_name, brand, category, description, manufacturer,
        dosage_packaging, unit_price, min_stock_level, prescription_required, image_url
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const insertBatch = db.prepare(`
      INSERT INTO medicine_batches (
        medicine_id, batch_number, manufacturing_date, expiry_date,
        total_quantity, reserved_quantity, warehouse_location, quality_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const insertMove = db.prepare(`
      INSERT INTO inventory_movements (
        medicine_id, batch_id, movement_type, quantity_delta,
        warehouse_location, reference_id, actor_email, reason_code, note
      ) VALUES (?, ?, 'RECEIVE', ?, ?, 'SEED-INIT', 'system@apothecary.local', 'INITIAL_RECEIPT', ?)
    `);

    const soonDate = new Date(Date.now() + 24 * 86400000).toISOString().slice(0, 10);
    const med60Date = new Date(Date.now() + 50 * 86400000).toISOString().slice(0, 10);

    const medicinesData = [
      {
        name: 'Amoxicillin + Clavulanate 625mg',
        generic: 'Amoxicillin / Clavulanic Acid',
        brand: 'Augmentin Clinical',
        category: 'Antibiotics',
        description: 'Broad-spectrum beta-lactamase inhibitor antibiotic indicated for respiratory tract, urinary, and soft tissue bacterial infections.',
        manufacturer: 'GlaxoSmithKline Pharma',
        dosage: '10 Film-Coated Tablets · Blister Strip',
        price: 24.5,
        minStock: 30,
        rx: 1,
        img: '/src/assets/images/med_antibiotic_capsules_1795870816954.jpg',
        batches: [
          { batch: 'AMX-2026-A1', mfg: '2026-01-15', exp: '2027-08-30', qty: 85, wh: 'WH-NORTH-A1', qs: 'APPROVED' },
          { batch: 'AMX-2026-B4', mfg: '2026-04-10', exp: '2028-04-10', qty: 120, wh: 'WH-CENTRAL-C1', qs: 'APPROVED' },
        ],
      },
      {
        name: 'Semaglutide Sterile Injection 10mg/mL',
        generic: 'Semaglutide',
        brand: 'Avelara Clinical',
        category: 'Endocrinology & Cold Chain',
        description: 'GLP-1 receptor agonist sterile parenteral solution requiring continuous 2°C to 8°C cold-chain fulfillment and calibrated injector pen verification.',
        manufacturer: 'Novo Nordisk Biologics',
        dosage: '1 mL Sterile Vial + Precision Injector Pen',
        price: 189.0,
        minStock: 15,
        rx: 1,
        img: '/src/assets/images/med_insulin_vial_1795870817814.jpg',
        batches: [
          { batch: 'SEM-2026-CC1', mfg: '2026-02-01', exp: '2027-06-15', qty: 42, wh: 'WH-COLDCHAIN-01', qs: 'APPROVED' },
          { batch: 'SEM-2025-EXP', mfg: '2024-03-01', exp: '2025-12-31', qty: 8, wh: 'WH-COLDCHAIN-01', qs: 'QUARANTINED' },
        ],
      },
      {
        name: 'Atorvastatin Calcium 20mg',
        generic: 'Atorvastatin',
        brand: 'LipiGuard Rx',
        category: 'Cardiovascular',
        description: 'HMG-CoA reductase inhibitor indicated for hyperlipidemia management and cardiovascular risk reduction.',
        manufacturer: 'Pfizer Laboratories',
        dosage: '30 Tablets · Amber Glass Bottle',
        price: 32.0,
        minStock: 25,
        rx: 1,
        img: '/src/assets/images/med_cardiac_tablets_1795870817998.jpg',
        batches: [
          { batch: 'ATR-2026-C1', mfg: '2026-03-12', exp: soonDate, qty: 20, wh: 'WH-CENTRAL-C1', qs: 'APPROVED' },
          { batch: 'ATR-2026-C2', mfg: '2026-06-01', exp: '2028-06-01', qty: 90, wh: 'WH-SOUTH-D1', qs: 'APPROVED' },
        ],
      },
      {
        name: 'Salbutamol 100mcg Metered Inhaler',
        generic: 'Albuterol Sulfate',
        brand: 'Ventoflo 100',
        category: 'Respiratory',
        description: 'Short-acting beta-2 adrenergic bronchodilator with integrated 200-actuation dose counter for acute bronchospasm relief.',
        manufacturer: 'AstraZeneca Respiratory',
        dosage: '200 Actuations · Metered-Dose Inhaler',
        price: 44.75,
        minStock: 20,
        rx: 1,
        img: '/src/assets/images/med_inhaler_respiratory_1795870818300.jpg',
        batches: [
          { batch: 'SLB-2026-R2', mfg: '2026-02-18', exp: '2027-10-18', qty: 54, wh: 'WH-NORTH-A1', qs: 'APPROVED' },
        ],
      },
      {
        name: 'Acetaminophen Clinical 500mg',
        generic: 'Paracetamol',
        brand: 'Medi-Guard OTC',
        category: 'Analgesics & Antipyretics',
        description: 'Pharmaceutical-grade analgesic and antipyretic capsules formulated for rapid fever reduction and mild-to-moderate pain relief.',
        manufacturer: 'Sanofi Consumer Health',
        dosage: '20 Capsules · Dual Foil Blister',
        price: 12.25,
        minStock: 40,
        rx: 0,
        img: '/src/assets/images/med_antibiotic_capsules_1795870816954.jpg',
        batches: [
          { batch: 'ACT-2026-09', mfg: '2026-05-01', exp: '2028-05-01', qty: 180, wh: 'WH-CENTRAL-C1', qs: 'APPROVED' },
        ],
      },
      {
        name: 'Azithromycin 500mg USP',
        generic: 'Azithromycin Dihydrate',
        brand: 'ZithroCore',
        category: 'Antibiotics',
        description: 'Macrolide antibiotic indicated for community-acquired pneumonia and sinusitis. Controlled batch stock for concurrency-critical dispatch.',
        manufacturer: 'Teva Pharmaceuticals',
        dosage: '6 Tablets · Unit-Dose Pack',
        price: 29.0,
        minStock: 15,
        rx: 1,
        img: '/src/assets/images/med_antibiotic_capsules_1795870816954.jpg',
        batches: [
          { batch: 'AZT-2026-LOW', mfg: '2026-04-20', exp: '2027-09-20', qty: 10, wh: 'WH-NORTH-A1', qs: 'APPROVED' },
        ],
      },
      {
        name: 'Insulin Glargine 100U/mL',
        generic: 'Insulin Glargine',
        brand: 'BasalCare Sterile',
        category: 'Endocrinology & Cold Chain',
        description: 'Long-acting basal human insulin analog maintained under continuous 2°C–8°C thermal monitoring from vault to patient doorstep.',
        manufacturer: 'Eli Lilly Biopharma',
        dosage: '10 mL Multi-Dose Sterile Vial',
        price: 142.0,
        minStock: 20,
        rx: 1,
        img: '/src/assets/images/med_insulin_vial_1795870817814.jpg',
        batches: [
          { batch: 'INS-2026-CC4', mfg: '2026-03-05', exp: '2027-07-05', qty: 35, wh: 'WH-COLDCHAIN-01', qs: 'APPROVED' },
        ],
      },
      {
        name: 'Metoprolol Succinate ER 50mg',
        generic: 'Metoprolol Succinate',
        brand: 'CardioCalm ER',
        category: 'Cardiovascular',
        description: 'Extended-release selective beta-1 blocker for hypertension, angina, and chronic heart failure management.',
        manufacturer: 'Novartis Pharma',
        dosage: '30 Extended-Release Tablets',
        price: 27.4,
        minStock: 25,
        rx: 1,
        img: '/src/assets/images/med_cardiac_tablets_1795870817998.jpg',
        batches: [
          { batch: 'MTP-2026-E1', mfg: '2026-01-22', exp: med60Date, qty: 75, wh: 'WH-SOUTH-D1', qs: 'APPROVED' },
        ],
      },
      {
        name: 'Budesonide / Formoterol 160/4.5mcg',
        generic: 'Budesonide + Formoterol',
        brand: 'PulmoSync',
        category: 'Respiratory',
        description: 'Dual inhaled corticosteroid and long-acting bronchodilator therapy for persistent asthma and COPD airflow control.',
        manufacturer: 'AstraZeneca Respiratory',
        dosage: '120 Actuations · Dry-Powder Inhaler',
        price: 78.5,
        minStock: 15,
        rx: 1,
        img: '/src/assets/images/med_inhaler_respiratory_1795870818300.jpg',
        batches: [
          { batch: 'BDS-2026-P1', mfg: '2026-04-14', exp: '2028-01-14', qty: 14, wh: 'WH-CENTRAL-C1', qs: 'APPROVED' },
        ],
      },
      {
        name: 'Omeprazole Delayed-Release 20mg',
        generic: 'Omeprazole',
        brand: 'GastroShield OTC',
        category: 'Gastrointestinal',
        description: 'Proton pump inhibitor formulated with enteric-coated granules for 24-hour gastric acid suppression and GERD relief.',
        manufacturer: 'Bayer Healthcare',
        dosage: '28 Delayed-Release Capsules',
        price: 18.9,
        minStock: 30,
        rx: 0,
        img: '/src/assets/images/med_cardiac_tablets_1795870817998.jpg',
        batches: [
          { batch: 'OMP-2026-G2', mfg: '2026-05-11', exp: '2028-05-11', qty: 110, wh: 'WH-SOUTH-D1', qs: 'APPROVED' },
        ],
      },
    ];

    for (const m of medicinesData) {
      const res = insertMed.run(
        m.name,
        m.generic,
        m.brand,
        m.category,
        m.description,
        m.manufacturer,
        m.dosage,
        m.price,
        m.minStock,
        m.rx,
        m.img
      );
      const medId = Number(res.lastInsertRowid);
      for (const b of m.batches) {
        const bRes = insertBatch.run(medId, b.batch, b.mfg, b.exp, b.qty, 0, b.wh, b.qs);
        insertMove.run(medId, Number(bRes.lastInsertRowid), b.qty, b.wh, `Initial warehouse stock (${b.batch})`);
      }
    }

    const custRes = db.prepare(`
      INSERT INTO users (name, email, password_hash, role, phone, saved_addresses_json, active)
      VALUES (?, ?, ?, 'CUSTOMER', ?, ?, 1)
    `).run(
      'Dr. Elena Vance (Mercy Clinic)',
      'elena.vance@mercyclinic.example',
      '$2b$10$DISABLED_SEED_ACCOUNT_USE_REGISTRATION_OR_LOGIN',
      '+1-415-555-0184',
      JSON.stringify([
        {
          id: 'addr-seed-1',
          label: 'Mercy Outpatient Pharmacy',
          line1: '480 Sutter Medical Plaza, Suite 310',
          city: 'San Francisco',
          state: 'CA',
          postalCode: '94108',
        },
      ])
    );
    const seedCustId = Number(custRes.lastInsertRowid);

    const sampleOrders = [
      { num: 'ORD-2026-1001', medId: 1, medName: 'Amoxicillin + Clavulanate 625mg', batchId: 1, batchNum: 'AMX-2026-A1', qty: 4, price: 24.5, status: 'DELIVERED', payStatus: 'SUCCESS', method: 'UPI', daysAgo: 6, trk: 'APX-TRK-904101' },
      { num: 'ORD-2026-1002', medId: 2, medName: 'Semaglutide Sterile Injection 10mg/mL', batchId: 3, batchNum: 'SEM-2026-CC1', qty: 2, price: 189.0, status: 'SHIPPED', payStatus: 'SUCCESS', method: 'CREDIT_CARD', daysAgo: 4, trk: 'APX-TRK-904102' },
      { num: 'ORD-2026-1003', medId: 3, medName: 'Atorvastatin Calcium 20mg', batchId: 5, batchNum: 'ATR-2026-C1', qty: 5, price: 32.0, status: 'CONFIRMED', payStatus: 'SUCCESS', method: 'NET_BANKING', daysAgo: 2, trk: 'APX-TRK-904103' },
      { num: 'ORD-2026-1004', medId: 4, medName: 'Salbutamol 100mcg Metered Inhaler', batchId: 7, batchNum: 'SLB-2026-R2', qty: 3, price: 44.75, status: 'PROCESSING', payStatus: 'SUCCESS', method: 'DEBIT_CARD', daysAgo: 1, trk: 'APX-TRK-904104' },
      { num: 'ORD-2026-1005', medId: 5, medName: 'Acetaminophen Clinical 500mg', batchId: 8, batchNum: 'ACT-2026-09', qty: 6, price: 12.25, status: 'DELIVERED', payStatus: 'SUCCESS', method: 'UPI', daysAgo: 0, trk: 'APX-TRK-904105' },
    ];

    for (const o of sampleOrders) {
      const subtotal = Number((o.qty * o.price).toFixed(2));
      const tax = Number((subtotal * 0.05).toFixed(2));
      const shipping = subtotal >= 100 ? 0 : 8.5;
      const total = Number((subtotal + tax + shipping).toFixed(2));
      const createdAtSql = `datetime('now', '-${o.daysAgo} days')`;
      const estDelivery = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);

      const oRes = db.prepare(`
        INSERT INTO orders (
          order_number, customer_id, idempotency_key, subtotal, tax, shipping_fee, total_amount,
          payment_status, order_status, delivery_address_json, prescription_file_name,
          prescription_status, prescription_remarks, prescription_verified, prescription_verified_by,
          tracking_number, estimated_delivery, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'APPROVED', 'Verified demo prescription', 1, 'pharmacist@apothecary.local', ?, ?, ${createdAtSql}, ${createdAtSql})
      `).run(
        o.num,
        seedCustId,
        `seed-idem-${o.num}`,
        subtotal,
        tax,
        shipping,
        total,
        o.payStatus,
        o.status,
        JSON.stringify({
          recipientName: 'Dr. Elena Vance',
          phone: '+1-415-555-0184',
          line1: '480 Sutter Medical Plaza, Suite 310',
          city: 'San Francisco',
          state: 'CA',
          postalCode: '94108',
        }),
        'RX-MERCY-2026.pdf',
        o.trk,
        estDelivery
      );
      const orderId = Number(oRes.lastInsertRowid);

      db.prepare(`
        INSERT INTO order_items (order_id, medicine_id, medicine_name, batch_id, batch_number, quantity, unit_price, prescription_required)
        VALUES (?, ?, ?, ?, ?, ?, ?, 1)
      `).run(orderId, o.medId, o.medName, o.batchId, o.batchNum, o.qty, o.price);

      db.prepare(`
        INSERT INTO order_timeline (order_id, status, note, actor, created_at)
        VALUES (?, ?, ?, 'fulfillment-system', ${createdAtSql})
      `).run(orderId, o.status, `Order ${o.num} progressed to ${o.status}`);

      db.prepare(`
        INSERT INTO payments (transaction_id, order_id, customer_id, amount, method, status, masked_reference, is_sandbox, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 1, ${createdAtSql})
      `).run(`TXN-${o.num}`, orderId, seedCustId, total, o.method, o.payStatus, `${o.method} •••• 4821 (Sandbox)`);
    }

    seedProcurementAndShipmentsIfEmpty();
  });
}

function seedProcurementAndShipmentsIfEmpty() {
  const poCount = db.prepare('SELECT COUNT(*) as cnt FROM purchase_orders').get() as { cnt: number };
  if (poCount.cnt === 0) {
    const sup1 = db.prepare('SELECT id FROM suppliers ORDER BY id ASC LIMIT 1').get() as { id: number } | undefined;
    const wh1 = db.prepare('SELECT id FROM warehouses ORDER BY id ASC LIMIT 1').get() as { id: number } | undefined;
    const med6 = db.prepare('SELECT id, name FROM medicines WHERE id = 6').get() as { id: number; name: string } | undefined;
    const med9 = db.prepare('SELECT id, name FROM medicines WHERE id = 9').get() as { id: number; name: string } | undefined;

    if (sup1 && wh1 && med6) {
      const po1 = db.prepare(`
        INSERT INTO purchase_orders (po_number, supplier_id, warehouse_id, status, supplier_ack_status, total_amount, expected_delivery_date, created_by, approved_by)
        VALUES ('PO-2026-5001', ?, ?, 'ORDERED', 'ACKNOWLEDGED', 1450.00, date('now', '+5 days'), 'warehouse@apothecary.local', 'admin@apothecary.local')
      `).run(sup1.id, wh1.id);
      db.prepare(`
        INSERT INTO purchase_order_items (po_id, medicine_id, medicine_name, ordered_qty, received_qty, damaged_qty, unit_cost)
        VALUES (?, ?, ?, 100, 0, 0, 14.50)
      `).run(Number(po1.lastInsertRowid), med6.id, med6.name);

      if (med9) {
        const po2 = db.prepare(`
          INSERT INTO purchase_orders (po_number, supplier_id, warehouse_id, status, supplier_ack_status, total_amount, expected_delivery_date, actual_delivery_date, created_by, approved_by)
          VALUES ('PO-2026-4988', ?, ?, 'RECEIVED', 'DISPATCHED', 2100.00, date('now', '-2 days'), date('now', '-2 days'), 'admin@apothecary.local', 'admin@apothecary.local')
        `).run(sup1.id, wh1.id);
        db.prepare(`
          INSERT INTO purchase_order_items (po_id, medicine_id, medicine_name, ordered_qty, received_qty, damaged_qty, unit_cost)
          VALUES (?, ?, ?, 50, 50, 0, 42.00)
        `).run(Number(po2.lastInsertRowid), med9.id, med9.name);
      }

      db.prepare(`
        INSERT INTO purchase_requests (request_number, medicine_id, warehouse_id, requested_qty, current_stock, required_delivery_date, status, requested_by, notes)
        VALUES ('PR-2026-301', ?, ?, 80, 10, date('now', '+7 days'), 'OPEN', 'warehouse@apothecary.local', 'Azithromycin below minimum stock threshold (15)')
      `).run(med6.id, wh1.id);
    }
  }

  const shipCount = db.prepare('SELECT COUNT(*) as cnt FROM shipments').get() as { cnt: number };
  if (shipCount.cnt === 0) {
    const shippedOrder = db.prepare(`SELECT id, tracking_number FROM orders WHERE order_status IN ('SHIPPED', 'DELIVERED') ORDER BY id ASC LIMIT 1`).get() as any;
    if (shippedOrder) {
      db.prepare(`
        INSERT OR IGNORE INTO shipments (shipment_number, order_id, tracking_number, delivery_partner_name, package_details, dispatch_date, status, proof_of_delivery, delivered_at, is_simulated)
        VALUES ('SHP-2026-901', ?, ?, 'Metro Cold-Chain Fleet (Simulated)', 'Insulated Clinical Parcel · 1.2kg', date('now', '-5 days'), 'DELIVERED', 'Signed by Mercy Clinic Receiving Desk', datetime('now', '-4 days'), 1)
      `).run(shippedOrder.id, shippedOrder.tracking_number);
    }
  }

  const notifCount = db.prepare('SELECT COUNT(*) as cnt FROM notifications').get() as { cnt: number };
  if (notifCount.cnt === 0) {
    db.prepare(`
      INSERT INTO notifications (target_role, title, message, category)
      VALUES
        ('ADMIN', 'Low Stock Alert: Azithromycin 500mg USP', 'Available stock (10) is below minimum threshold (15).', 'LOW_STOCK'),
        ('WAREHOUSE_MANAGER', 'Expiry Watch (30 Days): Atorvastatin Calcium 20mg', 'Batch ATR-2026-C1 (20 units) expires within 30 days.', 'EXPIRY_ALERT')
    `).run();
  }
}
