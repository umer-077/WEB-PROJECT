import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../config/mysql.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { HttpError } from '../utils/errors.js';
import {
  bindVerifiedTableSession,
  clearVerifiedTableSession,
  generateNfcKey,
  markTableOccupiedByNfcTap,
  verifyTableAndKey,
} from '../utils/tableSession.js';

const router = Router();
const tableSchema = z.object({
  tableNumber: z.number().int().min(1),
  seats: z.number().int().min(1).max(30).optional(),
  area: z.string().min(1).max(60).optional(),
  active: z.boolean().optional(),
  status: z.enum(['available', 'occupied', 'reserved']).optional(),
  currentGuests: z.number().int().min(0).max(30).optional(),
}).strict();

function tableDto(row, extra = {}) {
  const activeOrders = Number(row.active_orders || 0);
  const unpaidOrders = Number(row.unpaid_orders || 0);
  const unpaidTotal = Number(row.unpaid_total || 0);
  const openAlerts = extra.alerts || [];
  const reservation = extra.reservation || null;
  const occupied = activeOrders > 0 || unpaidOrders > 0 || row.status === 'occupied' || Boolean(row.seated_at);
  const needsAttention = openAlerts.length > 0;
  let effectiveStatus = 'available';
  if (!row.active) effectiveStatus = 'disabled';
  else if (needsAttention) effectiveStatus = 'attention';
  else if (occupied) effectiveStatus = 'occupied';
  else if (row.status === 'reserved' || reservation) effectiveStatus = 'reserved';

  return {
    id: String(row.id),
    tableNumber: row.table_number,
    table_number: row.table_number,
    nfcKey: row.nfc_key || '',
    nfc_key: row.nfc_key || '',
    seats: row.seats,
    area: row.area,
    active: Boolean(row.active),
    is_active: Boolean(row.active),
    status: effectiveStatus,
    occupied,
    needsAttention,
    openAlerts,
    reservation,
    seatedAt: row.seated_at || null,
    currentGuests: occupied ? Number(row.current_guests || Math.min(row.seats || 2, 2)) : 0,
    currentCustomerName: row.current_customer_name || reservation?.name || '',
    currentCustomerPhone: row.current_customer_phone || reservation?.phone || '',
    activeOrders,
    unpaidOrders,
    unpaidTotal,
    activeItemsSummary: extra.itemsSummary || '',
  };
}

const TABLE_OCCUPANCY_SELECT = `
  SELECT t.id, t.table_number, t.nfc_key, t.seats, t.area, t.status, t.seated_at,
         t.current_guests, t.current_customer_name, t.current_customer_phone, t.active,
         SUM(CASE WHEN o.status IN ('received', 'preparing', 'ready') THEN 1 ELSE 0 END) AS active_orders,
         SUM(CASE WHEN o.status <> 'cancelled' AND o.payment_status = 'unpaid' THEN 1 ELSE 0 END) AS unpaid_orders,
         COALESCE(SUM(CASE WHEN o.status <> 'cancelled' AND o.payment_status = 'unpaid' THEN o.total ELSE 0 END), 0) AS unpaid_total
  FROM cafe_tables t
  LEFT JOIN orders o
    ON o.table_number = t.table_number
    AND (o.status IN ('received', 'preparing', 'ready') OR (o.status = 'served' AND o.payment_status = 'unpaid'))
`;

const TABLE_GROUP_BY = 'GROUP BY t.id, t.table_number, t.nfc_key, t.seats, t.area, t.status, t.seated_at, t.current_guests, t.current_customer_name, t.current_customer_phone, t.active';

// Public NFC tag verification endpoint: GET /api/tables/verify/:tableNumber?k=<secretKey>
router.get('/verify/:tableNumber', asyncHandler(async (req, res) => {
  const tableNumber = Number(req.params.tableNumber);
  const queryKey = typeof req.query.k === 'string' ? req.query.k.trim() : '';
  const sessionKey = req.session?.verifiedTable?.tableNumber === tableNumber ? req.session.verifiedTable.nfcKey : '';
  const keyToCheck = queryKey || sessionKey;

  const result = await verifyTableAndKey(tableNumber, keyToCheck);
  if (!result.valid) {
    clearVerifiedTableSession(req);
    return res.status(result.reason === 'not_found' ? 404 : 403).json({
      valid: false,
      tableValid: false,
      reason: result.reason,
      error: result.reason === 'disabled'
        ? 'This table is currently disabled.'
        : 'Invalid or expired table NFC link. Please tap the table tag again.',
    });
  }

  bindVerifiedTableSession(req, result.table);
  await markTableOccupiedByNfcTap(result.table, req.app.get('io'));
  return res.json({
    valid: true,
    tableValid: true,
    table: {
      id: String(result.table.id),
      tableNumber: result.table.table_number,
      seats: result.table.seats,
      area: result.table.area,
      status: 'occupied',
    },
  });
}));

