-- =============================================================================
-- Brew House Cafe — MySQL Relational Schema, Stored Function & Stored Procedure
-- Used alongside MongoDB (which stores flexible menu categories, items/options & settings)
-- Import via: mysql -u root -p brew_house_cafe < server/sql/schema.sql
-- =============================================================================

CREATE DATABASE IF NOT EXISTS brew_house_cafe
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE brew_house_cafe;

-- 1. Staff Users (RBAC: owner, manager, cashier, kitchen)
CREATE TABLE IF NOT EXISTS users (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(254) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('owner', 'manager', 'cashier', 'kitchen') NOT NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_users_role_active (role, active)
) ENGINE=InnoDB;

-- 2. CRM Customers (automatically saved & updated from orders)
CREATE TABLE IF NOT EXISTS customers (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL DEFAULT '',
  phone VARCHAR(40) NOT NULL UNIQUE,
  email VARCHAR(254) NOT NULL DEFAULT '',
  visits INT UNSIGNED NOT NULL DEFAULT 0,
  lifetime_spend DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  last_visit_at DATETIME NULL,
  favorite_items_json JSON NULL,
  tags_json JSON NULL,
  notes TEXT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_customers_name (name),
  INDEX idx_customers_last_visit (last_visit_at)
) ENGINE=InnoDB;

