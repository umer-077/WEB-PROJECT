import session from 'express-session';
import MongoStore from 'connect-mongo';

export function createSessionMiddleware() {
  const isProduction = process.env.NODE_ENV === 'production';
  const secret = process.env.SESSION_SECRET;
  if (isProduction && (!secret || secret.length < 32 || secret.includes('replace-with-'))) {
    throw new Error('SESSION_SECRET must be a unique, random value of at least 32 characters in production');
  }
  const parsedMaxAge = Number(process.env.SESSION_MAX_AGE_MS);
  const maxAgeMs = Number.isFinite(parsedMaxAge) && parsedMaxAge > 0 ? parsedMaxAge : 604800000;

  return session({
    name: process.env.SESSION_NAME || 'brew.sid',
    secret: secret || 'development-only-session-secret-change-me',
    resave: false,
    saveUninitialized: false,
    store: MongoStore.create({
      mongoUrl: process.env.MONGODB_URI,
      collectionName: 'sessions',
      ttl: Math.ceil(maxAgeMs / 1000),
      autoRemove: 'native',
    }),
    cookie: {
      httpOnly: true,
      secure: isProduction,
      sameSite: isProduction ? 'none' : 'lax',
      maxAge: maxAgeMs,
    },
  });
}
