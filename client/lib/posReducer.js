import { computeAuthoritativeLine } from './menuCatalog.js';

/**
 * Pure ES Module POS State Machine, Idempotency & Metrics Engine (v5).
 * Shared identically across:
 *  - Vercel Serverless Function (`client/api/pos-sync.js`)
 *  - Local Vite Dev Middleware (`client/vite.config.js`)
 *  - Frontend Reactive Store (`client/src/lib/posStore.js`)
 *
 * Strict Order Lifecycle State Machine:
 *   PENDING -> PREPARING -> READY -> SERVED -> PAID
 *   (CANCELLED allowed strictly BEFORE SERVED)
 *
 * Order Source Rules:
 *   - source: "NFC" -> starts at status: "PENDING" (awaits Cashier OK before KOT & stock deduction)
 *   - source: "POS" -> starts at status: "PREPARING" (staff-verified; fires KOT & deducts stock once)
 *
 * Idempotency & Stock Safety:
 *   - Deduplicates orders by `idempotencyKey` (double-taps never create duplicate orders/KOTs)
 *   - Guards stock auto-deduction with `inventoryDeducted: true` so retries never double-deduct
 *   - Cancelling while PENDING deducts nothing; voiding after PREPARING logs `VOID / WASTE`
 *   - Stores pure `subtotal` on each order; calculates dynamic GST on settlement (Cash=16%, Card/QR=5%)
 */

export const SHIFT_WAITERS = [
  'Ali (Floor 1)',
  'Bilal (Floor 2)',
  'Usman (Patio)',
  'Zoya (Bar Runner)',
];

export const ORDER_TRANSITIONS = {
  PENDING: ['PREPARING', 'CANCELLED'],
  PREPARING: ['READY', 'CANCELLED'],
  READY: ['SERVED', 'CANCELLED'],
  SERVED: ['PAID'],
  PAID: [],
  CANCELLED: [],
};

export const TABLE_LAYOUT = [
  { tableNumber: 1, code: 'T-01', zone: 'indoor', seats: 2, label: 'Window · 2-top' },
  { tableNumber: 2, code: 'T-02', zone: 'indoor', seats: 4, label: 'Main Room · 4-top' },
  { tableNumber: 3, code: 'T-03', zone: 'indoor', seats: 2, label: 'Window · 2-top' },
  { tableNumber: 4, code: 'T-04', zone: 'indoor', seats: 2, label: 'Corner · 2-top' },
  { tableNumber: 5, code: 'T-05', zone: 'indoor', seats: 4, label: 'Main Room · 4-top' },
  { tableNumber: 6, code: 'T-06', zone: 'indoor', seats: 4, label: 'Lounge · 4-top' },
  { tableNumber: 7, code: 'T-07', zone: 'indoor', seats: 4, label: 'Bar Side · 4-top' },
  { tableNumber: 8, code: 'T-08', zone: 'indoor', seats: 4, label: 'Main Room · 4-top' },
  { tableNumber: 9, code: 'T-09', zone: 'patio', seats: 4, label: 'Patio · 4-top' },
  { tableNumber: 10, code: 'T-10', zone: 'patio', seats: 4, label: 'Patio · 4-top' },
  { tableNumber: 11, code: 'T-11', zone: 'patio', seats: 6, label: 'Patio · 6-top' },
  { tableNumber: 12, code: 'T-12', zone: 'patio', seats: 6, label: 'Garden · 6-top' },
];

export const INITIAL_STOCK_ITEMS = [
  { id: 'stk-beans', name: 'House Espresso Beans', category: 'Coffee & Beans', quantity: 12, unit: 'kg', minLevel: 4, unitCost: 4200, updatedAt: null },
  { id: 'stk-milk', name: 'Fresh Whole Milk', category: 'Dairy & Milk', quantity: 32, unit: 'L', minLevel: 10, unitCost: 260, updatedAt: null },
  { id: 'stk-oat', name: 'Barista Oat Milk', category: 'Dairy & Milk', quantity: 14, unit: 'L', minLevel: 5, unitCost: 850, updatedAt: null },
  { id: 'stk-syrup', name: 'Spanish & Caramel Syrups', category: 'Syrups & Packaging', quantity: 16, unit: 'bottles', minLevel: 4, unitCost: 1450, updatedAt: null },
  { id: 'stk-pastry', name: 'Fresh Croissants & Bakes', category: 'Bakery & Kitchen', quantity: 40, unit: 'pcs', minLevel: 10, unitCost: 220, updatedAt: null },
  { id: 'stk-bread', name: 'Sourdough Bread & Sandwich Fillings', category: 'Bakery & Kitchen', quantity: 30, unit: 'packs', minLevel: 8, unitCost: 340, updatedAt: null },
  { id: 'stk-cups', name: 'Hot & Iced Cups + Lids', category: 'Syrups & Packaging', quantity: 240, unit: 'pcs', minLevel: 50, unitCost: 35, updatedAt: null },
];

const DRINK_KEYWORDS = [
  'coffee', 'latte', 'espresso', 'cappuccino', 'americano', 'mocha', 'cortado',
  'macchiato', 'pour over', 'v60', 'cold brew', 'matcha', 'chai', 'tea',
  'frappe', 'shake', 'lemonade', 'iced', 'flat white', 'affogato', 'cooler', 'drink', 'margarita',
];

export function isDrinkItem(name = '') {
  const low = String(name).toLowerCase();
  return DRINK_KEYWORDS.some((kw) => low.includes(kw));
}

export function formatTableCode(num) {
  const n = Number(num);
  if (!n || n <= 0) return 'COUNTER';
  return `T-${String(n).padStart(2, '0')}`;
}

export function normalizeOrderStatus(rawStatus, legacyStage = '') {
  const s = String(rawStatus || legacyStage || '').trim().toUpperCase();
  if (s === 'PENDING' || s === 'QUEUED' || s === 'RECEIVED') return 'PENDING';
  if (s === 'PREPARING' || s === 'BREWING' || s === 'CONFIRMED') return 'PREPARING';
  if (s === 'READY') return 'READY';
  if (s === 'SERVED' || s === 'DELIVERED') return 'SERVED';
  if (s === 'PAID') return 'PAID';
  if (s === 'CANCELLED' || s === 'VOID' || s === 'VOIDED') return 'CANCELLED';
  return 'PENDING';
}

export function statusToLegacyStage(status) {
  switch (normalizeOrderStatus(status)) {
    case 'PENDING': return 'queued';
    case 'PREPARING': return 'brewing';
    case 'READY': return 'ready';
    case 'SERVED':
    case 'PAID': return 'delivered';
    case 'CANCELLED': return 'cancelled';
    default: return 'queued';
  }
}

export function stageToCustomerStatus(stageOrStatus) {
  switch (normalizeOrderStatus(stageOrStatus)) {
    case 'PENDING': return 'Received';
    case 'PREPARING': return 'Preparing';
    case 'READY': return 'Ready';
    case 'SERVED':
    case 'PAID': return 'Served';
    case 'CANCELLED': return 'Cancelled';
    default: return 'Received';
  }
}

export function normalizePaymentLabel(method) {
  const raw = String(method || 'Cash').toLowerCase();
  if (raw.includes('cash') || raw === 'counter') return 'Cash';
  if (raw.includes('qr') || raw.includes('jazz') || raw.includes('easy') || raw.includes('raast') || raw.includes('apple')) return 'QR Pay';
  return 'Card';
}

export function gstRateForPayment(method) {
  return normalizePaymentLabel(method) === 'Cash' ? 16 : 5;
}

function getKarachiHour(dateInput = new Date()) {
  try {
    const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
    if (Number.isNaN(d.getTime())) return new Date().getHours();
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Karachi',
      hour: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(d);
    const h = Number(parts.find((p) => p.type === 'hour')?.value);
    return Number.isFinite(h) ? h % 24 : d.getHours();
  } catch {
    return new Date().getHours();
  }
}

function canonicalPhoneDigits(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0092') && digits.length >= 13) return `92${digits.slice(4)}`;
  if (digits.startsWith('92') && digits.length === 12) return digits;
  if (digits.startsWith('03') && digits.length === 11) return `92${digits.slice(1)}`;
  if (digits.startsWith('0') && digits.length >= 10 && digits.length <= 11) return `92${digits.slice(1)}`;
  return digits;
}

function isPlaceholderGuestName(name) {
  return /^(?:table\s+t-\d+\s+guest|walk-in\s+guest|nfc\s+guest|guest)$/i.test(String(name || '').trim());
}

function buildHourlyBuckets() {
  const nowHour = getKarachiHour();
  const startHour = Math.max(8, Math.min(18, nowHour - 5));
  const buckets = [];
  for (let i = 0; i < 6; i += 1) {
    const h = (startHour + i) % 24;
    const label = h === 0 ? '12am' : h < 12 ? `${h}am` : h === 12 ? '12pm' : `${h - 12}pm`;
    buckets.push({ hour: h, label, amount: 0, orders: 0 });
  }
  return buckets;
}

export function buildCleanSlateState() {
  const nowIso = new Date().toISOString();
  const tables = TABLE_LAYOUT.map((base) => ({
    ...base,
    occupied: false,
    tableSessionId: null,
    guestName: '',
    guestPhone: '',
    guestCount: 0,
    assignedWaiter: '',
    alert: null,
    alertAt: null,
    seatedAt: null,
    discountPct: 0,
    compItems: [],
    lastReceiptAt: null,
  }));

  return {
    version: 5,
    revision: 1,
    shiftStartedAt: nowIso,
    updatedAt: nowIso,
    lastEvent: null,
    nextOrderSeq: 101,
    nextCheckSeq: 1001,
    ledger: {
      cashCollected: 0,
      cardCollected: 0,
      qrCollected: 0,
      settledOrdersCount: 0,
      stockSpendTotal: 0,
    },
    cashflowLog: [],
    settledChecks: [],
    hourlySales: buildHourlyBuckets(),
    tables,
    orders: [],
    guests: [],
    stock: INITIAL_STOCK_ITEMS.map((item) => ({ ...item, updatedAt: nowIso })),
    stockLog: [],
    receipts: {},
    reservations: [],
  };
}

