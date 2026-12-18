import session from 'express-session';
import MongoStore from 'connect-mongo';

export function createSessionMiddleware() {
  const isProd = process.env.NODE_ENV === 'production';
  const secret = process.env.SESSION_SECRET;
  if (isProd && (!secret || secret.length < 32)) {
    throw new Error('SESSION_SECRET must be at least 32 random characters in production');
  }

  return session({
    name: process.env.SESSION_NAME || 'brewhouse.sid',
    secret: secret || 'brew-house-dev-secret-change-this-before-production-2026',
    resave: false,
    saveUninitialized: false,
    store: MongoStore.create({
      mongoUrl: process.env.MONGODB_URI,
      collectionName: 'sessions',
      ttl: 60 * 60 * 24 * 7,
      autoRemove: 'native',
    }),
    cookie: {
      httpOnly: true,
      secure: isProd,
      sameSite: isProd ? 'none' : 'lax',
      maxAge: 1000 * 60 * 60 * 24 * 7,
    },
  });
}
