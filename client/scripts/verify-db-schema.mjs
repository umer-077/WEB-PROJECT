import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  POSTGRES_SCHEMA_STATEMENTS,
  POSTGRES_STORAGE_ID,
  REQUIRED_TABLES,
  createPostgresStore,
  isPostgresConfigured,
} from '../lib/postgresStore.js';
import posSyncHandler from '../api/pos-sync.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const schemaPath = path.resolve(__dirname, '../sql/postgres-schema.sql');

function checkBalancedParens(sql, label) {
  let depth = 0;
  let inSingle = false;
  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    if (ch === "'" && sql[i - 1] !== '\\') {
      inSingle = !inSingle;
      continue;
    }
    if (inSingle) continue;
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    assert.ok(depth >= 0, `Unmatched closing parenthesis in ${label}`);
  }
  assert.equal(depth, 0, `Unbalanced parentheses in ${label}`);
}

function verifySchemaSqlFile() {
  assert.ok(fs.existsSync(schemaPath), `Missing schema file: ${schemaPath}`);
  const sql = fs.readFileSync(schemaPath, 'utf8');
  assert.ok(sql.length > 500, 'Schema SQL file looks unexpectedly short.');
  checkBalancedParens(sql, 'client/sql/postgres-schema.sql');

  for (const table of REQUIRED_TABLES) {
    const re = new RegExp(`CREATE\\s+TABLE\\s+IF\\s+NOT\\s+EXISTS\\s+${table}\\b`, 'i');
    assert.ok(re.test(sql), `Schema SQL missing table: ${table}`);
    assert.ok(
      POSTGRES_SCHEMA_STATEMENTS.some((s) => re.test(s)),
      `POSTGRES_SCHEMA_STATEMENTS missing table: ${table}`
    );
  }

  const requiredChecks = [
    'PRIMARY KEY CHECK (id = 1)',
    'revision BIGINT NOT NULL',
    'state_json JSONB NOT NULL',
    'CONSTRAINT fk_pos_orders_customer',
    'CONSTRAINT fk_pos_order_items_order',
    'CONSTRAINT fk_pos_stock_movements_item',
    'ux_pos_orders_idempotency_key',
    'pra_gst NUMERIC(10, 2)',
    'fn_calculate_order_total_with_tax',
  ];
  for (const token of requiredChecks) {
    assert.ok(sql.includes(token), `Schema SQL missing expected constraint/definition: ${token}`);
    assert.ok(
      POSTGRES_SCHEMA_STATEMENTS.some((s) => s.includes(token)),
      `POSTGRES_SCHEMA_STATEMENTS missing expected constraint/definition: ${token}`
    );
  }

  for (let i = 0; i < POSTGRES_SCHEMA_STATEMENTS.length; i += 1) {
    checkBalancedParens(POSTGRES_SCHEMA_STATEMENTS[i], `POSTGRES_SCHEMA_STATEMENTS[${i}]`);
  }

  // Ensure every CREATE INDEX in the .sql file also exists in inline statements
  const sqlIndexes = [...sql.matchAll(/CREATE\s+(?:UNIQUE\s+)?INDEX\s+IF\s+NOT\s+EXISTS\s+(\w+)/gi)].map((m) => m[1]);
  assert.ok(sqlIndexes.length >= 15, `Expected comprehensive indexes, found ${sqlIndexes.length}`);
  for (const idxName of sqlIndexes) {
    assert.ok(
      POSTGRES_SCHEMA_STATEMENTS.some((s) => s.includes(idxName)),
      `POSTGRES_SCHEMA_STATEMENTS missing index: ${idxName}`
    );
  }

  console.log(`[verify-db-schema] SQL schema verified (${REQUIRED_TABLES.length} tables, ${sqlIndexes.length} indexes, all FKs & checks in sync).`);
}

