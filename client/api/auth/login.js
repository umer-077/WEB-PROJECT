import {
  authenticateStaffCredentials,
  hasConfiguredStaffPasswords,
  setStaffSessionCookie,
  signStaffToken,
} from '../../lib/staffAuth.js';

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 15;
const failedLoginBuckets = new Map();

function getClientIp(req) {
  const fwd = req?.headers?.['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim();
  return String(req?.socket?.remoteAddress || 'unknown');
}

function isRateLimited(ip) {
  const entry = failedLoginBuckets.get(ip);
  if (!entry) return false;
  if (Date.now() - entry.firstAt > LOGIN_WINDOW_MS) {
    failedLoginBuckets.delete(ip);
    return false;
  }
  return entry.count >= MAX_FAILED_ATTEMPTS;
}

function recordFailedLogin(ip) {
  const now = Date.now();
  const entry = failedLoginBuckets.get(ip);
  if (!entry || now - entry.firstAt > LOGIN_WINDOW_MS) {
    if (failedLoginBuckets.size >= 500) {
      const oldest = failedLoginBuckets.keys().next().value;
      if (oldest) failedLoginBuckets.delete(oldest);
    }
    failedLoginBuckets.set(ip, { count: 1, firstAt: now });
  } else {
    entry.count += 1;
  }
}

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

  const clientIp = getClientIp(req);
  if (isRateLimited(clientIp)) {
    res.status(429).json({ ok: false, error: 'Too many failed login attempts. Please wait a few minutes and try again.' });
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
  if (!hasConfiguredStaffPasswords()) {
    const isProduction = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
    res.status(503).json({
      ok: false,
      error: isProduction
        ? 'Staff authentication passwords are not configured on the server.'
        : 'Staff passwords are not configured. Add STAFF_OWNER_PASSWORD, STAFF_MANAGER_PASSWORD, and STAFF_CASHIER_PASSWORD to client/.env.local and restart.',
    });
    return;
  }

  const user = authenticateStaffCredentials(body.email, body.password);
  if (!user) {
    recordFailedLogin(clientIp);
    res.status(401).json({ ok: false, error: 'Invalid staff email or password. Access denied.' });
    return;
  }

  failedLoginBuckets.delete(clientIp);

  try {
    const token = signStaffToken(user);
    setStaffSessionCookie(res, token);
    res.status(200).json({ ok: true, user, token });
  } catch (err) {
    const status = Number(err?.status) || 500;
    res.status(status).json({ ok: false, error: err?.message || 'Staff authentication unavailable.' });
  }
}
