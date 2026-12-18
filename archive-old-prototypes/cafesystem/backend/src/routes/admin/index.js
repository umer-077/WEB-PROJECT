import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { query } from '../../config/mysql.js';
import { requireStaffAuth } from '../../middleware/auth.js';
import { HttpError, asyncHandler, validateBody } from '../../middleware/errorHandler.js';

const router = Router();

const loginSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(128),
}).strict();

router.post('/auth/login', validateBody(loginSchema), asyncHandler(async (req, res) => {
  const email = req.body.email.toLowerCase();
  const rows = await query('SELECT id, name, email, password_hash, role, active FROM users WHERE email = ? LIMIT 1', [email]);
  const user = rows[0];
  if (!user || !user.active) throw new HttpError(401, 'Invalid email or password');
  const ok = await bcrypt.compare(req.body.password, user.password_hash);
  if (!ok) throw new HttpError(401, 'Invalid email or password');

  const safeUser = { id: user.id, name: user.name, email: user.email, role: user.role };
  req.session.staffUser = safeUser;
  res.json({ user: safeUser });
}));

router.post('/auth/logout', (req, res) => {
  if (req.session) delete req.session.staffUser;
  res.json({ ok: true });
});

router.get('/auth/me', (req, res) => {
  res.json({ user: req.session?.staffUser || null });
});

// All routes below require an authenticated staff login
router.use(requireStaffAuth);

router.get('/health', (req, res) => {
  res.json({ status: 'ok', scope: 'admin', user: req.session.staffUser });
});

export default router;
