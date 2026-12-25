import { Router } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { query, withTransaction } from '../config/mysql.js';
import { requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { HttpError } from '../utils/errors.js';
import { calculateOrderItems, createAccessToken, createOrderNumber, decrementBatchStock, hashAccessToken } from '../utils/order.js';
import { normalizePhone } from '../utils/phone.js';
import { bindVerifiedTableSession, requireVerifiedTableFromSession, verifyTableAndKey } from '../utils/tableSession.js';
import { syncCustomerStats } from '../utils/crmSync.js';

const router = Router();
const inputItemSchema = z.object({
  id: z.string().regex(/^[a-f\d]{24}$/i),
  quantity: z.number().int().min(1).max(50),
  size: z.string().max(60).optional(),
  milk: z.string().max(60).optional(),
  extraShot: z.boolean().optional(),
  syrup: z.string().max(60).optional(),
  addOn: z.string().max(60).optional(),
  itemNote: z.string().max(300).optional(),
}).strict();
const strictPositiveInt = (max = 1000) => z.preprocess(
  value => {
    if (typeof value === 'boolean') return NaN;
    if (typeof value === 'string' && /^\d+$/.test(value.trim())) return Number(value.trim());
    return value;
  },
  z.number().int().positive().max(max),
);
const tableNumberSchema = z.union([z.literal(null), strictPositiveInt(1000)]).optional();
const phoneSchema = z.string().trim().max(40).refine(value => value === '' || /^[+0-9 ()-]{7,20}$/.test(value), 'Enter a valid phone number');
const customerOrderSchema = z.object({
  customerName: z.string().trim().min(1).max(120),
  phone: phoneSchema.optional().default(''),
  tableNumber: tableNumberSchema,
  nfcKey: z.string().trim().max(64).optional(),
  idempotencyKey: z.string().trim().max(120).optional(),
  paymentMethod: z.enum(['cash', 'card', 'counter', 'pay_at_counter', 'raast', 'online', 'online_placeholder', 'unpaid']).default('counter'),
  orderNote: z.string().max(500).optional().default(''),
  items: z.array(inputItemSchema).min(1).max(50),
}).strict();

const ORDER_IDEMPOTENCY_TTL_MS = 10 * 60 * 1000;
const recentIdempotentOrders = new Map();
function getIdempotentOrder(key) {
  if (!key) return null;
  const entry = recentIdempotentOrders.get(key);
  if (!entry) return null;
  if (Date.now() - entry.at > ORDER_IDEMPOTENCY_TTL_MS) {
    recentIdempotentOrders.delete(key);
    return null;
  }
  return entry.response;
}
function rememberIdempotentOrder(key, response) {
  if (!key) return;
  if (recentIdempotentOrders.size >= 500) {
    const oldestKey = recentIdempotentOrders.keys().next().value;
    if (oldestKey) recentIdempotentOrders.delete(oldestKey);
  }
  recentIdempotentOrders.set(key, { at: Date.now(), response });
}
const editSchema = z.object({
  customerName: z.string().trim().min(1).max(120).optional(),
  phone: phoneSchema.optional(),
  tableNumber: tableNumberSchema,
  orderNote: z.string().max(500).optional(),
  items: z.array(inputItemSchema).min(1).max(50).optional(),
}).strict().refine(data => Object.keys(data).length > 0, 'At least one field is required to update an order');
const statusSchema = z.object({ status: z.enum(['received', 'preparing', 'ready', 'served', 'cancelled']) }).strict();
const patchSchema = z.union([statusSchema, editSchema]);
const transitions = { received: ['preparing', 'cancelled'], preparing: ['ready', 'cancelled'], ready: ['served', 'cancelled'], served: [], cancelled: [] };
const statusTargetsByRole = {
  owner: ['preparing', 'ready', 'served', 'cancelled'],
  manager: ['preparing', 'ready', 'served', 'cancelled'],
  cashier: ['preparing', 'ready', 'served', 'cancelled'],
  kitchen: ['preparing', 'ready'],
};

function parseOrderId(raw) {
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(400, 'Invalid order id');
  return id;
}

function mapItemRow(row) {
  return {
    id: row.menu_item_id,
    menuItem: row.menu_item_id,
    name: row.item_name,
    item_name: row.item_name,
    categoryName: row.category_name,
    quantity: row.quantity,
    unitPrice: Number(row.unit_price),
    unit_price: Number(row.unit_price),
    line_total: Number((Number(row.unit_price) * row.quantity).toFixed(2)),
    size: row.size_option || '',
    milk: row.milk_option || '',
    extraShot: Boolean(row.extra_shot),
    syrup: row.syrup_option || '',
    addOn: row.addon_option || '',
    itemNote: row.item_note || '',
    item_note: row.item_note || '',
    selected_options: {
      size: row.size_option || '',
      milk: row.milk_option || '',
      extraShot: Boolean(row.extra_shot),
      syrup: row.syrup_option || '',
      addOn: row.addon_option || '',
    },
  };
}

function publicStatus(order, items = []) {
  return {
    id: String(order.id),
    orderNumber: order.order_number,
    order_number: order.order_number,
    status: order.status,
    items: items.map(mapItemRow),
    subtotal: Number(order.subtotal),
    tax: Number(order.tax),
    total: Number(order.total),
    tableNumber: order.table_number ?? null,
    table_number: order.table_number ?? null,
    orderNote: order.order_note || '',
    order_note: order.order_note || '',
    paymentMethod: order.payment_method,
    paymentStatus: order.payment_status,
    createdAt: order.created_at,
    created_at: order.created_at,
    updatedAt: order.updated_at,
    updated_at: order.updated_at,
  };
}

function staffOrderDto(order, items = []) {
  return {
    ...publicStatus(order, items),
    customerName: order.customer_name,
    customer_name: order.customer_name,
    phone: order.phone || '',
  };
}

async function fetchOrderWithItems(orderId, includeToken = false) {
  const cols = includeToken
    ? 'id, order_number, table_number, customer_name, phone, subtotal, tax, total, payment_method, payment_status, status, order_note, access_token_hash, paid_at, created_at, updated_at'
    : 'id, order_number, table_number, customer_name, phone, subtotal, tax, total, payment_method, payment_status, status, order_note, paid_at, created_at, updated_at';
  const rows = await query(`SELECT ${cols} FROM orders WHERE id = ? LIMIT 1`, [orderId]);
  if (!rows[0]) return null;
  const items = await query('SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC', [orderId]);
  return { order: rows[0], items };
}

function emitOrderUpdated(req, order, items) {
  const io = req.app.get('io');
  if (!io) return;
  const publicOrder = publicStatus(order, items);
  const orderRoom = `order:${String(order.id)}`;
  const tableRoom = order.table_number ? `table:${String(order.table_number)}` : null;
  io.to('staff').to('ops').emit('order:status', { order: staffOrderDto(order, items) });
  const target = tableRoom ? io.to('staff').to('ops').to(orderRoom).to(tableRoom) : io.to('staff').to('ops').to(orderRoom);
  target.emit('order_updated', publicOrder);
}

async function changeStatus(req, order, items, nextStatus) {
  const role = req.session.user.role;
  if (!statusTargetsByRole[role]?.includes(nextStatus)) throw new HttpError(403, 'This role cannot set that order status');
  if (!transitions[order.status]?.includes(nextStatus)) throw new HttpError(409, `Cannot change order from ${order.status} to ${nextStatus}`);
  if (nextStatus === 'cancelled' && order.payment_status === 'paid') throw new HttpError(409, 'Refund the paid order before cancelling it');
  await query('UPDATE orders SET status = ? WHERE id = ?', [nextStatus, order.id]);
  if (nextStatus === 'cancelled' && order.phone) {
    await syncCustomerStats(null, order.phone, order.customer_name);
    const io = req.app.get('io');
    if (io) io.to('staff').emit('customer:updated', { phone: order.phone });
  }
  const refreshed = await fetchOrderWithItems(order.id);
  emitOrderUpdated(req, refreshed.order, refreshed.items);
  if (order.table_number) {
    const io = req.app.get('io');
    if (io) io.to('staff').emit('table:updated', { tableNumber: order.table_number, reason: `order_${nextStatus}` });
  }
  return refreshed;
}

// Public non-PII live order queue for the standalone jQuery TV board (/queue.html)
router.get('/queue/public', asyncHandler(async (req, res) => {
  const rows = await query(`
    SELECT id, order_number, table_number, status, created_at, updated_at
    FROM orders
    WHERE status IN ('received', 'preparing', 'ready')
    ORDER BY created_at ASC
    LIMIT 40
  `);
  res.json({
    updatedAt: new Date().toISOString(),
    orders: rows.map(row => ({
      id: String(row.id),
      orderNumber: row.order_number,
      tableNumber: row.table_number ?? null,
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    })),
  });
}));

// Shared group table tab: returns all active/unpaid orders for the verified NFC table
router.get('/table-tab', asyncHandler(async (req, res) => {
  const verified = await requireVerifiedTableFromSession(req);
  const orders = await query(
    `SELECT id, order_number, table_number, customer_name, subtotal, tax, total, status, payment_method, payment_status, created_at
     FROM orders
     WHERE table_number = ?
       AND (status IN ('received', 'preparing', 'ready') OR (status = 'served' AND payment_status = 'unpaid'))
     ORDER BY created_at DESC
     LIMIT 30`,
    [verified.table_number],
  );
  if (!orders.length) return res.json({ tableNumber: verified.table_number, orders: [], grandTotal: 0 });
  const ids = orders.map(o => o.id);
  const placeholders = ids.map(() => '?').join(',');
  const allItems = await query(`SELECT * FROM order_items WHERE order_id IN (${placeholders}) ORDER BY id ASC`, ids);
  const byOrder = new Map();
  for (const row of allItems) {
    if (!byOrder.has(row.order_id)) byOrder.set(row.order_id, []);
    byOrder.get(row.order_id).push({ name: row.item_name, quantity: row.quantity, unitPrice: Number(row.unit_price) });
  }
  const mapped = orders.map(o => ({
    id: String(o.id),
    orderNumber: o.order_number,
    customerName: o.customer_name || 'Guest',
    status: o.status,
    paymentStatus: o.payment_status,
    total: Number(o.total),
    createdAt: o.created_at,
    items: byOrder.get(o.id) || [],
  }));
  const grandTotal = Number(mapped.reduce((sum, o) => sum + o.total, 0).toFixed(2));
  res.json({ tableNumber: verified.table_number, orders: mapped, grandTotal });
}));

// ACID MySQL Transaction: creates order + order_items + customer upsert atomically
router.post('/', validateBody(customerOrderSchema), asyncHandler(async (req, res) => {
  const source = req.session?.user ? 'staff' : 'customer';
  const createdBy = req.session?.user ? (Number(req.session.user.id) || null) : null;

  // Verify customer table authorization BEFORE checking idempotency cache so an unauthenticated
  // caller can never steal another guest's accessToken via a colliding idempotencyKey.
  let verifiedCustomerTable = null;
  if (source === 'customer') {
    if (req.session?.verifiedTable?.tableNumber && req.session?.verifiedTable?.nfcKey) {
      verifiedCustomerTable = await requireVerifiedTableFromSession(req);
    } else if (req.body.tableNumber && req.body.nfcKey) {
      const check = await verifyTableAndKey(req.body.tableNumber, req.body.nfcKey);
      if (!check.valid) {
        const msg = check.reason === 'disabled'
          ? 'This table is currently disabled. Please ask a staff member for assistance.'
          : 'Your table link has expired or changed. Please tap the NFC tag on your table again.';
        throw new HttpError(403, msg);
      }
      verifiedCustomerTable = check.table;
      bindVerifiedTableSession(req, check.table);
    } else {
      verifiedCustomerTable = await requireVerifiedTableFromSession(req);
    }
  }

  const rawIdemKey = String(req.body.idempotencyKey || '').trim();
  const actorScope = source === 'staff'
    ? `staff:${String(req.session.user.id)}`
    : `table:${String(verifiedCustomerTable.table_number)}:${String(req.sessionID || verifiedCustomerTable.nfc_key)}`;
  const scopedIdemKey = rawIdemKey ? `${actorScope}::${rawIdemKey}` : '';
  const cachedOrder = getIdempotentOrder(scopedIdemKey);
  if (cachedOrder) {
    return res.status(200).json(cachedOrder);
  }

  const { items, subtotal, taxRate } = await calculateOrderItems(req.body.items, req.body.paymentMethod);
  const accessToken = createAccessToken();
  const paymentMethod = ['counter', 'pay_at_counter'].includes(req.body.paymentMethod)
    ? 'cash'
    : ['online_placeholder', 'raast'].includes(req.body.paymentMethod) ? 'online' : req.body.paymentMethod;
  const orderNumber = createOrderNumber();
  const normalizedPhone = normalizePhone(req.body.phone);

  const createdOrderId = await withTransaction(async conn => {
    let tableId = null;
    let resolvedTableNumber = null;
    if (source === 'customer') {
      // Re-verify inside transaction so rotated/disabled tables cannot slip through
      const verifiedTable = await requireVerifiedTableFromSession(req, conn);
      tableId = verifiedTable.id;
      resolvedTableNumber = verifiedTable.table_number;
    } else if (req.body.tableNumber) {
      const [tableRows] = await conn.execute('SELECT id, table_number FROM cafe_tables WHERE table_number = ? AND active = 1 LIMIT 1', [req.body.tableNumber]);
      if (!tableRows[0]) throw new HttpError(400, 'Invalid or inactive table');
      tableId = tableRows[0].id;
      resolvedTableNumber = tableRows[0].table_number;
    }

    let customerId = null;
    if (normalizedPhone) {
      await conn.execute(
        `INSERT INTO customers (name, phone) VALUES (?, ?)
         ON DUPLICATE KEY UPDATE name = VALUES(name)`,
        [req.body.customerName, normalizedPhone],
      );
      const [custRows] = await conn.execute('SELECT id FROM customers WHERE phone = ? LIMIT 1', [normalizedPhone]);
      customerId = custRows[0]?.id ?? null;
    }

    // Call MySQL stored function fn_calculate_order_total_with_tax(subtotal, taxRate)
    const [calcRows] = await conn.execute(
      'SELECT fn_calculate_order_total_with_tax(?, ?) AS total_with_tax',
      [subtotal, taxRate],
    );
    const total = Number(calcRows[0]?.total_with_tax ?? Number((subtotal * (1 + taxRate)).toFixed(2)));
    const tax = Number((total - subtotal).toFixed(2));

    const [orderResult] = await conn.execute(
      `INSERT INTO orders
        (order_number, table_id, table_number, customer_id, customer_name, phone, subtotal, tax, total, payment_method, payment_status, status, order_note, source, created_by, access_token_hash)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unpaid', 'received', ?, ?, ?, ?)`,
      [
        orderNumber, tableId, resolvedTableNumber, customerId,
        req.body.customerName, normalizedPhone, subtotal, tax, total,
        paymentMethod, req.body.orderNote || '', source, createdBy, hashAccessToken(accessToken),
      ],
    );
    const orderId = orderResult.insertId;

    for (const item of items) {
      await conn.execute(
        `INSERT INTO order_items
          (order_id, menu_item_id, item_name, category_name, quantity, unit_price, size_option, milk_option, extra_shot, syrup_option, addon_option, item_note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          orderId, item.menuItem, item.name, item.categoryName, item.quantity, item.unitPrice,
          item.size, item.milk, item.extraShot ? 1 : 0, item.syrup, item.addOn, item.itemNote,
        ],
      );
    }

    if (tableId) {
      await conn.execute(
        `UPDATE cafe_tables
         SET status = 'occupied',
             seated_at = COALESCE(seated_at, NOW()),
             current_guests = IF(current_guests = 0, LEAST(seats, 2), current_guests),
             current_customer_name = IF(? <> '', ?, current_customer_name),
             current_customer_phone = IF(? <> '', ?, current_customer_phone)
         WHERE id = ?`,
        [req.body.customerName, req.body.customerName, normalizedPhone, normalizedPhone, tableId],
      );
    }

    if (normalizedPhone) {
      await syncCustomerStats(conn, normalizedPhone, req.body.customerName);
    }

    return orderId;
  });

  const { order, items: savedItems } = await fetchOrderWithItems(createdOrderId);
  const io = req.app.get('io');
  await decrementBatchStock(items, io);
  const staffOrder = staffOrderDto(order, savedItems);
  if (io) {
    io.to('staff').emit('order:new', { order: staffOrder });
    io.to('staff').emit('new_order', staffOrder);
    if (order.table_number) io.to('staff').emit('table:updated', { tableNumber: order.table_number, reason: 'order_created' });
    if (normalizedPhone) io.to('staff').emit('customer:updated', { phone: normalizedPhone });
  }
  const responsePayload = { id: String(order.id), orderNumber: order.order_number, accessToken, total: Number(order.total) };
  rememberIdempotentOrder(scopedIdemKey, responsePayload);
  res.status(201).json(responsePayload);
}));

router.get('/:id/status', asyncHandler(async (req, res) => {
  const token = typeof req.query.token === 'string' ? req.query.token : '';
  if (!/^[a-f\d]{64}$/i.test(token)) throw new HttpError(401, 'Valid order access token required');
  const found = await fetchOrderWithItems(parseOrderId(req.params.id), true);
  if (!found || !found.order.access_token_hash) throw new HttpError(404, 'Order not found');
  const supplied = Buffer.from(hashAccessToken(token), 'hex');
  const stored = Buffer.from(found.order.access_token_hash, 'hex');
  if (supplied.length !== stored.length || !timingSafeEqual(supplied, stored)) throw new HttpError(403, 'Invalid order access token');
  res.json(publicStatus(found.order, found.items));
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const token = typeof req.query.token === 'string' ? req.query.token : '';
  if (!/^[a-f0-9]{64}$/i.test(token)) throw new HttpError(401, 'Valid order access token required');
  const found = await fetchOrderWithItems(parseOrderId(req.params.id), true);
  if (!found || !found.order.access_token_hash) throw new HttpError(404, 'Order not found');
  const supplied = Buffer.from(hashAccessToken(token), 'hex');
  const stored = Buffer.from(found.order.access_token_hash, 'hex');
  if (supplied.length !== stored.length || !timingSafeEqual(supplied, stored)) throw new HttpError(403, 'Invalid order access token');
  res.json({ order: publicStatus(found.order, found.items) });
}));

router.get('/', requireRole('owner', 'manager', 'cashier', 'kitchen'), asyncHandler(async (req, res) => {
  const params = [];
  let where = '';
  if (req.query.status !== undefined && req.query.status !== '' && req.query.status !== 'all') {
    if (typeof req.query.status !== 'string' || !['received', 'preparing', 'ready', 'served', 'cancelled'].includes(req.query.status)) {
      throw new HttpError(400, 'Invalid status filter');
    }
    where = 'WHERE status = ?';
    params.push(req.query.status);
  }
  const parsedLimit = Number.parseInt(String(req.query.limit ?? ''), 10);
  const limit = Math.min(Math.max(Number.isSafeInteger(parsedLimit) && parsedLimit > 0 ? parsedLimit : 100, 1), 250);
  const orders = await query(`SELECT * FROM orders ${where} ORDER BY created_at DESC LIMIT ${limit}`, params);
  if (!orders.length) return res.json({ orders: [] });
  const ids = orders.map(order => order.id);
  const placeholders = ids.map(() => '?').join(',');
  const allItems = await query(`SELECT * FROM order_items WHERE order_id IN (${placeholders}) ORDER BY id ASC`, ids);
  const byOrder = new Map();
  for (const item of allItems) {
    if (!byOrder.has(item.order_id)) byOrder.set(item.order_id, []);
    byOrder.get(item.order_id).push(item);
  }
  res.json({ orders: orders.map(order => staffOrderDto(order, byOrder.get(order.id) || [])) });
}));

router.patch('/:id/status', requireRole('owner', 'manager', 'cashier', 'kitchen'), validateBody(statusSchema), asyncHandler(async (req, res) => {
  const found = await fetchOrderWithItems(parseOrderId(req.params.id));
  if (!found) throw new HttpError(404, 'Order not found');
  const updated = await changeStatus(req, found.order, found.items, req.body.status);
  res.json({ order: publicStatus(updated.order, updated.items) });
}));

router.patch('/:id', requireRole('owner', 'manager', 'cashier', 'kitchen'), validateBody(patchSchema), asyncHandler(async (req, res) => {
  const orderId = parseOrderId(req.params.id);
  const found = await fetchOrderWithItems(orderId);
  if (!found) throw new HttpError(404, 'Order not found');
  if ('status' in req.body) {
    const updated = await changeStatus(req, found.order, found.items, req.body.status);
    return res.json({ order: publicStatus(updated.order, updated.items) });
  }
  if (!['owner', 'manager', 'cashier'].includes(req.session.user.role)) throw new HttpError(403, 'Insufficient permissions to edit orders');
  if (['served', 'cancelled'].includes(found.order.status)) throw new HttpError(409, 'Completed orders cannot be edited');
  if (found.order.payment_status !== 'unpaid') throw new HttpError(409, 'Only unpaid orders can be edited');

  const recalculated = req.body.items ? await calculateOrderItems(req.body.items, found.order.payment_method) : null;

  const nextCustomerName = req.body.customerName ?? found.order.customer_name;
  const oldPhone = normalizePhone(found.order.phone);
  const nextPhone = req.body.phone !== undefined ? normalizePhone(req.body.phone) : oldPhone;

  await withTransaction(async conn => {
    let tableId = found.order.table_id;
    let tableNumber = found.order.table_number;
    if (req.body.tableNumber !== undefined) {
      if (req.body.tableNumber === null) {
        tableId = null;
        tableNumber = null;
      } else {
        const [tableRows] = await conn.execute('SELECT id FROM cafe_tables WHERE table_number = ? AND active = 1 LIMIT 1', [req.body.tableNumber]);
        if (!tableRows[0]) throw new HttpError(400, 'Invalid or inactive table');
        tableId = tableRows[0].id;
        tableNumber = req.body.tableNumber;
      }
    }

    let customerId = found.order.customer_id ?? null;
    if (nextPhone) {
      await conn.execute(
        `INSERT INTO customers (name, phone) VALUES (?, ?)
         ON DUPLICATE KEY UPDATE name = IF(VALUES(name) <> '', VALUES(name), name)`,
        [nextCustomerName, nextPhone],
      );
      const [custRows] = await conn.execute('SELECT id FROM customers WHERE phone = ? LIMIT 1', [nextPhone]);
      customerId = custRows[0]?.id ?? null;
    } else if (req.body.phone !== undefined) {
      customerId = null;
    }

    let subtotal = Number(found.order.subtotal);
    let tax = Number(found.order.tax);
    let total = Number(found.order.total);
    if (recalculated) {
      subtotal = recalculated.subtotal;
      const [calcRows] = await conn.execute('SELECT fn_calculate_order_total_with_tax(?, ?) AS total_with_tax', [subtotal, recalculated.taxRate]);
      total = Number(calcRows[0]?.total_with_tax ?? recalculated.total);
      tax = Number((total - subtotal).toFixed(2));
    }

    await conn.execute(
      `UPDATE orders
       SET customer_id = ?, customer_name = ?, phone = ?, table_id = ?, table_number = ?, order_note = ?, subtotal = ?, tax = ?, total = ?
       WHERE id = ?`,
      [
        customerId,
        nextCustomerName,
        nextPhone,
        tableId, tableNumber,
        req.body.orderNote ?? found.order.order_note,
        subtotal, tax, total, orderId,
      ],
    );

    if (recalculated) {
      await conn.execute('DELETE FROM order_items WHERE order_id = ?', [orderId]);
      for (const item of recalculated.items) {
        await conn.execute(
          `INSERT INTO order_items
            (order_id, menu_item_id, item_name, category_name, quantity, unit_price, size_option, milk_option, extra_shot, syrup_option, addon_option, item_note)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            orderId, item.menuItem, item.name, item.categoryName, item.quantity, item.unitPrice,
            item.size, item.milk, item.extraShot ? 1 : 0, item.syrup, item.addOn, item.itemNote,
          ],
        );
      }
    }

    if (oldPhone && oldPhone !== nextPhone) {
      await syncCustomerStats(conn, oldPhone);
    }
    if (nextPhone) {
      await syncCustomerStats(conn, nextPhone, nextCustomerName);
    }
  });

  const refreshed = await fetchOrderWithItems(orderId);
  emitOrderUpdated(req, refreshed.order, refreshed.items);
  const io = req.app.get('io');
  if (io) {
    if (oldPhone && oldPhone !== nextPhone) io.to('staff').emit('customer:updated', { phone: oldPhone });
    if (nextPhone) io.to('staff').emit('customer:updated', { phone: nextPhone });
    if (found.order.table_number !== refreshed.order.table_number) {
      if (found.order.table_number) io.to('staff').emit('table:updated', { tableNumber: found.order.table_number, reason: 'order_moved' });
      if (refreshed.order.table_number) io.to('staff').emit('table:updated', { tableNumber: refreshed.order.table_number, reason: 'order_moved' });
    }
  }
  res.json({ order: staffOrderDto(refreshed.order, refreshed.items) });
}));

router.post('/:id/cancel', requireRole('owner', 'manager', 'cashier', 'kitchen'), asyncHandler(async (req, res) => {
  const found = await fetchOrderWithItems(parseOrderId(req.params.id));
  if (!found) throw new HttpError(404, 'Order not found');
  const updated = await changeStatus(req, found.order, found.items, 'cancelled');
  res.json({ order: publicStatus(updated.order, updated.items) });
}));

export default router;
