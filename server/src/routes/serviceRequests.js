import { Router } from 'express';
import { z } from 'zod';
import { query } from '../config/mysql.js';
import { requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { HttpError } from '../utils/errors.js';
import { requireVerifiedTableFromSession } from '../utils/tableSession.js';

const router = Router();

const requestDto = row => ({
  id: String(row.id),
  tableNumber: row.table_number,
  table_number: row.table_number,
  requestType: row.request_type,
  request_type: row.request_type,
  status: row.status,
  createdAt: row.created_at,
  created_at: row.created_at,
});

const strictOptionalTableNum = z.preprocess(
  value => {
    if (value === undefined) return undefined;
    if (typeof value === 'boolean') return NaN;
    if (typeof value === 'string' && /^\d+$/.test(value.trim())) return Number(value.trim());
    return value;
  },
  z.number().int().positive().max(1000).optional(),
);

router.post('/', validateBody(z.object({ tableNumber: strictOptionalTableNum, requestType: z.enum(['waiter', 'bill']) }).strict()), asyncHandler(async (req, res) => {
  let tableNumber;
  if (req.session?.user && req.body.tableNumber) {
    const tables = await query('SELECT id, table_number FROM cafe_tables WHERE table_number = ? AND active = 1 LIMIT 1', [req.body.tableNumber]);
    if (!tables[0]) throw new HttpError(400, 'Invalid or inactive table');
    tableNumber = tables[0].table_number;
  } else {
    // Customer waiter/bill call: strictly read table from server-verified NFC session
    const verified = await requireVerifiedTableFromSession(req);
    tableNumber = verified.table_number;
  }

  // Deduplicate active open requests for the same table & type to prevent alert spam
  const existing = await query(
    `SELECT id, table_number, request_type, status, created_at
     FROM service_requests
     WHERE table_number = ? AND request_type = ? AND status = 'open'
     ORDER BY created_at DESC LIMIT 1`,
    [tableNumber, req.body.requestType],
  );
  if (existing[0]) {
    return res.status(200).json({ request: requestDto(existing[0]), deduplicated: true });
  }

  const result = await query(
    'INSERT INTO service_requests (table_number, request_type, status) VALUES (?, ?, ?)',
    [tableNumber, req.body.requestType, 'open'],
  );
  const rows = await query('SELECT id, table_number, request_type, status, created_at FROM service_requests WHERE id = ?', [result.insertId]);
  const dto = requestDto(rows[0]);
  const payload = { request: dto };
  const io = req.app.get('io');
  if (io) {
    io.to('staff').emit('service-request:new', payload);
    io.to('staff').emit('service_request', dto);
    io.to('staff').emit('table:updated', { tableNumber, reason: 'service_request', requestType: req.body.requestType });
  }
  res.status(201).json(payload);
}));

router.get('/', requireRole('owner', 'manager', 'cashier', 'kitchen'), asyncHandler(async (req, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status : 'open';
  if (!['open', 'acknowledged', 'fulfilled', 'cancelled', 'all'].includes(status)) throw new HttpError(400, 'Invalid status filter');
  const rows = status === 'all'
    ? await query('SELECT id, table_number, request_type, status, created_at FROM service_requests ORDER BY created_at DESC LIMIT 100')
    : await query('SELECT id, table_number, request_type, status, created_at FROM service_requests WHERE status = ? ORDER BY created_at DESC LIMIT 100', [status]);
  res.json({ requests: rows.map(requestDto) });
}));

router.patch('/:id', requireRole('owner', 'manager', 'cashier', 'kitchen'), validateBody(z.object({ status: z.enum(['acknowledged', 'fulfilled', 'cancelled']) }).strict()), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(400, 'Invalid service request id');
  const result = await query(
    'UPDATE service_requests SET status = ?, handled_by = ? WHERE id = ?',
    [req.body.status, Number(req.session.user.id) || null, id],
  );
  if (!result.affectedRows) throw new HttpError(404, 'Service request not found');
  const rows = await query('SELECT id, table_number, request_type, status, created_at FROM service_requests WHERE id = ?', [id]);
  const io = req.app.get('io');
  if (io && rows[0]) {
    io.to('staff').emit('table:updated', { tableNumber: rows[0].table_number, reason: 'service_request_resolved' });
  }
  res.json({ request: requestDto(rows[0]) });
}));

export default router;
