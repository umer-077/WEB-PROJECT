import xss from 'xss';
import { HttpError } from '../utils/errors.js';

const forbiddenKey = key => key.startsWith('$') || key.includes('.') || key === '__proto__' || key === 'constructor' || key === 'prototype';

function clean(value, key = '') {
  if (typeof value === 'string') {
    if (key === 'password' || key === 'wifiPassword') return value;
    return xss(value, { whiteList: {}, stripIgnoreTag: true, stripIgnoreTagBody: ['script', 'style'] }).trim();
  }
  if (Array.isArray(value)) return value.map(item => clean(item, key));
  if (value && typeof value === 'object') {
    const output = {};
    for (const [key, child] of Object.entries(value)) {
      if (forbiddenKey(key)) throw new HttpError(400, 'Invalid request key');
      output[key] = clean(child, key);
    }
    return output;
  }
  return value;
}

function assertSafeKeys(value) {
  if (Array.isArray(value)) {
    for (const item of value) assertSafeKeys(item);
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, child] of Object.entries(value)) {
      if (forbiddenKey(k)) throw new HttpError(400, 'Invalid request key');
      assertSafeKeys(child);
    }
  }
}

export function sanitizeRequest(req, res, next) {
  try {
    if (req.body && typeof req.body === 'object') req.body = clean(req.body);
    if (req.params && typeof req.params === 'object') req.params = clean(req.params);
    if (req.query && typeof req.query === 'object') assertSafeKeys(req.query);
    next();
  } catch (error) {
    next(error);
  }
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function extractOrigin(headerValue) {
  if (!headerValue || typeof headerValue !== 'string') return '';
  try {
    return new URL(headerValue).origin;
  } catch {
    return '';
  }
}

/**
 * CSRF Origin/Referer verification for cookie-authenticated staff and NFC table session mutations.
 * Protects production deployments using SameSite=None cookies against cross-site forms/requests.
 */
export function createCsrfOriginGuard(allowedOrigins) {
  return (req, res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();
    if (!req.session?.user && !req.session?.verifiedTable) return next();

    const origin = extractOrigin(req.get('origin')) || extractOrigin(req.get('referer'));
    const host = req.get('host');
    const sameHostOrigin = host ? `${req.protocol}://${host}` : '';
    const secFetchSite = (req.get('sec-fetch-site') || '').toLowerCase();

    if (origin) {
      const isDevTunnelOrLan = process.env.NODE_ENV !== 'production' && (
        /^http:\/\/(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$/i.test(origin) ||
        /^https:\/\/[a-z0-9-]+\.(trycloudflare\.com|serveousercontent\.com|lhr\.life)$/i.test(origin)
      );
      if (allowedOrigins.has(origin) || isDevTunnelOrLan || (sameHostOrigin && origin === sameHostOrigin)) return next();
      return next(new HttpError(403, 'Cross-site request blocked'));
    }

    if (secFetchSite === 'cross-site') {
      return next(new HttpError(403, 'Cross-site request blocked'));
    }

    if (process.env.NODE_ENV === 'production') {
      return next(new HttpError(403, 'Missing Origin header for authenticated mutation'));
    }
    return next();
  };
}
