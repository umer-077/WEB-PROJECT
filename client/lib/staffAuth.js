import crypto from 'node:crypto';

const COOKIE_NAME = 'bh_staff_session';
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const ALLOWED_STAFF_ROLES = new Set(['owner', 'manager', 'cashier']);

let ephemeralDevSecret = null;

export function getSigningSecret() {
  const configured = String(process.env.STAFF_AUTH_SECRET || process.env.SESSION_SECRET || '').trim();
  if (configured) return configured;

  const isProduction = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
  if (isProduction) {
    const err = new Error('Staff authentication is not configured: set STAFF_AUTH_SECRET or SESSION_SECRET in production.');
    err.code = 'STAFF_AUTH_SECRET_MISSING';
    err.status = 503;
    throw err;
  }

  if (!ephemeralDevSecret) {
    ephemeralDevSecret = crypto.randomBytes(32).toString('hex');
  }
  return ephemeralDevSecret;
}

function getStaffDirectory() {
  return {
    'owner@brewhouse.local': {
      id: 'staff-owner',
      email: 'owner@brewhouse.local',
      name: 'Umer Aqeel',
      role: 'owner',
      label: 'Owner',
      title: 'Owner · Top Executive',
      defaultRoute: '/ops-terminal',
      password: String(process.env.STAFF_OWNER_PASSWORD || '').trim(),
    },
    'manager@brewhouse.local': {
      id: 'staff-manager',
      email: 'manager@brewhouse.local',
      name: 'Hamza Raza',
      role: 'manager',
      label: 'Manager',
      title: 'Manager · Stock & Floor Supervisor',
      defaultRoute: '/ops-terminal/stock',
      password: String(process.env.STAFF_MANAGER_PASSWORD || '').trim(),
    },
    'cashier@brewhouse.local': {
      id: 'staff-cashier',
      email: 'cashier@brewhouse.local',
      name: 'Sana Tariq',
      role: 'cashier',
      label: 'Cashier',
      title: 'Cashier · Live POS, KOT & Guest Check (GC)',
      defaultRoute: '/ops-terminal/pos',
      password: String(process.env.STAFF_CASHIER_PASSWORD || '').trim(),
    },
  };
}

function safeEqualText(a, b) {
  const hashA = crypto.createHash('sha256').update(String(a || '')).digest();
  const hashB = crypto.createHash('sha256').update(String(b || '')).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function hasConfiguredStaffPasswords() {
  const dir = getStaffDirectory();
  return Object.values(dir).some((acc) => Boolean(acc.password));
}

export function authenticateStaffCredentials(rawEmail, rawPassword) {
  if (typeof rawEmail !== 'string' || typeof rawPassword !== 'string') return null;
  const email = rawEmail.trim().toLowerCase();
  const password = rawPassword.trim();
  if (!email || !password || email.length > 254 || password.length > 200) return null;

  const account = getStaffDirectory()[email];
  if (!account || !account.password) return null;
  if (!safeEqualText(password, account.password)) return null;

  return {
    id: account.id,
    email: account.email,
    name: account.name,
    role: account.role,
    label: account.label,
    title: account.title,
    defaultRoute: account.defaultRoute,
  };
}

function base64UrlEncode(input) {
  return Buffer.from(input).toString('base64url');
}

function base64UrlDecode(input) {
  return Buffer.from(String(input || ''), 'base64url').toString('utf8');
}

export function signStaffToken(user) {
  const payload = {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    label: user.label,
    title: user.title,
    defaultRoute: user.defaultRoute,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encoded = base64UrlEncode(JSON.stringify(payload));
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyStaffToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, suppliedSig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');
  if (!safeEqualText(suppliedSig, expectedSig)) return null;

  try {
    const payload = JSON.parse(base64UrlDecode(encoded));
    const exp = Number(payload?.exp);
    if (
      !payload?.email
      || !payload?.role
      || !ALLOWED_STAFF_ROLES.has(payload.role)
      || !Number.isFinite(exp)
      || exp <= Date.now()
    ) {
      return null;
    }
    return {
      id: payload.id,
      email: payload.email,
      name: payload.name,
      role: payload.role,
      label: payload.label,
      title: payload.title,
      defaultRoute: payload.defaultRoute,
    };
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader) {
  const map = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return map;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        map[key] = decodeURIComponent(val);
      } catch {
        map[key] = val;
      }
    }
  }
  return map;
}

export function getStaffFromRequest(req) {
  const authHeader = req?.headers?.authorization || req?.headers?.Authorization || '';
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    const bearer = authHeader.slice(7).trim();
    const verified = verifyStaffToken(bearer);
    if (verified) return verified;
  }
  const cookies = parseCookies(req?.headers?.cookie || '');
  const cookieToken = cookies[COOKIE_NAME];
  return verifyStaffToken(cookieToken);
}

export function setStaffSessionCookie(res, token) {
  const secure = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(TOKEN_TTL_MS / 1000)}`,
  ];
  if (secure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearStaffSessionCookie(res) {
  const secure = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
  const parts = [
    `${COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (secure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}
