import { Router } from 'express';
import { z } from 'zod';
import { query } from '../config/mysql.js';
import { requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { HttpError } from '../utils/errors.js';
import { toCsv } from '../utils/csv.js';
import { normalizePhone } from '../utils/phone.js';

const router = Router();
const staff = requireRole('owner', 'manager', 'cashier');
const customerSchema = z.object({
  name: z.string().max(120).optional().default(''),
  phone: z.string().min(1).max(40),
  email: z.string().email().max(254).optional().or(z.literal('')),
  notes: z.string().max(1000).optional(),
  tags: z.array(z.string().min(1).max(40)).max(30).optional(),
  favoriteItems: z.array(z.string().max(120)).max(50).optional(),
}).strict();

function parseJsonArray(raw) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    try { const parsed = JSON.parse(raw); return Array.isArray(parsed) ? parsed : []; } catch { return []; }
  }
  return [];
}

function customerDto(row) {
  const favoriteItems = parseJsonArray(row.favorite_items_json);
  const tags = parseJsonArray(row.tags_json);
  return {
    id: String(row.id),
    name: row.name || '',
    phone: row.phone,
    email: row.email || '',
    visits: Number(row.visits || 0),
    visitCount: Number(row.visits || 0),
    lifetimeSpend: Number(row.lifetime_spend || 0),
    totalSpend: Number(row.lifetime_spend || 0),
    lastVisitAt: row.last_visit_at || null,
    lastVisit: row.last_visit_at || null,
    favoriteItems,
    tags,
    notes: row.notes || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function loadOrderHistoryForPhone(phone) {
  const orders = await query(
    `SELECT id, order_number, status, payment_status, payment_method, subtotal, tax, total, table_number, created_at, paid_at
     FROM orders
     WHERE phone = ?
     ORDER BY created_at DESC
     LIMIT 100`,
    [phone],
  );
  if (!orders.length) return [];
  const ids = orders.map(o => o.id);
  const placeholders = ids.map(() => '?').join(',');
  const items = await query(`SELECT * FROM order_items WHERE order_id IN (${placeholders}) ORDER BY id ASC`, ids);
  const byOrder = new Map();
  for (const item of items) {
    if (!byOrder.has(item.order_id)) byOrder.set(item.order_id, []);
    byOrder.get(item.order_id).push({
      id: item.menu_item_id,
      name: item.item_name,
      quantity: item.quantity,
      unitPrice: Number(item.unit_price),
    });
  }
  return orders.map(o => ({
    id: String(o.id),
    orderNumber: o.order_number,
    order_number: o.order_number,
    status: o.status,
    paymentStatus: o.payment_status,
    payment_status: o.payment_status,
    paymentMethod: o.payment_method,
    payment_method: o.payment_method,
    subtotal: Number(o.subtotal),
    tax: Number(o.tax),
    total: Number(o.total),
    tableNumber: o.table_number ?? null,
    table_number: o.table_number ?? null,
    createdAt: o.created_at,
    created_at: o.created_at,
    paidAt: o.paid_at,
    paid_at: o.paid_at,
    items: byOrder.get(o.id) || [],
  }));
}

async function exportCustomers(res) {
  const rows = await query('SELECT * FROM customers ORDER BY name ASC, phone ASC');
  const customers = rows.map(customerDto);
  const csv = toCsv(customers, [
    { label: 'Name', value: row => row.name },
    { label: 'Phone', value: row => row.phone },
    { label: 'Email', value: row => row.email },
    { label: 'Visit count', value: row => row.visits },
    { label: 'Total spend (PKR)', value: row => row.lifetimeSpend },
    { label: 'Last visit', value: row => row.lastVisitAt ? new Date(row.lastVisitAt).toISOString() : '' },
    { label: 'Favorite items', value: row => row.favoriteItems.join('; ') },
    { label: 'Tags', value: row => row.tags.join('; ') },
    { label: 'Notes', value: row => row.notes },
  ]);
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="customers.csv"', 'Cache-Control': 'no-store' }).send(csv);
}

// Public non-PII 6-cup digital loyalty stamp check (returns stamp count only, never guest PII)
router.get('/loyalty', asyncHandler(async (req, res) => {
  const rawPhone = typeof req.query.phone === 'string' ? req.query.phone : '';
  const phone = normalizePhone(rawPhone);
  if (!phone || phone.replace(/\D/g, '').length < 7) return res.json({ found: false, visits: 0, stamps: 0, target: 6, freeRewardReady: false });
  const rows = await query('SELECT visits FROM customers WHERE phone = ? LIMIT 1', [phone]);
  const visits = Number(rows[0]?.visits || 0);
  const target = 6;
  const stamps = visits === 0 ? 0 : (visits % target === 0 ? target : visits % target);
  res.json({
    found: Boolean(rows[0]),
    visits,
    stamps,
    target,
    nextFreeIn: stamps === target ? 0 : target - stamps,
    freeRewardReady: visits > 0 && visits % target === 0,
  });
}));

router.get(['/export.csv', '/export', '/csv'], staff, asyncHandler(async (req, res) => exportCustomers(res)));

router.get('/', staff, asyncHandler(async (req, res) => {
  const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 50, 1), 200);
  const offset = (page - 1) * limit;
  const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 80) : '';

  let where = '';
  const params = [];
  if (search) {
    const escaped = search.replace(/[\\%_]/g, ch => `\\${ch}`);
    const like = `%${escaped}%`;
    where = "WHERE name LIKE ? ESCAPE '\\\\' OR phone LIKE ? ESCAPE '\\\\' OR email LIKE ? ESCAPE '\\\\' OR CAST(tags_json AS CHAR) LIKE ? ESCAPE '\\\\'";
    params.push(like, like, like, like);
  }

  const [rows, countRows] = await Promise.all([
    query(`SELECT * FROM customers ${where} ORDER BY updated_at DESC LIMIT ${limit} OFFSET ${offset}`, params),
    query(`SELECT COUNT(*) AS total FROM customers ${where}`, params),
  ]);
  const results = rows.map(customerDto);
  res.json({ customers: results, data: results, page, limit, total: Number(countRows[0]?.total || 0) });
}));