function createMockPgPool() {
  const txLog = [];
  const state = {
    ddlCount: 0,
    locksAcquired: 0,
    releasedCount: 0,
    commits: 0,
    rollbacks: 0,
    failOnMatch: null,
    snapshot: null,
    customers: new Map(),
    orders: new Map(),
    orderItems: new Map(),
    guestChecks: new Map(),
    stockItems: new Map(),
    stockMovements: new Map(),
    cashflow: new Map(),
  };

  let txBackup = null;
  let activeTx = false;

  const cloneMap = (m) => new Map([...m.entries()].map(([k, v]) => [k, structuredClone(v)]));

  async function execQuery(rawSql, params = []) {
    const sql = String(rawSql).replace(/\s+/g, ' ').trim();
    txLog.push(sql);

    if (state.failOnMatch && sql.includes(state.failOnMatch)) {
      const err = new Error('Simulated database write failure');
      err.code = 'XX000';
      throw err;
    }

    if (sql === 'BEGIN') {
      activeTx = true;
      txBackup = {
        snapshot: structuredClone(state.snapshot),
        customers: cloneMap(state.customers),
        orders: cloneMap(state.orders),
        orderItems: cloneMap(state.orderItems),
        guestChecks: cloneMap(state.guestChecks),
        stockItems: cloneMap(state.stockItems),
        stockMovements: cloneMap(state.stockMovements),
        cashflow: cloneMap(state.cashflow),
      };
      return { rows: [], rowCount: 0 };
    }
    if (sql === 'COMMIT') {
      activeTx = false;
      txBackup = null;
      state.commits += 1;
      return { rows: [], rowCount: 0 };
    }
    if (sql === 'ROLLBACK') {
      if (txBackup) {
        state.snapshot = txBackup.snapshot;
        state.customers = txBackup.customers;
        state.orders = txBackup.orders;
        state.orderItems = txBackup.orderItems;
        state.guestChecks = txBackup.guestChecks;
        state.stockItems = txBackup.stockItems;
        state.stockMovements = txBackup.stockMovements;
        state.cashflow = txBackup.cashflow;
      }
      activeTx = false;
      txBackup = null;
      state.rollbacks += 1;
      return { rows: [], rowCount: 0 };
    }

    if (sql.startsWith('SELECT pg_advisory_xact_lock')) {
      assert.ok(activeTx, 'pg_advisory_xact_lock must run inside a transaction');
      state.locksAcquired += 1;
      return { rows: [{ pg_advisory_xact_lock: '' }], rowCount: 1 };
    }
    if (/^CREATE\s+(TABLE|INDEX|UNIQUE\s+INDEX|OR\s+REPLACE\s+FUNCTION)/i.test(sql)) {
      state.ddlCount += 1;
      return { rows: [], rowCount: 0 };
    }

    if (sql.startsWith('SELECT revision, state_json FROM pos_state_snapshots WHERE id = 1')) {
      if (sql.includes('FOR UPDATE')) {
        assert.ok(activeTx, 'SELECT ... FOR UPDATE must run inside a transaction');
      }
      return { rows: state.snapshot ? [structuredClone(state.snapshot)] : [], rowCount: state.snapshot ? 1 : 0 };
    }

    if (sql.startsWith('INSERT INTO pos_state_snapshots')) {
      const [version, revision, jsonStr, shiftStartedAt, updatedAt] = params;
      if (sql.includes('DO NOTHING') && state.snapshot) {
        return { rows: [], rowCount: 0 };
      }
      state.snapshot = {
        id: 1,
        version,
        revision,
        state_json: JSON.parse(jsonStr),
        shift_started_at: shiftStartedAt,
        updated_at: updatedAt,
      };
      return { rows: [], rowCount: 1 };
    }

    if (sql.startsWith('INSERT INTO pos_customers')) {
      state.customers.set(params[0], {
        id: params[0],
        name: params[1],
        phone: params[2],
        phone_normalized: params[3],
        visits: params[4],
        lifetime_spend: params[5],
        seated_table: params[6],
      });
      return { rows: [], rowCount: 1 };
    }

    if (sql.startsWith('INSERT INTO pos_stock_items')) {
      state.stockItems.set(params[0], {
        id: params[0],
        name: params[1],
        category: params[2],
        quantity: params[3],
        unit: params[4],
        min_level: params[5],
        unit_cost: params[6],
      });
      return { rows: [], rowCount: 1 };
    }

    if (sql.startsWith('INSERT INTO pos_orders')) {
      const customerId = params[7];
      if (customerId !== null) {
        assert.ok(state.customers.has(customerId), `FK violation: missing pos_customers.id=${customerId}`);
      }
      state.orders.set(params[0], {
        id: params[0],
        order_number: params[1],
        idempotency_key: params[2],
        table_number: params[6],
        customer_id: customerId,
        order_status: params[11],
        subtotal: params[19],
        tax: params[23],
        total: params[24],
        payment_method: params[25],
        payment_status: params[26],
      });
      return { rows: [], rowCount: 1 };
    }

    if (sql.startsWith('DELETE FROM pos_order_items WHERE order_id = $1')) {
      state.orderItems.set(params[0], []);
      return { rows: [], rowCount: 0 };
    }

    if (sql.startsWith('INSERT INTO pos_order_items')) {
      assert.ok(state.orders.has(params[0]), `FK violation: missing pos_orders.id=${params[0]}`);
      const list = state.orderItems.get(params[0]) || [];
      list.push({
        order_id: params[0],
        line_index: params[1],
        menu_item_id: params[2],
        item_name: params[3],
        quantity: params[4],
        unit_price: params[6],
        line_total: params[7],
      });
      state.orderItems.set(params[0], list);
      return { rows: [], rowCount: 1 };
    }

    if (sql.startsWith('INSERT INTO pos_guest_checks')) {
      assert.ok(['Cash', 'Card', 'QR Pay'].includes(params[10]), `Invalid check payment_method: ${params[10]}`);
      state.guestChecks.set(params[0], {
        id: params[0],
        check_number: params[1],
        payment_method: params[10],
        gst_pct: params[11],
        subtotal: params[12],
        pra_gst: params[15],
        total: params[16],
      });
      return { rows: [], rowCount: 1 };
    }

    if (sql.startsWith('INSERT INTO pos_stock_movements')) {
      const stockItemId = params[1];
      if (stockItemId !== null) {
        assert.ok(state.stockItems.has(stockItemId), `FK violation: missing pos_stock_items.id=${stockItemId}`);
      }
      state.stockMovements.set(params[0], {
        id: params[0],
        stock_item_id: stockItemId,
        movement_type: params[4],
        delta: params[5],
        resulting_qty: params[6],
        cashflow_id: params[10],
      });
      return { rows: [], rowCount: 1 };
    }

    if (sql.startsWith('DELETE FROM pos_stock_movements WHERE id = $1')) {
      state.stockMovements.delete(params[0]);
      return { rows: [], rowCount: 1 };
    }

    if (sql.startsWith('INSERT INTO pos_cashflow_ledger')) {
      state.cashflow.set(params[0], {
        id: params[0],
        entry_type: params[1],
        check_number: params[2],
        payment_method: params[6],
        gst_rate: params[7],
        gst_amount: params[8],
        amount: params[9],
      });
      return { rows: [], rowCount: 1 };
    }

    if (sql.startsWith('DELETE FROM pos_cashflow_ledger WHERE id = $1')) {
      state.cashflow.delete(params[0]);
      return { rows: [], rowCount: 1 };
    }

    throw new Error(`Unexpected SQL in mock pool: ${sql}`);
  }

  return {
    state,
    txLog,
    async query(sql, params) {
      return execQuery(sql, params);
    },
    async connect() {
      return {
        query: execQuery,
        release() {
          state.releasedCount += 1;
        },
      };
    },
  };
}

