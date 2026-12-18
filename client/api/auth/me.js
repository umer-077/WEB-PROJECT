import { getStaffFromRequest } from '../../lib/staffAuth.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  if (req.method !== 'GET') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  try {
    const user = getStaffFromRequest(req);
    if (!user) {
      res.status(401).json({ ok: false, error: 'Not signed in' });
      return;
    }
    res.status(200).json({ ok: true, user });
  } catch (err) {
    const status = Number(err?.status) || 500;
    res.status(status).json({ ok: false, error: err?.message || 'Staff authentication unavailable.' });
  }
}