router.get('/:id/orders', staff, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(400, 'Invalid customer id');
  const rows = await query('SELECT phone FROM customers WHERE id = ? LIMIT 1', [id]);
  if (!rows[0]) throw new HttpError(404, 'Customer not found');
  const history = await loadOrderHistoryForPhone(rows[0].phone);
  res.json({ orders: history, orderHistory: history });
}));

router.get('/:id', staff, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(400, 'Invalid customer id');
  const rows = await query('SELECT * FROM customers WHERE id = ? LIMIT 1', [id]);
  if (!rows[0]) throw new HttpError(404, 'Customer not found');
  const result = customerDto(rows[0]);
  const history = await loadOrderHistoryForPhone(rows[0].phone);
  res.json({ ...result, customer: result, orders: history, orderHistory: history });
}));

router.post('/', staff, validateBody(customerSchema), asyncHandler(async (req, res) => {
  const phone = normalizePhone(req.body.phone);
  if (!phone || phone.replace(/\D/g, '').length < 7) throw new HttpError(400, 'Enter a valid phone number');
  try {
    const result = await query(
      'INSERT INTO customers (name, phone, email, notes, tags_json, favorite_items_json) VALUES (?, ?, ?, ?, ?, ?)',
      [
        req.body.name || '',
        phone,
        req.body.email || '',
        req.body.notes || '',
        JSON.stringify(req.body.tags || []),
        JSON.stringify(req.body.favoriteItems || []),
      ],
    );
    const rows = await query('SELECT * FROM customers WHERE id = ?', [result.insertId]);
    res.status(201).json({ customer: customerDto(rows[0]) });
  } catch (error) {
    if (error?.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'A customer with this phone already exists');
    throw error;
  }
}));

router.patch('/:id', staff, validateBody(customerSchema.partial()), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(400, 'Invalid customer id');
  const existing = await query('SELECT id FROM customers WHERE id = ?', [id]);
  if (!existing[0]) throw new HttpError(404, 'Customer not found');

  const sets = [];
  const params = [];
  if (req.body.name !== undefined) { sets.push('name = ?'); params.push(req.body.name); }
  if (req.body.phone !== undefined) {
    const phone = normalizePhone(req.body.phone);
    if (!phone || phone.replace(/\D/g, '').length < 7) throw new HttpError(400, 'Enter a valid phone number');
    sets.push('phone = ?');
    params.push(phone);
  }
  if (req.body.email !== undefined) { sets.push('email = ?'); params.push(req.body.email); }
  if (req.body.notes !== undefined) { sets.push('notes = ?'); params.push(req.body.notes); }
  if (req.body.tags !== undefined) { sets.push('tags_json = ?'); params.push(JSON.stringify(req.body.tags)); }
  if (req.body.favoriteItems !== undefined) { sets.push('favorite_items_json = ?'); params.push(JSON.stringify(req.body.favoriteItems)); }

  if (sets.length > 0) {
    params.push(id);
    try {
      await query(`UPDATE customers SET ${sets.join(', ')} WHERE id = ?`, params);
    } catch (error) {
      if (error?.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'A customer with this phone already exists');
      throw error;
    }
  }
  const rows = await query('SELECT * FROM customers WHERE id = ?', [id]);
  res.json({ customer: customerDto(rows[0]) });
}));

router.delete('/:id', requireRole('owner', 'manager'), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(400, 'Invalid customer id');
  const result = await query('DELETE FROM customers WHERE id = ?', [id]);
  if (!result.affectedRows) throw new HttpError(404, 'Customer not found');
  res.status(204).end();
}));

export default router;
