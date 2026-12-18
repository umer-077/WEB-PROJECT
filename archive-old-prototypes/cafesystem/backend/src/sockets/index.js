import { Server as SocketServer } from 'socket.io';

export function attachSockets(httpServer, sessionMiddleware, allowedOrigins) {
  const io = new SocketServer(httpServer, {
    cors: {
      credentials: true,
      origin(origin, callback) {
        if (!origin || origin === 'null' || allowedOrigins.has(origin)) return callback(null, true);
        return callback(new Error('Origin not allowed'));
      },
      methods: ['GET', 'POST'],
    },
  });

  io.engine.use(sessionMiddleware);

  io.on('connection', socket => {
    const staffUser = socket.request.session?.staffUser;
    if (staffUser) {
      socket.join('staff');
      socket.join(`role:${staffUser.role}`);
    }

    const tableSession = socket.request.session?.tableSession;
    if (tableSession?.sessionId) {
      socket.join(`session:${tableSession.sessionId}`);
    }

    socket.on('join_table_session', (payload, ack) => {
      const current = socket.request.session?.tableSession;
      if (current?.sessionId && Number(payload?.sessionId) === Number(current.sessionId)) {
        socket.join(`session:${current.sessionId}`);
        if (typeof ack === 'function') ack({ ok: true });
        return;
      }
      if (typeof ack === 'function') ack({ ok: false, error: 'Unauthorized session room' });
    });
  });

  return io;
}
