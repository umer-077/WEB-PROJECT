import { get, put } from '@vercel/blob';
import { computeAuthoritativeLine, validateUnifiedTableAccess } from '../lib/menuCatalog.js';
import {
  applyPosAction,
  buildCleanSlateState,
  ensureValidPosState,
  normalizeOrderStatus,
  stageToCustomerStatus,
} from '../lib/posReducer.js';
import {
  isPostgresConfigured,
  mutatePostgresState,
  readPostgresState,
} from '../lib/postgresStore.js';
import { getStaffFromRequest } from '../lib/staffAuth.js';

const BLOB_PATH = 'brew-house/pos-live-state-v5.json';

// Warm-instance memory cache, write mutex, and public mutation rate-limit bucket
let memoryState = null;
let writeQueue = Promise.resolve();
const PUBLIC_RATE_WINDOW_MS = 5 * 60 * 1000;
const PUBLIC_RATE_MAX = 40;
const publicRateBuckets = new Map();

function getClientIp(req) {
  const fwd = req?.headers?.['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim();
  return String(req?.socket?.remoteAddress || 'unknown');
}

function checkPublicRateLimit(ip) {
  const now = Date.now();
  const entry = publicRateBuckets.get(ip);
  if (!entry || now - entry.firstAt > PUBLIC_RATE_WINDOW_MS) {
    if (publicRateBuckets.size >= 500) {
      const oldest = publicRateBuckets.keys().next().value;
      if (oldest) publicRateBuckets.delete(oldest);
    }
    publicRateBuckets.set(ip, { count: 1, firstAt: now });
    return true;
  }
  if (entry.count >= PUBLIC_RATE_MAX) return false;
  entry.count += 1;
  return true;
}

const ACTION_ROLES = {
  // Public customer actions (verified via table NFC key or booking validation)
  nfc_order: null,
  service_request: null,
  create_reservation: null,
  update_reservation: null,
  cancel_reservation: null,
  // Cashier / floor operations
  punch_order: ['owner', 'manager', 'cashier'],
  approve_order: ['owner', 'manager', 'cashier'],
  advance_stage: ['owner', 'manager', 'cashier'],
  cancel_order: ['owner', 'manager', 'cashier'],
  toggle_pin: ['owner', 'manager', 'cashier'],
  assign_waiter: ['owner', 'manager', 'cashier'],
  dispatch_barista: ['owner', 'manager', 'cashier'],
  settle_table: ['owner', 'manager', 'cashier'],
  send_receipt: ['owner', 'manager', 'cashier'],
  // Inventory / manager operations
  adjust_stock: ['owner', 'manager'],
  add_stock_item: ['owner', 'manager'],
  undo_stock_log: ['owner', 'manager'],
  seat_reservation: ['owner', 'manager', 'cashier'],
  complete_reservation: ['owner', 'manager', 'cashier'],
  // Owner-only operations
  apply_vip_discount: ['owner'],
  send_comp: ['owner'],
  clear_shift: ['owner'],
};

function hasBlobCredentials() {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
}

function resolveOrderReceiptSentAt(order, receiptInfo) {
  if (!order) return null;
  if (order.receiptSentAt) return order.receiptSentAt;
  if (!receiptInfo?.sentAt) return null;
  if (receiptInfo.tableSessionId && order.tableSessionId) {
    return receiptInfo.tableSessionId === order.tableSessionId ? receiptInfo.sentAt : null;
  }
  const sentMs = Date.parse(receiptInfo.sentAt);
  if (Number.isNaN(sentMs)) return null;
  if (order.createdAt) {
    const createdMs = Date.parse(order.createdAt);
    if (!Number.isNaN(createdMs) && sentMs < createdMs) {
      return null;
    }
  }
  return receiptInfo.sentAt;
}

function resolveTableReceiptSentAt(receiptInfo, activeSessionId, activeOrders) {
  if (!receiptInfo?.sentAt || !Array.isArray(activeOrders) || activeOrders.length === 0) {
    return null;
  }
  if (receiptInfo.tableSessionId) {
    return activeSessionId && receiptInfo.tableSessionId === activeSessionId
      ? receiptInfo.sentAt
      : null;
  }
  const sentMs = Date.parse(receiptInfo.sentAt);
  if (Number.isNaN(sentMs)) return null;
  const orderTimes = activeOrders
    .map((o) => Date.parse(o.createdAt))
    .filter((ms) => !Number.isNaN(ms));
  if (orderTimes.length === 0) return null;
  const earliestOrderMs = Math.min(...orderTimes);
  return sentMs >= earliestOrderMs ? receiptInfo.sentAt : null;
}

function sanitizeOrderForCustomer(order, receiptInfo = null) {
  if (!order) return null;
  const rawStatus = order.orderStatus || order.status || order.stage;
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    tableNumber: order.tableNumber,
    stage: order.stage,
    status: order.stage === 'confirmed' ? 'Received' : stageToCustomerStatus(rawStatus),
    paid: Boolean(order.paid),
    checkNumber: order.checkNumber || null,
    paymentMethod: order.paymentMethod || null,
    subtotal: Number(order.subtotal || 0),
    discountPct: Number(order.discountPct || 0),
    discountAmount: Number(order.discountAmount || 0),
    tax: Number(order.tax || 0),
    grandTotal: Number(order.grandTotal || 0),
    items: Array.isArray(order.items) ? order.items : [],
    receiptSentAt: resolveOrderReceiptSentAt(order, receiptInfo),
    createdAt: order.createdAt || null,
    updatedAt: order.updatedAt || null,
  };
}