router.get('/', requireAuth, asyncHandler(async (req, res) => {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' });
  const [rows, alertRows, resRows, orderItemRows] = await Promise.all([
    query(`${TABLE_OCCUPANCY_SELECT} ${TABLE_GROUP_BY} ORDER BY t.table_number ASC`),
    query("SELECT id, table_number, request_type, created_at FROM service_requests WHERE status = 'open' ORDER BY created_at DESC"),
    query("SELECT id, booking_code, name, phone, reservation_time, guests, area, preferred_table, status FROM reservations WHERE reservation_date = ? AND status IN ('pending', 'confirmed', 'seated') ORDER BY reservation_time ASC", [today]),
    query(`
      SELECT o.table_number, oi.item_name, SUM(oi.quantity) AS qty
      FROM orders o
      INNER JOIN order_items oi ON oi.order_id = o.id
      WHERE o.table_number IS NOT NULL
        AND (o.status IN ('received', 'preparing', 'ready') OR (o.status = 'served' AND o.payment_status = 'unpaid'))
      GROUP BY o.table_number, oi.item_name
      ORDER BY o.table_number ASC, qty DESC
    `),
  ]);

  const itemsByTable = new Map();
  for (const row of orderItemRows) {
    if (!itemsByTable.has(row.table_number)) itemsByTable.set(row.table_number, []);
    itemsByTable.get(row.table_number).push(`${row.qty}× ${row.item_name}`);
  }

  const alertsByTable = new Map();
  for (const a of alertRows) {
    if (!alertsByTable.has(a.table_number)) alertsByTable.set(a.table_number, []);
    alertsByTable.get(a.table_number).push({ id: String(a.id), requestType: a.request_type, createdAt: a.created_at });
  }

  const resByTable = new Map();
  for (const r of resRows) {
    if (r.preferred_table && !resByTable.has(r.preferred_table)) {
      resByTable.set(r.preferred_table, {
        id: String(r.id),
        bookingCode: r.booking_code,
        name: r.name,
        phone: r.phone,
        time: r.reservation_time,
        guests: r.guests,
        status: r.status,
      });
    }
  }

  const tables = rows.map(row => tableDto(row, {
    alerts: alertsByTable.get(row.table_number) || [],
    reservation: resByTable.get(row.table_number) || null,
    itemsSummary: (itemsByTable.get(row.table_number) || []).slice(0, 4).join(', '),
  }));

  const summary = {
    totalTables: tables.length,
    occupiedCount: tables.filter(t => t.occupied && t.active).length,
    attentionCount: tables.filter(t => t.needsAttention && t.active).length,
    reservedCount: tables.filter(t => t.status === 'reserved').length,
    freeCount: tables.filter(t => t.status === 'available').length,
    totalPeopleSeated: tables.reduce((sum, t) => sum + (t.occupied && t.active ? t.currentGuests : 0), 0),
    todayReservationsCount: resRows.length,
    unpaidBillTotal: tables.reduce((sum, t) => sum + Number(t.unpaidTotal || 0), 0),
  };

  res.json({ tables, summary });
}));

router.post('/', requireRole('owner', 'manager'), validateBody(tableSchema), asyncHandler(async (req, res) => {
  const { tableNumber, seats = 4, area = 'indoor', active = true, status = 'available' } = req.body;
  const nfcKey = generateNfcKey();
  try {
    const result = await query(
      'INSERT INTO cafe_tables (table_number, nfc_key, seats, area, status, active) VALUES (?, ?, ?, ?, ?, ?)',
      [tableNumber, nfcKey, seats, area, status, active ? 1 : 0],
    );
    const rows = await query('SELECT id, table_number, nfc_key, seats, area, status, seated_at, current_guests, current_customer_name, current_customer_phone, active, 0 AS active_orders, 0 AS unpaid_orders, 0 AS unpaid_total FROM cafe_tables WHERE id = ?', [result.insertId]);
    res.status(201).json({ table: tableDto(rows[0]) });
  } catch (error) {
    if (error?.code === 'ER_DUP_ENTRY') throw new HttpError(409, `Table ${tableNumber} already exists`);
    throw error;
  }
}));