export function ensureValidPosState(candidate) {
  if (
    candidate
    && typeof candidate === 'object'
    && Array.isArray(candidate.tables)
    && candidate.tables.length > 0
    && Array.isArray(candidate.orders)
  ) {
    const base = buildCleanSlateState();
    const migratedOrders = candidate.orders.map((o) => {
      const rawNorm = normalizeOrderStatus(o.orderStatus || o.status, o.stage);
      const normalizedStatus =
        rawNorm === 'CANCELLED'
          ? 'CANCELLED'
          : (o.paid && (rawNorm === 'SERVED' || rawNorm === 'PAID'))
            ? 'PAID'
            : rawNorm;
      const subtotal = Number(o.subtotal)
        || (o.items || []).reduce((sum, i) => sum + (Number(i.unitPrice) || 0) * (Number(i.quantity) || 1), 0);
      return {
        ...o,
        source: String(o.source || 'NFC').toUpperCase() === 'CASHIER' || String(o.source || '').toUpperCase() === 'POS' ? 'POS' : 'NFC',
        orderStatus: normalizedStatus,
        status: normalizedStatus,
        stage: statusToLegacyStage(normalizedStatus),
        subtotal,
        kotFired: o.kotFired ?? (normalizedStatus !== 'PENDING' && normalizedStatus !== 'CANCELLED'),
        inventoryDeducted: o.inventoryDeducted ?? (normalizedStatus !== 'PENDING' && normalizedStatus !== 'CANCELLED'),
      };
    });

    return {
      ...base,
      ...candidate,
      version: 5,
      revision: Number(candidate.revision) || 1,
      nextOrderSeq: Number(candidate.nextOrderSeq) || 101,
      nextCheckSeq: Number(candidate.nextCheckSeq) || 1001,
      orders: migratedOrders,
      settledChecks: Array.isArray(candidate.settledChecks) ? candidate.settledChecks : [],
      cashflowLog: Array.isArray(candidate.cashflowLog) ? candidate.cashflowLog : [],
      stockLog: Array.isArray(candidate.stockLog) ? candidate.stockLog : [],
      guests: Array.isArray(candidate.guests) ? candidate.guests : [],
      stock: Array.isArray(candidate.stock) && candidate.stock.length ? candidate.stock : base.stock,
      hourlySales: Array.isArray(candidate.hourlySales) && candidate.hourlySales.length ? candidate.hourlySales : buildHourlyBuckets(),
      ledger: {
        cashCollected: 0,
        cardCollected: 0,
        qrCollected: 0,
        settledOrdersCount: 0,
        stockSpendTotal: 0,
        ...(candidate.ledger || {}),
      },
      receipts: candidate.receipts || {},
      reservations: Array.isArray(candidate.reservations) ? candidate.reservations : [],
    };
  }
  return buildCleanSlateState();
}

export function normalizeReservationTableCode(rawTable) {
  const m = String(rawTable || '').toUpperCase().match(/T-?0?(\d{1,2})\b|\b(\d{1,2})\b/);
  const num = Number(m?.[1] || m?.[2] || 0);
  if (Number.isInteger(num) && num >= 1 && num <= 12) return `T${num}`;
  return '';
}

export function findReservationConflict(reservations = [], { date, time, tableCode = '', excludeCode = '' } = {}) {
  const cleanDate = String(date || '').trim();
  const cleanTime = String(time || '').trim().toLowerCase();
  const cleanTable = normalizeReservationTableCode(tableCode);
  const skipCode = String(excludeCode || '').trim().toUpperCase();

  const activeAtSlot = (Array.isArray(reservations) ? reservations : []).filter((r) => {
    const st = String(r?.status || 'confirmed').toLowerCase();
    if (!r || st === 'cancelled' || st === 'completed') return false;
    if (skipCode && String(r.code || '').trim().toUpperCase() === skipCode) return false;
    return String(r.date || '').trim() === cleanDate && String(r.time || '').trim().toLowerCase() === cleanTime;
  });

  if (cleanTable) {
    const clash = activeAtSlot.find((r) => normalizeReservationTableCode(r.tableCode || r.preferredTable || r.table) === cleanTable);
    if (clash) {
      return {
        conflict: true,
        reason: 'table',
        message: `${cleanTable} is already booked for ${time} on ${cleanDate}. Please pick another table or time slot.`,
      };
    }
    return { conflict: false, assignedTable: cleanTable };
  }

  const takenCodes = new Set(
    activeAtSlot.map((r) => normalizeReservationTableCode(r.tableCode || r.preferredTable || r.table)).filter(Boolean)
  );
  const allCodes = TABLE_LAYOUT.map((t) => `T${t.tableNumber}`);
  const freeTable = allCodes.find((c) => !takenCodes.has(c));
  if (!freeTable) {
    return {
      conflict: true,
      reason: 'slot_full',
      message: `All tables are fully booked for ${time} on ${cleanDate}. Please choose another time slot.`,
    };
  }
  return { conflict: false, assignedTable: freeTable };
}

function applyOrderStockDeductions(stockList, stockLog, orderNumber, items) {
  const deductions = {};
  (items || []).forEach((item) => {
    const qty = Math.max(1, Number(item.quantity) || 1);
    const low = `${item.name || ''} ${item.modifier || ''}`.toLowerCase();
    if (isDrinkItem(item.name)) {
      deductions['stk-cups'] = (deductions['stk-cups'] || 0) + qty;
      if (low.includes('espresso') || low.includes('latte') || low.includes('cappuccino') || low.includes('mocha') || low.includes('americano') || low.includes('coffee')) {
        deductions['stk-beans'] = Number(((deductions['stk-beans'] || 0) + qty * 0.02).toFixed(2));
      }
      if (low.includes('oat')) {
        deductions['stk-oat'] = Number(((deductions['stk-oat'] || 0) + qty * 0.2).toFixed(2));
      } else if (low.includes('latte') || low.includes('cappuccino') || low.includes('mocha') || low.includes('chai') || low.includes('shake') || low.includes('flat white')) {
        deductions['stk-milk'] = Number(((deductions['stk-milk'] || 0) + qty * 0.2).toFixed(2));
      }
    } else if (low.includes('sandwich') || low.includes('panini') || low.includes('toast')) {
      deductions['stk-bread'] = (deductions['stk-bread'] || 0) + qty;
    } else {
      deductions['stk-pastry'] = (deductions['stk-pastry'] || 0) + qty;
    }
  });

  const nowIso = new Date().toISOString();
  const nextLog = [...(stockLog || [])];
  const nextStock = (stockList || []).map((stk) => {
    const used = deductions[stk.id];
    if (!used) return stk;
    const nextQty = Math.max(0, Number((stk.quantity - used).toFixed(2)));
    nextLog.unshift({
      id: `stklog-${Date.now().toString(36)}-${stk.id}-${Math.random().toString(36).slice(2, 5)}`,
      itemId: stk.id,
      itemName: stk.name,
      unit: stk.unit,
      type: 'auto',
      delta: -used,
      resultingQty: nextQty,
      actor: 'Auto · Kitchen KOT',
      note: `Used for ${orderNumber}`,
      manual: false,
      at: nowIso,
    });
    return { ...stk, quantity: nextQty, updatedAt: nowIso };
  });

  return { nextStock, nextLog: nextLog.slice(0, 120) };
}

function stamp(state, patch) {
  return {
    ...state,
    ...patch,
    version: 5,
    revision: (Number(state.revision) || 1) + 1,
    updatedAt: new Date().toISOString(),
  };
}

