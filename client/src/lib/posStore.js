import { readLocalOrder, saveLocalOrder } from './defaultMenu.js';
import {
  SHIFT_WAITERS,
  TABLE_LAYOUT,
  applyPosAction,
  buildCleanSlateState,
  ensureValidPosState,
  formatTableCode,
  getComputedPosMetrics,
  getElapsedMinutes,
  getTableSummary,
  gstRateForPayment,
  normalizeOrderStatus,
  stageToCustomerStatus,
} from '../../lib/posReducer.js';

export {
  SHIFT_WAITERS,
  TABLE_LAYOUT,
  formatTableCode,
  getComputedPosMetrics,
  getElapsedMinutes,
  getTableSummary,
  gstRateForPayment,
  normalizeOrderStatus,
  stageToCustomerStatus,
};

const POS_STORAGE_KEY = 'brew-house-pos-v5';
const POS_CHANNEL_NAME = 'brew-house-pos-sync-v5';
const POS_EVENT_NAME = 'brew-house:pos-updated';
const POS_SYNC_ENDPOINT = '/api/pos-sync';
const STAFF_SESSION_KEY = 'brew-house-ops-session-v4';

let channelInstance = null;
let inFlightWrites = 0;
let writeGeneration = 0;
let clientWriteQueue = Promise.resolve();
let lastServerRevision = 0;
let syncMeta = {
  status: 'connecting', // 'connecting' | 'live' | 'offline' | 'error'
  storage: 'cloud',
  lastSyncedAt: null,
  lastError: null,
};

function getStaffAuthHeaders() {
  const headers = { 'Content-Type': 'application/json' };
  try {
    const raw = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(STAFF_SESSION_KEY) : null;
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed?.token) headers.Authorization = `Bearer ${parsed.token}`;
  } catch { /* ignore */ }
  return headers;
}

function notifySubscribers() {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(POS_EVENT_NAME, { detail: getPosState() }));
  } catch { /* ignore */ }
}

function getChannel() {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return null;
  if (!channelInstance) {
    try {
      channelInstance = new BroadcastChannel(POS_CHANNEL_NAME);
    } catch {
      return null;
    }
  }
  return channelInstance;
}

export function getPosSyncStatus() {
  return { ...syncMeta };
}

export function getPosState() {
  try {
    const raw = localStorage.getItem(POS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.tables) && Array.isArray(parsed.orders)) {
        return ensureValidPosState(parsed);
      }
    }
  } catch { /* fallback to fresh slate */ }
  const fresh = buildCleanSlateState();
  persistLocalState(fresh, false);
  return fresh;
}

function syncLocalCustomerOrders(state) {
  if (!state?.orders) return;
  try {
    state.orders.forEach((o) => {
      const existing = readLocalOrder(o.id);
      if (existing) {
        const rawStatus = o.orderStatus || o.status || o.stage;
        const custStatus = o.stage === 'confirmed' ? 'Received' : stageToCustomerStatus(rawStatus);
        const receiptInfo = state.receipts?.[o.tableNumber] || null;
        const sentMs = receiptInfo?.sentAt ? Date.parse(receiptInfo.sentAt) : NaN;
        const createdMs = o.createdAt ? Date.parse(o.createdAt) : NaN;
        const receiptMatchesOrder =
          !Number.isNaN(sentMs)
          && (receiptInfo?.tableSessionId && o.tableSessionId
            ? receiptInfo.tableSessionId === o.tableSessionId
            : Number.isNaN(createdMs) || sentMs >= createdMs);
        const resolvedReceiptAt =
          o.receiptSentAt
          || (receiptMatchesOrder ? receiptInfo.sentAt : null)
          || existing.receiptSentAt
          || null;
        const nextGrand = Number(o.grandTotal ?? existing.grandTotal ?? existing.total ?? 0);
        const nextDiscountPct = Number(o.discountPct ?? existing.discountPct ?? 0);
        const nextDiscountAmt = Number(o.discountAmount ?? existing.discountAmount ?? 0);
        const nextTax = Number(o.tax ?? o.gstAmount ?? existing.tax ?? 0);
        if (
          existing.status !== custStatus
          || Boolean(existing.paid) !== Boolean(o.paid)
          || (existing.receiptSentAt || null) !== resolvedReceiptAt
          || Number(existing.grandTotal ?? existing.total ?? 0) !== nextGrand
          || Number(existing.discountPct || 0) !== nextDiscountPct
        ) {
          saveLocalOrder({
            ...existing,
            status: custStatus,
            paid: Boolean(o.paid),
            checkNumber: o.checkNumber || existing.checkNumber,
            paymentMethod: o.paymentMethod || existing.paymentMethod,
            discountPct: nextDiscountPct,
            discountAmount: nextDiscountAmt,
            tax: nextTax,
            grandTotal: nextGrand,
            total: nextGrand,
            receiptSentAt: resolvedReceiptAt,
            updatedAt: o.updatedAt || state.updatedAt,
          });
        }
      }
    });
  } catch { /* ignore */ }
}

