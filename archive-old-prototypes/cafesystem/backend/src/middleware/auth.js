import { HttpError } from './errorHandler.js';

export function requireStaffAuth(req, res, next) {
  if (!req.session?.staffUser) {
    return next(new HttpError(401, 'Staff authentication required'));
  }
  return next();
}

export function requireRole(...roles) {
  const allowed = new Set(roles);
  return (req, res, next) => {
    const user = req.session?.staffUser;
    if (!user) return next(new HttpError(401, 'Staff authentication required'));
    if (!allowed.has(user.role)) return next(new HttpError(403, 'Your role does not have permission for this action'));
    return next();
  };
}
