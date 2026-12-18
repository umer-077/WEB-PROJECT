import { HttpError } from '../utils/errors.js';

export function validateBody(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      return next(new HttpError(400, 'Invalid request body', result.error.flatten()));
    }
    req.body = result.data;
    next();
  };
}
