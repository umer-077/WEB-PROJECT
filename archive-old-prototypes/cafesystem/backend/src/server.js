import 'dotenv/config';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { rateLimit } from 'express-rate-limit';
import { connectMongo, closeMongo } from './config/mongo.js';
import { connectMysql, closeMysql } from './config/mysql.js';
import { createSessionMiddleware } from './config/session.js';
import { sanitizeRequest } from './middleware/security.js';
import { HttpError, errorHandler, notFound } from './middleware/errorHandler.js';
import publicRoutes from './routes/public/index.js';
import adminRoutes from './routes/admin/index.js';
import { attachSockets } from './sockets/index.js';
import { startIdleSessionJob } from './jobs/idleSessions.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(__dirname, '../public');
const port = Number(process.env.PORT || 5000);

function getAllowedOrigins() {
  const list = (process.env.CLIENT_ORIGINS || 'http://localhost:5173,http://localhost:5174')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  return new Set(list);
}

try {
  await Promise.all([connectMongo(), connectMysql()]);

  const app = express();
  const allowedOrigins = getAllowedOrigins();
  const sessionMiddleware = createSessionMiddleware();

  app.disable('x-powered-by');
  app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : false);
  app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors({
    credentials: true,
    origin(origin, callback) {
      // Allow Electron file:// desktop app (origin === 'null' or undefined) and configured web origins
      if (!origin || origin === 'null' || allowedOrigins.has(origin)) return callback(null, true);
      return callback(new HttpError(403, 'Origin is not allowed'));
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  }));
  app.use(express.json({ limit: '1mb', strict: true }));
  app.use(sessionMiddleware);
  app.use(sanitizeRequest);

  // Rate limits
  app.use('/api', rateLimit({ windowMs: 15 * 60 * 1000, limit: 1000, standardHeaders: true, legacyHeaders: false }));
  app.use('/api/admin/auth/login', rateLimit({ windowMs: 15 * 60 * 1000, limit: 15, standardHeaders: true, legacyHeaders: false }));

  // Static menu images & jQuery live TV queue page at /queue
  app.use('/images', express.static(path.join(publicDir, 'images')));
  app.get('/queue', (req, res) => res.sendFile(path.join(publicDir, 'queue.html')));
  app.get('/health', (req, res) => res.json({ status: 'ok', service: 'cafesystem-backend' }));

  // Strictly separated API groups: /api/public/* (customer_app) vs /api/admin/* (manager_app)
  app.use('/api/public', publicRoutes);
  app.use('/api/admin', adminRoutes);
  app.use(notFound);
  app.use(errorHandler);

  const httpServer = createServer(app);
  const io = attachSockets(httpServer, sessionMiddleware, allowedOrigins);
  app.set('io', io);
  const stopIdleJob = startIdleSessionJob(io);

  httpServer.listen(port, () => {
    console.info(`Brew House Backend API + Socket.IO listening on http://localhost:${port}`);
    console.info(`Live TV Queue Board available at http://localhost:${port}/queue`);
  });

  const shutdown = async signal => {
    console.info(`${signal} received; closing backend...`);
    stopIdleJob();
    io.close();
    httpServer.close(async () => {
      await Promise.allSettled([closeMongo(), closeMysql()]);
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 8000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
} catch (error) {
  console.error('Backend startup failed:', error);
  process.exit(1);
}