function clampText(val, maxLen) {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function addOrderToState(state, order, { source = 'NFC', actorName = '' } = {}) {
  const normSource = String(source || 'NFC').toUpperCase() === 'POS' || String(source || '').toLowerCase() === 'cashier'
    ? 'POS'
    : 'NFC';
  const safeActor = clampText(actorName, 80) || 'Cashier';

  // 1. Idempotency Guard — double-taps with same idempotencyKey or orderId NEVER create duplicate orders or KOTs!
  const idempotencyKey = clampText(order.idempotencyKey, 120);
  const candidateId = clampText(String(order.id || order._id || ''), 80);
  if (idempotencyKey && state.orders.some((o) => o.idempotencyKey && o.idempotencyKey === idempotencyKey)) {
    return state;
  }
  if (candidateId && state.orders.some((o) => String(o.id) === candidateId)) {
    return state;
  }

  const rawTableNum = Number(order.tableNumber);
  const tableNumber = Number.isInteger(rawTableNum) && rawTableNum >= 1 && rawTableNum <= 12 ? rawTableNum : 0;
  const existingTable = tableNumber > 0 ? state.tables.find((t) => t.tableNumber === tableNumber) : null;

  // 2. Group active unpaid orders for the same table under one open `tableSessionId` (Table Tab)
  const tableSessionId = tableNumber > 0
    ? (existingTable?.tableSessionId || `TAB-${formatTableCode(tableNumber)}-${Date.now().toString(36)}`)
    : `TAB-COUNTER-${Date.now().toString(36)}`;

  const guestName =
    clampText(order.customerName, 120)
    || clampText(order.guestName, 120)
    || existingTable?.guestName
    || (tableNumber > 0 ? `Table ${formatTableCode(tableNumber)} Guest` : 'Walk-in Guest');
  const guestPhone = clampText(order.phone, 40) || clampText(order.guestPhone, 40) || existingTable?.guestPhone || '';
  const orderId = candidateId || `${normSource.toLowerCase()}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;

  const seq = Number(state.nextOrderSeq) || 101;
  const checkSeq = Number(state.nextCheckSeq) || 1001;
  const suppliedNum = clampText(order.orderNumber, 24);
  const rawNum = /^#?[A-Za-z0-9-]{2,24}$/.test(suppliedNum) ? suppliedNum : `BH-${seq}`;
  const formattedNumber = rawNum.startsWith('#') ? rawNum : `#${rawNum}`;
  const kotNumber = `KOT-${seq}`;

  // 3. Server-side authoritative pricing (NEVER trust client-sent prices!)
  const normalizedItems = (Array.isArray(order.items) ? order.items.slice(0, 50) : []).map((line) => {
    const priced = computeAuthoritativeLine(line);
    return {
      ...priced,
      isDrink: isDrinkItem(priced.name),
    };
  });

  if (normalizedItems.length === 0) return state;

  // Store pure subtotal; GST is calculated dynamically at settlement based on payment method.
  // Counter / Takeaway POS orders (tableNumber === 0) always settle immediately so they never become unsettleable ghosts.
  const subtotal = normalizedItems.reduce((sum, item) => sum + item.lineTotal, 0);
  const preferredPay = normalizePaymentLabel(order.paymentMethod || 'Cash');
  const paidNow = normSource === 'POS' && (tableNumber === 0 || Boolean(order.paidNow));
  const gstRate = paidNow ? gstRateForPayment(preferredPay) : null;
  const gstAmount = paidNow ? Math.round((subtotal * gstRate) / 100) : 0;
  const grandTotal = paidNow ? subtotal + gstAmount : subtotal;
  const parsedCreatedAt = normSource === 'POS' && typeof order.createdAt === 'string' && !Number.isNaN(Date.parse(order.createdAt))
    ? new Date(order.createdAt).toISOString()
    : new Date().toISOString();
  const createdAt = parsedCreatedAt;
  const safeOrderNote = clampText(order.orderNote, 500);

  // 4. Auto-register / update Guest in CRM
  const cleanGuestPhone = canonicalPhoneDigits(guestPhone);
  const genericGuest = isPlaceholderGuestName(guestName);
  const existingGuestIndex = state.guests.findIndex((g) => {
    const existingPhone = canonicalPhoneDigits(g.phone);
    if (cleanGuestPhone && existingPhone && existingPhone === cleanGuestPhone) return true;
    if (!genericGuest && g.name && g.name.toLowerCase() === guestName.toLowerCase()) return true;
    if (genericGuest && tableNumber > 0 && g.seatedTable === tableNumber && g.name?.toLowerCase() === guestName.toLowerCase()) return true;
    return false;
  });

  const topItemsSummary = normalizedItems.slice(0, 2).map((i) => i.name).join(', ') || 'House Coffee';
  let isVip = false;
  const nextGuests = [...state.guests];

  let crmGuestId = null;
  if (existingGuestIndex >= 0) {
    const g = nextGuests[existingGuestIndex];
    crmGuestId = g.id;
    const nextVisits = (g.visits || 0) + 1;
    isVip = nextVisits >= 5;
    nextGuests[existingGuestIndex] = {
      ...g,
      phone: guestPhone || g.phone,
      visits: nextVisits,
      lifetimeSpend: (g.lifetimeSpend || 0) + subtotal,
      seatedTable: tableNumber > 0 ? tableNumber : g.seatedTable,
      lastVisit: tableNumber > 0 ? 'Seated now' : 'Counter order',
      usualOrder: topItemsSummary,
      note: safeOrderNote ? `Note (${formattedNumber}): "${safeOrderNote}" · ${g.note}`.slice(0, 600) : g.note,
    };
  } else {
    crmGuestId = `guest-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 4)}`;
    nextGuests.unshift({
      id: crmGuestId,
      name: guestName,
      phone: guestPhone || (normSource === 'NFC' ? 'NFC Guest' : 'Counter Guest'),
      visits: 1,
      lifetimeSpend: subtotal,
      seatedTable: tableNumber > 0 ? tableNumber : null,
      lastVisit: tableNumber > 0 ? 'Seated now' : 'Counter order',
      usualOrder: topItemsSummary,
      note: safeOrderNote
        ? `Order ${formattedNumber}: "${safeOrderNote}"`.slice(0, 600)
        : normSource === 'POS'
          ? `Punched by ${safeActor} for ${formatTableCode(tableNumber)}.`
          : `Placed live NFC order at ${formatTableCode(tableNumber)}.`,
      compSentCount: 0,
      vipDiscountActive: false,
    });
  }

  // Compute hourly sales bucket index before constructing posOrder so cancel_order can revert accurately
  const currentHour = getKarachiHour(createdAt);
  let matchedBucketHour = null;
  const nextHourly = state.hourlySales.map((slot) => {
    if (slot.hour === currentHour) {
      matchedBucketHour = slot.hour;
      return { ...slot, amount: slot.amount + grandTotal, orders: slot.orders + 1 };
    }
    return slot;
  });
  if (matchedBucketHour === null && nextHourly.length > 0) {
    const lastIdx = nextHourly.length - 1;
    matchedBucketHour = nextHourly[lastIdx].hour;
    nextHourly[lastIdx] = {
      ...nextHourly[lastIdx],
      amount: nextHourly[lastIdx].amount + grandTotal,
      orders: nextHourly[lastIdx].orders + 1,
    };
  }

  // 5. Source lifecycle rules:
  //    NFC -> starts at PENDING (no KOT, no stock deduction until Cashier clicks ✓ OK)
  //    POS -> starts at PREPARING (immediately fires KOT and deducts stock once)
  const initialStatus = normSource === 'POS' ? 'PREPARING' : 'PENDING';
  const checkNumber = paidNow ? `GC-${checkSeq}` : null;
  const assignedWaiter = normSource === 'POS'
    ? (clampText(order.assignedWaiter, 80) || existingTable?.assignedWaiter || '')
    : (existingTable?.assignedWaiter || '');

  const posOrder = {
    id: orderId,
    idempotencyKey: idempotencyKey || null,
    tableSessionId,
    crmGuestId,
    salesBucketHour: matchedBucketHour,
    orderNumber: formattedNumber,
    kotNumber,
    checkNumber,
    tableNumber,
    guestName,
    guestPhone,
    isVip,
    source: normSource,
    orderStatus: initialStatus,
    status: initialStatus,
    stage: statusToLegacyStage(initialStatus),
    cashierApproved: normSource === 'POS',
    approvedBy: normSource === 'POS' ? safeActor : '',
    kotFired: normSource === 'POS',
    inventoryDeducted: normSource === 'POS',
    pinned: normSource === 'POS' && Boolean(order.pinned),
    assignedWaiter,
    paid: paidNow,
    paymentMethod: preferredPay,
    gstRate: paidNow ? gstRate : null,
    gstAmount: paidNow ? gstAmount : 0,
    subtotal,
    grandTotal,
    total: grandTotal, // backwards compatibility
    orderNote: safeOrderNote,
    punchedBy: normSource === 'POS' ? safeActor : 'NFC Menu',
    isNewNfc: normSource === 'NFC',
    createdAt,
    updatedAt: createdAt,
    items: normalizedItems,
  };

  // Update Table session if dine-in (tableNumber 1..12)
  const nextTables = state.tables.map((t) => {
    if (t.tableNumber !== tableNumber) return t;
    return {
      ...t,
      occupied: !paidNow || t.occupied,
      tableSessionId: !paidNow ? tableSessionId : t.tableSessionId,
      guestName,
      guestPhone: guestPhone || t.guestPhone,
      assignedWaiter: assignedWaiter || t.assignedWaiter || '',
      guestCount: Math.max(t.guestCount || 0, 2),
      seatedAt: t.seatedAt || createdAt,
    };
  });

  // 6. Stock auto-deduction: ONLY immediately for POS orders; NFC waits for Cashier ✓ OK!
  let nextStock = state.stock;
  let nextLog = state.stockLog;
  if (normSource === 'POS') {
    const res = applyOrderStockDeductions(state.stock, state.stockLog, formattedNumber, normalizedItems);
    nextStock = res.nextStock;
    nextLog = res.nextLog;
  }

  // 7. Immediate counter settlement if paidNow === true on POS punch
  let nextLedger = state.ledger;
  let nextCashflow = state.cashflowLog || [];
  let nextChecks = state.settledChecks || [];
  let nextCheckSeqOut = checkSeq;

  if (paidNow) {
    nextCheckSeqOut = checkSeq + 1;
    nextLedger = {
      ...state.ledger,
      cashCollected: (state.ledger.cashCollected || 0) + (preferredPay === 'Cash' ? grandTotal : 0),
      cardCollected: (state.ledger.cardCollected || 0) + (preferredPay === 'Card' ? grandTotal : 0),
      qrCollected: (state.ledger.qrCollected || 0) + (preferredPay === 'QR Pay' ? grandTotal : 0),
      settledOrdersCount: (state.ledger.settledOrdersCount || 0) + 1,
    };
    nextCashflow = [
      {
        id: `cf-${Date.now().toString(36)}`,
        type: 'inflow',
        checkNumber,
        orderNumber: formattedNumber,
        tableCode: formatTableCode(tableNumber),
        guestName,
        paymentMethod: preferredPay,
        gstRate,
        gstAmount,
        amount: grandTotal,
        actor: actorName || 'Cashier',
        note: `Counter GC ${checkNumber} (${formattedNumber} · ${gstRate}% GST)`,
        at: createdAt,
      },
      ...nextCashflow,
    ].slice(0, 120);

    nextChecks = [
      {
        id: `chk-${Date.now().toString(36)}`,
        checkNumber,
        tableSessionId,
        orderNumbers: [formattedNumber],
        tableNumber,
        tableCode: formatTableCode(tableNumber),
        guestName,
        guestPhone,
        waiter: posOrder.assignedWaiter || 'Counter',
        cashier: actorName || 'Cashier',
        paymentMethod: preferredPay,
        gstPct: gstRate,
        subtotal,
        tax: gstAmount,
        discountPct: 0,
        discountAmount: 0,
        total: grandTotal,
        items: normalizedItems.map((i) => ({
          name: i.name,
          quantity: i.quantity,
          unitPrice: i.unitPrice,
          lineTotal: i.lineTotal,
          modifier: i.modifier,
        })),
        settledAt: createdAt,
      },
      ...nextChecks,
    ].slice(0, 80);
  }

  // Clear any stale previous-party receipt for this table when a brand-new table session begins
  const isNewTableSession = tableNumber > 0 && !existingTable?.tableSessionId && !paidNow;
  let nextReceipts = state.receipts || {};
  if (isNewTableSession && nextReceipts[tableNumber]) {
    nextReceipts = { ...nextReceipts };
    delete nextReceipts[tableNumber];
  }

  return stamp(state, {
    nextOrderSeq: seq + 1,
    nextCheckSeq: nextCheckSeqOut,
    tables: nextTables,
    orders: [posOrder, ...state.orders].slice(0, 200),
    guests: nextGuests,
    hourlySales: nextHourly,
    stock: nextStock,
    stockLog: nextLog,
    ledger: nextLedger,
    cashflowLog: nextCashflow,
    settledChecks: nextChecks,
    receipts: nextReceipts,
    lastEvent: {
      type: normSource === 'NFC' ? 'new_order' : 'cashier_punched_order',
      orderId,
      tableNumber,
      tableSessionId,
      orderNumber: formattedNumber,
      kotNumber,
      checkNumber,
      guestName,
      total: grandTotal,
      at: Date.now(),
    },
  });
}

export function getElapsedMinutes(isoDate) {
  if (!isoDate) return 1;
  return Math.max(1, Math.round((Date.now() - new Date(isoDate).getTime()) / 60000));
}

export function getTableSummary(state, table) {
  const unpaidOrders = (state.orders || []).filter(
    (o) => o.tableNumber === table.tableNumber && !o.paid && normalizeOrderStatus(o.orderStatus || o.status, o.stage) !== 'CANCELLED'
  );
  // Pure subtotal across all unpaid orders in this Table Tab (GST is computed dynamically at Settlement!)
  const rawItemsSubtotal = unpaidOrders.reduce((sum, o) => {
    const sub = Number(o.subtotal);
    if (sub > 0) return sum + sub;
    return sum + (o.items || []).reduce((s, i) => s + (Number(i.unitPrice) || 0) * (Number(i.quantity) || 1), 0);
  }, 0);

  const discountPct = Number(table.discountPct) || 0;
  const discountAmount = Math.round((rawItemsSubtotal * discountPct) / 100);
  const netSubtotal = Math.max(0, rawItemsSubtotal - discountAmount);
  const occupied = table.occupied || unpaidOrders.length > 0 || Boolean(table.alert);

  let statusKey = 'open';
  if (table.alert === 'waiter') statusKey = 'waiter';
  else if (table.alert === 'bill') statusKey = 'bill';
  else if (occupied) statusKey = 'active';

  const items = [];
  unpaidOrders.forEach((o) => {
    (o.items || []).forEach((item) => {
      items.push({
        orderId: o.id,
        orderNumber: o.orderNumber,
        name: item.name,
        quantity: item.quantity,
        unitPrice: item.unitPrice || 0,
        lineTotal: (item.unitPrice || 0) * (item.quantity || 1),
        modifier: item.modifier || '',
      });
    });
  });

  const guestName =
    table.guestName
    || unpaidOrders[0]?.guestName
    || (occupied ? `Table ${table.code} Guest` : 'Open Table');
  const assignedWaiter =
    table.assignedWaiter
    || unpaidOrders.find((o) => o.assignedWaiter)?.assignedWaiter
    || '';
  const elapsedMins = table.seatedAt
    ? getElapsedMinutes(table.seatedAt)
    : (unpaidOrders[0] ? getElapsedMinutes(unpaidOrders[0].createdAt) : 0);

  return {
    ...table,
    occupied,
    statusKey,
    isAlert: statusKey === 'waiter' || statusKey === 'bill',
    unpaidOrders,
    items,
    rawItemsSubtotal,
    rawSubtotal: rawItemsSubtotal,
    discountPct,
    discountAmount,
    netSubtotal,
    total: netSubtotal, // pre-tax tab subtotal; GC & Settlement dynamically add 16% Cash / 5% Card-QR
    guestName,
    assignedWaiter,
    elapsedMins,
  };
}

export function applyPosAction(prevState, action, payload = {}) {
  const state = ensureValidPosState(prevState);

  switch (action) {
    case 'nfc_order': {
      if (!payload?.order) return state;
      return addOrderToState(state, payload.order, { source: 'NFC' });
    }

    case 'punch_order': {
      const items = payload?.items || [];
      if (!items.length) return state;
      return addOrderToState(
        state,
        {
          id: payload.id,
          idempotencyKey: payload.idempotencyKey,
          tableNumber: payload.tableNumber || 0,
          guestName: payload.guestName || '',
          guestPhone: payload.guestPhone || '',
          items,
          paymentMethod: payload.paymentMethod || 'Cash',
          orderNote: payload.orderNote || '',
          assignedWaiter: payload.assignedWaiter || '',
          pinned: Boolean(payload.pinned),
          paidNow: Boolean(payload.paidNow),
        },
        { source: 'POS', actorName: payload.actorName || 'Cashier' }
      );
    }

    case 'service_request': {
      const num = Math.max(1, Math.min(12, Number(payload.tableNumber) || 5));
      const cleanType = payload.requestType === 'bill' ? 'bill' : 'waiter';
      const nowIso = new Date().toISOString();
      const safeGuestName = clampText(payload.guestName, 120);
      const targetTable = state.tables.find((t) => t.tableNumber === num);
      const isNewSession = Boolean(targetTable && !targetTable.tableSessionId);
      const nextTables = state.tables.map((t) => {
        if (t.tableNumber !== num) return t;
        return {
          ...t,
          occupied: true,
          tableSessionId: t.tableSessionId || `TAB-${formatTableCode(num)}-${Date.now().toString(36)}`,
          guestName: safeGuestName || t.guestName || `Table ${formatTableCode(num)} Guest`,
          guestCount: Math.max(t.guestCount || 0, 2),
          seatedAt: t.seatedAt || nowIso,
          alert: cleanType,
          alertAt: nowIso,
        };
      });
      let nextReceipts = state.receipts || {};
      if (isNewSession && nextReceipts[num]) {
        nextReceipts = { ...nextReceipts };
        delete nextReceipts[num];
      }
      return stamp(state, {
        tables: nextTables,
        receipts: nextReceipts,
        lastEvent: {
          type: cleanType === 'bill' ? 'bill_request' : 'waiter_call',
          tableNumber: num,
          at: Date.now(),
        },
      });
    }

    case 'toggle_pin': {
      let matched = false;
      const nextOrders = state.orders.map((o) => {
        if (String(o.id) !== String(payload.orderId)) return o;
        matched = true;
        return { ...o, pinned: !o.pinned };
      });
      if (!matched) return state;
      return stamp(state, {
        orders: nextOrders,
        lastEvent: { type: 'order_pinned', orderId: payload.orderId, at: Date.now() },
      });
    }

    case 'assign_waiter': {
      const waiterName = clampText(payload.waiterName, 80);
      let targetTable = 0;
      let matched = false;
      const nextOrders = state.orders.map((o) => {
        if (String(o.id) !== String(payload.orderId)) return o;
        matched = true;
        targetTable = o.tableNumber;
        return { ...o, assignedWaiter: waiterName };
      });
      if (!matched) return state;
      const nextTables = targetTable > 0
        ? state.tables.map((t) => (t.tableNumber === targetTable ? { ...t, assignedWaiter: waiterName } : t))
        : state.tables;
      return stamp(state, {
        orders: nextOrders,
        tables: nextTables,
        lastEvent: {
          type: 'waiter_assigned',
          orderId: payload.orderId,
          tableNumber: targetTable,
          waiterName,
          at: Date.now(),
        },
      });
    }

    // Cashier ✓ OK on PENDING NFC order -> transitions PENDING -> PREPARING, fires KOT, runs idempotent stock deduction ONCE!
    case 'approve_order': {
      let updatedOrder = null;
      let shouldDeductStock = false;
      const nowIso = new Date().toISOString();

      const nextOrders = state.orders.map((o) => {
        if (String(o.id) !== String(payload.orderId)) return o;
        const curStatus = normalizeOrderStatus(o.orderStatus || o.status, o.stage);
        if (curStatus !== 'PENDING') return o; // Already approved/progressed -> idempotent no-op!
        shouldDeductStock = !o.inventoryDeducted;
        updatedOrder = {
          ...o,
          cashierApproved: true,
          approvedBy: payload.actorName || 'Cashier',
          assignedWaiter: payload.waiterName || o.assignedWaiter || SHIFT_WAITERS[0],
          orderStatus: 'PREPARING',
          status: 'PREPARING',
          stage: 'brewing',
          kotFired: true,
          inventoryDeducted: true,
          isNewNfc: false,
          updatedAt: nowIso,
        };
        return updatedOrder;
      });

      if (!updatedOrder) return state;

      let nextStock = state.stock;
      let nextLog = state.stockLog;
      if (shouldDeductStock) {
        const res = applyOrderStockDeductions(state.stock, state.stockLog, updatedOrder.orderNumber, updatedOrder.items);
        nextStock = res.nextStock;
        nextLog = res.nextLog;
      }

      const nextTables = updatedOrder.tableNumber > 0
        ? state.tables.map((t) =>
            t.tableNumber === updatedOrder.tableNumber
              ? { ...t, assignedWaiter: updatedOrder.assignedWaiter || t.assignedWaiter }
              : t
          )
        : state.tables;

      return stamp(state, {
        orders: nextOrders,
        tables: nextTables,
        stock: nextStock,
        stockLog: nextLog,
        lastEvent: {
          type: 'order_approved',
          orderId: updatedOrder.id,
          orderNumber: updatedOrder.orderNumber,
          kotNumber: updatedOrder.kotNumber,
          tableNumber: updatedOrder.tableNumber,
          at: Date.now(),
        },
      });
    }

    // Strict State Machine Advance: PENDING -> PREPARING -> READY -> SERVED
    case 'advance_stage': {
      let updatedOrder = null;
      let shouldDeductStock = false;
      const nowIso = new Date().toISOString();

      const nextOrders = state.orders.map((order) => {
        if (String(order.id) !== String(payload.orderId)) return order;
        const curStatus = normalizeOrderStatus(order.orderStatus || order.status, order.stage);
        const requested = payload.explicitNextStatus
          ? normalizeOrderStatus(payload.explicitNextStatus)
          : payload.explicitNextStage
            ? normalizeOrderStatus(payload.explicitNextStage)
            : (curStatus === 'PENDING' ? 'PREPARING' : curStatus === 'PREPARING' ? 'READY' : curStatus === 'READY' ? 'SERVED' : curStatus);

        const allowed = ORDER_TRANSITIONS[curStatus] || [];
        if (!allowed.includes(requested)) return order;

        // If a pre-paid counter/table order finishes cooking and is marked SERVED, complete it cleanly as PAID
        const finalStatus = requested === 'SERVED' && order.paid ? 'PAID' : requested;

        if (finalStatus === 'PREPARING' && !order.inventoryDeducted) {
          shouldDeductStock = true;
        }

        updatedOrder = {
          ...order,
          cashierApproved: true,
          kotFired: order.kotFired || finalStatus === 'PREPARING' || finalStatus === 'READY' || finalStatus === 'SERVED' || finalStatus === 'PAID',
          inventoryDeducted: order.inventoryDeducted || shouldDeductStock,
          orderStatus: finalStatus,
          status: finalStatus,
          stage: statusToLegacyStage(finalStatus),
          isNewNfc: false,
          updatedAt: nowIso,
        };
        return updatedOrder;
      });

      if (!updatedOrder) return state;

      let nextStock = state.stock;
      let nextLog = state.stockLog;
      if (shouldDeductStock) {
        const res = applyOrderStockDeductions(state.stock, state.stockLog, updatedOrder.orderNumber, updatedOrder.items);
        nextStock = res.nextStock;
        nextLog = res.nextLog;
      }

      return stamp(state, {
        orders: nextOrders,
        stock: nextStock,
        stockLog: nextLog,
        lastEvent: {
          type: 'order_advanced',
          orderId: updatedOrder.id,
          orderNumber: updatedOrder.orderNumber,
          orderStatus: updatedOrder.orderStatus,
          stage: updatedOrder.stage,
          tableNumber: updatedOrder.tableNumber,
          at: Date.now(),
        },
      });
    }

    // Strict Cancellation: allowed ONLY before SERVED; PENDING deducts nothing, after PREPARING logs VOID / WASTE!
    // If the order was already pre-paid (e.g. Paid-Now Counter order), also reverses the cash drawer/ledger & logs a refund outflow.
    case 'cancel_order': {
      let updatedOrder = null;
      let wasDeducted = false;
      let wasPaid = false;
      let refundedAmount = 0;
      let refundedMethod = 'Cash';
      let voidedCheckNumber = null;
      const nowIso = new Date().toISOString();

      const nextOrders = state.orders.map((o) => {
        if (String(o.id) !== String(payload.orderId)) return o;
        const curStatus = normalizeOrderStatus(o.orderStatus || o.status, o.stage);
        if (!(ORDER_TRANSITIONS[curStatus] || []).includes('CANCELLED')) return o;
        wasDeducted = Boolean(o.inventoryDeducted);
        wasPaid = Boolean(o.paid);
        refundedAmount = Number(o.grandTotal ?? o.total ?? o.subtotal ?? 0);
        refundedMethod = normalizePaymentLabel(o.paymentMethod || 'Cash');
        voidedCheckNumber = o.checkNumber || null;
        updatedOrder = {
          ...o,
          paid: false,
          refunded: wasPaid,
          orderStatus: 'CANCELLED',
          status: 'CANCELLED',
          stage: 'cancelled',
          isNewNfc: false,
          updatedAt: nowIso,
        };
        return updatedOrder;
      });

      if (!updatedOrder) return state;

      // Reverse paid ledger & mark Guest Check voided if a Paid-Now POS order was cancelled
      let nextLedger = state.ledger;
      let nextCashflow = state.cashflowLog || [];
      let nextChecks = state.settledChecks || [];
      if (wasPaid && refundedAmount > 0) {
        nextLedger = {
          ...state.ledger,
          cashCollected: Math.max(0, (state.ledger.cashCollected || 0) - (refundedMethod === 'Cash' ? refundedAmount : 0)),
          cardCollected: Math.max(0, (state.ledger.cardCollected || 0) - (refundedMethod === 'Card' ? refundedAmount : 0)),
          qrCollected: Math.max(0, (state.ledger.qrCollected || 0) - (refundedMethod === 'QR Pay' ? refundedAmount : 0)),
          settledOrdersCount: Math.max(0, (state.ledger.settledOrdersCount || 0) - 1),
        };
        nextCashflow = [
          {
            id: `cf-refund-${Date.now().toString(36)}`,
            type: 'outflow',
            checkNumber: voidedCheckNumber || 'VOID',
            orderNumber: updatedOrder.orderNumber,
            tableCode: formatTableCode(updatedOrder.tableNumber),
            guestName: updatedOrder.guestName,
            paymentMethod: refundedMethod,
            amount: refundedAmount,
            actor: payload.actorName || 'Cashier',
            note: `Refund / Void ${updatedOrder.orderNumber}${voidedCheckNumber ? ` (${voidedCheckNumber})` : ''} — reversed ${refundedMethod}`,
            at: nowIso,
          },
          ...nextCashflow,
        ].slice(0, 120);
        if (voidedCheckNumber) {
          nextChecks = nextChecks.map((chk) => (
            chk.checkNumber === voidedCheckNumber ? { ...chk, voided: true, voidedAt: nowIso } : chk
          ));
        }
      }

      // Revert hourly sales bucket for the cancelled order
      const cancelledAmount = Number(updatedOrder.grandTotal || updatedOrder.subtotal || 0);
      const targetHour = updatedOrder.salesBucketHour ?? getKarachiHour(updatedOrder.createdAt || Date.now());
      let revertedHourly = false;
      const nextHourly = (state.hourlySales || []).map((slot) => {
        if (!revertedHourly && slot.hour === targetHour) {
          revertedHourly = true;
          return {
            ...slot,
            amount: Math.max(0, Number(slot.amount || 0) - cancelledAmount),
            orders: Math.max(0, Number(slot.orders || 0) - 1),
          };
        }
        return slot;
      });
      if (!revertedHourly && nextHourly.length > 0) {
        const lastIdx = nextHourly.length - 1;
        nextHourly[lastIdx] = {
          ...nextHourly[lastIdx],
          amount: Math.max(0, Number(nextHourly[lastIdx].amount || 0) - cancelledAmount),
          orders: Math.max(0, Number(nextHourly[lastIdx].orders || 0) - 1),
        };
      }

      // Free the table if no other active unpaid orders or active alerts remain on it
      const tblNum = Number(updatedOrder.tableNumber || 0);
      const remainingOnTable = tblNum > 0
        ? nextOrders.some((o) => {
            if (Number(o.tableNumber) !== tblNum || o.paid) return false;
            const st = normalizeOrderStatus(o.orderStatus || o.status, o.stage);
            return st !== 'CANCELLED';
          })
        : true;

      const nextTables = (state.tables || []).map((t) => {
        if (tblNum <= 0 || t.tableNumber !== tblNum) return t;
        if (remainingOnTable || t.alert) return t;
        return {
          ...t,
          occupied: false,
          tableSessionId: null,
          guestName: '',
          guestPhone: '',
          assignedWaiter: '',
          guestCount: 0,
          seatedAt: null,
          discountPct: 0,
          compItems: [],
        };
      });

      // Revert CRM guest visits & lifetimeSpend for the cancelled order
      const cleanCancelledPhone = canonicalPhoneDigits(updatedOrder.guestPhone);
      let guestReverted = false;
      const tableFreed = tblNum > 0 && !remainingOnTable;
      const nextGuests = (state.guests || []).map((g) => {
        const clearSeatAndVip = tableFreed && g.seatedTable === tblNum;
        if (guestReverted) {
          return clearSeatAndVip ? { ...g, seatedTable: null, vipDiscountActive: false } : g;
        }
        const matchesId = updatedOrder.crmGuestId && g.id === updatedOrder.crmGuestId;
        const matchesPhone = cleanCancelledPhone && canonicalPhoneDigits(g.phone) === cleanCancelledPhone;
        const matchesName = updatedOrder.guestName && g.name && g.name.toLowerCase() === updatedOrder.guestName.toLowerCase();
        if (!matchesId && !matchesPhone && !matchesName) {
          return clearSeatAndVip ? { ...g, seatedTable: null, vipDiscountActive: false } : g;
        }
        guestReverted = true;
        return {
          ...g,
          visits: Math.max(0, Number(g.visits || 0) - 1),
          lifetimeSpend: Math.max(0, Number(g.lifetimeSpend || 0) - Number(updatedOrder.subtotal || 0)),
          seatedTable: clearSeatAndVip ? null : g.seatedTable,
          vipDiscountActive: clearSeatAndVip ? false : g.vipDiscountActive,
        };
      });

      // If voided AFTER kitchen started (inventoryDeducted === true), log VOID / WASTE instead of silently restoring cooked stock
      const nextStockLog = wasDeducted
        ? [
            {
              id: `stklog-waste-${Date.now().toString(36)}`,
              itemId: 'waste-void',
              itemName: `VOID / WASTE · ${updatedOrder.orderNumber}`,
              unit: 'order',
              type: 'waste',
              delta: 0,
              resultingQty: 0,
              actor: payload.actorName || 'Cashier',
              note: `Cooked items voided (${(updatedOrder.items || []).map((i) => `${i.quantity}× ${i.name}`).join(', ')}) — stock NOT restored`,
              manual: false,
              at: nowIso,
            },
            ...(state.stockLog || []),
          ].slice(0, 120)
        : state.stockLog;

      return stamp(state, {
        orders: nextOrders,
        tables: nextTables,
        guests: nextGuests,
        hourlySales: nextHourly,
        stockLog: nextStockLog,
        ledger: nextLedger,
        cashflowLog: nextCashflow,
        settledChecks: nextChecks,
        lastEvent: {
          type: 'order_cancelled',
          orderId: updatedOrder.id,
          orderNumber: updatedOrder.orderNumber,
          loggedWaste: wasDeducted,
          refunded: wasPaid,
          at: Date.now(),
        },
      });
    }

    case 'dispatch_barista': {
      const num = Number(payload.tableNumber);
      const targetTable = state.tables.find((t) => t.tableNumber === num);
      if (!targetTable) return state;
      const hasUnpaidOrders = (state.orders || []).some((o) => {
        if (Number(o.tableNumber) !== num || o.paid) return false;
        return normalizeOrderStatus(o.orderStatus || o.status, o.stage) !== 'CANCELLED';
      });
      const nextTables = state.tables.map((t) => {
        if (t.tableNumber !== num) return t;
        if (!hasUnpaidOrders) {
          return {
            ...t,
            occupied: false,
            tableSessionId: null,
            guestName: '',
            guestPhone: '',
            assignedWaiter: '',
            guestCount: 0,
            alert: null,
            alertAt: null,
            seatedAt: null,
            discountPct: 0,
            compItems: [],
          };
        }
        return { ...t, alert: null, alertAt: null };
      });
      const nextGuests = !hasUnpaidOrders
        ? (state.guests || []).map((g) => (
            g.seatedTable === num ? { ...g, seatedTable: null, vipDiscountActive: false } : g
          ))
        : state.guests;
      return stamp(state, {
        tables: nextTables,
        guests: nextGuests,
        lastEvent: { type: 'barista_dispatched', tableNumber: num, at: Date.now() },
      });
    }

    // Atomic Bill Settlement: dynamic GST (Cash=16%, Card/QR=5%), marks all unpaid orders in tableSessionId as PAID, logs Cash Flow, resets table to Open!
    case 'settle_table': {
      const num = Number(payload.tableNumber);
      const table = state.tables.find((t) => t.tableNumber === num);
      if (!table) return state;
      const summary = getTableSummary(state, table);
      if (!table.occupied && summary.unpaidOrders.length === 0 && !table.alert) return state;
      const cleanPay = normalizePaymentLabel(payload.paymentMethod || 'Cash');
      const paidAt = new Date().toISOString();
      const gstRate = gstRateForPayment(cleanPay);

      const itemsSubtotal = summary.rawItemsSubtotal;
      const discountPct = Number(summary.discountPct) || 0;
      const discountAmount = Math.round((itemsSubtotal * discountPct) / 100);
      const taxableSubtotal = Math.max(0, itemsSubtotal - discountAmount);
      const gstAmount = Math.round((taxableSubtotal * gstRate) / 100);
      const grandTotal = taxableSubtotal + gstAmount;

      const checkSeq = Number(state.nextCheckSeq) || 1001;
      const checkNumber = `GC-${checkSeq}`;
      const sessionId = table.tableSessionId || summary.unpaidOrders[0]?.tableSessionId || null;
      const settledNumbers = [];
      let nextStock = state.stock;
      let nextStockLog = state.stockLog;
      const hourlyDeltas = new Map();

      const nextOrders = state.orders.map((order) => {
        const curStatus = normalizeOrderStatus(order.orderStatus || order.status, order.stage);
        const matchesTable = order.tableNumber === num || (sessionId && order.tableSessionId === sessionId);
        if (!matchesTable || order.paid || curStatus === 'CANCELLED') return order;
        settledNumbers.push(order.orderNumber);
        // Ensure unapproved PENDING NFC orders settled directly still deduct recipe stock once
        if (!order.inventoryDeducted) {
          const ded = applyOrderStockDeductions(nextStock, nextStockLog, order.orderNumber, order.items);
          nextStock = ded.nextStock;
          nextStockLog = ded.nextLog;
        }
        const orderSub = Number(order.subtotal) || 0;
        const orderDiscount = Math.round((orderSub * discountPct) / 100);
        const orderTaxable = Math.max(0, orderSub - orderDiscount);
        const orderTax = Math.round((orderTaxable * gstRate) / 100);
        const orderGrand = orderTaxable + orderTax;
        const prevRecorded = Number(order.grandTotal ?? order.subtotal ?? 0);
        const delta = orderGrand - prevRecorded;
        if (delta !== 0) {
          const hr = order.salesBucketHour ?? getKarachiHour(order.createdAt || Date.now());
          hourlyDeltas.set(hr, (hourlyDeltas.get(hr) || 0) + delta);
        }
        return {
          ...order,
          cashierApproved: true,
          kotFired: true,
          inventoryDeducted: true,
          isNewNfc: false,
          paid: true,
          checkNumber,
          paymentMethod: cleanPay,
          discountPct,
          discountAmount: orderDiscount,
          gstRate,
          gstAmount: orderTax,
          tax: orderTax,
          grandTotal: orderGrand,
          total: orderGrand,
          paidAt,
          orderStatus: 'PAID',
          status: 'PAID',
          stage: 'delivered',
          updatedAt: paidAt,
        };
      });

      // Reconcile hourlySales buckets with final settled GST & VIP discount totals
      const nextHourly = (state.hourlySales || []).map((slot) => {
        const d = hourlyDeltas.get(slot.hour) || 0;
        if (!d) return slot;
        hourlyDeltas.delete(slot.hour);
        return { ...slot, amount: Math.max(0, Number(slot.amount || 0) + d) };
      });
      if (hourlyDeltas.size > 0 && nextHourly.length > 0) {
        let rem = 0;
        for (const v of hourlyDeltas.values()) rem += v;
        const lastIdx = nextHourly.length - 1;
        nextHourly[lastIdx] = {
          ...nextHourly[lastIdx],
          amount: Math.max(0, Number(nextHourly[lastIdx].amount || 0) + rem),
        };
      }

      const nextTables = state.tables.map((t) => {
        if (t.tableNumber !== num) return t;
        return {
          ...t,
          occupied: false,
          tableSessionId: null,
          guestName: '',
          guestPhone: '',
          assignedWaiter: '',
          guestCount: 0,
          alert: null,
          alertAt: null,
          seatedAt: null,
          discountPct: 0,
          compItems: [],
          lastReceiptAt: paidAt,
        };
      });

      const nextGuests = state.guests.map((g) =>
        g.seatedTable === num
          ? { ...g, seatedTable: null, lastVisit: 'Settled just now', vipDiscountActive: false }
          : g
      );

      const nextLedger = settledNumbers.length > 0
        ? {
            ...state.ledger,
            cashCollected: (state.ledger.cashCollected || 0) + (cleanPay === 'Cash' ? grandTotal : 0),
            cardCollected: (state.ledger.cardCollected || 0) + (cleanPay === 'Card' ? grandTotal : 0),
            qrCollected: (state.ledger.qrCollected || 0) + (cleanPay === 'QR Pay' ? grandTotal : 0),
            settledOrdersCount: (state.ledger.settledOrdersCount || 0) + settledNumbers.length,
          }
        : state.ledger;

      const checkSnapshot = grandTotal > 0
        ? {
            id: `chk-${Date.now().toString(36)}`,
            checkNumber,
            tableSessionId: sessionId,
            orderNumbers: settledNumbers.length ? settledNumbers : [table.code],
            tableNumber: num,
            tableCode: table.code,
            guestName: summary.guestName,
            guestPhone: table.guestPhone || '',
            waiter: summary.assignedWaiter || 'Floor Staff',
            cashier: payload.actorName || 'Cashier',
            paymentMethod: cleanPay,
            gstPct: gstRate,
            subtotal: itemsSubtotal,
            tax: gstAmount,
            discountPct,
            discountAmount,
            total: grandTotal,
            items: summary.items,
            compItems: summary.compItems || [],
            settledAt: paidAt,
          }
        : null;

      const nextCashflowLog =
        grandTotal > 0
          ? [
              {
                id: `cf-${Date.now().toString(36)}`,
                type: 'inflow',
                checkNumber,
                orderNumber: settledNumbers.join(', ') || table.code,
                tableCode: table.code,
                guestName: summary.guestName,
                paymentMethod: cleanPay,
                gstRate,
                gstAmount,
                amount: grandTotal,
                actor: payload.actorName || 'Cashier',
                note: `Settled ${table.code} · ${checkNumber} (${gstRate}% GST · ${summary.items.length} ${summary.items.length === 1 ? 'item' : 'items'})`,
                at: paidAt,
              },
              ...(state.cashflowLog || []),
            ].slice(0, 120)
          : state.cashflowLog || [];

      const nextChecks = checkSnapshot
        ? [checkSnapshot, ...(state.settledChecks || [])].slice(0, 80)
        : (state.settledChecks || []);

      return stamp(state, {
        nextCheckSeq: checkSnapshot ? checkSeq + 1 : checkSeq,
        tables: nextTables,
        orders: nextOrders,
        guests: nextGuests,
        hourlySales: nextHourly,
        stock: nextStock,
        stockLog: nextStockLog,
        ledger: nextLedger,
        cashflowLog: nextCashflowLog,
        settledChecks: nextChecks,
        receipts: checkSnapshot
          ? {
              ...state.receipts,
              [num]: {
                checkNumber,
                tableNumber: num,
                tableSessionId: sessionId,
                total: grandTotal,
                paymentMethod: cleanPay,
                gstRate,
                guestName: summary.guestName,
                sentAt: paidAt,
              },
            }
          : state.receipts,
        lastEvent: {
          type: 'table_settled',
          tableNumber: num,
          checkNumber: checkSnapshot ? checkNumber : null,
          total: grandTotal,
          paymentMethod: cleanPay,
          at: Date.now(),
        },
      });
    }

    case 'send_receipt': {
      const num = Number(payload.tableNumber);
      const table = state.tables.find((t) => t.tableNumber === num);
      if (!table) return state;
      const summary = getTableSummary(state, table);
      const sentAt = new Date().toISOString();
      const nextTables = state.tables.map((t) =>
        t.tableNumber === num ? { ...t, lastReceiptAt: sentAt } : t
      );
      const nextOrders = (state.orders || []).map((o) => {
        const curStatus = normalizeOrderStatus(o.orderStatus || o.status, o.stage);
        if (Number(o.tableNumber) !== num || o.paid || curStatus === 'CANCELLED') return o;
        return { ...o, receiptSentAt: sentAt, updatedAt: sentAt };
      });
      return stamp(state, {
        tables: nextTables,
        orders: nextOrders,
        receipts: {
          ...state.receipts,
          [num]: {
            tableNumber: num,
            tableSessionId: table.tableSessionId || summary.unpaidOrders[0]?.tableSessionId || null,
            total: summary.total,
            guestName: summary.guestName,
            sentAt,
          },
        },
        lastEvent: { type: 'receipt_sent', tableNumber: num, at: Date.now() },
      });
    }

    case 'adjust_stock': {
      const change = Number(payload.delta);
      if (!Number.isFinite(change) || change <= 0 || change > 100000) return state;
      const type = payload.type === 'out' ? 'out' : 'in';
      const nowIso = new Date().toISOString();
      let targetItem = null;
      let actualSignedDelta = 0;

      const nextStock = (state.stock || []).map((stk) => {
        if (stk.id !== payload.itemId) return stk;
        if (type === 'out' && stk.quantity <= 0) return stk;
        const actualChange = Number((type === 'out' ? Math.min(change, stk.quantity) : change).toFixed(2));
        actualSignedDelta = type === 'out' ? -actualChange : actualChange;
        const nextQty = Math.max(0, Number((stk.quantity + actualSignedDelta).toFixed(2)));
        targetItem = { ...stk, quantity: nextQty, updatedAt: nowIso };
        return targetItem;
      });
      if (!targetItem || actualSignedDelta === 0) return state;

      const actualAbsChange = Math.abs(actualSignedDelta);
      const restockCost = type === 'in' ? Math.round(actualAbsChange * (Number(targetItem.unitCost) || 0)) : 0;
      const cfId = restockCost > 0 ? `cf-stk-${Date.now().toString(36)}` : null;

      const movement = {
        id: `stklog-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        itemId: targetItem.id,
        itemName: targetItem.name,
        unit: targetItem.unit,
        type,
        delta: actualSignedDelta,
        resultingQty: targetItem.quantity,
        actor: clampText(payload.actor, 80) || 'Manager',
        note: clampText(payload.note, 240) || (type === 'out' ? 'Manual stock out / wastage' : 'Supplier stock delivery'),
        manual: true,
        cashflowId: cfId,
        restockCost,
        at: nowIso,
      };

      const nextLedger = restockCost > 0
        ? { ...state.ledger, stockSpendTotal: (state.ledger.stockSpendTotal || 0) + restockCost }
        : state.ledger;

      const nextCashflowLog = restockCost > 0
        ? [
            {
              id: cfId,
              type: 'outflow',
              checkNumber: 'STOCK-IN',
              orderNumber: 'RESTOCK',
              tableCode: 'STOCK',
              guestName: targetItem.name,
              paymentMethod: 'Inventory',
              amount: restockCost,
              actor: payload.actor || 'Manager',
              note: `Stock In +${actualAbsChange} ${targetItem.unit} (${movement.note})`,
              at: nowIso,
            },
            ...(state.cashflowLog || []),
          ].slice(0, 120)
        : state.cashflowLog || [];

      return stamp(state, {
        stock: nextStock,
        stockLog: [movement, ...(state.stockLog || [])].slice(0, 120),
        ledger: nextLedger,
        cashflowLog: nextCashflowLog,
        lastEvent: {
          type: type === 'out' ? 'stock_out' : 'stock_in',
          itemName: targetItem.name,
          delta: actualSignedDelta,
          at: Date.now(),
        },
      });
    }

    // Undo / Delete a manual stock log entry (reverses quantity & any linked restock spend)
    case 'undo_stock_log': {
      const entry = (state.stockLog || []).find((l) => l.id === payload.logId);
      if (!entry || entry.type === 'waste' || entry.type === 'auto' || entry.manual === false) return state;

      const nextStock = (state.stock || []).map((stk) => {
        if (stk.id !== entry.itemId) return stk;
        const reverted = Math.max(0, Number((stk.quantity - Number(entry.delta || 0)).toFixed(2)));
        return { ...stk, quantity: reverted, updatedAt: new Date().toISOString() };
      });

      const nextLog = (state.stockLog || []).filter((l) => l.id !== payload.logId);
      const spendToReverse = Number(entry.restockCost) || 0;
      const nextLedger = spendToReverse > 0
        ? { ...state.ledger, stockSpendTotal: Math.max(0, (state.ledger.stockSpendTotal || 0) - spendToReverse) }
        : state.ledger;
      const nextCashflow = entry.cashflowId
        ? (state.cashflowLog || []).filter((c) => c.id !== entry.cashflowId)
        : (state.cashflowLog || []);

      return stamp(state, {
        stock: nextStock,
        stockLog: nextLog,
        ledger: nextLedger,
        cashflowLog: nextCashflow,
        lastEvent: { type: 'stock_undone', itemName: entry.itemName, at: Date.now() },
      });
    }

    case 'add_stock_item': {
      const cleanName = clampText(payload.name, 120);
      if (!cleanName) return state;
      if ((state.stock || []).some((s) => s.name.toLowerCase() === cleanName.toLowerCase())) {
        return state;
      }
      const nowIso = new Date().toISOString();
      const rawQty = Number(payload.quantity);
      const qty = Number.isFinite(rawQty) ? Math.max(0, Math.min(100000, Number(rawQty.toFixed(2)))) : 0;
      const rawCost = Number(payload.unitCost);
      const cost = Number.isFinite(rawCost) ? Math.max(0, Math.min(1000000, Math.round(rawCost))) : 0;
      const rawMin = Number(payload.minLevel);
      const minLevel = Number.isFinite(rawMin) ? Math.max(1, Math.min(100000, Number(rawMin.toFixed(2)))) : 5;
      const newItem = {
        id: `stk-${Date.now().toString(36)}`,
        name: cleanName,
        category: clampText(payload.category, 60) || 'Coffee & Beans',
        quantity: qty,
        unit: clampText(payload.unit, 24) || 'pcs',
        minLevel,
        unitCost: cost,
        updatedAt: nowIso,
      };
      const nextLog = qty > 0
        ? [
            {
              id: `stklog-${Date.now().toString(36)}`,
              itemId: newItem.id,
              itemName: newItem.name,
              unit: newItem.unit,
              type: 'in',
              delta: qty,
              resultingQty: qty,
              actor: payload.actor || 'Manager',
              note: 'New inventory SKU added',
              manual: true,
              restockCost: 0,
              at: nowIso,
            },
            ...(state.stockLog || []),
          ].slice(0, 120)
        : state.stockLog || [];
      return stamp(state, {
        stock: [newItem, ...(state.stock || [])],
        stockLog: nextLog,
        lastEvent: { type: 'stock_added', itemName: newItem.name, at: Date.now() },
      });
    }

    case 'send_comp': {
      const guest = state.guests.find((g) => g.id === payload.guestId);
      if (!guest || !guest.seatedTable) return state;
      const nowIso = new Date().toISOString();
      const nextGuests = state.guests.map((g) =>
        g.id === payload.guestId
          ? {
              ...g,
              compSentCount: (g.compSentCount || 0) + 1,
              note: `Complimentary pastry sent. ${g.note}`,
            }
          : g
      );
      const nextTables = state.tables.map((t) =>
        t.tableNumber === guest.seatedTable
          ? { ...t, compItems: [...(t.compItems || []), '1× Complimentary Cardamom Swirl (Comp)'] }
          : t
      );
      // Deduct 1 pastry from inventory if available and record an auto comp movement
      let nextStock = state.stock;
      let nextStockLog = state.stockLog || [];
      const pastryItem = (state.stock || []).find((s) => s.id === 'stk-pastry');
      if (pastryItem && pastryItem.quantity > 0) {
        const nextQty = Math.max(0, Number((pastryItem.quantity - 1).toFixed(2)));
        nextStock = state.stock.map((s) => (s.id === 'stk-pastry' ? { ...s, quantity: nextQty, updatedAt: nowIso } : s));
        nextStockLog = [
          {
            id: `stklog-comp-${Date.now().toString(36)}`,
            itemId: 'stk-pastry',
            itemName: pastryItem.name,
            unit: pastryItem.unit,
            type: 'auto',
            delta: -1,
            resultingQty: nextQty,
            actor: 'Owner · Hospitality Comp',
            note: `Comp pastry for ${guest.name} (${formatTableCode(guest.seatedTable)})`,
            manual: false,
            at: nowIso,
          },
          ...nextStockLog,
        ].slice(0, 120);
      }
      return stamp(state, {
        guests: nextGuests,
        tables: nextTables,
        stock: nextStock,
        stockLog: nextStockLog,
        lastEvent: { type: 'comp_sent', guestName: guest.name, tableNumber: guest.seatedTable, at: Date.now() },
      });
    }

    case 'apply_vip_discount': {
      const guest = state.guests.find((g) => g.id === payload.guestId);
      if (!guest || !guest.seatedTable) return state;
      const nextActive = !guest.vipDiscountActive;
      const nextGuests = state.guests.map((g) =>
        g.id === payload.guestId
          ? {
              ...g,
              vipDiscountActive: nextActive,
              note: nextActive
                ? (g.note.includes('10% VIP discount') ? g.note : `10% VIP table discount active. ${g.note}`)
                : g.note,
            }
          : g
      );
      const nextTables = state.tables.map((t) =>
        t.tableNumber === guest.seatedTable
          ? { ...t, discountPct: nextActive ? 10 : 0 }
          : t
      );
      return stamp(state, {
        guests: nextGuests,
        tables: nextTables,
        lastEvent: { type: 'vip_discount', guestName: guest.name, tableNumber: guest.seatedTable, active: nextActive, at: Date.now() },
      });
    }

    case 'create_reservation': {
      const date = clampText(payload.date, 20);
      const time = clampText(payload.time, 24);
      const guestName = clampText(payload.guestName || payload.name, 80);
      const phone = clampText(payload.phone, 32);
      if (!date || !time || !guestName || phone.replace(/\D/g, '').length < 7) return state;

      const requestedTable = normalizeReservationTableCode(payload.tableCode || payload.preferredTable || payload.table);
      const conflictCheck = findReservationConflict(state.reservations, { date, time, tableCode: requestedTable });
      if (conflictCheck.conflict) {
        const err = new Error(conflictCheck.message);
        err.status = 409;
        throw err;
      }

      const rawCode = clampText(payload.code, 24).toUpperCase();
      const code = /^BH-[A-Z0-9]{3,12}$/.test(rawCode)
        ? rawCode
        : `BH-${Math.floor(1000 + Math.random() * 9000)}`;
      const existing = (state.reservations || []).find((r) => String(r.code).toUpperCase() === code);
      if (existing) return state;

      const nowIso = new Date().toISOString();
      const guestsCount = Math.max(1, Math.min(12, Number(payload.guestsCount || String(payload.guests || '2').match(/\d+/)?.[0]) || 2));
      const zone = clampText(payload.zone, 40) || 'Any Spot';
      const assignedTable = conflictCheck.assignedTable || requestedTable || 'T1';
      const preferredTableLabel = clampText(payload.preferredTable, 60) || assignedTable;
      const note = clampText(payload.note, 300);

      const record = {
        code,
        guestName,
        phone,
        date,
        time,
        guestsCount,
        guests: guestsCount === 1 ? '1 guest' : `${guestsCount} guests`,
        zone,
        tableCode: assignedTable,
        preferredTable: preferredTableLabel,
        table: preferredTableLabel,
        note,
        status: 'confirmed',
        depositAmount: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      return stamp(state, {
        reservations: [record, ...(state.reservations || [])].slice(0, 200),
        lastEvent: { type: 'reservation_created', code, tableCode: assignedTable, date, time, at: Date.now() },
      });
    }

    case 'update_reservation': {
      const targetCode = clampText(payload.code, 24).toUpperCase();
      if (!targetCode) return state;
      const existing = (state.reservations || []).find((r) => String(r.code).toUpperCase() === targetCode);
      if (!existing) return state;

      const date = clampText(payload.date, 20) || existing.date;
      const time = clampText(payload.time, 24) || existing.time;
      const guestName = clampText(payload.guestName || payload.name, 80) || existing.guestName;
      const phone = clampText(payload.phone, 32) || existing.phone;
      const requestedTable = normalizeReservationTableCode(payload.tableCode || payload.preferredTable || payload.table);
      const conflictCheck = findReservationConflict(state.reservations, {
        date,
        time,
        tableCode: requestedTable,
        excludeCode: targetCode,
      });
      if (conflictCheck.conflict) {
        const err = new Error(conflictCheck.message);
        err.status = 409;
        throw err;
      }

      const nowIso = new Date().toISOString();
      const guestsCount = Math.max(1, Math.min(12, Number(payload.guestsCount || String(payload.guests || existing.guestsCount || 2).match(/\d+/)?.[0]) || 2));
      const zone = clampText(payload.zone, 40) || existing.zone || 'Any Spot';
      const assignedTable = conflictCheck.assignedTable || requestedTable || existing.tableCode || 'T1';
      const preferredTableLabel = clampText(payload.preferredTable, 60) || assignedTable;
      const note = payload.note !== undefined ? clampText(payload.note, 300) : (existing.note || '');

      const nextReservations = (state.reservations || []).map((r) => {
        if (String(r.code).toUpperCase() !== targetCode) return r;
        return {
          ...r,
          guestName,
          phone,
          date,
          time,
          guestsCount,
          guests: guestsCount === 1 ? '1 guest' : `${guestsCount} guests`,
          zone,
          tableCode: assignedTable,
          preferredTable: preferredTableLabel,
          table: preferredTableLabel,
          note,
          status: 'confirmed',
          cancelledAt: null,
          updatedAt: nowIso,
        };
      });

      return stamp(state, {
        reservations: nextReservations,
        lastEvent: { type: 'reservation_updated', code: targetCode, tableCode: assignedTable, date, time, at: Date.now() },
      });
    }

    case 'cancel_reservation': {
      const targetCode = clampText(payload.code, 24).toUpperCase();
      if (!targetCode) return state;
      let matched = false;
      const nowIso = new Date().toISOString();
      const nextReservations = (state.reservations || []).map((r) => {
        if (String(r.code).toUpperCase() !== targetCode) return r;
        if (r.status === 'cancelled') return r;
        matched = true;
        return { ...r, status: 'cancelled', cancelledAt: nowIso, updatedAt: nowIso };
      });
      if (!matched) return state;
      return stamp(state, {
        reservations: nextReservations,
        lastEvent: { type: 'reservation_cancelled', code: targetCode, at: Date.now() },
      });
    }

    case 'seat_reservation': {
      const targetCode = clampText(payload.code, 24).toUpperCase();
      if (!targetCode) return state;
      const target = (state.reservations || []).find((r) => String(r.code).toUpperCase() === targetCode);
      if (!target || target.status === 'cancelled' || target.status === 'completed') return state;
      const nowIso = new Date().toISOString();
      const tCode = normalizeReservationTableCode(payload.tableCode || target.tableCode || target.preferredTable || target.table);
      const tableNum = Number(String(tCode).replace(/\D/g, '')) || 0;

      const nextReservations = (state.reservations || []).map((r) => (
        String(r.code).toUpperCase() === targetCode
          ? { ...r, status: 'seated', tableCode: tCode || r.tableCode, seatedAt: nowIso, updatedAt: nowIso }
          : r
      ));

      const nextTables = tableNum >= 1 && tableNum <= 12
        ? state.tables.map((t) => (
            t.tableNumber === tableNum
              ? {
                  ...t,
                  occupied: true,
                  tableSessionId: t.tableSessionId || `TAB-${formatTableCode(tableNum)}-${Date.now().toString(36)}`,
                  guestName: target.guestName || t.guestName || `Table ${formatTableCode(tableNum)} Guest`,
                  guestPhone: target.phone || t.guestPhone || '',
                  guestCount: Math.max(t.guestCount || 0, Number(target.guestsCount) || 2),
                  seatedAt: t.seatedAt || nowIso,
                }
              : t
          ))
        : state.tables;

      return stamp(state, {
        reservations: nextReservations,
        tables: nextTables,
        lastEvent: { type: 'reservation_seated', code: targetCode, tableNumber: tableNum, at: Date.now() },
      });
    }

    case 'complete_reservation': {
      const targetCode = clampText(payload.code, 24).toUpperCase();
      if (!targetCode) return state;
      let matched = false;
      const nowIso = new Date().toISOString();
      const nextReservations = (state.reservations || []).map((r) => {
        if (String(r.code).toUpperCase() !== targetCode) return r;
        if (r.status === 'completed' || r.status === 'cancelled') return r;
        matched = true;
        return { ...r, status: 'completed', completedAt: nowIso, updatedAt: nowIso };
      });
      if (!matched) return state;
      return stamp(state, {
        reservations: nextReservations,
        lastEvent: { type: 'reservation_completed', code: targetCode, at: Date.now() },
      });
    }

    case 'clear_shift': {
      const fresh = buildCleanSlateState();
      return {
        ...fresh,
        revision: (Number(state.revision) || 1) + 1,
        lastEvent: { type: 'shift_cleared', at: Date.now() },
      };
    }

    default:
      return state;
  }
}

export function getComputedPosMetrics(rawState) {
  const state = ensureValidPosState(rawState);
  const tableSummaries = state.tables.map((t) => getTableSummary(state, t));
  const occupiedTables = tableSummaries.filter((t) => t.occupied);
  const openTables = tableSummaries.filter((t) => !t.occupied);
  const alertTables = tableSummaries.filter((t) => t.isAlert);
  const billRequestTables = tableSummaries.filter((t) => t.statusKey === 'bill');
  const waiterCallTables = tableSummaries.filter((t) => t.statusKey === 'waiter');

  const validOrders = state.orders.filter((o) => normalizeOrderStatus(o.orderStatus || o.status, o.stage) !== 'CANCELLED');
  const sortedOrders = [...validOrders].sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });

  const pendingNfcOrders = sortedOrders.filter((o) => normalizeOrderStatus(o.orderStatus || o.status, o.stage) === 'PENDING');
  const preparingOrders = sortedOrders.filter((o) => normalizeOrderStatus(o.orderStatus || o.status, o.stage) === 'PREPARING');
  const readyOrders = sortedOrders.filter((o) => normalizeOrderStatus(o.orderStatus || o.status, o.stage) === 'READY');
  const servedOrders = sortedOrders.filter((o) => normalizeOrderStatus(o.orderStatus || o.status, o.stage) === 'SERVED');

  // Active KOT Kitchen Tickets = strictly KOT-fired PREPARING + READY orders (never unapproved PENDING NFC orders!)
  const activeKotTickets = sortedOrders.filter((o) => {
    const st = normalizeOrderStatus(o.orderStatus || o.status, o.stage);
    return o.kotFired && (st === 'PREPARING' || st === 'READY');
  });

  const activeQueueOrders = [...pendingNfcOrders, ...preparingOrders, ...readyOrders];

  let totalDrinkCount = 0;
  let totalBakeCount = 0;
  validOrders.forEach((o) => {
    (o.items || []).forEach((item) => {
      const qty = Number(item.quantity) || 1;
      if (item.isDrink ?? isDrinkItem(item.name)) totalDrinkCount += qty;
      else totalBakeCount += qty;
    });
  });

  const openBillsTables = tableSummaries.filter((t) => t.netSubtotal > 0);
  const openBillsTotal = openBillsTables.reduce((sum, t) => sum + t.netSubtotal, 0);

  const cashCollected = state.ledger?.cashCollected || 0;
  const cardCollected = state.ledger?.cardCollected || 0;
  const qrCollected = state.ledger?.qrCollected || 0;
  const settledCashFlow = cashCollected + cardCollected + qrCollected;
  const stockSpendTotal = state.ledger?.stockSpendTotal || 0;
  const netCashFlow = settledCashFlow - stockSpendTotal;
  const grossShiftSales = settledCashFlow + openBillsTotal;

  const totalOrdersCount = validOrders.length;
  const avgOrderValue = totalOrdersCount > 0 ? Math.round(grossShiftSales / totalOrdersCount) : 0;

  const mixTotal = totalDrinkCount + totalBakeCount;
  const drinkSharePct = mixTotal > 0 ? Math.round((totalDrinkCount / mixTotal) * 100) : 0;
  const bakeSharePct = mixTotal > 0 ? 100 - drinkSharePct : 0;

  const stockItems = state.stock || [];
  const lowStockItems = stockItems.filter((s) => s.quantity <= s.minLevel);
  const stockInToday = (state.stockLog || []).filter((l) => l.type === 'in').length;
  const stockOutToday = (state.stockLog || []).filter((l) => l.type === 'out' || l.type === 'auto' || l.type === 'waste').length;
  const totalInventoryValue = stockItems.reduce(
    (sum, s) => sum + Math.round((Number(s.quantity) || 0) * (Number(s.unitCost) || 0)),
    0
  );

  const allReservations = Array.isArray(state.reservations) ? state.reservations : [];
  const activeReservations = allReservations.filter((r) => {
    const st = String(r?.status || 'confirmed').toLowerCase();
    return st === 'confirmed' || st === 'seated';
  });

  return {
    tableSummaries,
    sortedOrders,
    allReservations,
    activeReservations,
    activeReservationsCount: activeReservations.length,
    occupiedCount: occupiedTables.length,
    openCount: openTables.length,
    alertCount: alertTables.length,
    billRequestCount: billRequestTables.length,
    waiterCallCount: waiterCallTables.length,
    pendingNfcOrders,
    queuedOrders: pendingNfcOrders,
    awaitingApprovalCount: pendingNfcOrders.length,
    preparingOrders,
    brewingOrders: preparingOrders,
    readyOrders,
    servedOrders,
    activeKotTickets,
    activeKitchenOrders: activeQueueOrders,
    openBillsCount: openBillsTables.length,
    openBillsTotal,
    cashCollected,
    cardCollected,
    qrCollected,
    settledCashFlow,
    stockSpendTotal,
    netCashFlow,
    grossShiftSales,
    totalOrdersCount,
    avgOrderValue,
    drinkSharePct,
    bakeSharePct,
    stockItems,
    lowStockItems,
    stockInToday,
    stockOutToday,
    totalInventoryValue,
    settledChecksCount: (state.settledChecks || []).filter((c) => !c.voided).length,
  };
}
