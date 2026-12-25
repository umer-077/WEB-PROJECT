import 'dotenv/config';
import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { Server as SocketServer } from 'socket.io';
import { connectDatabase } from './config/database.js';
import { connectMysql, closeMysql, query } from './config/mysql.js';
import { createSessionMiddleware } from './config/session.js';
import { createApp, getAllowedOrigins, isLocalLanOrigin } from './app.js';
import { hashAccessToken } from './utils/order.js';
import { verifyTableAndKey } from './utils/tableSession.js';

const port = Number(process.env.PORT || 4000);

try {
  await Promise.all([connectDatabase(), connectMysql()]);

  const sessionMiddleware = createSessionMiddleware();
  const app = createApp(sessionMiddleware);
  const httpServer = createServer(app);
  httpServer.requestTimeout = 30000;
  httpServer.headersTimeout = 15000;
  const io = new SocketServer(httpServer, {
    cors: {
      credentials: true,
      origin(origin, callback) {
        if (!origin || getAllowedOrigins().has(origin) || isLocalLanOrigin(origin)) return callback(null, true);
        callback(new Error('Origin is not allowed'));
      },
      methods: ['GET', 'POST'],
    },
  });
  io.engine.use(sessionMiddleware);
  io.on('connection', socket => {
    const user = socket.request.session?.user;
    if (user) {
      socket.join('staff');
      socket.join('ops');
      socket.join(`role:${user.role}`);
    }

    socket.on('join_table', async (payload, ack) => {
      const respond = typeof ack === 'function' ? ack : () => {};
      const tableNum = Number(payload?.tableNumber ?? payload);
      if (!Number.isSafeInteger(tableNum) || tableNum < 1 || tableNum > 50) {
        respond({ ok: false, error: 'Invalid table number' });
        return;
      }
      const sessionUser = socket.request.session?.user;
      const verifiedTable = socket.request.session?.verifiedTable;
      let authorized = Boolean(sessionUser) || (verifiedTable && Number(verifiedTable.tableNumber) === tableNum);
      if (!authorized && typeof payload === 'object' && payload?.nfcKey) {
        try {
          const check = await verifyTableAndKey(tableNum, String(payload.nfcKey));
          authorized = Boolean(check.valid);
        } catch {
          authorized = false;
        }
      }
      if (!authorized) {
        respond({ ok: false, error: 'Table verification required' });
        return;
      }
      await socket.join(`table:${tableNum}`);
      respond({ ok: true, room: `table:${tableNum}` });
    });

    const authorizeOrderRoom = async (payload, ack) => {
      const respond = typeof ack === 'function' ? ack : () => {};
      const orderId = Number(payload?.orderId);
      const token = payload?.accessToken || payload?.token;
      if (!Number.isSafeInteger(orderId) || orderId < 1 || typeof token !== 'string' || !/^[a-f\d]{64}$/i.test(token)) {
        respond({ ok: false, error: 'Valid orderId and access token are required' });
        return null;
      }
      const rows = await query('SELECT id, access_token_hash FROM orders WHERE id = ? LIMIT 1', [orderId]);
      const order = rows[0];
      if (!order?.access_token_hash) {
        respond({ ok: false, error: 'Order not found or token invalid' });
        return null;
      }
      const supplied = Buffer.from(hashAccessToken(token), 'hex');
      const stored = Buffer.from(order.access_token_hash, 'hex');
      if (supplied.length !== stored.length || !timingSafeEqual(supplied, stored)) {
        respond({ ok: false, error: 'Order not found or token invalid' });
        return null;
      }
      return `order:${String(order.id)}`;
    };

    socket.on('join_order', async (payload, ack) => {
      try {
        const room = await authorizeOrderRoom(payload, ack);
        if (!room) return;
        await socket.join(room);
        if (typeof ack === 'function') ack({ ok: true });
      } catch (error) {
        console.error('Socket order-room authorization failed:', error);
        if (typeof ack === 'function') ack({ ok: false, error: 'Unable to authorize order room' });
      }
    });
    socket.on('leave_order', async (payload, ack) => {
      try {
        const room = await authorizeOrderRoom(payload, ack);
        if (!room) return;
        await socket.leave(room);
        if (typeof ack === 'function') ack({ ok: true });
      } catch (error) {
        console.error('Socket order-room leave failed:', error);
        if (typeof ack === 'function') ack({ ok: false, error: 'Unable to leave order room' });
      }
    });
  });
  app.set('io', io);

  httpServer.listen(port, () => console.info(`Brew House Hybrid API (MongoDB + MySQL) listening on port ${port}`));
  const shutdown = async signal => {
    console.info(`${signal} received; shutting down`);
    io.close();
    httpServer.close(async () => {
      const mongoose = await import('mongoose');
      await Promise.allSettled([mongoose.default.disconnect(), closeMysql()]);
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('unhandledRejection', reason => {
    console.error('Unhandled Promise rejection:', reason);
  });
  process.on('uncaughtException', error => {
    console.error('Uncaught exception:', error);
    shutdown('UNCAUGHT_EXCEPTION');
  });
} catch (error) {
  console.error('Server startup failed:', error);
  process.exit(1);
}
