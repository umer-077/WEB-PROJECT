import { get, put } from '@vercel/blob';
import { validateUnifiedTableAccess } from '../lib/menuCatalog.js';
import {
  applyPosAction,
  buildCleanSlateState,
  ensureValidPosState,
  normalizeOrderStatus,
  stageToCustomerStatus,
} from '../lib/posReducer.js';
import { getStaffFromRequest } from '../lib/staffAuth.js';

const BLOB_PATH = 'brew-house/pos-live-state-v5.json';

// Warm-instance memory cache and write mutex so concurrent mutations never clobber each other
let memoryState = null;
let writeQueue = Promise.resolve();

const ACTION_ROLES = {
  // Public customer actions (verified via table NFC key)
  nfc_order: null,
  service_request: null,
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
  // Owner-only operations
  apply_vip_discount: ['owner'],
  send_comp: ['owner'],
  clear_shift: ['owner'],
};

function hasBlobCredentials() {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
}

function sanitizeOrderForCustomer(order, receiptSentAt = null) {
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
    receiptSentAt: order.receiptSentAt || receiptSentAt || null,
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

async function readCloudStateWithMeta() {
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
  } catch (err) {
    const msg = String(err?.message || err || '');
    if (!/not\s*found|404|does not exist/i.test(msg)) {
      console.warn('[pos-sync] Blob read fallback:', msg);
    }
  }

  const initial = memoryState ? ensureValidPosState(memoryState) : buildCleanSlateState();
  memoryState = initial;
  return { state: initial, etag: null, storage: hasBlobCredentials() ? 'vercel-blob' : 'memory' };
}

async function writeCloudState(nextState, expectedEtag = null) {
  const valid = ensureValidPosState(nextState);
  memoryState = valid;

  if (!hasBlobCredentials()) {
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
    return { state: valid, storage: 'memory-fallback' };
  }
}

function enqueueMutation(fn) {
  const task = writeQueue.then(fn, fn);
  writeQueue = task.catch(() => {});
  return task;
}

async function applyAtomicCloudMutation(action, payload) {
  return enqueueMutation(async () => {
    const maxAttempts = 4;
    let prevEtag = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const { state: current, etag } = await readCloudStateWithMeta();
      const next = applyPosAction(current, action, payload);
      // If ifMatch failed even though the blob's ETag didn't change on re-read,
      // the store rejected the ETag representation itself (not a concurrent edit) — fall back to unconditional overwrite.
      const useEtag = (attempt > 1 && etag && etag === prevEtag) ? null : etag;
      prevEtag = etag;
      try {
        return await writeCloudState(next, useEtag);
      } catch (err) {
        if (err?.code === 'CONFLICT' && attempt < maxAttempts) {
          continue;
        }
        throw err;
      }
    }
    throw new Error('Failed to persist POS update after concurrent retries.');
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
          order: sanitizeOrderForCustomer(found, receiptInfo?.sentAt || null),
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
        const receiptInfo = state.receipts?.[check.tableNumber] || null;
        const orders = (state.orders || [])
          .filter((o) => Number(o.tableNumber) === check.tableNumber && !o.paid && o.stage !== 'cancelled')
          .map((o) => sanitizeOrderForCustomer(o, receiptInfo?.sentAt || null));
        res.status(200).json({
          ok: true,
          tableNumber: check.tableNumber,
          orders,
          receiptSentAt: receiptInfo?.sentAt || null,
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

      const requiredRoles = ACTION_ROLES[action];
      let staff = null;
      if (requiredRoles === null) {
        // Public customer action — validate table 1..12 (and verify NFC key when supplied)
        const tableNumber = action === 'nfc_order'
          ? (payload?.order?.tableNumber ?? payload?.tableNumber)
          : payload?.tableNumber;
        const nfcKey = action === 'nfc_order'
          ? (payload?.order?.nfcKey || payload?.nfcKey)
          : payload?.nfcKey;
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

      const { state: saved, storage } = await applyAtomicCloudMutation(action, payload || {});

      // Never return full POS state / PII to unauthenticated customer requests
      if (requiredRoles === null && !staff) {
        const createdId = action === 'nfc_order' ? String(payload?.order?.id || '') : '';
        const savedOrder = createdId
          ? (saved.orders || []).find((o) => String(o.id) === createdId)
          : null;
        res.status(200).json({
          ok: true,
          ...(savedOrder ? { order: sanitizeOrderForCustomer(savedOrder) } : {}),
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
