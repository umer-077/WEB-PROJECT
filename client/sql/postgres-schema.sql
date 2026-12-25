-- =============================================================================
-- Brew House Cafe — PostgreSQL (Neon) ACID Schema for Serverless POS
-- Adapted from server/sql/schema.sql for Vercel serverless (`client/api/pos-sync.js`)
--
-- Apply manually (optional; client/lib/postgresStore.js also auto-initializes
-- these tables safely with CREATE TABLE IF NOT EXISTS once per cold start):
--   psql "$DATABASE_URL" -f client/sql/postgres-schema.sql
--
-- Concurrency model:
--   Every POS mutation runs inside a single ACID PostgreSQL transaction:
--     BEGIN
--       -> SELECT revision, state_json FROM pos_state_snapshots WHERE id = 1 FOR UPDATE
--       -> Apply pure reducer (client/lib/posReducer.js)
--       -> Upsert normalized audit rows (customers, orders, order_items,
--          guest_checks, stock_items, stock_movements, cashflow_ledger)
--       -> Increment revision & UPDATE pos_state_snapshots
--     COMMIT (or ROLLBACK on any error)
-- =============================================================================

-- 1. Authoritative POS State Snapshot (Single row id = 1 locked with FOR UPDATE)
CREATE TABLE IF NOT EXISTS pos_state_snapshots (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  version INTEGER NOT NULL DEFAULT 5,
  revision BIGINT NOT NULL DEFAULT 1 CHECK (revision >= 1),
  state_json JSONB NOT NULL,
  shift_started_at TIMESTAMPTZ NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. CRM Customers (visits, lifetime spend, VIP state)
CREATE TABLE IF NOT EXISTS pos_customers (
  id VARCHAR(80) PRIMARY KEY,
  name VARCHAR(120) NOT NULL DEFAULT '',
  phone VARCHAR(40) NOT NULL DEFAULT '',
  phone_normalized VARCHAR(32) NOT NULL DEFAULT '',
  visits INTEGER NOT NULL DEFAULT 0 CHECK (visits >= 0),
  lifetime_spend NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (lifetime_spend >= 0),
  seated_table INTEGER NULL CHECK (seated_table IS NULL OR (seated_table BETWEEN 1 AND 12)),
  last_visit_label VARCHAR(80) NOT NULL DEFAULT '',
  usual_order VARCHAR(255) NOT NULL DEFAULT '',
  comp_sent_count INTEGER NOT NULL DEFAULT 0 CHECK (comp_sent_count >= 0),
  vip_discount_active BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pos_customers_phone_norm
  ON pos_customers (phone_normalized);
CREATE INDEX IF NOT EXISTS idx_pos_customers_name
  ON pos_customers (name);
CREATE INDEX IF NOT EXISTS idx_pos_customers_updated_at
  ON pos_customers (updated_at DESC);

-- 3. POS Orders (transactional header; line items stored atomically in pos_order_items)
CREATE TABLE IF NOT EXISTS pos_orders (
  id VARCHAR(80) PRIMARY KEY,
  order_number VARCHAR(40) NOT NULL,
  idempotency_key VARCHAR(120) NULL,
  kot_number VARCHAR(40) NOT NULL DEFAULT '',
  check_number VARCHAR(40) NULL,
  table_session_id VARCHAR(80) NULL,
  table_number INTEGER NULL CHECK (table_number IS NULL OR (table_number BETWEEN 1 AND 12)),
  customer_id VARCHAR(80) NULL,
  customer_name VARCHAR(120) NOT NULL DEFAULT '',
  phone VARCHAR(40) NOT NULL DEFAULT '',
  source VARCHAR(16) NOT NULL DEFAULT 'NFC' CHECK (source IN ('NFC', 'POS')),
  order_status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
    CHECK (order_status IN ('PENDING', 'PREPARING', 'READY', 'SERVED', 'PAID', 'CANCELLED')),
  stage VARCHAR(20) NOT NULL DEFAULT 'queued'
    CHECK (stage IN ('queued', 'brewing', 'ready', 'delivered', 'cancelled')),
  cashier_approved BOOLEAN NOT NULL DEFAULT FALSE,
  approved_by VARCHAR(80) NOT NULL DEFAULT '',
  kot_fired BOOLEAN NOT NULL DEFAULT FALSE,
  inventory_deducted BOOLEAN NOT NULL DEFAULT FALSE,
  pinned BOOLEAN NOT NULL DEFAULT FALSE,
  assigned_waiter VARCHAR(80) NOT NULL DEFAULT '',
  subtotal NUMERIC(10, 2) NOT NULL DEFAULT 0.00 CHECK (subtotal >= 0),
  discount_pct NUMERIC(5, 2) NOT NULL DEFAULT 0.00 CHECK (discount_pct >= 0 AND discount_pct <= 100),
  discount_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00 CHECK (discount_amount >= 0),
  gst_rate NUMERIC(5, 2) NULL CHECK (gst_rate IS NULL OR (gst_rate >= 0 AND gst_rate <= 100)),
  tax NUMERIC(10, 2) NOT NULL DEFAULT 0.00 CHECK (tax >= 0),
  total NUMERIC(10, 2) NOT NULL DEFAULT 0.00 CHECK (total >= 0),
  payment_method VARCHAR(32) NOT NULL DEFAULT 'Cash',
  payment_status VARCHAR(16) NOT NULL DEFAULT 'unpaid'
    CHECK (payment_status IN ('unpaid', 'paid', 'refunded')),
  order_note VARCHAR(500) NOT NULL DEFAULT '',
  punched_by VARCHAR(80) NOT NULL DEFAULT 'NFC Menu',
  receipt_sent_at TIMESTAMPTZ NULL,
  paid_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_pos_orders_customer
    FOREIGN KEY (customer_id) REFERENCES pos_customers(id) ON DELETE SET NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_pos_orders_idempotency_key
  ON pos_orders (idempotency_key)
  WHERE idempotency_key IS NOT NULL AND idempotency_key <> '';
CREATE INDEX IF NOT EXISTS idx_pos_orders_number
  ON pos_orders (order_number);
CREATE INDEX IF NOT EXISTS idx_pos_orders_status_created
  ON pos_orders (order_status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pos_orders_table_status
  ON pos_orders (table_number, order_status);
CREATE INDEX IF NOT EXISTS idx_pos_orders_session
  ON pos_orders (table_session_id);
CREATE INDEX IF NOT EXISTS idx_pos_orders_customer
  ON pos_orders (customer_id);
CREATE INDEX IF NOT EXISTS idx_pos_orders_check_number
  ON pos_orders (check_number);
CREATE INDEX IF NOT EXISTS idx_pos_orders_paid_at
  ON pos_orders (payment_status, paid_at DESC);

-- 4. POS Order Items (line-item snapshots cascaded from pos_orders)
CREATE TABLE IF NOT EXISTS pos_order_items (
  id BIGSERIAL PRIMARY KEY,
  order_id VARCHAR(80) NOT NULL,
  line_index INTEGER NOT NULL DEFAULT 0 CHECK (line_index >= 0),
  menu_item_id VARCHAR(80) NOT NULL,
  item_name VARCHAR(120) NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  base_price NUMERIC(10, 2) NOT NULL DEFAULT 0.00 CHECK (base_price >= 0),
  unit_price NUMERIC(10, 2) NOT NULL DEFAULT 0.00 CHECK (unit_price >= 0),
  line_total NUMERIC(10, 2) NOT NULL DEFAULT 0.00 CHECK (line_total >= 0),
  size_option VARCHAR(60) NOT NULL DEFAULT '',
  milk_option VARCHAR(60) NOT NULL DEFAULT '',
  extra_shot BOOLEAN NOT NULL DEFAULT FALSE,
  syrup_option VARCHAR(60) NOT NULL DEFAULT '',
  addon_option VARCHAR(60) NOT NULL DEFAULT '',
  item_note VARCHAR(300) NOT NULL DEFAULT '',
  modifier VARCHAR(255) NOT NULL DEFAULT 'Standard',
  is_drink BOOLEAN NOT NULL DEFAULT FALSE,
  verified_from_catalog BOOLEAN NOT NULL DEFAULT FALSE,
  CONSTRAINT fk_pos_order_items_order
    FOREIGN KEY (order_id) REFERENCES pos_orders(id) ON DELETE CASCADE,
  CONSTRAINT uq_pos_order_items_order_line
    UNIQUE (order_id, line_index)
);

CREATE INDEX IF NOT EXISTS idx_pos_order_items_order
  ON pos_order_items (order_id);
CREATE INDEX IF NOT EXISTS idx_pos_order_items_menu_id
  ON pos_order_items (menu_item_id);
CREATE INDEX IF NOT EXISTS idx_pos_order_items_name
  ON pos_order_items (item_name);

-- 5. Settled Guest Checks (receipts with subtotal, PRA GST, payment_method, total)
CREATE TABLE IF NOT EXISTS pos_guest_checks (
  id VARCHAR(80) PRIMARY KEY,
  check_number VARCHAR(40) NOT NULL,
  table_session_id VARCHAR(80) NULL,
  order_numbers_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  table_number INTEGER NULL CHECK (table_number IS NULL OR (table_number BETWEEN 1 AND 12)),
  table_code VARCHAR(24) NOT NULL DEFAULT 'COUNTER',
  guest_name VARCHAR(120) NOT NULL DEFAULT '',
  guest_phone VARCHAR(40) NOT NULL DEFAULT '',
  waiter_name VARCHAR(80) NOT NULL DEFAULT '',
  cashier_name VARCHAR(80) NOT NULL DEFAULT '',
  payment_method VARCHAR(32) NOT NULL CHECK (payment_method IN ('Cash', 'Card', 'QR Pay')),
  gst_pct NUMERIC(5, 2) NOT NULL DEFAULT 0.00 CHECK (gst_pct >= 0 AND gst_pct <= 100),
  subtotal NUMERIC(10, 2) NOT NULL DEFAULT 0.00 CHECK (subtotal >= 0),
  discount_pct NUMERIC(5, 2) NOT NULL DEFAULT 0.00 CHECK (discount_pct >= 0 AND discount_pct <= 100),
  discount_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00 CHECK (discount_amount >= 0),
  pra_gst NUMERIC(10, 2) NOT NULL DEFAULT 0.00 CHECK (pra_gst >= 0),
  total NUMERIC(10, 2) NOT NULL DEFAULT 0.00 CHECK (total >= 0),
  items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  comp_items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  voided BOOLEAN NOT NULL DEFAULT FALSE,
  voided_at TIMESTAMPTZ NULL,
  settled_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pos_guest_checks_number
  ON pos_guest_checks (check_number);
CREATE INDEX IF NOT EXISTS idx_pos_guest_checks_settled_at
  ON pos_guest_checks (settled_at DESC);
CREATE INDEX IF NOT EXISTS idx_pos_guest_checks_payment_method
  ON pos_guest_checks (payment_method);
CREATE INDEX IF NOT EXISTS idx_pos_guest_checks_table_session
  ON pos_guest_checks (table_session_id);

-- 6. Inventory Stock Items
CREATE TABLE IF NOT EXISTS pos_stock_items (
  id VARCHAR(80) PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  category VARCHAR(80) NOT NULL DEFAULT 'Coffee & Beans',
  quantity NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (quantity >= 0),
  unit VARCHAR(24) NOT NULL DEFAULT 'pcs',
  min_level NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (min_level >= 0),
  unit_cost NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (unit_cost >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pos_stock_items_category
  ON pos_stock_items (category);
CREATE INDEX IF NOT EXISTS idx_pos_stock_items_low_stock
  ON pos_stock_items (quantity, min_level);

-- 7. Inventory Stock Movements (auto KOT deductions, manual deliveries, void/waste)
CREATE TABLE IF NOT EXISTS pos_stock_movements (
  id VARCHAR(100) PRIMARY KEY,
  stock_item_id VARCHAR(80) NULL,
  item_name VARCHAR(160) NOT NULL,
  unit VARCHAR(24) NOT NULL DEFAULT 'pcs',
  movement_type VARCHAR(16) NOT NULL CHECK (movement_type IN ('in', 'out', 'auto', 'waste')),
  delta NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  resulting_qty NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (resulting_qty >= 0),
  actor VARCHAR(80) NOT NULL DEFAULT '',
  note VARCHAR(500) NOT NULL DEFAULT '',
  manual BOOLEAN NOT NULL DEFAULT FALSE,
  cashflow_id VARCHAR(100) NULL,
  restock_cost NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (restock_cost >= 0),
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_pos_stock_movements_item
    FOREIGN KEY (stock_item_id) REFERENCES pos_stock_items(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_pos_stock_movements_item
  ON pos_stock_movements (stock_item_id);
CREATE INDEX IF NOT EXISTS idx_pos_stock_movements_type_time
  ON pos_stock_movements (movement_type, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_pos_stock_movements_occurred_at
  ON pos_stock_movements (occurred_at DESC);

-- 8. Cashflow Ledger (settlement inflows, refunds, restock outflows)
CREATE TABLE IF NOT EXISTS pos_cashflow_ledger (
  id VARCHAR(100) PRIMARY KEY,
  entry_type VARCHAR(16) NOT NULL CHECK (entry_type IN ('inflow', 'outflow')),
  check_number VARCHAR(40) NULL,
  order_number VARCHAR(120) NULL,
  table_code VARCHAR(24) NOT NULL DEFAULT 'COUNTER',
  guest_name VARCHAR(160) NOT NULL DEFAULT '',
  payment_method VARCHAR(32) NOT NULL DEFAULT 'Cash',
  gst_rate NUMERIC(5, 2) NULL CHECK (gst_rate IS NULL OR (gst_rate >= 0 AND gst_rate <= 100)),
  gst_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00 CHECK (gst_amount >= 0),
  amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (amount >= 0),
  actor VARCHAR(80) NOT NULL DEFAULT '',
  note VARCHAR(500) NOT NULL DEFAULT '',
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pos_cashflow_type_time
  ON pos_cashflow_ledger (entry_type, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_pos_cashflow_method
  ON pos_cashflow_ledger (payment_method);
CREATE INDEX IF NOT EXISTS idx_pos_cashflow_check_number
  ON pos_cashflow_ledger (check_number);
CREATE INDEX IF NOT EXISTS idx_pos_cashflow_occurred_at
  ON pos_cashflow_ledger (occurred_at DESC);

-- =============================================================================
-- HELPER FUNCTION: Calculate Order Total With PRA GST Tax
-- Mirrors fn_calculate_order_total_with_tax from server/sql/schema.sql.
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_calculate_order_total_with_tax(
  p_subtotal NUMERIC(10, 2),
  p_tax_rate NUMERIC(5, 4)
) RETURNS NUMERIC(10, 2)
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT ROUND(p_subtotal + ROUND(p_subtotal * p_tax_rate, 2), 2);
$$;
