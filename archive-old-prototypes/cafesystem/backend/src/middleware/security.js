import xss from 'xss';
import { HttpError } from './errorHandler.js';

const FORBIDDEN_KEY = k => k.startsWith('$') || k.includes('.') || k === '__proto__' || k === 'constructor' || k === 'prototype';

function sanitizeValue(val, key = '') {
  if (typeof val === 'string') {
    if (key === 'password' || key === 'wifiPassword') return val;
    return xss(val, { whiteList: {}, stripIgnoreTag: true, stripIgnoreTagBody: ['script', 'style'] }).trim();
  }
  if (Array.isArray(val)) return val.map(item => sanitizeValue(item, key));
  if (val && typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (FORBIDDEN_KEY(k)) throw new HttpError(400, 'Invalid request key');
      out[k] = sanitizeValue(v, k);
    }
    return out;
  }
  return val;
}

export function sanitizeRequest(req, res, next) {
  try {
    if (req.body && typeof req.body === 'object') req.body = sanitizeValue(req.body);
    if (req.params && typeof req.params === 'object') req.params = sanitizeValue(req.params);
    next();
  } catch (error) {
    next(error);
  }
}
