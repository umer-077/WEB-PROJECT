import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { query } from '../config/mysql.js';
import { requireAuth } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { HttpError } from '../utils/errors.js';

const router = Router();
const loginSchema = z.object({ email: z.string().email().max(254), password: z.string().min(1).max(200) }).strict();
const publicUser = user => ({ id: String(user.id), name: user.name, email: user.email, role: user.role });

router.post('/login', validateBody(loginSchema), asyncHandler(async (req, res) => {
  const rows = await query(
    'SELECT id, name, email, password_hash, role, active FROM users WHERE email = ? AND active = 1 LIMIT 1',
    [req.body.email.toLowerCase()],
  );
  const user = rows[0];
  if (!user || !(await bcrypt.compare(req.body.password, user.password_hash))) {
    throw new HttpError(401, 'Invalid email or password');
  }
  await new Promise((resolve, reject) => req.session.regenerate(error => error ? reject(error) : resolve()));
  req.session.user = publicUser(user);
  res.json({ user: req.session.user });
}));

router.post('/logout', asyncHandler(async (req, res) => {
  if (req.session) {
    await new Promise((resolve, reject) => req.session.destroy(error => error ? reject(error) : resolve()));
  }
  const isProduction = process.env.NODE_ENV === 'production';
  res.clearCookie(process.env.SESSION_NAME || 'brew.sid', { httpOnly: true, sameSite: isProduction ? 'none' : 'lax', secure: isProduction });
  res.status(204).end();
}));

router.get('/me', requireAuth, asyncHandler(async (req, res) => {
  const userId = Number(req.session.user.id);
  if (!Number.isSafeInteger(userId) || userId < 1) throw new HttpError(401, 'Authentication required');
  const rows = await query('SELECT id, name, email, role, active FROM users WHERE id = ? AND active = 1 LIMIT 1', [userId]);
  if (!rows[0]) {
    if (req.session) {
      await new Promise(resolve => req.session.destroy(() => resolve()));
    }
    const isProduction = process.env.NODE_ENV === 'production';
    res.clearCookie(process.env.SESSION_NAME || 'brew.sid', { httpOnly: true, sameSite: isProduction ? 'none' : 'lax', secure: isProduction });
    throw new HttpError(401, 'Authentication required');
  }
  const freshUser = publicUser(rows[0]);
  req.session.user = freshUser;
  res.json({ user: freshUser });
}));

export default router;