function normalizeStrongEtag(rawEtag) {
  if (!rawEtag || typeof rawEtag !== 'string') return null;
  const trimmed = rawEtag.trim();
  if (!trimmed) return null;
  // CDN-compressed responses return weak ETags (W/"..."), which S3/Blob If-Match rejects with 412.
  return trimmed.replace(/^W\//i, '');
}

async function readCloudStateWithMeta({ throwOnTransientError = false } = {}) {
  if (isPostgresConfigured()) {
    const pgResult = await readPostgresState();
    memoryState = pgResult.state;
    return { state: pgResult.state, etag: null, storage: pgResult.storage };
  }

  if (!hasBlobCredentials()) {
    if (!memoryState) memoryState = buildCleanSlateState();
    return { state: memoryState, etag: null, storage: 'memory' };
  }

  try {
    const result = await get(BLOB_PATH, { access: 'private', useCache: false });
    if (result?.statusCode === 200 && result.stream) {
      const rawText = await new Response(result.stream).text();
      const parsed = ensureValidPosState(JSON.parse(rawText));
      memoryState = parsed;
      const etag = normalizeStrongEtag(result.blob?.etag || result.headers?.get?.('etag') || null);
      return { state: parsed, etag, storage: 'vercel-blob' };
    }
    if (result && result.statusCode && result.statusCode !== 404) {
      throw new Error(`Unexpected Blob status ${result.statusCode}`);
    }
  } catch (err) {
    const status = err?.status || err?.statusCode;
    const msg = String(err?.message || err || '');
    const isNotFound = status === 404 || /not\s*found|404|does not exist|BlobNotFound/i.test(msg);
    if (!isNotFound) {
      console.warn('[pos-sync] Blob read error:', msg);
      if (throwOnTransientError) {
        const transientErr = new Error('Cloud POS storage is temporarily unavailable. Please retry.');
        transientErr.status = 503;
        throw transientErr;
      }
      if (memoryState) {
        return { state: ensureValidPosState(memoryState), etag: null, storage: 'memory-fallback' };
      }
      const transientErr = new Error('Cloud POS storage is temporarily unavailable. Please retry.');
      transientErr.status = 503;
      throw transientErr;
    }
  }

  const initial = buildCleanSlateState();
  memoryState = initial;
  return { state: initial, etag: null, storage: 'vercel-blob' };
}

async function writeCloudState(nextState, expectedEtag = null) {
  const valid = ensureValidPosState(nextState);

  if (!hasBlobCredentials()) {
    memoryState = valid;
    return { state: valid, storage: 'memory' };
  }

  const putOptions = {
    access: 'private',
    allowOverwrite: true,
    addRandomSuffix: false,
    cacheControlMaxAge: 0,
    contentType: 'application/json',
    ...(expectedEtag ? { ifMatch: expectedEtag } : {}),
  };

  try {
    await put(BLOB_PATH, JSON.stringify(valid), putOptions);
    memoryState = valid;
    return { state: valid, storage: 'vercel-blob' };
  } catch (err) {
    const status = err?.status || err?.statusCode;
    const msg = String(err?.message || err || '');
    if (expectedEtag && (status === 412 || /precondition|etag|if-?match|conflict/i.test(msg))) {
      const conflictErr = new Error('Concurrent POS update conflict');
      conflictErr.code = 'CONFLICT';
      throw conflictErr;
    }
    console.warn('[pos-sync] Blob write error:', msg);
    const writeErr = new Error('Failed to persist POS update to cloud storage.');
    writeErr.status = 503;
    throw writeErr;
  }
}

function enqueueMutation(fn) {
  const task = writeQueue.then(fn, fn);
  writeQueue = task.catch(() => {});
  return task;
}

function delayMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function applyAtomicCloudMutation(action, payload) {
  if (isPostgresConfigured()) {
    const maxAttempts = 3;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        const pgResult = await mutatePostgresState(action, payload);
        memoryState = pgResult.state;
        return { state: pgResult.state, storage: pgResult.storage };
      } catch (err) {
        if (err?.code === 'CONFLICT' && attempt < maxAttempts) {
          await delayMs(25 + Math.floor(Math.random() * 55));
          continue;
        }
        throw err;
      }
    }
    const err = new Error('Failed to persist POS update after concurrent database retries.');
    err.status = 409;
    throw err;
  }

  return enqueueMutation(async () => {
    const maxAttempts = 4;
    let prevEtag = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const { state: current, etag } = await readCloudStateWithMeta({ throwOnTransientError: true });
      const next = applyPosAction(current, action, payload);
      // If the reducer returned the exact same state (e.g. idempotent duplicate or no-op), skip writing.
      if (next === current) {
        return { state: current, storage: hasBlobCredentials() ? 'vercel-blob' : 'memory' };
      }
      // If ifMatch failed even though the blob's ETag didn't change on re-read,
      // the store rejected the ETag representation itself (not a concurrent edit) — fall back to unconditional overwrite.
      const useEtag = (attempt > 1 && etag && etag === prevEtag) ? null : etag;
      prevEtag = etag;
      try {
        return await writeCloudState(next, useEtag);
      } catch (err) {
        if (err?.code === 'CONFLICT' && attempt < maxAttempts) {
          await delayMs(25 + Math.floor(Math.random() * 55));
          continue;
        }
        throw err;
      }
    }
    const err = new Error('Failed to persist POS update after concurrent retries.');
    err.status = 409;
    throw err;
  });
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  try {
    if (req.method === 'GET') {
      const scope = String(req.query?.scope || '').trim().toLowerCase();
      if (scope && !['order', 'table', 'queue', 'reservations'].includes(scope)) {
        res.status(400).json({ ok: false, error: 'Unsupported scope parameter.' });
        return;
      }

      if (scope === 'reservations') {
        const filterDate = String(req.query?.date || '').trim();
        const { state, storage } = await readCloudStateWithMeta();
        const activeBookings = (state.reservations || [])
          .filter((r) => {
            const st = String(r?.status || 'confirmed').toLowerCase();
            return r && st !== 'cancelled' && st !== 'completed';
          })
          .filter((r) => !filterDate || String(r.date || '').trim() === filterDate)
          .map((r) => ({
            code: r.code,
            date: r.date,
            time: r.time,
            tableCode: r.tableCode || r.preferredTable || '',
            zone: r.zone || 'Any Spot',
            guestsCount: r.guestsCount || 2,
            status: r.status || 'confirmed',
          }));
        res.status(200).json({
          ok: true,
          reservations: activeBookings,
          revision: state.revision,
          storage,
        });
        return;
      }

      // Public non-PII scoped endpoints for customer order tracking, NFC table tab, and pickup queue
      if (scope === 'order') {
        const orderId = String(req.query?.orderId || '').trim();
        if (!orderId) {
          res.status(400).json({ ok: false, error: 'Missing orderId.' });
          return;
        }
        const { state, storage } = await readCloudStateWithMeta();
        const found = (state.orders || []).find((o) => String(o.id) === orderId);
        if (!found) {
          res.status(404).json({ ok: false, error: 'Order not found.' });
          return;
        }
        const receiptInfo = state.receipts?.[found.tableNumber] || null;
        res.status(200).json({
          ok: true,
          order: sanitizeOrderForCustomer(found, receiptInfo),
          revision: state.revision,
          storage,
        });
        return;
      }

      if (scope === 'table') {
        const tableNumber = Number(req.query?.tableNumber);
        const nfcKey = String(req.query?.nfcKey || '').trim();
        const check = validateUnifiedTableAccess(tableNumber, nfcKey);
        if (!check.valid) {
          res.status(403).json({
            ok: false,
            error: check.reason === 'invalid_table'
              ? 'Please choose a valid table number (1–12).'
              : 'Invalid table NFC key.',
          });
          return;
        }
        const { state, storage } = await readCloudStateWithMeta();
        const tableRecord = (state.tables || []).find((t) => Number(t.tableNumber) === check.tableNumber) || null;
        const receiptInfo = state.receipts?.[check.tableNumber] || null;
        const orders = (state.orders || [])
          .filter((o) => Number(o.tableNumber) === check.tableNumber && !o.paid && o.stage !== 'cancelled')
          .map((o) => sanitizeOrderForCustomer(o, receiptInfo));
        const activeSessionId = tableRecord?.tableSessionId || null;
        const validTableReceiptAt = resolveTableReceiptSentAt(receiptInfo, activeSessionId, orders);
        res.status(200).json({
          ok: true,
          tableNumber: check.tableNumber,
          orders,
          receiptSentAt: validTableReceiptAt,
          revision: state.revision,
          storage,
        });
        return;
      }

      if (scope === 'queue') {
        const { state, storage } = await readCloudStateWithMeta();
        const orders = (state.orders || [])
          .filter((o) => {
            if (o.paid || o.stage === 'delivered' || o.stage === 'served' || o.stage === 'cancelled') {
              return false;
            }
            const norm = normalizeOrderStatus(o.orderStatus || o.status, o.stage);
            return norm === 'PENDING' || norm === 'PREPARING' || norm === 'READY';
          })
          .map((o) => {
            const rawStatus = o.orderStatus || o.status || o.stage;
            return {
              id: o.id,
              orderNumber: o.orderNumber,
              tableNumber: o.tableNumber,
              stage: o.stage,
              status: o.stage === 'confirmed' ? 'Received' : stageToCustomerStatus(rawStatus),
              createdAt: o.createdAt || o.updatedAt || null,
              updatedAt: o.updatedAt || o.createdAt || null,
            };
          });
        res.status(200).json({
          ok: true,
          orders,
          revision: state.revision,
          storage,
        });
        return;
      }

      // Full POS state dump requires an authenticated staff session
      const staff = getStaffFromRequest(req);
      if (!staff) {
        res.status(401).json({ ok: false, error: 'Staff authentication required.' });
        return;
      }

      const { state, storage } = await readCloudStateWithMeta();
      const since = Number(req.query?.since || 0);
      if (since > 0 && Number(state.revision) === since) {
        res.status(200).json({
          ok: true,
          unchanged: true,
          revision: state.revision,
          updatedAt: state.updatedAt,
          storage,
        });
        return;
      }
      res.status(200).json({
        ok: true,
        state,
        revision: state.revision,
        storage,
      });
      return;
    }

    if (req.method === 'POST') {
      let body = {};
      if (typeof req.body === 'string') {
        try {
          body = JSON.parse(req.body || '{}');
        } catch {
          res.status(400).json({ ok: false, error: 'Invalid JSON request body.' });
          return;
        }
      } else if (req.body && typeof req.body === 'object') {
        body = req.body;
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        res.status(400).json({ ok: false, error: 'Invalid JSON request body.' });
        return;
      }
      const { action, payload } = body;

      if (!action || typeof action !== 'string' || !Object.prototype.hasOwnProperty.call(ACTION_ROLES, action)) {
        res.status(400).json({ ok: false, error: 'Unsupported or missing POS action.' });
        return;
      }
      if (payload !== undefined && (payload === null || typeof payload !== 'object' || Array.isArray(payload))) {
        res.status(400).json({ ok: false, error: 'Invalid POS action payload.' });
        return;
      }
      const safePayload = payload || {};

      const requiredRoles = ACTION_ROLES[action];
      let staff = null;
      if (requiredRoles === null) {
        if (!checkPublicRateLimit(getClientIp(req))) {
          res.status(429).json({ ok: false, error: 'Too many requests from this table. Please wait a moment and try again.' });
          return;
        }
        if (action === 'nfc_order') {
          const items = safePayload?.order?.items;
          if (!Array.isArray(items) || items.length === 0 || items.length > 50) {
            res.status(400).json({ ok: false, error: 'Order must contain between 1 and 50 items.' });
            return;
          }
          const hasInvalidItem = items.some((line) => !line || typeof line !== 'object' || !computeAuthoritativeLine(line).verifiedFromCatalog);
          if (hasInvalidItem) {
            res.status(400).json({ ok: false, error: 'One or more ordered items are not on the active menu.' });
            return;
          }
        }
        if (action === 'service_request') {
          const reqType = String(safePayload?.requestType || '').trim().toLowerCase();
          if (reqType !== 'waiter' && reqType !== 'bill') {
            res.status(400).json({ ok: false, error: 'Service requestType must be "waiter" or "bill".' });
            return;
          }
        }
        const isReservationAction = action === 'create_reservation' || action === 'update_reservation' || action === 'cancel_reservation';
        if (isReservationAction) {
          if (action === 'create_reservation' || action === 'update_reservation') {
            const rDate = String(safePayload?.date || '').trim();
            const rTime = String(safePayload?.time || '').trim();
            const rName = String(safePayload?.guestName || safePayload?.name || '').trim();
            const rPhone = String(safePayload?.phone || '').replace(/\D/g, '');
            if (!/^\d{4}-\d{2}-\d{2}$/.test(rDate)) {
              res.status(400).json({ ok: false, error: 'Please select a valid reservation date (YYYY-MM-DD).' });
              return;
            }
            if (!rTime) {
              res.status(400).json({ ok: false, error: 'Please select an available time slot.' });
              return;
            }
            if (rName.length < 2) {
              res.status(400).json({ ok: false, error: 'Please enter your name (at least 2 characters).' });
              return;
            }
            if (rPhone.length < 7) {
              res.status(400).json({ ok: false, error: 'Please enter a valid phone number (at least 7 digits).' });
              return;
            }
          }
          if ((action === 'update_reservation' || action === 'cancel_reservation') && !String(safePayload?.code || '').trim()) {
            res.status(400).json({ ok: false, error: 'Missing reservation code.' });
            return;
          }
        } else {
          // Public customer table action — validate table 1..12 (and verify NFC key when supplied)
          const tableNumber = action === 'nfc_order'
            ? (safePayload?.order?.tableNumber ?? safePayload?.tableNumber)
            : safePayload?.tableNumber;
          const nfcKey = action === 'nfc_order'
            ? (safePayload?.order?.nfcKey || safePayload?.nfcKey)
            : safePayload?.nfcKey;
          const check = validateUnifiedTableAccess(tableNumber, nfcKey);
          if (!check.valid) {
            res.status(403).json({
              ok: false,
              error: check.reason === 'invalid_table'
                ? 'Please select a valid table number (1–12) before placing your order.'
                : 'Invalid table NFC key. Please re-select your table or tap the table tag again.',
            });
            return;
          }
        }
        try {
          staff = getStaffFromRequest(req);
        } catch {
          staff = null;
        }
      } else {
        staff = getStaffFromRequest(req);
        if (!staff) {
          res.status(401).json({ ok: false, error: 'Staff authentication required for this POS action.' });
          return;
        }
        if (!requiredRoles.includes(staff.role)) {
          res.status(403).json({ ok: false, error: `Role "${staff.role}" is not permitted to perform "${action}".` });
          return;
        }
      }

      const { state: saved, storage } = await applyAtomicCloudMutation(action, safePayload);

      // Never return full POS state / PII to unauthenticated customer requests
      if (requiredRoles === null && !staff) {
        if (action === 'create_reservation' || action === 'update_reservation' || action === 'cancel_reservation') {
          const targetCode = String(safePayload?.code || '').trim().toUpperCase();
          const savedReservation = (saved.reservations || []).find((r) => String(r.code).toUpperCase() === targetCode)
            || (action === 'create_reservation' ? (saved.reservations || [])[0] : null);
          res.status(200).json({
            ok: true,
            reservation: savedReservation || null,
            revision: saved.revision,
            storage,
          });
          return;
        }
        const createdId = action === 'nfc_order' ? String(safePayload?.order?.id || '') : '';
        const idemKey = action === 'nfc_order' ? String(safePayload?.order?.idempotencyKey || '').trim() : '';
        const savedOrder = action === 'nfc_order'
          ? (saved.orders || []).find(
              (o) => (createdId && String(o.id) === createdId) || (idemKey && o.idempotencyKey === idemKey)
            )
          : null;
        const receiptInfo = savedOrder ? (saved.receipts?.[savedOrder.tableNumber] || null) : null;
        res.status(200).json({
          ok: true,
          ...(savedOrder ? { order: sanitizeOrderForCustomer(savedOrder, receiptInfo) } : {}),
          revision: saved.revision,
          storage,
        });
        return;
      }

      res.status(200).json({
        ok: true,
        state: saved,
        revision: saved.revision,
        storage,
      });
      return;
    }

    res.status(405).json({ ok: false, error: 'Method not allowed' });
  } catch (err) {
    console.error('[pos-sync] Handler error:', err);
    const status = Number(err?.status) || 500;
    res.status(status).json({ ok: false, error: err?.message || 'POS sync failed' });
  }
}