const strictTableNum = z.preprocess(
  value => {
    if (typeof value === 'boolean') return NaN;
    if (typeof value === 'string' && /^\d+$/.test(value.trim())) return Number(value.trim());
    return value;
  },
  z.number().int().min(1).max(1000),
);

// Move a seated party (plus active/unpaid orders & alerts) from one table to another atomically
router.post('/:id/move', requireRole('owner', 'manager', 'cashier'), validateBody(z.object({ targetTableNumber: strictTableNum }).strict()), asyncHandler(async (req, res) => {
  const sourceId = Number(req.params.id);
  if (!Number.isSafeInteger(sourceId) || sourceId < 1) throw new HttpError(400, 'Invalid source table id');

  const moved = await withTransaction(async conn => {
    // Lock both tables in deterministic ID order so concurrent opposite moves never deadlock
    const [candidateRows] = await conn.execute(
      'SELECT * FROM cafe_tables WHERE id = ? OR table_number = ? ORDER BY id ASC FOR UPDATE',
      [sourceId, req.body.targetTableNumber],
    );
    const src = candidateRows.find(r => Number(r.id) === sourceId);
    if (!src) throw new HttpError(404, 'Source table not found');
    if (src.table_number === req.body.targetTableNumber) throw new HttpError(400, 'Choose a different destination table');

    const dst = candidateRows.find(r => Number(r.table_number) === req.body.targetTableNumber && Boolean(r.active));
    if (!dst) throw new HttpError(404, `Table #${req.body.targetTableNumber} not found or disabled`);

    const [dstActiveOrders] = await conn.execute(
      `SELECT COUNT(*) AS cnt FROM orders
       WHERE table_number = ?
         AND (status IN ('received', 'preparing', 'ready') OR (status = 'served' AND payment_status = 'unpaid'))`,
      [dst.table_number],
    );
    if (dst.status === 'occupied' || dst.seated_at || Number(dstActiveOrders[0]?.cnt || 0) > 0) {
      throw new HttpError(409, `Table #${dst.table_number} is already occupied`);
    }

    await conn.execute(
      `UPDATE orders
       SET table_id = ?, table_number = ?
       WHERE table_number = ?
         AND (status IN ('received', 'preparing', 'ready') OR (status = 'served' AND payment_status = 'unpaid'))`,
      [dst.id, dst.table_number, src.table_number],
    );
    await conn.execute(
      "UPDATE service_requests SET table_number = ? WHERE table_number = ? AND status = 'open'",
      [dst.table_number, src.table_number],
    );
    await conn.execute(
      `UPDATE cafe_tables
       SET status = 'occupied', seated_at = COALESCE(?, NOW()), current_guests = ?, current_customer_name = ?, current_customer_phone = ?
       WHERE id = ?`,
      [src.seated_at, src.current_guests || 2, src.current_customer_name || '', src.current_customer_phone || '', dst.id],
    );
    await conn.execute(
      "UPDATE cafe_tables SET status = 'available', seated_at = NULL, current_guests = 0, current_customer_name = '', current_customer_phone = '' WHERE id = ?",
      [src.id],
    );
    return { from: src.table_number, to: dst.table_number };
  });

  const io = req.app.get('io');
  if (io) {
    io.to('staff').emit('table:updated', { tableNumber: moved.from, reason: 'moved_out' });
    io.to('staff').emit('table:updated', { tableNumber: moved.to, reason: 'moved_in' });
  }
  res.json({ ok: true, moved });
}));