async function verifyTransactionalStore() {
  const mockPool = createMockPgPool();
  const store = createPostgresStore({ pool: mockPool });

  // 1. Cold-start init runs DDL once + seeds snapshot & stock items
  const initialRead = await store.readState();
  assert.equal(initialRead.storage, POSTGRES_STORAGE_ID);
  assert.equal(initialRead.state.revision, 1);
  assert.equal(mockPool.state.locksAcquired, 1);
  assert.equal(mockPool.state.ddlCount, POSTGRES_SCHEMA_STATEMENTS.length);
  assert.ok(mockPool.state.stockItems.size >= 7);

  // Subsequent read must NOT re-run DDL
  await store.readState();
  assert.equal(mockPool.state.ddlCount, POSTGRES_SCHEMA_STATEMENTS.length);

  // 2. NFC order mutation (atomic BEGIN -> FOR UPDATE -> normalized sync -> COMMIT)
  const orderPayload = {
    order: {
      id: 'nfc-test-1',
      idempotencyKey: 'idem-verify-001',
      tableNumber: 3,
      customerName: 'Ayesha',
      phone: '03001234567',
      items: [
        { id: 'item-hot-coffee-latte', name: 'Latte', quantity: 2, options: { size: 'Large' } },
      ],
    },
  };
  const r1 = await store.applyMutation('nfc_order', orderPayload);
  assert.equal(r1.state.revision, 2);
  assert.equal(mockPool.state.customers.size, 1);
  assert.equal(mockPool.state.orders.size, 1);
  assert.equal(mockPool.state.orders.get('nfc-test-1').order_status, 'PENDING');
  assert.equal(mockPool.state.orderItems.get('nfc-test-1').length, 1);

  // 3. Duplicate idempotency key is a clean no-op
  const rDup = await store.applyMutation('nfc_order', orderPayload);
  assert.equal(rDup.unchanged, true);
  assert.equal(rDup.state.revision, 2);
  assert.equal(mockPool.state.orders.size, 1);

  // 4. Approve order -> deducts stock & logs stock movements in same tx
  const rApprove = await store.applyMutation('approve_order', {
    orderId: 'nfc-test-1',
    actorName: 'Cashier',
  });
  assert.equal(rApprove.state.revision, 3);
  assert.equal(mockPool.state.orders.get('nfc-test-1').order_status, 'PREPARING');
  assert.ok(mockPool.state.stockMovements.size >= 1, 'Expected auto KOT stock movements');

  // 5. Settle table (Card -> 5% PRA GST) -> guest check + cashflow ledger synced atomically
  const rSettle = await store.applyMutation('settle_table', {
    tableNumber: 3,
    paymentMethod: 'Card',
    actorName: 'Cashier',
  });
  assert.equal(rSettle.state.revision, 4);
  assert.equal(mockPool.state.orders.get('nfc-test-1').payment_status, 'paid');
  assert.equal(mockPool.state.guestChecks.size, 1);
  const chk = [...mockPool.state.guestChecks.values()][0];
  assert.equal(chk.payment_method, 'Card');
  assert.equal(chk.gst_pct, 5);
  assert.equal(chk.total, chk.subtotal + chk.pra_gst);
  assert.equal(mockPool.state.cashflow.size, 1);

  // 6. Manual stock restock + undo removes movement & linked cashflow row
  const rRestock = await store.applyMutation('adjust_stock', {
    itemId: 'stk-beans',
    type: 'in',
    delta: 2,
    note: 'Morning delivery',
    actor: 'Manager',
  });
  const addedLog = rRestock.state.stockLog.find((l) => l.note === 'Morning delivery');
  assert.ok(addedLog, 'Expected restock log entry');
  assert.ok(mockPool.state.stockMovements.has(addedLog.id));
  assert.ok(mockPool.state.cashflow.has(addedLog.cashflowId));

  await store.applyMutation('undo_stock_log', { logId: addedLog.id });
  assert.ok(!mockPool.state.stockMovements.has(addedLog.id), 'Undone movement should be deleted');
  assert.ok(!mockPool.state.cashflow.has(addedLog.cashflowId), 'Linked restock cashflow should be deleted');

  // 7. Error mid-transaction triggers ROLLBACK and leaves snapshot + normalized rows intact
  const prevRev = (await store.readState()).state.revision;
  mockPool.state.failOnMatch = 'INSERT INTO pos_order_items';
  await assert.rejects(
    () => store.applyMutation('nfc_order', {
      order: {
        id: 'nfc-fail-tx',
        idempotencyKey: 'idem-fail-001',
        tableNumber: 4,
        customerName: 'Rollback Check',
        items: [{ id: 'item-hot-coffee-espresso', name: 'Espresso', quantity: 1 }],
      },
    }),
    (err) => {
      assert.equal(err.status, 503);
      assert.ok(!err.message.includes('postgres://'), 'Error must never leak connection strings');
      return true;
    }
  );
  mockPool.state.failOnMatch = null;
  assert.equal(mockPool.state.rollbacks, 1);
  assert.ok(!mockPool.state.orders.has('nfc-fail-tx'), 'Rolled back order must not exist');
  assert.equal((await store.readState()).state.revision, prevRev, 'Snapshot revision must remain unchanged after ROLLBACK');

  // 8. clear_shift resets snapshot revision forward while preserving historical audit tables
  const rClear = await store.applyMutation('clear_shift', {});
  assert.equal(rClear.state.orders.length, 0);
  assert.equal(mockPool.state.orders.size, 1, 'Historical pos_orders audit rows must be preserved on clear_shift');
  assert.equal(mockPool.state.guestChecks.size, 1, 'Historical pos_guest_checks audit rows must be preserved');

  // Verify every checked-out client was released cleanly
  assert.ok(mockPool.state.releasedCount >= mockPool.state.commits + mockPool.state.rollbacks);

  console.log(
    `[verify-db-schema] ACID store flow verified (${mockPool.state.commits} commits, ${mockPool.state.rollbacks} rollback, ${mockPool.state.releasedCount} clients released).`
  );
}

