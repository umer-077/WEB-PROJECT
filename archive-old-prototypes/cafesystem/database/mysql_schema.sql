-- =============================================================================
-- Brew House Cafe System — MySQL Relational Schema, Stored Function & Procedure
-- Database: cafesystem (MySQL 8+ / MariaDB 10.4+)
-- =============================================================================

CREATE DATABASE IF NOT EXISTS brew_house_system
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE brew_house_system;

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

-- 2. Cafe Tables (each physical NFC sticker & QR plate holds /t/<table_number>?k=<nfc_key>)
CREATE TABLE IF NOT EXISTS cafe_tables (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  table_number INT UNSIGNED NOT NULL UNIQUE,
  nfc_key VARCHAR(32) NOT NULL,
  seats TINYINT UNSIGNED NOT NULL DEFAULT 4,
  area ENUM('indoor', 'outdoor', 'window') NOT NULL DEFAULT 'indoor',
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_tables_active_area (active, area)
) ENGINE=InnoDB;

-- 3. CRM Customers (auto-saved & deduplicated by canonical phone number)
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

-- 4. Seat Reservations
CREATE TABLE IF NOT EXISTS reservations (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  booking_code VARCHAR(32) NOT NULL UNIQUE,
  customer_id INT UNSIGNED NULL,
  name VARCHAR(120) NOT NULL,
  phone VARCHAR(40) NOT NULL,
  reservation_date DATE NOT NULL,
  reservation_time VARCHAR(10) NOT NULL,
  guests TINYINT UNSIGNED NOT NULL DEFAULT 2,
  area VARCHAR(60) NOT NULL DEFAULT '',
  preferred_table INT UNSIGNED NULL,
  status ENUM('pending', 'confirmed', 'arrived', 'cancelled', 'no-show') NOT NULL DEFAULT 'pending',
  note VARCHAR(500) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_reservations_customer FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL,
  INDEX idx_reservations_date_status (reservation_date, status),
  INDEX idx_reservations_table_date (preferred_table, reservation_date)
) ENGINE=InnoDB;

-- 5. Live Table Sessions (one shared session per seated party from NFC tap until close)
CREATE TABLE IF NOT EXISTS table_sessions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  table_id INT UNSIGNED NOT NULL,
  status ENUM('active', 'closed') NOT NULL DEFAULT 'active',
  started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_activity_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ended_at DATETIME NULL,
  customer_name VARCHAR(120) NOT NULL DEFAULT '',
  customer_phone VARCHAR(40) NOT NULL DEFAULT '',
  reservation_id BIGINT UNSIGNED NULL,
  attention_type ENUM('none', 'waiter', 'bill') NOT NULL DEFAULT 'none',
  attention_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_table_sessions_table FOREIGN KEY (table_id) REFERENCES cafe_tables(id) ON DELETE CASCADE,
  CONSTRAINT fk_table_sessions_reservation FOREIGN KEY (reservation_id) REFERENCES reservations(id) ON DELETE SET NULL,
  INDEX idx_sessions_table_status (table_id, status),
  INDEX idx_sessions_status_activity (status, last_activity_at)
) ENGINE=InnoDB;

-- 6. Orders (saved atomically with order_items inside a MySQL transaction)
CREATE TABLE IF NOT EXISTS orders (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_number VARCHAR(40) NOT NULL UNIQUE,
  table_session_id BIGINT UNSIGNED NULL,
  table_id INT UNSIGNED NULL,
  table_number INT UNSIGNED NULL,
  customer_id INT UNSIGNED NULL,
  customer_name VARCHAR(120) NOT NULL DEFAULT 'Guest',
  phone VARCHAR(40) NOT NULL DEFAULT '',
  subtotal DECIMAL(10, 2) NOT NULL,
  tax DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  total DECIMAL(10, 2) NOT NULL,
  payment_method ENUM('cash', 'card', 'online', 'unpaid') NOT NULL DEFAULT 'unpaid',
  payment_status ENUM('unpaid', 'paid', 'refunded') NOT NULL DEFAULT 'unpaid',
  status ENUM('received', 'preparing', 'ready', 'served', 'cancelled') NOT NULL DEFAULT 'received',
  order_note VARCHAR(500) NOT NULL DEFAULT '',
  source ENUM('customer', 'cashier') NOT NULL DEFAULT 'customer',
  created_by INT UNSIGNED NULL,
  paid_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_orders_session FOREIGN KEY (table_session_id) REFERENCES table_sessions(id) ON DELETE SET NULL,
  CONSTRAINT fk_orders_table FOREIGN KEY (table_id) REFERENCES cafe_tables(id) ON DELETE SET NULL,
  CONSTRAINT fk_orders_customer FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL,
  CONSTRAINT fk_orders_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_orders_session (table_session_id),
  INDEX idx_orders_status_created (status, created_at),
  INDEX idx_orders_phone (phone),
  INDEX idx_orders_paid_at (payment_status, paid_at)
) ENGINE=InnoDB;

