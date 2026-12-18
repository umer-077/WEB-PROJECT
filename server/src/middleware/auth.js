import { HttpError } from '../utils/errors.js';

export function requireAuth(req, res, next) {
  if (!req.session?.user) return next(new HttpError(401, 'Authentication required'));
  next();
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.session?.user) return next(new HttpError(401, 'Authentication required'));
    if (!roles.includes(req.session.user.role)) return next(new HttpError(403, 'Insufficient permissions'));
    next();
  };
}