-- 3. Cafe Tables (NFC tag targets: https://domain.com/t/<table_number>?k=<nfc_key>)
CREATE TABLE IF NOT EXISTS cafe_tables (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  table_number INT UNSIGNED NOT NULL UNIQUE,
  nfc_key VARCHAR(32) NOT NULL,
  seats TINYINT UNSIGNED NOT NULL DEFAULT 4,
  area VARCHAR(60) NOT NULL DEFAULT 'indoor',
  status ENUM('available', 'occupied', 'reserved') NOT NULL DEFAULT 'available',
  seated_at DATETIME NULL,
  current_guests TINYINT UNSIGNED NOT NULL DEFAULT 0,
  current_customer_name VARCHAR(120) NOT NULL DEFAULT '',
  current_customer_phone VARCHAR(40) NOT NULL DEFAULT '',
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_tables_active_area (active, area)
) ENGINE=InnoDB;

-- 4. Orders (transactional header; items saved atomically in order_items)
CREATE TABLE IF NOT EXISTS orders (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_number VARCHAR(40) NOT NULL UNIQUE,
  table_id INT UNSIGNED NULL,
  table_number INT UNSIGNED NULL,
  customer_id INT UNSIGNED NULL,
  customer_name VARCHAR(120) NOT NULL,
  phone VARCHAR(40) NOT NULL DEFAULT '',
  subtotal DECIMAL(10, 2) NOT NULL,
  tax DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  total DECIMAL(10, 2) NOT NULL,
  payment_method ENUM('cash', 'card', 'online', 'unpaid') NOT NULL DEFAULT 'unpaid',
  payment_status ENUM('unpaid', 'paid', 'refunded') NOT NULL DEFAULT 'unpaid',
  status ENUM('received', 'preparing', 'ready', 'served', 'cancelled') NOT NULL DEFAULT 'received',
  order_note VARCHAR(500) NOT NULL DEFAULT '',
  source ENUM('customer', 'staff') NOT NULL DEFAULT 'customer',
  created_by INT UNSIGNED NULL,
  access_token_hash CHAR(64) NOT NULL,
  paid_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_orders_table FOREIGN KEY (table_id) REFERENCES cafe_tables(id) ON DELETE SET NULL,
  CONSTRAINT fk_orders_customer FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL,
  CONSTRAINT fk_orders_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_orders_status_created (status, created_at),
  INDEX idx_orders_table_status (table_number, status),
  INDEX idx_orders_phone (phone),
  INDEX idx_orders_paid_at (payment_status, paid_at)
) ENGINE=InnoDB;

-- 5. Order Items (line-item snapshots referencing MongoDB MenuItem ObjectId)
CREATE TABLE IF NOT EXISTS order_items (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id BIGINT UNSIGNED NOT NULL,
  menu_item_id VARCHAR(24) NOT NULL,
  item_name VARCHAR(120) NOT NULL,
  category_name VARCHAR(80) NOT NULL DEFAULT 'Uncategorized',
  quantity INT UNSIGNED NOT NULL,
  unit_price DECIMAL(10, 2) NOT NULL,
  size_option VARCHAR(60) NOT NULL DEFAULT '',
  milk_option VARCHAR(60) NOT NULL DEFAULT '',
  extra_shot TINYINT(1) NOT NULL DEFAULT 0,
  syrup_option VARCHAR(60) NOT NULL DEFAULT '',
  addon_option VARCHAR(60) NOT NULL DEFAULT '',
  item_note VARCHAR(300) NOT NULL DEFAULT '',
  CONSTRAINT fk_order_items_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  INDEX idx_order_items_order (order_id),
  INDEX idx_order_items_category (category_name),
  INDEX idx_order_items_name (item_name)
) ENGINE=InnoDB;

-- 6. Payments Ledger (cashier settlements & refunds)
CREATE TABLE IF NOT EXISTS payments (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id BIGINT UNSIGNED NOT NULL,
  method ENUM('cash', 'card', 'online') NOT NULL,
  amount DECIMAL(10, 2) NOT NULL,
  status ENUM('paid', 'refunded') NOT NULL DEFAULT 'paid',
  paid_by INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_payments_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  CONSTRAINT fk_payments_user FOREIGN KEY (paid_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_payments_order (order_id),
  INDEX idx_payments_created (created_at)
) ENGINE=InnoDB;

-- 7. Seat Reservations
CREATE TABLE IF NOT EXISTS reservations (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  booking_code VARCHAR(32) NOT NULL UNIQUE,
  customer_id INT UNSIGNED NULL,
  name VARCHAR(120) NOT NULL,
  phone VARCHAR(40) NOT NULL,
  reservation_date DATE NOT NULL,
  reservation_time CHAR(5) NOT NULL,
  guests TINYINT UNSIGNED NOT NULL,
  area VARCHAR(60) NOT NULL DEFAULT '',
  preferred_table INT UNSIGNED NULL,
  status ENUM('pending', 'confirmed', 'seated', 'cancelled', 'no-show') NOT NULL DEFAULT 'pending',
  note VARCHAR(500) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_reservations_customer FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL,
  INDEX idx_reservations_date_status (reservation_date, status),
  INDEX idx_reservations_date_table (reservation_date, preferred_table)
) ENGINE=InnoDB;

-- 8. Closed Time Blocks (holidays / private cafe events)
CREATE TABLE IF NOT EXISTS closed_time_blocks (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  block_date DATE NOT NULL,
  start_time CHAR(5) NOT NULL,
  end_time CHAR(5) NOT NULL,
  area VARCHAR(60) NOT NULL DEFAULT '',
  reason VARCHAR(250) NOT NULL DEFAULT '',
  created_by INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_closures_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_closures_date (block_date)
) ENGINE=InnoDB;

-- 9. Live Table Service Requests (Waiter Call & Bill Request)
CREATE TABLE IF NOT EXISTS service_requests (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  table_number INT UNSIGNED NOT NULL,
  request_type ENUM('waiter', 'bill') NOT NULL,
  status ENUM('open', 'acknowledged', 'fulfilled', 'cancelled') NOT NULL DEFAULT 'open',
  handled_by INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_service_requests_user FOREIGN KEY (handled_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_service_requests_status_created (status, created_at)
) ENGINE=InnoDB;

-- 10. Private Customer Feedback Inbox (separate from public Google Review link)
CREATE TABLE IF NOT EXISTS feedback (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  table_number INT UNSIGNED NULL,
  order_number VARCHAR(40) NOT NULL DEFAULT '',
  rating TINYINT UNSIGNED NOT NULL,
  comment TEXT NOT NULL,
  customer_name VARCHAR(120) NOT NULL DEFAULT '',
  customer_phone VARCHAR(40) NOT NULL DEFAULT '',
  status ENUM('new', 'read', 'resolved') NOT NULL DEFAULT 'new',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_feedback_status_created (status, created_at)
) ENGINE=InnoDB;

-- =============================================================================
-- STORED FUNCTION: Calculate Order Total With Tax
-- Returns subtotal + rounded tax amount for consistent monetary math in MySQL.
-- =============================================================================
DROP FUNCTION IF EXISTS fn_calculate_order_total_with_tax;
DELIMITER //
CREATE FUNCTION fn_calculate_order_total_with_tax(
  p_subtotal DECIMAL(10, 2),
  p_tax_rate DECIMAL(5, 4)
) RETURNS DECIMAL(10, 2)
DETERMINISTIC
BEGIN
  RETURN ROUND(p_subtotal + ROUND(p_subtotal * p_tax_rate, 2), 2);
END //
DELIMITER ;

-- =============================================================================
-- STORED PROCEDURE: Daily Sales Summary (JOIN + GROUP BY)
-- Joins orders with order_items and payments to produce daily revenue,
-- order counts, items sold, and average order value for a date range.
-- =============================================================================
DROP PROCEDURE IF EXISTS sp_daily_sales_summary;
DELIMITER //
CREATE PROCEDURE sp_daily_sales_summary(
  IN p_from_date DATE,
  IN p_to_date DATE
)
BEGIN
  SELECT
    DATE(CONVERT_TZ(o.created_at, '+00:00', '+05:00')) AS sale_date,
    COUNT(o.id) AS order_count,
    SUM(CASE WHEN o.payment_status = 'paid' THEN 1 ELSE 0 END) AS paid_order_count,
    COALESCE(SUM(item_totals.items_qty), 0) AS items_sold,
    ROUND(COALESCE(SUM(CASE WHEN o.payment_status = 'paid' THEN COALESCE(p.amount, o.total) ELSE 0 END), 0), 2) AS sales,
    ROUND(COALESCE(AVG(o.total), 0), 2) AS average_order_value
  FROM orders o
  LEFT JOIN (
    SELECT order_id, SUM(quantity) AS items_qty
    FROM order_items
    GROUP BY order_id
  ) item_totals ON item_totals.order_id = o.id
  LEFT JOIN payments p ON p.order_id = o.id AND p.status = 'paid'
  WHERE o.status <> 'cancelled'
    AND (p_from_date IS NULL OR DATE(CONVERT_TZ(o.created_at, '+00:00', '+05:00')) >= p_from_date)
    AND (p_to_date IS NULL OR DATE(CONVERT_TZ(o.created_at, '+00:00', '+05:00')) <= p_to_date)
  GROUP BY sale_date
  ORDER BY sale_date ASC;
END //
DELIMITER ;

-- =============================================================================
-- SAMPLE SEED DATA (12 Cafe Tables with secret NFC keys; run `npm run seed` for staff & menu)
-- =============================================================================
INSERT IGNORE INTO cafe_tables (table_number, nfc_key, seats, area, status, active) VALUES
  (1, 't1k9a2', 2, 'window', 'available', 1),
  (2, 't2m4b8', 2, 'window', 'available', 1),
  (3, 't3p7c5', 4, 'window', 'available', 1),
  (4, 't4q2d9', 4, 'indoor', 'available', 1),
  (5, 't5r8e1', 4, 'indoor', 'available', 1),
  (6, 't6s3f4', 6, 'indoor', 'available', 1),
  (7, 't7u6g7', 4, 'outdoor', 'available', 1),
  (8, 't8v1h2', 4, 'outdoor', 'available', 1),
  (9, 't9w5j6', 6, 'outdoor', 'available', 1),
  (10, 't0x8k3', 2, 'indoor', 'available', 1),
  (11, 't1y2m9', 4, 'indoor', 'available', 1),
  (12, 'a8f3c2', 4, 'window', 'available', 1);