-- 7. Order Items (line-item snapshots referencing MongoDB MenuItem ObjectId)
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

-- 8. Payments Ledger
CREATE TABLE IF NOT EXISTS payments (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id BIGINT UNSIGNED NULL,
  table_session_id BIGINT UNSIGNED NULL,
  method ENUM('cash', 'card', 'online') NOT NULL,
  amount DECIMAL(10, 2) NOT NULL,
  status ENUM('paid', 'refunded') NOT NULL DEFAULT 'paid',
  paid_by INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_payments_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  CONSTRAINT fk_payments_session FOREIGN KEY (table_session_id) REFERENCES table_sessions(id) ON DELETE SET NULL,
  CONSTRAINT fk_payments_user FOREIGN KEY (paid_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_payments_order (order_id),
  INDEX idx_payments_created (created_at)
) ENGINE=InnoDB;

-- 9. Private Customer Feedback Inbox (separate from public Google Review link)
CREATE TABLE IF NOT EXISTS feedback (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  table_session_id BIGINT UNSIGNED NULL,
  table_number INT UNSIGNED NULL,
  rating TINYINT UNSIGNED NOT NULL,
  comment TEXT NOT NULL,
  customer_name VARCHAR(120) NOT NULL DEFAULT '',
  customer_phone VARCHAR(40) NOT NULL DEFAULT '',
  status ENUM('new', 'read', 'resolved') NOT NULL DEFAULT 'new',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_feedback_session FOREIGN KEY (table_session_id) REFERENCES table_sessions(id) ON DELETE SET NULL,
  INDEX idx_feedback_status_created (status, created_at)
) ENGINE=InnoDB;

-- 10. Closed Time Blocks (holidays / private events)
CREATE TABLE IF NOT EXISTS closed_time_blocks (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  block_date DATE NOT NULL,
  start_time VARCHAR(10) NOT NULL,
  end_time VARCHAR(10) NOT NULL,
  area VARCHAR(60) NOT NULL DEFAULT '',
  reason VARCHAR(250) NOT NULL DEFAULT '',
  created_by INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_closed_blocks_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_closed_blocks_date (block_date)
) ENGINE=InnoDB;

-- =============================================================================
-- STORED FUNCTION: fn_calculate_order_total_with_tax
-- =============================================================================
DROP FUNCTION IF EXISTS fn_calculate_order_total_with_tax;
DELIMITER //
CREATE FUNCTION fn_calculate_order_total_with_tax(
  p_subtotal DECIMAL(10, 2),
  p_tax_rate DECIMAL(5, 4)
)
RETURNS DECIMAL(10, 2)
DETERMINISTIC
BEGIN
  DECLARE v_subtotal DECIMAL(10, 2);
  DECLARE v_rate DECIMAL(5, 4);
  SET v_subtotal = IFNULL(p_subtotal, 0.00);
  SET v_rate = IFNULL(p_tax_rate, 0.00);
  RETURN ROUND(v_subtotal + (v_subtotal * v_rate), 2);
END //
DELIMITER ;

-- =============================================================================
-- STORED PROCEDURE: sp_daily_sales_summary
-- Uses pre-aggregated order_items subquery to prevent join fan-out.
-- =============================================================================
DROP PROCEDURE IF EXISTS sp_daily_sales_summary;
DELIMITER //
CREATE PROCEDURE sp_daily_sales_summary(
  IN p_from_date DATE,
  IN p_to_date DATE
)
BEGIN
  SELECT
    DATE(o.created_at) AS sale_date,
    COUNT(o.id) AS order_count,
    SUM(CASE WHEN o.payment_status = 'paid' THEN 1 ELSE 0 END) AS paid_order_count,
    COALESCE(SUM(item_totals.items_qty), 0) AS items_sold,
    ROUND(COALESCE(SUM(CASE WHEN o.payment_status = 'paid' THEN o.total ELSE 0 END), 0), 2) AS sales,
    ROUND(COALESCE(AVG(o.total), 0), 2) AS average_order_value
  FROM orders o
  LEFT JOIN (
    SELECT order_id, SUM(quantity) AS items_qty
    FROM order_items
    GROUP BY order_id
  ) item_totals ON item_totals.order_id = o.id
  WHERE o.status <> 'cancelled'
    AND (p_from_date IS NULL OR DATE(o.created_at) >= p_from_date)
    AND (p_to_date IS NULL OR DATE(o.created_at) <= p_to_date)
  GROUP BY sale_date
  ORDER BY sale_date ASC;
END //
DELIMITER ;
