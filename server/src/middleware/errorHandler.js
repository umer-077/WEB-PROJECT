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

  if (error?.type === 'entity.parse.failed') {
    status = 400;
    message = 'Invalid JSON request body';
  } else if (error?.type === 'entity.too.large') {
    status = 413;
    message = 'Request payload too large';
  } else if (error instanceof mongoose.Error.ValidationError) {
    status = 400;
    message = 'Validation failed';
    details = Object.fromEntries(Object.entries(error.errors).map(([key, value]) => [key, value.message]));
  } else if (error instanceof mongoose.Error.CastError) {
    status = 400;
    message = 'Invalid identifier or value';
  } else if (error?.code === 11000 || error?.code === 'ER_DUP_ENTRY' || error?.errno === 1062) {
    status = 409;
    message = 'A record with that value already exists';
  } else if (
    error?.code === 'ER_DATA_TOO_LONG'
    || error?.code === 'ER_TRUNCATED_WRONG_VALUE'
    || error?.code === 'ER_WARN_DATA_OUT_OF_RANGE'
    || error?.code === 'ER_NO_REFERENCED_ROW_2'
  ) {
    status = 400;
    message = 'Invalid or out-of-range field value';
  } else if (error?.code === 'ER_LOCK_WAIT_TIMEOUT' || error?.code === 'ER_LOCK_DEADLOCK') {
    status = 503;
    message = 'Database is temporarily busy; please retry in a moment';
  }

  if (!(error instanceof HttpError) && status >= 500) console.error(error);
  res.status(status).json({ error: status >= 500 ? 'Internal server error' : message, ...(details ? { details } : {}) });
}