// Clear / free a table after guests pay and leave
router.post('/:id/clear', requireRole('owner', 'manager', 'cashier'), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(400, 'Invalid table id');
  const existing = await query('SELECT id, table_number FROM cafe_tables WHERE id = ?', [id]);
  if (!existing[0]) throw new HttpError(404, 'Table not found');
  const tableNumber = existing[0].table_number;

  if (req.body?.force !== true) {
    const unpaid = await query(
      "SELECT COUNT(*) AS cnt FROM orders WHERE table_number = ? AND status <> 'cancelled' AND payment_status = 'unpaid'",
      [tableNumber],
    );
    if (Number(unpaid[0]?.cnt || 0) > 0) {
      throw new HttpError(409, 'Table still has unpaid orders; settle or cancel them before clearing');
    }
  }

  await query(
    "UPDATE cafe_tables SET status = 'available', seated_at = NULL, current_guests = 0, current_customer_name = '', current_customer_phone = '' WHERE id = ?",
    [id],
  );
  await query(
    "UPDATE service_requests SET status = 'fulfilled', handled_by = ? WHERE table_number = ? AND status = 'open'",
    [Number(req.session.user.id) || null, tableNumber],
  );

  const rows = await query(`${TABLE_OCCUPANCY_SELECT} WHERE t.id = ? ${TABLE_GROUP_BY}`, [id]);
  const io = req.app.get('io');
  if (io) io.to('staff').emit('table:updated', { tableNumber, status: 'available', reason: 'cleared' });
  res.json({ table: tableDto(rows[0]) });
}));

// Rotate/regenerate NFC secret key so a lost or copied sticker stops working immediately
router.post('/:id/regenerate-key', requireRole('owner', 'manager'), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(400, 'Invalid table id');
  const nextKey = generateNfcKey();
  const result = await query('UPDATE cafe_tables SET nfc_key = ? WHERE id = ?', [nextKey, id]);
  if (!result.affectedRows) throw new HttpError(404, 'Table not found');
  const rows = await query(`${TABLE_OCCUPANCY_SELECT} WHERE t.id = ? ${TABLE_GROUP_BY}`, [id]);
  res.json({ table: tableDto(rows[0]) });
}));

router.patch('/:id', requireRole('owner', 'manager', 'cashier'), validateBody(tableSchema.partial()), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(400, 'Invalid table id');
  const existing = await query('SELECT id FROM cafe_tables WHERE id = ?', [id]);
  if (!existing[0]) throw new HttpError(404, 'Table not found');

  const sets = [];
  const params = [];
  if (req.body.tableNumber !== undefined) { sets.push('table_number = ?'); params.push(req.body.tableNumber); }
  if (req.body.seats !== undefined) { sets.push('seats = ?'); params.push(req.body.seats); }
  if (req.body.area !== undefined) { sets.push('area = ?'); params.push(req.body.area); }
  if (req.body.status !== undefined) {
    sets.push('status = ?');
    params.push(req.body.status);
    if (req.body.status === 'available') {
      sets.push("seated_at = NULL, current_guests = 0, current_customer_name = '', current_customer_phone = ''");
    } else if (req.body.status === 'occupied') {
      sets.push('seated_at = COALESCE(seated_at, NOW())');
    }
  }
  if (req.body.currentGuests !== undefined && req.body.status !== 'available') { sets.push('current_guests = ?'); params.push(req.body.currentGuests); }
  if (req.body.active !== undefined) { sets.push('active = ?'); params.push(req.body.active ? 1 : 0); }
  if (sets.length > 0) {
    params.push(id);
    try {
      await query(`UPDATE cafe_tables SET ${sets.join(', ')} WHERE id = ?`, params);
    } catch (error) {
      if (error?.code === 'ER_DUP_ENTRY') throw new HttpError(409, `Table ${req.body.tableNumber} already exists`);
      throw error;
    }
  }
  const rows = await query(`${TABLE_OCCUPANCY_SELECT} WHERE t.id = ? ${TABLE_GROUP_BY}`, [id]);
  const io = req.app.get('io');
  if (io && rows[0]) io.to('staff').emit('table:updated', { tableNumber: rows[0].table_number, reason: 'patched' });
  res.json({ table: tableDto(rows[0]) });
}));

router.delete('/:id', requireRole('owner', 'manager'), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(400, 'Invalid table id');
  const existing = await query('SELECT id, table_number FROM cafe_tables WHERE id = ? LIMIT 1', [id]);
  if (!existing[0]) throw new HttpError(404, 'Table not found');
  const activeOrders = await query(
    `SELECT COUNT(*) AS cnt FROM orders
     WHERE table_number = ?
       AND (status IN ('received', 'preparing', 'ready') OR (status = 'served' AND payment_status = 'unpaid'))`,
    [existing[0].table_number],
  );
  if (Number(activeOrders[0]?.cnt || 0) > 0) {
    throw new HttpError(409, 'Cannot delete a table with active or unpaid orders');
  }
  const result = await query('DELETE FROM cafe_tables WHERE id = ?', [id]);
  if (!result.affectedRows) throw new HttpError(404, 'Table not found');
  res.status(204).end();
}));

export default router;
