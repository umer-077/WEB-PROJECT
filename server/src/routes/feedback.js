import { Router } from 'express';
import { z } from 'zod';
import { query } from '../config/mysql.js';
import { requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { HttpError } from '../utils/errors.js';
import { normalizePhone } from '../utils/phone.js';

const router = Router();
const staff = requireRole('owner', 'manager');

const strictRating = z.preprocess(
  value => {
    if (typeof value === 'boolean') return NaN;
    if (typeof value === 'string' && /^\d+$/.test(value.trim())) return Number(value.trim());
    return value;
  },
  z.number().int().min(1).max(5),
);

const createFeedbackSchema = z.object({
  rating: strictRating,
  comment: z.string().trim().min(2).max(1000),
  customerName: z.string().trim().max(120).optional().default(''),
  phone: z.string().trim().max(40).optional().default(''),
  orderNumber: z.string().trim().max(40).optional().default(''),
}).strict();

function feedbackDto(row) {
  return {
    id: String(row.id),
    tableNumber: row.table_number ?? null,
    orderNumber: row.order_number || '',
    rating: Number(row.rating),
    comment: row.comment,
    customerName: row.customer_name || 'Guest',
    phone: row.customer_phone || '',
    status: row.status,
    createdAt: row.created_at,
  };
}

// Public private-feedback submission (separate from public Google Review link)
router.post('/', validateBody(createFeedbackSchema), asyncHandler(async (req, res) => {
  const tableNumber = req.session?.verifiedTable?.tableNumber ?? null;
  const phone = normalizePhone(req.body.phone);
  const result = await query(
    `INSERT INTO feedback (table_number, order_number, rating, comment, customer_name, customer_phone, status)
     VALUES (?, ?, ?, ?, ?, ?, 'new')`,
    [tableNumber, req.body.orderNumber || '', req.body.rating, req.body.comment, req.body.customerName || '', phone],
  );
  const rows = await query('SELECT * FROM feedback WHERE id = ?', [result.insertId]);
  const dto = feedbackDto(rows[0]);
  const io = req.app.get('io');
  if (io) io.to('staff').emit('feedback:new', { feedback: dto });
  res.status(201).json({ feedback: dto });
}));

router.get('/', staff, asyncHandler(async (req, res) => {
  const rows = await query('SELECT * FROM feedback ORDER BY created_at DESC LIMIT 100');
  res.json({ feedback: rows.map(feedbackDto) });
}));

router.patch('/:id', staff, validateBody(z.object({ status: z.enum(['new', 'read', 'resolved']) }).strict()), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(400, 'Invalid feedback id');
  const result = await query('UPDATE feedback SET status = ? WHERE id = ?', [req.body.status, id]);
  if (!result.affectedRows) throw new HttpError(404, 'Feedback entry not found');
  const rows = await query('SELECT * FROM feedback WHERE id = ?', [id]);
  res.json({ feedback: feedbackDto(rows[0]) });
}));

export default router;
