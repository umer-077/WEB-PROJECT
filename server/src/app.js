import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import mongoose from 'mongoose';
import { rateLimit } from 'express-rate-limit';
import { query } from './config/mysql.js';
import { HttpError } from './utils/errors.js';
import { createCsrfOriginGuard, sanitizeRequest } from './middleware/security.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';
import authRoutes from './routes/auth.js';
import categoryRoutes from './routes/categories.js';
import menuRoutes from './routes/menu.js';
import tableRoutes from './routes/tables.js';
import orderRoutes from './routes/orders.js';
import serviceRequestRoutes from './routes/serviceRequests.js';
import cashierRoutes from './routes/cashier.js';
import reservationRoutes from './routes/reservations.js';
import customerRoutes from './routes/customers.js';
import analyticsRoutes from './routes/analytics.js';
import settingsRoutes from './routes/settings.js';
import feedbackRoutes from './routes/feedback.js';
import ttsRoutes from './routes/tts.js';

export function getAllowedOrigins() {
  const configured = (process.env.CLIENT_ORIGINS || '').split(',').map(origin => origin.trim()).filter(Boolean);
  if (process.env.NODE_ENV !== 'production' && configured.length === 0) configured.push('http://localhost:5173');
  if (process.env.NODE_ENV === 'production' && configured.length === 0) throw new Error('CLIENT_ORIGINS must contain at least one trusted origin in production');
  return new Set(configured);
}

export function isLocalLanOrigin(origin) {
  return process.env.NODE_ENV !== 'production' && Boolean(origin) && (
    /^http:\/\/(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$/i.test(origin) ||
    /^https:\/\/[a-z0-9-]+\.(trycloudflare\.com|serveousercontent\.com|lhr\.life)$/i.test(origin)
  );
}

export function createApp(sessionMiddleware) {
  const app = express();
  const allowedOrigins = getAllowedOrigins();
  app.disable('x-powered-by');
  app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : false);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));

  app.use(cors({
    credentials: true,
    origin(origin, callback) {
      if (!origin || allowedOrigins.has(origin) || isLocalLanOrigin(origin)) return callback(null, true);
      callback(new HttpError(403, 'Origin is not allowed'));
    },
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  }));
  app.use(express.json({ limit: '1mb', strict: true }));
  app.use(sessionMiddleware);
  app.use(sanitizeRequest);
  app.use(createCsrfOriginGuard(allowedOrigins));

  const tableScopedKey = req => {
    const ip = String(req.ip || 'unknown').replace(/^::ffff:/, '');
    const table = req.session?.verifiedTable?.tableNumber ?? req.body?.tableNumber ?? 'notable';
    return `${ip}:t:${String(table)}`;
  };

  app.get('/health', (req, res) => res.json({ status: 'ok', uptimeSeconds: Math.round(process.uptime()) }));
  app.get('/health/ready', async (req, res) => {
    const mongoOk = mongoose.connection.readyState === 1;
    let mysqlOk = false;
    try {
      await query('SELECT 1 AS ok');
      mysqlOk = true;
    } catch {
      mysqlOk = false;
    }
    const ok = mongoOk && mysqlOk;
    res.status(ok ? 200 : 503).json({ status: ok ? 'ready' : 'degraded', mongo: mongoOk, mysql: mysqlOk });
  });
  app.use('/api', rateLimit({ windowMs: 15 * 60 * 1000, limit: 1000, standardHeaders: true, legacyHeaders: false }));
  app.use('/api/auth/login', rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many login attempts; try again later' } }));
  app.post('/api/orders', rateLimit({ windowMs: 15 * 60 * 1000, limit: 25, keyGenerator: tableScopedKey, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many orders from this table; please wait a moment' } }));
  app.get('/api/reservations/availability', rateLimit({ windowMs: 15 * 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false }));
  app.post('/api/reservations/availability', rateLimit({ windowMs: 15 * 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false }));
  app.post('/api/reservations', rateLimit({ windowMs: 15 * 60 * 1000, limit: 40, standardHeaders: true, legacyHeaders: false }));
  app.get('/api/tables/verify/:tableNumber', rateLimit({ windowMs: 15 * 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many table verification attempts; please wait a moment' } }));
  app.get('/api/customers/loyalty', rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many loyalty lookups; please wait a moment' } }));
  app.get('/api/tts/stream', rateLimit({ windowMs: 15 * 60 * 1000, limit: 90, standardHeaders: true, legacyHeaders: false, message: { error: 'Voice rate limit reached; please try again shortly' } }));
  app.post('/api/service-requests', rateLimit({ windowMs: 15 * 60 * 1000, limit: 15, keyGenerator: tableScopedKey, standardHeaders: true, legacyHeaders: false, message: { error: 'Alert already sent for this table; our team is on the way' } }));
  app.post('/api/feedback', rateLimit({ windowMs: 15 * 60 * 1000, limit: 15, keyGenerator: tableScopedKey, standardHeaders: true, legacyHeaders: false }));

  app.use('/api/auth', authRoutes);
  app.use('/api/categories', categoryRoutes);
  app.use('/api/menu', menuRoutes);
  app.use('/api/tables', tableRoutes);
  app.use('/api/orders', orderRoutes);
  app.use('/api/service-requests', serviceRequestRoutes);
  app.use('/api/cashier', cashierRoutes);
  app.use('/api/reservations', reservationRoutes);
  app.use('/api/customers', customerRoutes);
  app.use('/api/analytics', analyticsRoutes);
  app.use('/api/settings', settingsRoutes);
  app.use('/api/feedback', feedbackRoutes);
  app.use('/api/tts', ttsRoutes);
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
