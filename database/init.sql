-- Apothecary Express MySQL Microservices Schemas
-- Independent database ownership per microservice

CREATE DATABASE IF NOT EXISTS apothecary_users;
CREATE DATABASE IF NOT EXISTS apothecary_medicines;
CREATE DATABASE IF NOT EXISTS apothecary_orders;
CREATE DATABASE IF NOT EXISTS apothecary_payments;
CREATE DATABASE IF NOT EXISTS apothecary_suppliers;
CREATE DATABASE IF NOT EXISTS apothecary_warehouses;
CREATE DATABASE IF NOT EXISTS apothecary_deliveries;

USE apothecary_users;
CREATE TABLE IF NOT EXISTS users (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('ADMIN', 'CUSTOMER', 'PHARMACIST', 'WAREHOUSE_MANAGER', 'SUPPLIER', 'DELIVERY_PARTNER') NOT NULL DEFAULT 'CUSTOMER',
  phone VARCHAR(40),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

USE apothecary_medicines;
CREATE TABLE IF NOT EXISTS medicines (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(200) NOT NULL,
  generic_name VARCHAR(200) NOT NULL,
  brand VARCHAR(120) NOT NULL,
  category VARCHAR(120) NOT NULL,
  description TEXT,
  manufacturer VARCHAR(160) NOT NULL,
  unit_price DECIMAL(10, 2) NOT NULL,
  min_stock_level INT NOT NULL DEFAULT 20,
  prescription_required BOOLEAN NOT NULL DEFAULT FALSE,
  image_url VARCHAR(500),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  version BIGINT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS medicine_batches (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  medicine_id BIGINT NOT NULL,
  batch_number VARCHAR(80) NOT NULL,
  manufacturing_date DATE NOT NULL,
  expiry_date DATE NOT NULL,
  total_quantity INT NOT NULL CHECK (total_quantity >= 0),
  reserved_quantity INT NOT NULL DEFAULT 0 CHECK (reserved_quantity >= 0),
  warehouse_location VARCHAR(120) NOT NULL,
  quality_status ENUM('APPROVED', 'QUARANTINED', 'RECALLED', 'DISPOSED') NOT NULL DEFAULT 'APPROVED',
  version BIGINT NOT NULL DEFAULT 0,
  UNIQUE KEY uk_med_batch (medicine_id, batch_number),
  CONSTRAINT fk_batch_med FOREIGN KEY (medicine_id) REFERENCES medicines(id)
);

CREATE TABLE IF NOT EXISTS stock_reservations (
  id VARCHAR(64) PRIMARY KEY,
  idempotency_key VARCHAR(128) NOT NULL,
  order_id BIGINT NULL,
  medicine_id BIGINT NOT NULL,
  batch_id BIGINT NOT NULL,
  quantity INT NOT NULL,
  status ENUM('RESERVED', 'CONFIRMED', 'RELEASED') NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_res_idem (idempotency_key, medicine_id, batch_id)
);

USE apothecary_orders;
CREATE TABLE IF NOT EXISTS orders (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  order_number VARCHAR(64) NOT NULL UNIQUE,
  customer_id BIGINT NOT NULL,
  idempotency_key VARCHAR(128) NOT NULL UNIQUE,
  total_amount DECIMAL(10, 2) NOT NULL,
  payment_status ENUM('PENDING', 'SUCCESS', 'FAILED', 'REFUNDED') NOT NULL,
  order_status ENUM('PENDING', 'STOCK_RESERVED', 'PAYMENT_PENDING', 'CONFIRMED', 'PROCESSING', 'PACKED', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED', 'FAILED') NOT NULL,
  delivery_address TEXT NOT NULL,
  prescription_file_name VARCHAR(255),
  prescription_verified BOOLEAN NOT NULL DEFAULT FALSE,
  prescription_status ENUM('NOT_REQUIRED', 'PENDING_REVIEW', 'APPROVED', 'RESUBMISSION_REQUIRED', 'REJECTED') NOT NULL DEFAULT 'NOT_REQUIRED',
  prescription_remarks TEXT,
  tracking_number VARCHAR(64) NOT NULL UNIQUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS order_items (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  order_id BIGINT NOT NULL,
  medicine_id BIGINT NOT NULL,
  medicine_name VARCHAR(200) NOT NULL,
  batch_id BIGINT NOT NULL,
  batch_number VARCHAR(80) NOT NULL,
  quantity INT NOT NULL,
  unit_price DECIMAL(10, 2) NOT NULL,
  CONSTRAINT fk_item_order FOREIGN KEY (order_id) REFERENCES orders(id)
);

CREATE TABLE IF NOT EXISTS return_requests (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  order_id BIGINT NOT NULL,
  customer_id BIGINT NOT NULL,
  reason TEXT NOT NULL,
  status ENUM('REQUESTED', 'APPROVED', 'REJECTED', 'COMPLETED') NOT NULL DEFAULT 'REQUESTED',
  resolution_note TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_return_order FOREIGN KEY (order_id) REFERENCES orders(id)
);

USE apothecary_payments;
CREATE TABLE IF NOT EXISTS payments (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  transaction_id VARCHAR(80) NOT NULL UNIQUE,
  order_id BIGINT NOT NULL,
  customer_id BIGINT NOT NULL,
  amount DECIMAL(10, 2) NOT NULL,
  method ENUM('UPI', 'DEBIT_CARD', 'CREDIT_CARD', 'NET_BANKING', 'COD') NOT NULL,
  status ENUM('PENDING', 'SUCCESS', 'FAILED', 'REFUNDED') NOT NULL,
  masked_reference VARCHAR(100) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

USE apothecary_suppliers;
CREATE TABLE IF NOT EXISTS suppliers (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT NULL,
  company_name VARCHAR(180) NOT NULL,
  contact_person VARCHAR(140) NOT NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  phone VARCHAR(40),
  address TEXT,
  license_number VARCHAR(100) NOT NULL,
  verification_status ENUM('PENDING', 'APPROVED', 'REJECTED') NOT NULL DEFAULT 'PENDING',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS purchase_orders (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  po_number VARCHAR(64) NOT NULL UNIQUE,
  supplier_id BIGINT NOT NULL,
  warehouse_id BIGINT NOT NULL,
  status ENUM('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'ORDERED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED') NOT NULL DEFAULT 'PENDING_APPROVAL',
  supplier_ack_status ENUM('PENDING', 'ACKNOWLEDGED', 'DISPATCHED', 'REJECTED') NOT NULL DEFAULT 'PENDING',
  total_amount DECIMAL(12, 2) NOT NULL,
  expected_delivery_date DATE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

USE apothecary_warehouses;
CREATE TABLE IF NOT EXISTS warehouses (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(40) NOT NULL UNIQUE,
  name VARCHAR(150) NOT NULL,
  city VARCHAR(100) NOT NULL,
  manager_name VARCHAR(140),
  capacity INT NOT NULL DEFAULT 5000,
  active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS warehouse_transfers (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  transfer_number VARCHAR(64) NOT NULL UNIQUE,
  source_warehouse VARCHAR(80) NOT NULL,
  dest_warehouse VARCHAR(80) NOT NULL,
  medicine_id BIGINT NOT NULL,
  batch_number VARCHAR(80) NOT NULL,
  quantity INT NOT NULL,
  status ENUM('REQUESTED', 'DISPATCHED', 'RECEIVED') NOT NULL DEFAULT 'REQUESTED',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS medicine_recalls (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  recall_number VARCHAR(64) NOT NULL UNIQUE,
  batch_id BIGINT NOT NULL,
  batch_number VARCHAR(80) NOT NULL,
  severity ENUM('CLASS_I', 'CLASS_II', 'CLASS_III') NOT NULL DEFAULT 'CLASS_I',
  reason TEXT NOT NULL,
  status ENUM('ACTIVE', 'RESOLVED') NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

USE apothecary_deliveries;
CREATE TABLE IF NOT EXISTS shipments (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  shipment_number VARCHAR(64) NOT NULL UNIQUE,
  order_id BIGINT NOT NULL UNIQUE,
  tracking_number VARCHAR(64) NOT NULL,
  delivery_partner_id BIGINT NULL,
  delivery_partner_name VARCHAR(140),
  package_details VARCHAR(255),
  status ENUM('ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'DELIVERY_FAILED') NOT NULL DEFAULT 'ASSIGNED',
  proof_of_delivery VARCHAR(255),
  delivered_at TIMESTAMP NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