async function verifyFallbackWhenUnset() {
  const savedDbUrl = process.env.DATABASE_URL;
  const savedBlobToken = process.env.BLOB_READ_WRITE_TOKEN;
  const savedBlobStoreId = process.env.BLOB_STORE_ID;
  delete process.env.DATABASE_URL;
  delete process.env.BLOB_READ_WRITE_TOKEN;
  delete process.env.BLOB_STORE_ID;

  try {
    assert.equal(isPostgresConfigured(), false);
    const headers = new Map();
    let statusCode = 0;
    let body = null;
    const mockRes = {
      setHeader(k, v) { headers.set(k, v); },
      status(code) { statusCode = code; return this; },
      json(payload) { body = payload; return this; },
      end() { return this; },
    };
    await posSyncHandler({ method: 'GET', query: { scope: 'queue' }, headers: {} }, mockRes);
    assert.equal(statusCode, 200);
    assert.equal(body?.ok, true);
    assert.equal(body?.storage, 'memory');
    console.log('[verify-db-schema] Fallback verified: pos-sync uses memory store cleanly when DATABASE_URL is unset.');
  } finally {
    if (savedDbUrl !== undefined) process.env.DATABASE_URL = savedDbUrl;
    if (savedBlobToken !== undefined) process.env.BLOB_READ_WRITE_TOKEN = savedBlobToken;
    if (savedBlobStoreId !== undefined) process.env.BLOB_STORE_ID = savedBlobStoreId;
  }
}

async function main() {
  verifySchemaSqlFile();
  await verifyTransactionalStore();
  await verifyFallbackWhenUnset();
  console.log('[verify-db-schema] ALL CHECKS PASSED.');
}

main().catch((err) => {
  console.error('[verify-db-schema] FAILED:', err?.message || err);
  process.exit(1);
});