function persistLocalState(nextState, broadcast = true) {
  const valid = ensureValidPosState(nextState);
  try {
    localStorage.setItem(POS_STORAGE_KEY, JSON.stringify(valid));
  } catch { /* ignore quota */ }
  syncLocalCustomerOrders(valid);

  if (broadcast && typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent(POS_EVENT_NAME, { detail: valid }));
    } catch { /* ignore */ }
    const ch = getChannel();
    if (ch) {
      try {
        ch.postMessage({ type: 'pos_sync', revision: valid.revision, updatedAt: valid.updatedAt });
      } catch { /* ignore */ }
    }
  }
  return valid;
}

export function subscribePos(callback) {
  const onLocal = () => callback(getPosState(), getPosSyncStatus());
  const onStorage = (e) => {
    if (e.key === POS_STORAGE_KEY) callback(getPosState(), getPosSyncStatus());
  };
  const ch = getChannel();
  const onChannel = () => callback(getPosState(), getPosSyncStatus());

  if (typeof window !== 'undefined') {
    window.addEventListener(POS_EVENT_NAME, onLocal);
    window.addEventListener('storage', onStorage);
  }
  if (ch) ch.addEventListener('message', onChannel);

  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener(POS_EVENT_NAME, onLocal);
      window.removeEventListener('storage', onStorage);
    }
    if (ch) ch.removeEventListener('message', onChannel);
  };
}

