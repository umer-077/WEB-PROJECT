import mongoose from 'mongoose';
import { HttpError } from '../utils/errors.js';

export function notFound(req, res) {
  res.status(404).json({ error: 'Not found' });
}

export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  let status = error.status || 500;
  let message = error.message || 'Internal server error';
  let details = error.details;

  if (error instanceof mongoose.Error.ValidationError) {
    status = 400;
    message = 'Validation failed';
    details = Object.fromEntries(Object.entries(error.errors).map(([key, value]) => [key, value.message]));
  } else if (error instanceof mongoose.Error.CastError) {
    status = 400;
    message = 'Invalid identifier or value';
  } else if (error?.code === 11000) {
    status = 409;
    message = 'A record with that value already exists';
  }

  if (!(error instanceof HttpError) && status >= 500) console.error(error);
  res.status(status).json({ error: status >= 500 ? 'Internal server error' : message, ...(details ? { details } : {}) });
}
