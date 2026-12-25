import { Pool, neonConfig } from '@neondatabase/serverless';
import {
  applyPosAction,
  buildCleanSlateState,
  ensureValidPosState,
  normalizeOrderStatus,
  normalizePaymentLabel,
  statusToLegacyStage,
} from './posReducer.js';

export const POSTGRES_STORAGE_ID = 'neon-postgres';

// Advisory transaction lock ID for concurrent cold-start DDL initialization (safe with PgBouncer transaction pooling)
const SCHEMA_INIT_LOCK_ID = 728391042;

/**
 * Idempotent PostgreSQL DDL statements kept in sync with `client/sql/postgres-schema.sql`.
 * Bundled inline so Vercel serverless functions never depend on filesystem tracing of `.sql` files.
 */
export const POSTGRES_SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS pos_state_snapshots (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    version INTEGER NOT NULL DEFAULT 5,
    revision BIGINT NOT NULL DEFAULT 1 CHECK (revision >= 1),
    state_json JSONB NOT NULL,
    shift_started_at TIMESTAMPTZ NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE TABLE IF NOT EXISTS pos_customers (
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
  )`,
  `CREATE INDEX IF NOT EXISTS idx_pos_customers_phone_norm ON pos_customers (phone_normalized)`,
  `CREATE INDEX IF NOT EXISTS idx_pos_customers_name ON pos_customers (name)`,
  `CREATE INDEX IF NOT EXISTS idx_pos_customers_updated_at ON pos_customers (updated_at DESC)`,

  `CREATE TABLE IF NOT EXISTS pos_orders (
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
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS ux_pos_orders_idempotency_key
    ON pos_orders (idempotency_key)
    WHERE idempotency_key IS NOT NULL AND idempotency_key <> ''`,
  `CREATE INDEX IF NOT EXISTS idx_pos_orders_number ON pos_orders (order_number)`,
  `CREATE INDEX IF NOT EXISTS idx_pos_orders_status_created ON pos_orders (order_status, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_pos_orders_table_status ON pos_orders (table_number, order_status)`,
  `CREATE INDEX IF NOT EXISTS idx_pos_orders_session ON pos_orders (table_session_id)`,
  `CREATE INDEX IF NOT EXISTS idx_pos_orders_customer ON pos_orders (customer_id)`,
  `CREATE INDEX IF NOT EXISTS idx_pos_orders_check_number ON pos_orders (check_number)`,
  `CREATE INDEX IF NOT EXISTS idx_pos_orders_paid_at ON pos_orders (payment_status, paid_at DESC)`,

  `CREATE TABLE IF NOT EXISTS pos_order_items (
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
  )`,
  `CREATE INDEX IF NOT EXISTS idx_pos_order_items_order ON pos_order_items (order_id)`,
  `CREATE INDEX IF NOT EXISTS idx_pos_order_items_menu_id ON pos_order_items (menu_item_id)`,
  `CREATE INDEX IF NOT EXISTS idx_pos_order_items_name ON pos_order_items (item_name)`,

  `CREATE TABLE IF NOT EXISTS pos_guest_checks (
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
  )`,
  `CREATE INDEX IF NOT EXISTS idx_pos_guest_checks_number ON pos_guest_checks (check_number)`,
  `CREATE INDEX IF NOT EXISTS idx_pos_guest_checks_settled_at ON pos_guest_checks (settled_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_pos_guest_checks_payment_method ON pos_guest_checks (payment_method)`,
  `CREATE INDEX IF NOT EXISTS idx_pos_guest_checks_table_session ON pos_guest_checks (table_session_id)`,

  `CREATE TABLE IF NOT EXISTS pos_stock_items (
    id VARCHAR(80) PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    category VARCHAR(80) NOT NULL DEFAULT 'Coffee & Beans',
    quantity NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (quantity >= 0),
    unit VARCHAR(24) NOT NULL DEFAULT 'pcs',
    min_level NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (min_level >= 0),
    unit_cost NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (unit_cost >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_pos_stock_items_category ON pos_stock_items (category)`,
  `CREATE INDEX IF NOT EXISTS idx_pos_stock_items_low_stock ON pos_stock_items (quantity, min_level)`,

  `CREATE TABLE IF NOT EXISTS pos_stock_movements (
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
  )`,
  `CREATE INDEX IF NOT EXISTS idx_pos_stock_movements_item ON pos_stock_movements (stock_item_id)`,
  `CREATE INDEX IF NOT EXISTS idx_pos_stock_movements_type_time ON pos_stock_movements (movement_type, occurred_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_pos_stock_movements_occurred_at ON pos_stock_movements (occurred_at DESC)`,

  `CREATE TABLE IF NOT EXISTS pos_cashflow_ledger (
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
  )`,
  `CREATE INDEX IF NOT EXISTS idx_pos_cashflow_type_time ON pos_cashflow_ledger (entry_type, occurred_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_pos_cashflow_method ON pos_cashflow_ledger (payment_method)`,
  `CREATE INDEX IF NOT EXISTS idx_pos_cashflow_check_number ON pos_cashflow_ledger (check_number)`,
  `CREATE INDEX IF NOT EXISTS idx_pos_cashflow_occurred_at ON pos_cashflow_ledger (occurred_at DESC)`,

  `CREATE OR REPLACE FUNCTION fn_calculate_order_total_with_tax(
    p_subtotal NUMERIC(10, 2),
    p_tax_rate NUMERIC(5, 4)
  ) RETURNS NUMERIC(10, 2)
  LANGUAGE sql
  IMMUTABLE
  AS $$
    SELECT ROUND(p_subtotal + ROUND(p_subtotal * p_tax_rate, 2), 2);
  $$`,
];

export const REQUIRED_TABLES = [
  'pos_state_snapshots',
  'pos_customers',
  'pos_orders',
  'pos_order_items',
  'pos_guest_checks',
  'pos_stock_items',
  'pos_stock_movements',
  'pos_cashflow_ledger',
];

function clampStr(value, maxLen, fallback = '') {
  const str = value === null || value === undefined ? fallback : String(value);
  return str.length > maxLen ? str.slice(0, maxLen) : str;
}

function toNonNegativeNum(value, decimals = 2) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Number(n.toFixed(decimals));
}

function toSignedNum(value, decimals = 2) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Number(n.toFixed(decimals));
}

function toBoundedPct(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(100, Number(n.toFixed(2)));
}

function toTableNumberOrNull(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 12) return null;
  return n;
}

function toIsoOrNow(value, fallbackIso) {
  if (typeof value === 'string' && value.trim()) {
    const ms = Date.parse(value);
    if (!Number.isNaN(ms)) return new Date(ms).toISOString();
  }
  return fallbackIso || new Date().toISOString();
}

function toIsoOrNull(value) {
  if (typeof value === 'string' && value.trim()) {
    const ms = Date.parse(value);
    if (!Number.isNaN(ms)) return new Date(ms).toISOString();
  }
  return null;
}

function canonicalPhoneDigits(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0092') && digits.length >= 13) return `92${digits.slice(4)}`;
  if (digits.startsWith('92') && digits.length === 12) return digits;
  if (digits.startsWith('03') && digits.length === 11) return `92${digits.slice(1)}`;
  if (digits.startsWith('0') && digits.length >= 10 && digits.length <= 11) return `92${digits.slice(1)}`;
  return digits.slice(0, 32);
}

function parseSnapshotState(rawJson, dbRevision) {
  let obj = rawJson;
  if (typeof rawJson === 'string') {
    obj = JSON.parse(rawJson);
  }
  const valid = ensureValidPosState(obj);
  const rev = Math.max(Number(valid.revision) || 1, Number(dbRevision) || 1);
  return { ...valid, revision: rev };
}

function mapById(list) {
  const map = new Map();
  for (const item of Array.isArray(list) ? list : []) {
    if (item && item.id !== undefined && item.id !== null && String(item.id).trim()) {
      map.set(String(item.id), JSON.stringify(item));
    }
  }
  return map;
}

function pickChangedRows(prevList, nextList, { forceAll = false } = {}) {
  const nextArr = Array.isArray(nextList) ? nextList : [];
  if (forceAll) return nextArr;
  const prevMap = mapById(prevList);
  return nextArr.filter((item) => {
    if (!item || item.id === undefined || item.id === null) return false;
    const key = String(item.id);
    if (!prevMap.has(key)) return true;
    return prevMap.get(key) !== JSON.stringify(item);
  });
}

async function ensureWebSocketConstructor() {
  if (typeof globalThis.WebSocket !== 'undefined' || neonConfig.webSocketConstructor) {
    return;
  }
  try {
    const wsModule = await import('ws');
    neonConfig.webSocketConstructor = wsModule.default || wsModule;
  } catch {
    // Node.js 22+ provides globalThis.WebSocket natively; let driver surface an error if unavailable.
  }
}

export function isPostgresConfigured(env = process.env) {
  return Boolean(env && typeof env.DATABASE_URL === 'string' && env.DATABASE_URL.trim().length > 0);
}

async function upsertCustomer(client, guest, nowIso) {
  const id = clampStr(guest.id, 80);
  if (!id) return;
  const phone = clampStr(guest.phone, 40);
  await client.query(
    `INSERT INTO pos_customers (
       id, name, phone, phone_normalized, visits, lifetime_spend,
       seated_table, last_visit_label, usual_order, comp_sent_count,
       vip_discount_active, notes, created_at, updated_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
     ON CONFLICT (id) DO UPDATE SET
       name = EXCLUDED.name,
       phone = EXCLUDED.phone,
       phone_normalized = EXCLUDED.phone_normalized,
       visits = EXCLUDED.visits,
       lifetime_spend = EXCLUDED.lifetime_spend,
       seated_table = EXCLUDED.seated_table,
       last_visit_label = EXCLUDED.last_visit_label,
       usual_order = EXCLUDED.usual_order,
       comp_sent_count = EXCLUDED.comp_sent_count,
       vip_discount_active = EXCLUDED.vip_discount_active,
       notes = EXCLUDED.notes,
       updated_at = EXCLUDED.updated_at`,
    [
      id,
      clampStr(guest.name, 120),
      phone,
      clampStr(canonicalPhoneDigits(phone), 32),
      Math.max(0, Math.round(Number(guest.visits) || 0)),
      toNonNegativeNum(guest.lifetimeSpend, 2),
      toTableNumberOrNull(guest.seatedTable),
      clampStr(guest.lastVisit, 80),
      clampStr(guest.usualOrder, 255),
      Math.max(0, Math.round(Number(guest.compSentCount) || 0)),
      Boolean(guest.vipDiscountActive),
      String(guest.note || ''),
      nowIso,
      nowIso,
    ]
  );
}

async function upsertStockItem(client, item, nowIso) {
  const id = clampStr(item.id, 80);
  if (!id) return;
  await client.query(
    `INSERT INTO pos_stock_items (
       id, name, category, quantity, unit, min_level, unit_cost, updated_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (id) DO UPDATE SET
       name = EXCLUDED.name,
       category = EXCLUDED.category,
       quantity = EXCLUDED.quantity,
       unit = EXCLUDED.unit,
       min_level = EXCLUDED.min_level,
       unit_cost = EXCLUDED.unit_cost,
       updated_at = EXCLUDED.updated_at`,
    [
      id,
      clampStr(item.name, 120, 'Stock Item'),
      clampStr(item.category, 80, 'Coffee & Beans'),
      toNonNegativeNum(item.quantity, 2),
      clampStr(item.unit, 24, 'pcs'),
      toNonNegativeNum(item.minLevel, 2),
      toNonNegativeNum(item.unitCost, 2),
      toIsoOrNow(item.updatedAt, nowIso),
    ]
  );
}

async function upsertOrderAndItems(client, order, validCustomerIds, nowIso) {
  const orderId = clampStr(order.id, 80);
  if (!orderId) return;
  const orderStatus = normalizeOrderStatus(order.orderStatus || order.status, order.stage);
  const stage = statusToLegacyStage(orderStatus);
  const source = String(order.source || 'NFC').toUpperCase() === 'POS' ? 'POS' : 'NFC';
  const paymentStatus = order.refunded ? 'refunded' : (order.paid ? 'paid' : 'unpaid');
  const rawCustomerId = order.crmGuestId ? clampStr(order.crmGuestId, 80) : null;
  const customerId = rawCustomerId && validCustomerIds.has(rawCustomerId) ? rawCustomerId : null;
  const idemKey = order.idempotencyKey ? clampStr(order.idempotencyKey, 120) : null;
  const gstRate = order.gstRate === null || order.gstRate === undefined ? null : toBoundedPct(order.gstRate);
  const createdAt = toIsoOrNow(order.createdAt, nowIso);
  const updatedAt = toIsoOrNow(order.updatedAt, nowIso);

  await client.query(
    `INSERT INTO pos_orders (
       id, order_number, idempotency_key, kot_number, check_number, table_session_id,
       table_number, customer_id, customer_name, phone, source, order_status, stage,
       cashier_approved, approved_by, kot_fired, inventory_deducted, pinned, assigned_waiter,
       subtotal, discount_pct, discount_amount, gst_rate, tax, total,
       payment_method, payment_status, order_note, punched_by, receipt_sent_at,
       paid_at, created_at, updated_at
     ) VALUES (
       $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33
     )
     ON CONFLICT (id) DO UPDATE SET
       order_number = EXCLUDED.order_number,
       idempotency_key = EXCLUDED.idempotency_key,
       kot_number = EXCLUDED.kot_number,
       check_number = EXCLUDED.check_number,
       table_session_id = EXCLUDED.table_session_id,
       table_number = EXCLUDED.table_number,
       customer_id = EXCLUDED.customer_id,
       customer_name = EXCLUDED.customer_name,
       phone = EXCLUDED.phone,
       source = EXCLUDED.source,
       order_status = EXCLUDED.order_status,
       stage = EXCLUDED.stage,
       cashier_approved = EXCLUDED.cashier_approved,
       approved_by = EXCLUDED.approved_by,
       kot_fired = EXCLUDED.kot_fired,
       inventory_deducted = EXCLUDED.inventory_deducted,
       pinned = EXCLUDED.pinned,
       assigned_waiter = EXCLUDED.assigned_waiter,
       subtotal = EXCLUDED.subtotal,
       discount_pct = EXCLUDED.discount_pct,
       discount_amount = EXCLUDED.discount_amount,
       gst_rate = EXCLUDED.gst_rate,
       tax = EXCLUDED.tax,
       total = EXCLUDED.total,
       payment_method = EXCLUDED.payment_method,
       payment_status = EXCLUDED.payment_status,
       order_note = EXCLUDED.order_note,
       punched_by = EXCLUDED.punched_by,
       receipt_sent_at = EXCLUDED.receipt_sent_at,
       paid_at = EXCLUDED.paid_at,
       updated_at = EXCLUDED.updated_at`,
    [
      orderId,
      clampStr(order.orderNumber, 40, '#BH-0'),
      idemKey || null,
      clampStr(order.kotNumber, 40),
      order.checkNumber ? clampStr(order.checkNumber, 40) : null,
      order.tableSessionId ? clampStr(order.tableSessionId, 80) : null,
      toTableNumberOrNull(order.tableNumber),
      customerId,
      clampStr(order.guestName, 120),
      clampStr(order.guestPhone, 40),
      source,
      orderStatus,
      stage,
      Boolean(order.cashierApproved),
      clampStr(order.approvedBy, 80),
      Boolean(order.kotFired),
      Boolean(order.inventoryDeducted),
      Boolean(order.pinned),
      clampStr(order.assignedWaiter, 80),
      toNonNegativeNum(order.subtotal, 2),
      toBoundedPct(order.discountPct),
      toNonNegativeNum(order.discountAmount, 2),
      gstRate,
      toNonNegativeNum(order.tax ?? order.gstAmount, 2),
      toNonNegativeNum(order.grandTotal ?? order.total ?? order.subtotal, 2),
      clampStr(normalizePaymentLabel(order.paymentMethod || 'Cash'), 32),
      paymentStatus,
      clampStr(order.orderNote, 500),
      clampStr(order.punchedBy, 80, source === 'POS' ? 'Cashier' : 'NFC Menu'),
      toIsoOrNull(order.receiptSentAt),
      toIsoOrNull(order.paidAt),
      createdAt,
      updatedAt,
    ]
  );

  // Replace line-item snapshots atomically inside the same transaction
  await client.query(`DELETE FROM pos_order_items WHERE order_id = $1`, [orderId]);
  const items = Array.isArray(order.items) ? order.items : [];
  for (let i = 0; i < items.length; i += 1) {
    const line = items[i] || {};
    const opts = line.options && typeof line.options === 'object' ? line.options : {};
    const qty = Math.max(1, Math.round(Number(line.quantity) || 1));
    const unitPrice = toNonNegativeNum(line.unitPrice, 2);
    const lineTotal = line.lineTotal !== undefined ? toNonNegativeNum(line.lineTotal, 2) : toNonNegativeNum(unitPrice * qty, 2);

    await client.query(
      `INSERT INTO pos_order_items (
         order_id, line_index, menu_item_id, item_name, quantity, base_price,
         unit_price, line_total, size_option, milk_option, extra_shot,
         syrup_option, addon_option, item_note, modifier, is_drink, verified_from_catalog
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
      [
        orderId,
        i,
        clampStr(line.id, 80, 'unknown'),
        clampStr(line.name, 120, 'Menu Item'),
        qty,
        toNonNegativeNum(line.basePrice ?? unitPrice, 2),
        unitPrice,
        lineTotal,
        clampStr(opts.size, 60),
        clampStr(opts.milk, 60),
        Boolean(opts.extraShot),
        clampStr(opts.syrup, 60),
        clampStr(opts.addOn, 60),
        clampStr(opts.itemNote, 300),
        clampStr(line.modifier, 255, 'Standard'),
        Boolean(line.isDrink),
        Boolean(line.verifiedFromCatalog),
      ]
    );
  }
}

async function upsertGuestCheck(client, chk, nowIso) {
  const id = clampStr(chk.id, 80);
  if (!id) return;
  const paymentMethod = normalizePaymentLabel(chk.paymentMethod || 'Cash');
  await client.query(
    `INSERT INTO pos_guest_checks (
       id, check_number, table_session_id, order_numbers_json, table_number,
       table_code, guest_name, guest_phone, waiter_name, cashier_name,
       payment_method, gst_pct, subtotal, discount_pct, discount_amount,
       pra_gst, total, items_json, comp_items_json, voided, voided_at, settled_at
     ) VALUES (
       $1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::jsonb,$19::jsonb,$20,$21,$22
     )
     ON CONFLICT (id) DO UPDATE SET
       check_number = EXCLUDED.check_number,
       table_session_id = EXCLUDED.table_session_id,
       order_numbers_json = EXCLUDED.order_numbers_json,
       table_number = EXCLUDED.table_number,
       table_code = EXCLUDED.table_code,
       guest_name = EXCLUDED.guest_name,
       guest_phone = EXCLUDED.guest_phone,
       waiter_name = EXCLUDED.waiter_name,
       cashier_name = EXCLUDED.cashier_name,
       payment_method = EXCLUDED.payment_method,
       gst_pct = EXCLUDED.gst_pct,
       subtotal = EXCLUDED.subtotal,
       discount_pct = EXCLUDED.discount_pct,
       discount_amount = EXCLUDED.discount_amount,
       pra_gst = EXCLUDED.pra_gst,
       total = EXCLUDED.total,
       items_json = EXCLUDED.items_json,
       comp_items_json = EXCLUDED.comp_items_json,
       voided = EXCLUDED.voided,
       voided_at = EXCLUDED.voided_at,
       settled_at = EXCLUDED.settled_at`,
    [
      id,
      clampStr(chk.checkNumber, 40, 'GC-0'),
      chk.tableSessionId ? clampStr(chk.tableSessionId, 80) : null,
      JSON.stringify(Array.isArray(chk.orderNumbers) ? chk.orderNumbers : []),
      toTableNumberOrNull(chk.tableNumber),
      clampStr(chk.tableCode, 24, 'COUNTER'),
      clampStr(chk.guestName, 120),
      clampStr(chk.guestPhone, 40),
      clampStr(chk.waiter, 80),
      clampStr(chk.cashier, 80),
      paymentMethod,
      toBoundedPct(chk.gstPct),
      toNonNegativeNum(chk.subtotal, 2),
      toBoundedPct(chk.discountPct),
      toNonNegativeNum(chk.discountAmount, 2),
      toNonNegativeNum(chk.tax, 2),
      toNonNegativeNum(chk.total, 2),
      JSON.stringify(Array.isArray(chk.items) ? chk.items : []),
      JSON.stringify(Array.isArray(chk.compItems) ? chk.compItems : []),
      Boolean(chk.voided),
      toIsoOrNull(chk.voidedAt),
      toIsoOrNow(chk.settledAt, nowIso),
    ]
  );
}

async function upsertStockMovement(client, mov, validStockItemIds, nowIso) {
  const id = clampStr(mov.id, 100);
  if (!id) return;
  const rawType = String(mov.type || 'auto').toLowerCase();
  const movementType = ['in', 'out', 'auto', 'waste'].includes(rawType) ? rawType : 'auto';
  const rawItemId = mov.itemId ? clampStr(mov.itemId, 80) : null;
  const stockItemId = rawItemId && validStockItemIds.has(rawItemId) ? rawItemId : null;

  await client.query(
    `INSERT INTO pos_stock_movements (
       id, stock_item_id, item_name, unit, movement_type, delta,
       resulting_qty, actor, note, manual, cashflow_id, restock_cost, occurred_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     ON CONFLICT (id) DO UPDATE SET
       stock_item_id = EXCLUDED.stock_item_id,
       item_name = EXCLUDED.item_name,
       unit = EXCLUDED.unit,
       movement_type = EXCLUDED.movement_type,
       delta = EXCLUDED.delta,
       resulting_qty = EXCLUDED.resulting_qty,
       actor = EXCLUDED.actor,
       note = EXCLUDED.note,
       manual = EXCLUDED.manual,
       cashflow_id = EXCLUDED.cashflow_id,
       restock_cost = EXCLUDED.restock_cost,
       occurred_at = EXCLUDED.occurred_at`,
    [
      id,
      stockItemId,
      clampStr(mov.itemName, 160, 'Inventory Movement'),
      clampStr(mov.unit, 24, 'pcs'),
      movementType,
      toSignedNum(mov.delta, 2),
      toNonNegativeNum(mov.resultingQty, 2),
      clampStr(mov.actor, 80),
      clampStr(mov.note, 500),
      Boolean(mov.manual),
      mov.cashflowId ? clampStr(mov.cashflowId, 100) : null,
      toNonNegativeNum(mov.restockCost, 2),
      toIsoOrNow(mov.at, nowIso),
    ]
  );
}

async function upsertCashflowEntry(client, entry, nowIso) {
  const id = clampStr(entry.id, 100);
  if (!id) return;
  const entryType = String(entry.type || 'inflow').toLowerCase() === 'outflow' ? 'outflow' : 'inflow';
  const gstRate = entry.gstRate === null || entry.gstRate === undefined ? null : toBoundedPct(entry.gstRate);

  await client.query(
    `INSERT INTO pos_cashflow_ledger (
       id, entry_type, check_number, order_number, table_code, guest_name,
       payment_method, gst_rate, gst_amount, amount, actor, note, occurred_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     ON CONFLICT (id) DO UPDATE SET
       entry_type = EXCLUDED.entry_type,
       check_number = EXCLUDED.check_number,
       order_number = EXCLUDED.order_number,
       table_code = EXCLUDED.table_code,
       guest_name = EXCLUDED.guest_name,
       payment_method = EXCLUDED.payment_method,
       gst_rate = EXCLUDED.gst_rate,
       gst_amount = EXCLUDED.gst_amount,
       amount = EXCLUDED.amount,
       actor = EXCLUDED.actor,
       note = EXCLUDED.note,
       occurred_at = EXCLUDED.occurred_at`,
    [
      id,
      entryType,
      entry.checkNumber ? clampStr(entry.checkNumber, 40) : null,
      entry.orderNumber ? clampStr(entry.orderNumber, 120) : null,
      clampStr(entry.tableCode, 24, 'COUNTER'),
      clampStr(entry.guestName, 160),
      clampStr(entry.paymentMethod, 32, 'Cash'),
      gstRate,
      toNonNegativeNum(entry.gstAmount, 2),
      toNonNegativeNum(entry.amount, 2),
      clampStr(entry.actor, 80),
      clampStr(entry.note, 500),
      toIsoOrNow(entry.at, nowIso),
    ]
  );
}

async function syncNormalizedTables(client, prevState, nextState, action, payload, { forceAll = false } = {}) {
  const nowIso = toIsoOrNow(nextState.updatedAt, new Date().toISOString());
  const isShiftReset = action === 'clear_shift';
  const validCustomerIds = new Set((nextState.guests || []).map((g) => String(g.id)));
  const validStockItemIds = new Set((nextState.stock || []).map((s) => String(s.id)));

  // 1. CRM Customers (must precede pos_orders for fk_pos_orders_customer)
  if (!isShiftReset) {
    const changedGuests = pickChangedRows(prevState.guests, nextState.guests, { forceAll });
    for (const guest of changedGuests) {
      await upsertCustomer(client, guest, nowIso);
    }
  }

  // 2. Inventory Stock Items (must precede pos_stock_movements for fk_pos_stock_movements_item)
  const changedStock = pickChangedRows(prevState.stock, nextState.stock, { forceAll: forceAll || isShiftReset });
  for (const item of changedStock) {
    await upsertStockItem(client, item, nowIso);
  }

  // On shift reset, preserve historical audit rows for orders/checks/movements/cashflow/CRM
  if (isShiftReset) return;

  // 3. Orders & line-item snapshots
  const changedOrders = pickChangedRows(prevState.orders, nextState.orders, { forceAll });
  for (const order of changedOrders) {
    await upsertOrderAndItems(client, order, validCustomerIds, nowIso);
  }

  // 4. Settled Guest Checks (receipts with subtotal, PRA GST, payment_method, total)
  const changedChecks = pickChangedRows(prevState.settledChecks, nextState.settledChecks, { forceAll });
  for (const chk of changedChecks) {
    await upsertGuestCheck(client, chk, nowIso);
  }

  // 5. Stock Movements (handle manual undo deletions cleanly)
  if (action === 'undo_stock_log' && payload?.logId) {
    const removedEntry = (prevState.stockLog || []).find((l) => l.id === payload.logId);
    const stillPresent = (nextState.stockLog || []).some((l) => l.id === payload.logId);
    if (removedEntry && !stillPresent) {
      await client.query(`DELETE FROM pos_stock_movements WHERE id = $1`, [clampStr(removedEntry.id, 100)]);
      if (removedEntry.cashflowId) {
        await client.query(`DELETE FROM pos_cashflow_ledger WHERE id = $1`, [clampStr(removedEntry.cashflowId, 100)]);
      }
    }
  }
  const changedMovements = pickChangedRows(prevState.stockLog, nextState.stockLog, { forceAll });
  for (const mov of changedMovements) {
    await upsertStockMovement(client, mov, validStockItemIds, nowIso);
  }

  // 6. Cashflow Ledger (inflows, refunds, restock outflows)
  const changedCashflow = pickChangedRows(prevState.cashflowLog, nextState.cashflowLog, { forceAll });
  for (const entry of changedCashflow) {
    await upsertCashflowEntry(client, entry, nowIso);
  }
}

function normalizeDbError(err, fallbackMessage) {
  const code = String(err?.code || '');
  if (code === '23505' || code === '40001' || code === '40P01') {
    const conflictErr = new Error('Concurrent POS database conflict. Please retry.');
    conflictErr.status = 409;
    conflictErr.code = 'CONFLICT';
    return conflictErr;
  }
  if (err?.status) return err;
  const wrapped = new Error(fallbackMessage);
  wrapped.status = 503;
  return wrapped;
}

/**
 * Factory creating an isolated Postgres POS store instance.
 * Used by both module-level serverless defaults and automated verification tests.
 */
export function createPostgresStore({ pool: injectedPool = null, connectionString = null } = {}) {
  let pool = injectedPool;
  let poolUrl = connectionString || null;
  let initPromise = null;

  async function getPool() {
    if (injectedPool) return injectedPool;
    const activeUrl = (connectionString || process.env.DATABASE_URL || '').trim();
    if (!activeUrl) {
      const missingErr = new Error('DATABASE_URL is not configured.');
      missingErr.status = 503;
      throw missingErr;
    }
    if (!pool || poolUrl !== activeUrl) {
      await ensureWebSocketConstructor();
      if (pool && poolUrl !== activeUrl) {
        const oldPool = pool;
        pool = null;
        initPromise = null;
        oldPool.end?.().catch(() => {});
      }
      pool = new Pool({
        connectionString: activeUrl,
        max: 5,
        idleTimeoutMillis: 15000,
        connectionTimeoutMillis: 10000,
      });
      pool.on?.('error', (err) => {
        console.warn('[postgresStore] Pool idle client error:', err?.message || 'unknown');
      });
      poolUrl = activeUrl;
      initPromise = null;
    }
    return pool;
  }

  async function ensureSchema() {
    const activePool = await getPool();
    if (!initPromise) {
      initPromise = (async () => {
        const client = await activePool.connect();
        try {
          await client.query('BEGIN');
          await client.query('SELECT pg_advisory_xact_lock($1)', [SCHEMA_INIT_LOCK_ID]);
          for (const stmt of POSTGRES_SCHEMA_STATEMENTS) {
            await client.query(stmt);
          }
          const initial = buildCleanSlateState();
          await client.query(
            `INSERT INTO pos_state_snapshots (id, version, revision, state_json, shift_started_at, updated_at)
             VALUES (1, $1, $2, $3::jsonb, $4, $5)
             ON CONFLICT (id) DO NOTHING`,
            [
              initial.version,
              initial.revision,
              JSON.stringify(initial),
              toIsoOrNull(initial.shiftStartedAt),
              toIsoOrNow(initial.updatedAt),
            ]
          );
          for (const item of initial.stock || []) {
            await upsertStockItem(client, item, initial.updatedAt);
          }
          await client.query('COMMIT');
        } catch (err) {
          try {
            await client.query('ROLLBACK');
          } catch { /* ignore rollback error on dropped socket */ }
          initPromise = null;
          throw err;
        } finally {
          client.release();
        }
      })();
    }
    return initPromise;
  }

  async function readState() {
    try {
      await ensureSchema();
      const activePool = await getPool();
      const result = await activePool.query(
        `SELECT revision, state_json FROM pos_state_snapshots WHERE id = 1`
      );
      const row = result?.rows?.[0];
      if (!row || row.state_json === undefined || row.state_json === null) {
        return { state: buildCleanSlateState(), storage: POSTGRES_STORAGE_ID };
      }
      return {
        state: parseSnapshotState(row.state_json, row.revision),
        storage: POSTGRES_STORAGE_ID,
      };
    } catch (err) {
      console.warn('[postgresStore] Read error:', err?.code || err?.message || 'unknown');
      throw normalizeDbError(err, 'PostgreSQL POS storage is temporarily unavailable. Please retry.');
    }
  }

  async function applyMutation(action, payload = {}) {
    await ensureSchema();
    const activePool = await getPool();
    const client = await activePool.connect();
    let inTx = false;

    try {
      await client.query('BEGIN');
      inTx = true;

      let lockResult = await client.query(
        `SELECT revision, state_json FROM pos_state_snapshots WHERE id = 1 FOR UPDATE`
      );
      let row = lockResult?.rows?.[0];

      if (!row) {
        const seed = buildCleanSlateState();
        await client.query(
          `INSERT INTO pos_state_snapshots (id, version, revision, state_json, shift_started_at, updated_at)
           VALUES (1, $1, $2, $3::jsonb, $4, $5)
           ON CONFLICT (id) DO NOTHING`,
          [seed.version, seed.revision, JSON.stringify(seed), toIsoOrNull(seed.shiftStartedAt), toIsoOrNow(seed.updatedAt)]
        );
        lockResult = await client.query(
          `SELECT revision, state_json FROM pos_state_snapshots WHERE id = 1 FOR UPDATE`
        );
        row = lockResult?.rows?.[0];
      }

      const dbRevision = Math.max(1, Number(row?.revision) || 1);
      const currentState = row?.state_json
        ? parseSnapshotState(row.state_json, dbRevision)
        : buildCleanSlateState();

      const nextState = applyPosAction(currentState, action, payload);
      if (nextState === currentState || Number(nextState.revision) === Number(currentState.revision)) {
        await client.query('COMMIT');
        inTx = false;
        return { state: currentState, storage: POSTGRES_STORAGE_ID, unchanged: true };
      }

      const nextRevision = Math.max(dbRevision + 1, Number(nextState.revision) || 1);
      const stampedState = ensureValidPosState({ ...nextState, revision: nextRevision });

      // Ensure normalized tables are populated if snapshot started from revision 1
      const forceAll = dbRevision === 1;
      await syncNormalizedTables(client, currentState, stampedState, action, payload, { forceAll });

      await client.query(
        `INSERT INTO pos_state_snapshots (id, version, revision, state_json, shift_started_at, updated_at)
         VALUES (1, $1, $2, $3::jsonb, $4, $5)
         ON CONFLICT (id) DO UPDATE SET
           version = EXCLUDED.version,
           revision = EXCLUDED.revision,
           state_json = EXCLUDED.state_json,
           shift_started_at = EXCLUDED.shift_started_at,
           updated_at = EXCLUDED.updated_at`,
        [
          stampedState.version,
          nextRevision,
          JSON.stringify(stampedState),
          toIsoOrNull(stampedState.shiftStartedAt),
          toIsoOrNow(stampedState.updatedAt),
        ]
      );

      await client.query('COMMIT');
      inTx = false;
      return { state: stampedState, storage: POSTGRES_STORAGE_ID };
    } catch (err) {
      if (inTx) {
        try {
          await client.query('ROLLBACK');
        } catch { /* ignore rollback error on dropped socket */ }
      }
      console.warn('[postgresStore] Transaction rolled back:', err?.code || err?.message || 'unknown');
      throw normalizeDbError(err, 'Failed to commit POS update to PostgreSQL.');
    } finally {
      client.release();
    }
  }

  async function close() {
    if (!injectedPool && pool) {
      const toClose = pool;
      pool = null;
      poolUrl = null;
      initPromise = null;
      await toClose.end?.();
    }
  }

  return {
    ensureSchema,
    readState,
    applyMutation,
    close,
  };
}

const defaultStore = createPostgresStore();

export async function ensurePostgresSchema() {
  return defaultStore.ensureSchema();
}

export async function readPostgresState() {
  return defaultStore.readState();
}

export async function mutatePostgresState(action, payload = {}) {
  return defaultStore.applyMutation(action, payload);
}

export async function closePostgresPool() {
  return defaultStore.close();
}