function dispatchCloudAction(action, payload = {}) {
  // 1. Snapshot previous state for rollback on server rejection + apply optimistic local update
  const prevState = getPosState();
  const optimistic = applyPosAction(prevState, action, payload);
  persistLocalState(optimistic, true);

  // 2. Serialize cloud mutations FIFO so rapid clicks never arrive out of order or clobber rollbacks
  if (typeof fetch !== 'undefined') {
    const myWriteGen = ++writeGeneration;
    inFlightWrites += 1;

    const runWrite = async () => {
      try {
        const res = await fetch(POS_SYNC_ENDPOINT, {
          method: 'POST',
          credentials: 'include',
          headers: getStaffAuthHeaders(),
          keepalive: true,
          body: JSON.stringify({ action, payload }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.ok) {
          const errMsg = data?.error || `POS sync rejected (HTTP ${res.status})`;
          const err = new Error(errMsg);
          err.status = res.status;
          throw err;
        }
        syncMeta = {
          status: 'live',
          storage: data.storage || 'cloud',
          lastSyncedAt: new Date().toISOString(),
          lastError: null,
        };
        const respRev = Number(data.revision || data.state?.revision || 0);
        if (respRev > 0) {
          lastServerRevision = Math.max(lastServerRevision, respRev);
        }
        if (data.state && myWriteGen === writeGeneration) {
          persistLocalState(data.state, true);
        } else if (data.order) {
          saveLocalOrder({
            ...(readLocalOrder(data.order.id) || {}),
            ...data.order,
          });
          notifySubscribers();
        }
      } catch (err) {
        // Only roll back directly to prevState if no newer writes were queued after this one;
        // otherwise trigger a fresh cloud pull once the queue drains so we never clobber newer writes.
        if (err?.status && err.status >= 400) {
          if (myWriteGen === writeGeneration) {
            persistLocalState(prevState, true);
          } else {
            queueMicrotask(() => syncPosFromCloud({ force: true }));
          }
        }
        syncMeta = {
          ...syncMeta,
          status: err?.status ? 'error' : 'offline',
          lastError: err?.message || 'Unable to sync POS action',
        };
        notifySubscribers();
      } finally {
        inFlightWrites = Math.max(0, inFlightWrites - 1);
      }
    };

    clientWriteQueue = clientWriteQueue.then(runWrite, runWrite);
  }

  return optimistic;
}

export async function fetchPublicOrderStatus(orderId) {
  if (!orderId || typeof fetch === 'undefined') return null;
  try {
    const res = await fetch(`${POS_SYNC_ENDPOINT}?scope=order&orderId=${encodeURIComponent(String(orderId))}`, {
      method: 'GET',
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.ok && data.order) {
      saveLocalOrder({
        ...(readLocalOrder(data.order.id) || {}),
        ...data.order,
      });
      return data.order;
    }
  } catch { /* offline */ }
  return null;
}

export async function fetchPublicTableTab(tableNumber, nfcKey = '') {
  const num = Number(tableNumber);
  if (!Number.isInteger(num) || num < 1 || num > 12 || typeof fetch === 'undefined') return null;
  try {
    const qs = nfcKey
      ? `scope=table&tableNumber=${encodeURIComponent(String(num))}&nfcKey=${encodeURIComponent(String(nfcKey))}`
      : `scope=table&tableNumber=${encodeURIComponent(String(num))}`;
    const res = await fetch(`${POS_SYNC_ENDPOINT}?${qs}`, {
      method: 'GET',
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.ok ? data : null;
  } catch {
    return null;
  }
}

export async function syncPosFromCloud({ force = false } = {}) {
  if (typeof fetch === 'undefined') return getPosState();
  if (inFlightWrites > 0 && !force) return getPosState();

  const startWriteGen = writeGeneration;
  try {
    const sinceQuery = !force && lastServerRevision > 0 ? `?since=${lastServerRevision}` : '';
    const res = await fetch(`${POS_SYNC_ENDPOINT}${sinceQuery}`, {
      method: 'GET',
      credentials: 'include',
      headers: getStaffAuthHeaders(),
      cache: 'no-store',
    });
    if (!res.ok) {
      const err = new Error(res.status === 401 ? 'Session expired — please sign in again.' : `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    const data = await res.json();
    const prevStatus = syncMeta.status;
    syncMeta = {
      status: 'live',
      storage: data?.storage || 'cloud',
      lastSyncedAt: new Date().toISOString(),
      lastError: null,
    };

    if (data?.unchanged) {
      if (prevStatus !== 'live') notifySubscribers();
      return getPosState();
    }

    // Discard poll response if a local write started or completed while this GET was in flight
    if (data?.ok && data.state && inFlightWrites === 0 && writeGeneration === startWriteGen) {
      const serverRev = Number(data.revision || data.state.revision || 0);
      const localState = getPosState();
      if (
        force
        || lastServerRevision === 0
        || serverRev > lastServerRevision
        || (serverRev === lastServerRevision && data.state.updatedAt !== localState.updatedAt)
      ) {
        lastServerRevision = serverRev;
        return persistLocalState(data.state, true);
      }
    }
    if (prevStatus !== 'live') notifySubscribers();
  } catch (err) {
    syncMeta = {
      ...syncMeta,
      status: err?.status === 401 || err?.status === 403 ? 'error' : 'offline',
      lastError: err?.message || null,
    };
    notifySubscribers();
  }
  return getPosState();
}

export function startPosCloudSync(intervalMs = 2500) {
  if (typeof window === 'undefined') return () => {};
  // Immediate initial cloud pull so laptop dashboard instantly fetches phone orders on open!
  syncPosFromCloud({ force: true });

  const timer = window.setInterval(() => {
    if (document.hidden) return;
    syncPosFromCloud({ force: false });
  }, intervalMs);

  const onVisible = () => {
    if (!document.hidden) syncPosFromCloud({ force: true });
  };
  window.addEventListener('focus', onVisible);
  document.addEventListener('visibilitychange', onVisible);

  return () => {
    window.clearInterval(timer);
    window.removeEventListener('focus', onVisible);
    document.removeEventListener('visibilitychange', onVisible);
  };
}

/* ==========================================================================
   PUBLIC POS ACTIONS (100% SYNCED ACROSS PHONE NFC MENU <-> LAPTOP POS)
   ========================================================================== */

export function recordNfcOrderToPos(order) {
  if (!order) return getPosState();
  const orderId = String(order.id || order._id || `nfc-${Date.now().toString(36)}`);
  const normalizedOrder = { ...order, id: orderId };
  // Save to local customer tracker immediately so `/order/:orderId` opens cleanly
  saveLocalOrder({
    ...normalizedOrder,
    status: normalizedOrder.status || 'Received',
    createdAt: normalizedOrder.createdAt || new Date().toISOString(),
  });
  return dispatchCloudAction('nfc_order', { order: normalizedOrder });
}

export function punchCashierOrder(payload) {
  if (!payload?.items?.length) return getPosState();
  const id = payload.id || `pos-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
  return dispatchCloudAction('punch_order', { ...payload, id });
}

export function recordNfcServiceRequest({ tableNumber, nfcKey = '', requestType = 'waiter', guestName = '' }) {
  return dispatchCloudAction('service_request', { tableNumber, nfcKey, requestType, guestName });
}

export function togglePinOrder(orderId) {
  return dispatchCloudAction('toggle_pin', { orderId });
}

export function assignWaiterToOrder(orderId, waiterName) {
  return dispatchCloudAction('assign_waiter', { orderId, waiterName });
}

export function approveOrderByCashier(orderId, actorName = 'Cashier', waiterName = '') {
  return dispatchCloudAction('approve_order', { orderId, actorName, waiterName });
}

export function advancePosOrderStage(orderId, explicitNextStage = null) {
  return dispatchCloudAction('advance_stage', { orderId, explicitNextStage });
}

export function cancelPosOrder(orderId, actorName = 'Cashier') {
  return dispatchCloudAction('cancel_order', { orderId, actorName });
}

export function undoStockLogEntry(logId) {
  return dispatchCloudAction('undo_stock_log', { logId });
}

export function dispatchTableBarista(tableNumber) {
  return dispatchCloudAction('dispatch_barista', { tableNumber });
}

export function settlePosTable(tableNumber, paymentMethod = 'Cash', actorName = 'Cashier') {
  return dispatchCloudAction('settle_table', { tableNumber, paymentMethod, actorName });
}

export function sendDigitalReceipt(tableNumber) {
  return dispatchCloudAction('send_receipt', { tableNumber });
}

export function adjustStockItem({ itemId, delta, type = 'in', note = '', actor = 'Manager' }) {
  return dispatchCloudAction('adjust_stock', { itemId, delta, type, note, actor });
}

export function addNewStockItem(payload) {
  return dispatchCloudAction('add_stock_item', payload);
}

export function sendCompToGuest(guestId) {
  return dispatchCloudAction('send_comp', { guestId });
}

export function applyVipDiscountToGuest(guestId) {
  return dispatchCloudAction('apply_vip_discount', { guestId });
}

export function clearShiftData() {
  return dispatchCloudAction('clear_shift', {});
}

export function createStaffReservation(payload) {
  return dispatchCloudAction('create_reservation', payload);
}

export function updateStaffReservation(payload) {
  return dispatchCloudAction('update_reservation', payload);
}

export function seatStaffReservation(code, tableCode = '') {
  return dispatchCloudAction('seat_reservation', { code, tableCode });
}

export function completeStaffReservation(code) {
  return dispatchCloudAction('complete_reservation', { code });
}

export function cancelStaffReservation(code) {
  return dispatchCloudAction('cancel_reservation', { code });
}
