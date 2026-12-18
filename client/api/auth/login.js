import {
  authenticateStaffCredentials,
  setStaffSessionCookie,
  signStaffToken,
} from '../../lib/staffAuth.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  let body = {};
  if (typeof req.body === 'string') {
    try {
      body = JSON.parse(req.body || '{}');
    } catch {
      res.status(400).json({ ok: false, error: 'Invalid JSON request body.' });
      return;
    }
  } else if (req.body && typeof req.body === 'object') {
    body = req.body;
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    res.status(400).json({ ok: false, error: 'Invalid JSON request body.' });
    return;
  }
  const user = authenticateStaffCredentials(body.email, body.password);
  if (!user) {
    res.status(401).json({ ok: false, error: 'Invalid staff email or password. Access denied.' });
    return;
  }

  try {
    const token = signStaffToken(user);
    setStaffSessionCookie(res, token);
    res.status(200).json({ ok: true, user, token });
  } catch (err) {
    const status = Number(err?.status) || 500;
    res.status(status).json({ ok: false, error: err?.message || 'Staff authentication unavailable.' });
  }
}
