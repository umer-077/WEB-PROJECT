import { DEFAULT_TIME_SLOTS, FALLBACK_TABLES, buildFallbackMenu } from './defaultMenu.js';
import { computeAuthoritativeLine } from '../../lib/menuCatalog.js';
import { getPosState, stageToCustomerStatus } from './posStore.js';

function canonicalPhoneDigits(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0092') && digits.length >= 13) return `92${digits.slice(4)}`;
  if (digits.startsWith('92') && digits.length === 12) return digits;
  if (digits.startsWith('03') && digits.length === 11) return `92${digits.slice(1)}`;
  if (digits.startsWith('0') && digits.length >= 10 && digits.length <= 11) return `92${digits.slice(1)}`;
  return digits;
}

const STORAGE_KEY = 'brew-house-live-crm-v3';
const SESSION_USER_KEY = 'brew-house-demo-staff-user';
const CHANNEL_NAME = 'brew-house-live-crm-sync';

const DEMO_USERS = {
  'owner@brewhouse.local': { id: 'u-owner', name: 'Umer Aqeel (Owner)', email: 'owner@brewhouse.local', role: 'owner' },
  'manager@brewhouse.local': { id: 'u-manager', name: 'Ayesha Tariq (Manager)', email: 'manager@brewhouse.local', role: 'manager' },
  'cashier@brewhouse.local': { id: 'u-cashier', name: 'Bilal Ahmed (Cashier)', email: 'cashier@brewhouse.local', role: 'cashier' },
  'kitchen@brewhouse.local': { id: 'u-kitchen', name: 'Hamza Barista (Kitchen)', email: 'kitchen@brewhouse.local', role: 'kitchen' },
};

function todayIso(offsetMinutes = 0) {
  return new Date(Date.now() - offsetMinutes * 60000).toISOString();
}

function todayDateStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function createSeedState() {
  const catalog = buildFallbackMenu(5, 't5r8e1');
  const today = todayDateStr();
  const orders = [
    {
      id: 'ord-1001',
      orderNumber: 'BH-1001',
      tableNumber: 2,
      customerName: 'Ayesha Khan',
      phone: '0300-4411220',
      status: 'served',
      paymentMethod: 'raast',
      paymentStatus: 'paid',
      subtotal: 1650,
      tax: 83,
      total: 1733,
      orderNote: 'Oat milk for Iced Latte',
      createdAt: todayIso(95),
      items: [
        { id: 'item-iced-coffee-0', name: 'Iced Latte', quantity: 2, unitPrice: 600, price: 600, categoryName: 'Iced coffee' },
        { id: 'item-hot-coffee-0', name: 'Espresso', quantity: 1, unitPrice: 450, price: 450, categoryName: 'Hot coffee' },
      ],
    },
    {
      id: 'ord-1002',
      orderNumber: 'BH-1002',
      tableNumber: 4,
      customerName: 'Hamza Raza',
      phone: '0321-8899114',
      status: 'ready',
      paymentMethod: 'card',
      paymentStatus: 'paid',
      subtotal: 1920,
      tax: 96,
      total: 2016,
      orderNote: 'Extra hot flat white',
      createdAt: todayIso(34),
      items: [
        { id: 'item-milk-based-coffee-2', name: 'Flat White', quantity: 2, unitPrice: 600, price: 600, categoryName: 'Milk based coffee' },
        { id: 'item-specialty-coffee-1', name: 'Vienna Coffee', quantity: 1, unitPrice: 720, price: 720, categoryName: 'Specialty coffee' },
      ],
    },
    {
      id: 'ord-1003',
      orderNumber: 'BH-1003',
      tableNumber: 5,
      customerName: 'Zainab Malik',
      phone: '0333-5522190',
      status: 'preparing',
      paymentMethod: 'cash',
      paymentStatus: 'unpaid',
      subtotal: 1840,
      tax: 294,
      total: 2134,
      orderNote: 'Warm croissants on the side',
      createdAt: todayIso(11),
      items: [
        { id: 'item-milk-based-coffee-0', name: 'Latte', quantity: 2, unitPrice: 620, price: 620, categoryName: 'Milk based coffee' },
        { id: 'item-iced-coffee-0', name: 'Iced Latte', quantity: 1, unitPrice: 600, price: 600, categoryName: 'Iced coffee' },
      ],
    },
    {
      id: 'ord-1004',
      orderNumber: 'BH-1004',
      tableNumber: null,
      customerName: 'Saad Mahmood (Walk-in)',
      phone: '0301-7766431',
      status: 'served',
      paymentMethod: 'cash',
      paymentStatus: 'paid',
      subtotal: 1170,
      tax: 187,
      total: 1357,
      orderNote: 'Takeaway cup',
      createdAt: todayIso(58),
      items: [
        { id: 'item-hot-coffee-1', name: 'Americano', quantity: 1, unitPrice: 480, price: 480, categoryName: 'Hot coffee' },
        { id: 'item-specialty-coffee-0', name: 'Irish Coffee', quantity: 1, unitPrice: 690, price: 690, categoryName: 'Specialty coffee' },
      ],
    },
    {
      id: 'ord-1005',
      orderNumber: 'BH-1005',
      tableNumber: 8,
      customerName: 'Sana & Friends',
      phone: '0345-1109283',
      status: 'received',
      paymentMethod: 'raast',
      paymentStatus: 'unpaid',
      subtotal: 1990,
      tax: 100,
      total: 2090,
      orderNote: 'Split tab at table',
      createdAt: todayIso(4),
      items: [
        { id: 'item-sandwiches-and-toast-chicken-club-sandwich', name: 'Chicken Club Sandwich', quantity: 1, unitPrice: 790, price: 790, categoryName: 'Sandwiches & Toast' },
        { id: 'item-iced-coffee-iced-latte', name: 'Iced Latte', quantity: 2, unitPrice: 600, price: 600, categoryName: 'Iced Coffee' },
      ],
    },
  ];

  const tables = FALLBACK_TABLES.map((t) => ({
    ...t,
    id: `tbl-${t.tableNumber}`,
    occupied: t.tableNumber === 5 || t.tableNumber === 8,
    currentCustomerName: t.tableNumber === 5 ? 'Zainab Malik' : t.tableNumber === 8 ? 'Sana & Friends' : '',
    currentCustomerPhone: t.tableNumber === 5 ? '0333-5522190' : t.tableNumber === 8 ? '0345-1109283' : '',
    currentGuests: t.tableNumber === 5 ? 3 : t.tableNumber === 8 ? 4 : 0,
    seatedAt: t.tableNumber === 5 ? todayIso(18) : t.tableNumber === 8 ? todayIso(6) : null,
  }));

  const reservations = [
    { id: 'res-1', bookingCode: 'RES-4182', name: 'Farhan Siddiqui', phone: '0300-9988123', date: today, time: '06:00 PM', guests: 4, area: 'window', preferredTable: 3, status: 'confirmed', note: 'Window corner for team coffee' },
    { id: 'res-2', bookingCode: 'RES-5290', name: 'Hira Naveed', phone: '0322-4455678', date: today, time: '07:30 PM', guests: 6, area: 'outdoor', preferredTable: 9, status: 'pending', note: 'Birthday meetup' },
  ];

  const customers = [
    { id: 'cust-1', name: 'Ayesha Khan', phone: '0300-4411220', visitCount: 7, totalSpend: 11420, favoriteItems: ['Iced Latte', 'Espresso'], tags: ['VIP', 'Oat Milk'], notes: 'Prefers window table #2 with power outlet.', lastVisit: todayIso(95) },
    { id: 'cust-2', name: 'Hamza Raza', phone: '0321-8899114', visitCount: 5, totalSpend: 8940, favoriteItems: ['Flat White', 'Vienna Coffee'], tags: ['Regular', 'Card'], notes: 'Always asks for extra-hot micro-foam.', lastVisit: todayIso(34) },
    { id: 'cust-3', name: 'Zainab Malik', phone: '0333-5522190', visitCount: 4, totalSpend: 6850, favoriteItems: ['Latte', 'Iced Latte'], tags: ['Group Regular'], notes: 'Usually books Table #5 with coworkers.', lastVisit: todayIso(11) },
    { id: 'cust-4', name: 'Saad Mahmood', phone: '0301-7766431', visitCount: 3, totalSpend: 3980, favoriteItems: ['Americano', 'Irish Coffee'], tags: ['Morning Walk-in'], notes: 'Quick takeaway coffee before office.', lastVisit: todayIso(58) },
    { id: 'cust-5', name: 'Sana & Friends', phone: '0345-1109283', visitCount: 2, totalSpend: 4820, favoriteItems: ['Chicken Club Sandwich', 'Iced Latte'], tags: ['Raast QR'], notes: 'Loves shared table tab.', lastVisit: todayIso(4) },
  ];

  const settings = {
    cafeName: 'Brew House',
    currency: 'Rs',
    taxRate: 0.05,
    taxPercentage: 5,
    cashTaxRate: 0.16,
    cashTaxPercentage: 16,
    logoUrl: '',
    wifiName: 'BrewHouse_Guest_5G',
    wifiPassword: 'FreshBeans2026',
    googlePlaceId: 'ChIJN1t_tDeuEmsRUsoyG83frY4',
    raastAccount: '0300-4128901',
    raastName: 'Brew House Cafe Lahore',
    address: 'MM Alam Road, Gulberg III, Lahore',
    phone: '+92 300 4128901',
    openingHours: { mon: { open: '08:00', close: '23:30', closed: false } },
  };

  return {
    categories: catalog.categories,
    items: catalog.items,
    tables,
    orders,
    reservations,
    customers,
    serviceRequests: [],
    feedback: [
      { id: 'fb-1', customerName: 'Ayesha Khan', tableNumber: 2, orderNumber: 'BH-1001', rating: 5, comment: 'QR menu + Free Wi-Fi password right on screen made ordering effortless!', status: 'new', createdAt: todayIso(65) },
    ],
    settings,
    nextOrderSeq: 1006,
  };
}

let memoryState = null;
let memoryUser = null;

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.tables) && Array.isArray(parsed.orders)) {
        memoryState = parsed;
        return parsed;
      }
    }
  } catch { /* ignore */ }
  if (memoryState) return memoryState;
  const seed = createSeedState();
  saveState(seed);
  return seed;
}

function saveState(state) {
  memoryState = state;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(CHANNEL_NAME);
      ch.postMessage({ type: 'crm:sync', ts: Date.now() });
      ch.close();
    }
  } catch { /* ignore */ }
}

function getDemoUser() {
  try {
    const stored = JSON.parse(localStorage.getItem(SESSION_USER_KEY) || 'null');
    if (stored) {
      memoryUser = stored;
      return stored;
    }
  } catch { /* ignore */ }
  return memoryUser;
}

function setDemoUser(user) {
  memoryUser = user || null;
  try {
    if (user) localStorage.setItem(SESSION_USER_KEY, JSON.stringify(user));
    else localStorage.removeItem(SESSION_USER_KEY);
  } catch { /* ignore */ }
}

function decorateTables(state) {
  const today = todayDateStr();
  let freeCount = 0;
  let occupiedCount = 0;
  let reservedCount = 0;
  let attentionCount = 0;
  let totalPeopleSeated = 0;
  let unpaidBillTotal = 0;

  const tables = state.tables.map((t) => {
    const tableOrders = state.orders.filter(
      (o) => Number(o.tableNumber) === Number(t.tableNumber) && String(o.status).toLowerCase() !== 'cancelled',
    );
    const unpaidOrders = tableOrders.filter((o) => o.paymentStatus !== 'paid');
    const unpaidTotal = unpaidOrders.reduce((s, o) => s + Number(o.total || 0), 0);
    unpaidBillTotal += unpaidTotal;
    const openAlerts = state.serviceRequests.filter(
      (r) => Number(r.tableNumber) === Number(t.tableNumber) && r.status !== 'acknowledged',
    );
    const activeRes = state.reservations.find(
      (r) => r.date === today && Number(r.preferredTable) === Number(t.tableNumber) && ['pending', 'confirmed'].includes(r.status),
    );
    const hasActiveOrder = tableOrders.some((o) => ['received', 'new', 'preparing', 'ready'].includes(String(o.status).toLowerCase())) || unpaidTotal > 0;
    const occupied = Boolean(t.occupied || hasActiveOrder);

    let status = 'available';
    if (t.active === false) status = 'disabled';
    else if (openAlerts.length > 0) status = 'attention';
    else if (occupied) status = 'occupied';
    else if (activeRes) status = 'reserved';

    if (status === 'available') freeCount += 1;
    if (status === 'occupied' || status === 'attention') {
      occupiedCount += 1;
      totalPeopleSeated += Number(t.currentGuests || 2);
    }
    if (status === 'reserved') reservedCount += 1;
    if (status === 'attention') attentionCount += 1;

    const activeItemsSummary = unpaidOrders
      .flatMap((o) => (o.items || []).map((i) => `${i.quantity}× ${i.name}`))
      .slice(0, 4)
      .join(', ');

    return {
      ...t,
      status,
      occupied,
      needsAttention: openAlerts.length > 0,
      openAlerts,
      unpaidTotal,
      activeItemsSummary,
      reservation: activeRes || null,
    };
  });

  const todayReservationsCount = state.reservations.filter((r) => r.date === today && r.status !== 'cancelled').length;

  return {
    tables,
    summary: {
      totalTables: tables.length,
      freeCount,
      occupiedCount,
      reservedCount,
      attentionCount,
      totalPeopleSeated,
      todayReservationsCount,
      unpaidBillTotal,
    },
  };
}

function buildAnalytics(state) {
  const validOrders = state.orders.filter((o) => String(o.status).toLowerCase() !== 'cancelled');
  const paidOrders = validOrders.filter((o) => o.paymentStatus === 'paid');
  const unpaidOrders = validOrders.filter((o) => o.paymentStatus !== 'paid');

  const cashSales = paidOrders.filter((o) => o.paymentMethod === 'cash').reduce((s, o) => s + Number(o.total || 0), 0);
  const cardSales = paidOrders.filter((o) => o.paymentMethod === 'card').reduce((s, o) => s + Number(o.total || 0), 0);
  const raastSales = paidOrders.filter((o) => ['raast', 'digital', 'jazzcash', 'easypaisa'].includes(o.paymentMethod)).reduce((s, o) => s + Number(o.total || 0), 0);
  const totalCollected = cashSales + cardSales + raastSales;
  const totalBilled = validOrders.reduce((s, o) => s + Number(o.total || 0), 0);
  const unpaidTotal = unpaidOrders.reduce((s, o) => s + Number(o.total || 0), 0);
  const taxCollected = paidOrders.reduce((s, o) => s + Number(o.tax || 0), 0);

  const itemTotals = new Map();
  const catTotals = new Map();
  validOrders.forEach((o) => {
    (o.items || []).forEach((it) => {
      const qty = Number(it.quantity || 1);
      const rev = qty * Number(it.unitPrice || it.price || 0);
      const cur = itemTotals.get(it.name) || { name: it.name, quantity: 0, sales: 0 };
      cur.quantity += qty;
      cur.sales += rev;
      itemTotals.set(it.name, cur);

      const cat = it.categoryName || 'Specialty Coffee';
      catTotals.set(cat, (catTotals.get(cat) || 0) + rev);
    });
  });

  const topItems = [...itemTotals.values()].sort((a, b) => b.sales - a.sales).slice(0, 6);
  const salesByCategory = [...catTotals.entries()].map(([category, sales]) => ({ category, sales })).sort((a, b) => b.sales - a.sales);
  const today = todayDateStr();

  return {
    summary: {
      sales: totalCollected,
      todaySales: totalCollected,
      totalBilled,
      unpaidTotal,
      cashSales,
      cardSales,
      raastSales,
      taxCollected,
      orderCount: validOrders.length,
      paidCount: paidOrders.length,
      unpaidCount: unpaidOrders.length,
      averageOrderValue: validOrders.length ? Math.round(totalBilled / validOrders.length) : 0,
      reservationCount: state.reservations.filter((r) => r.date === today && r.status !== 'cancelled').length,
      newCustomers: state.customers.filter((c) => Number(c.visitCount || 1) <= 1).length,
      returningCustomers: state.customers.filter((c) => Number(c.visitCount || 1) > 1).length,
    },
    topItems,
    salesByCategory,
    salesOverTime: [
      { date: todayIso(4 * 1440), sales: Math.max(4200, Math.round(totalBilled * 0.72)) },
      { date: todayIso(3 * 1440), sales: Math.max(5400, Math.round(totalBilled * 0.85)) },
      { date: todayIso(2 * 1440), sales: Math.max(6100, Math.round(totalBilled * 0.91)) },
      { date: todayIso(1 * 1440), sales: Math.max(5800, Math.round(totalBilled * 0.88)) },
      { date: new Date().toISOString(), sales: totalBilled },
    ],
    busiestHours: [
      { hour: '09:00 AM', orders: 4, sales: 4820 },
      { hour: '01:00 PM', orders: 6, sales: 7450 },
      { hour: '06:00 PM', orders: Math.max(5, validOrders.length), sales: totalBilled },
    ],
    customerMix: {
      firstTimeCustomers: state.customers.filter((c) => Number(c.visitCount || 1) <= 1).length,
      returningCustomers: state.customers.filter((c) => Number(c.visitCount || 1) > 1).length,
    },
  };
}

function upsertCustomer(state, { name, phone, total, items }) {
  const cleanName = String(name || '').trim() || 'Walk-in Guest';
  const cleanPhone = String(phone || '').trim();
  const itemNames = (items || []).map((i) => i.name).filter(Boolean);
  let existing = state.customers.find(
    (c) => (cleanPhone && c.phone === cleanPhone) || c.name.toLowerCase() === cleanName.toLowerCase(),
  );
  if (existing) {
    existing.visitCount = Number(existing.visitCount || 0) + 1;
    existing.totalSpend = Number(existing.totalSpend || 0) + Number(total || 0);
    existing.lastVisit = new Date().toISOString();
    existing.favoriteItems = [...new Set([...itemNames, ...(existing.favoriteItems || [])])].slice(0, 4);
  } else {
    state.customers.unshift({
      id: `cust-${Date.now()}`,
      name: cleanName,
      phone: cleanPhone || '—',
      visitCount: 1,
      totalSpend: Number(total || 0),
      favoriteItems: itemNames.slice(0, 3),
      tags: ['New Guest'],
      notes: '',
      lastVisit: new Date().toISOString(),
    });
  }
}

export function subscribeDemoCrm(onChange) {
  const fire = () => onChange?.();
  let ch = null;
  if (typeof BroadcastChannel !== 'undefined') {
    ch = new BroadcastChannel(CHANNEL_NAME);
    ch.onmessage = fire;
  }
  const onStorage = (e) => {
    if (!e.key || e.key === STORAGE_KEY) fire();
  };
  const onVis = () => {
    if (document.visibilityState === 'visible') fire();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
    window.addEventListener('focus', fire);
    document.addEventListener('visibilitychange', onVis);
  }
  return () => {
    ch?.close();
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', fire);
      document.removeEventListener('visibilitychange', onVis);
    }
  };
}

export async function handleDemoCrmApi(rawPath, options = {}) {
  const method = String(options.method || 'GET').toUpperCase();
  const body = options.body || {};
  const url = new URL(rawPath.startsWith('/') ? rawPath : `/${rawPath}`, 'http://local.demo');
  const pathname = url.pathname.replace(/\/+$/, '');
  const state = loadState();

  // AUTH — never synthesize or approve unverified staff logins client-side
  if (pathname === '/api/auth/login' && method === 'POST') {
    const err = new Error('Invalid staff email or password. Access denied.');
    err.status = 401;
    err.demoFallback = true;
    throw err;
  }
  if (pathname === '/api/auth/me' && method === 'GET') {
    const user = getDemoUser();
    if (!user) {
      const err = new Error('Not signed in');
      err.status = 401;
      throw err;
    }
    return { user };
  }
  if (pathname === '/api/auth/logout' && method === 'POST') {
    setDemoUser(null);
    return { ok: true };
  }

  // SETTINGS
  if (pathname === '/api/settings' || pathname === '/api/settings/public' || pathname === '/api/public/settings') {
    if (method === 'PUT' || method === 'PATCH') {
      state.settings = { ...state.settings, ...body };
      saveState(state);
    }
    return { settings: state.settings, ...state.settings };
  }

  // MENU & CATEGORIES
  if (pathname === '/api/menu' && method === 'GET') {
    const tableNum = url.searchParams.get('table');
    const key = url.searchParams.get('k') || '';
    const allowUnified = url.searchParams.get('unified') === '1';
    if (tableNum) {
      const fallback = buildFallbackMenu(tableNum, key, { allowUnified });
      if (fallback.tableValid) {
        const tbl = state.tables.find((t) => Number(t.tableNumber) === Number(tableNum));
        if (tbl && tbl.active !== false) {
          tbl.lastTappedAt = new Date().toISOString();
          if (!tbl.occupied) {
            tbl.occupied = true;
            tbl.seatedAt = tbl.seatedAt || tbl.lastTappedAt;
            tbl.currentCustomerName = tbl.currentCustomerName || 'Browsing Menu (NFC/QR)';
            tbl.currentGuests = tbl.currentGuests || 2;
          }
          saveState(state);
        }
      }
      return {
        ...fallback,
        categories: fallback.categories,
        items: fallback.items,
        etaMinutes: 5,
        activeQueueCount: state.orders.filter((o) => ['received', 'preparing'].includes(o.status)).length,
      };
    }
    const freshMenu = buildFallbackMenu(5, 't5r8e1');
    return { categories: freshMenu.categories, items: freshMenu.items };
  }
  if (pathname === '/api/menu' && method === 'POST') {
    const item = { _id: `item-${Date.now()}`, available: true, ...body };
    state.items.unshift(item);
    saveState(state);
    return { item };
  }
  if (pathname.startsWith('/api/menu/') && (method === 'PATCH' || method === 'DELETE')) {
    const id = decodeURIComponent(pathname.split('/').pop());
    if (method === 'DELETE') state.items = state.items.filter((i) => String(i._id || i.id) !== id);
    else state.items = state.items.map((i) => (String(i._id || i.id) === id ? { ...i, ...body } : i));
    saveState(state);
    return { ok: true };
  }
  if (pathname === '/api/categories') {
    if (method === 'POST') {
      const cat = { _id: `cat-${Date.now()}`, available: true, ...body };
      state.categories.push(cat);
      saveState(state);
      return { category: cat };
    }
    return { categories: state.categories };
  }

  // TABLES
  if (pathname === '/api/tables' && method === 'GET') {
    return decorateTables(state);
  }
  if (pathname === '/api/tables' && method === 'POST') {
    const num = Number(body.tableNumber);
    const key = `t${num}${Math.random().toString(36).slice(2, 6)}`;
    state.tables.push({ id: `tbl-${num}`, tableNumber: num, nfcKey: key, seats: Number(body.seats || 4), area: body.area || 'indoor', active: true, occupied: false });
    saveState(state);
    return { ok: true };
  }
  if (pathname.startsWith('/api/tables/')) {
    const parts = pathname.split('/');
    const id = decodeURIComponent(parts[3] || '');
    const action = parts[4] || '';
    const tbl = state.tables.find((t) => String(t.id) === id || String(t.tableNumber) === id);
    if (tbl) {
      if (action === 'seat') {
        tbl.occupied = true;
        tbl.currentCustomerName = String(body.customerName || 'Walk-in Guest').trim();
        tbl.currentGuests = Number(body.guests || tbl.seats || 2);
        tbl.seatedAt = new Date().toISOString();
      } else if (action === 'clear') {
        tbl.occupied = false;
        tbl.currentCustomerName = '';
        tbl.currentGuests = 0;
        tbl.seatedAt = null;
        state.orders.forEach((o) => {
          if (Number(o.tableNumber) === Number(tbl.tableNumber)) {
            o.paymentStatus = 'paid';
            if (o.status !== 'cancelled') o.status = 'served';
          }
        });
        state.serviceRequests.forEach((r) => {
          if (Number(r.tableNumber) === Number(tbl.tableNumber)) r.status = 'acknowledged';
        });
      } else if (action === 'move') {
        const target = state.tables.find((t) => Number(t.tableNumber) === Number(body.targetTableNumber));
        if (target) {
          target.occupied = true;
          target.currentCustomerName = tbl.currentCustomerName;
          target.currentGuests = tbl.currentGuests;
          target.seatedAt = tbl.seatedAt || new Date().toISOString();
          state.orders.forEach((o) => {
            if (Number(o.tableNumber) === Number(tbl.tableNumber) && o.paymentStatus !== 'paid') {
              o.tableNumber = target.tableNumber;
            }
          });
          tbl.occupied = false;
          tbl.currentCustomerName = '';
          tbl.currentGuests = 0;
          tbl.seatedAt = null;
        }
      } else if (action === 'regenerate-key') {
        tbl.nfcKey = `t${tbl.tableNumber}${Math.random().toString(36).slice(2, 6)}`;
      } else if (method === 'PATCH') {
        Object.assign(tbl, body);
      } else if (method === 'DELETE') {
        state.tables = state.tables.filter((t) => t !== tbl);
      }
      saveState(state);
    }
    return { ok: true };
  }

  // ORDERS
  if (pathname === '/api/orders/table-tab' && method === 'GET') {
    const queryTable = Number(url.searchParams.get('table') || url.searchParams.get('tableNumber') || 0);
    const activeTable = queryTable || Number(typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('brew-house-table') : 0) || 5;
    const pos = getPosState();
    const orders = (pos.orders || [])
      .filter((o) => Number(o.tableNumber) === activeTable && !o.paid && String(o.stage || '').toLowerCase() !== 'cancelled' && String(o.status || '').toUpperCase() !== 'CANCELLED')
      .map((o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        customerName: o.guestName || o.customerName || 'Guest',
        status: o.status || o.orderStatus || 'received',
        paymentStatus: o.paid ? 'paid' : 'unpaid',
        total: Number(o.grandTotal ?? o.total ?? o.subtotal ?? 0),
        createdAt: o.createdAt,
        items: o.items || [],
      }));
    const grandTotal = orders.reduce((s, o) => s + Number(o.total || 0), 0);
    return { tableNumber: activeTable, orders, grandTotal };
  }
  if (pathname === '/api/orders' && method === 'GET') {
    return { orders: state.orders };
  }
  if (pathname === '/api/orders' && method === 'POST') {
    const seq = state.nextOrderSeq || 1006;
    state.nextOrderSeq = seq + 1;
    const pm = String(body.paymentMethod || 'counter').toLowerCase();
    const isCashPayment = pm === 'cash' || pm === 'counter' || pm === 'pay_at_counter';
    const rate = isCashPayment ? Number(state.settings.cashTaxPercentage ?? 16) : Number(state.settings.taxPercentage ?? 5);
    const items = (body.items || []).map((line) => {
      const priced = computeAuthoritativeLine(line);
      const catalogMatch = state.items.find((i) => String(i._id || i.id) === String(line.id));
      return {
        id: priced.id || line.id,
        name: priced.name || line.name || catalogMatch?.name || 'Specialty Drink',
        quantity: priced.quantity,
        unitPrice: priced.unitPrice,
        price: priced.unitPrice,
        categoryName: catalogMatch?.categoryName || 'Specialty coffee',
        options: priced.options,
        itemNote: line.itemNote || '',
      };
    });
    const subtotal = items.reduce((s, i) => s + i.unitPrice * i.quantity, 0);
    const tax = Math.round((subtotal * rate) / 100);
    const total = subtotal + tax;
    const rawTable = body.tableNumber !== undefined
      ? body.tableNumber
      : (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('brew-house-table') : null);
    const tableNumber = rawTable ? Number(rawTable) : null;
    const order = {
      id: `ord-${seq}`,
      orderNumber: `BH-${seq}`,
      accessToken: `tok-${seq}`,
      tableNumber,
      customerName: body.customerName || 'Guest',
      phone: body.phone || '',
      status: 'received',
      paymentMethod: pm,
      paymentStatus: 'unpaid',
      subtotal,
      tax,
      total,
      orderNote: body.orderNote || '',
      createdAt: new Date().toISOString(),
      items,
    };
    state.orders.unshift(order);
    if (tableNumber) {
      const tbl = state.tables.find((t) => Number(t.tableNumber) === tableNumber);
      if (tbl) {
        tbl.occupied = true;
        tbl.currentCustomerName = order.customerName;
        tbl.currentGuests = tbl.currentGuests || 2;
        tbl.seatedAt = tbl.seatedAt || order.createdAt;
      }
    }
    upsertCustomer(state, { name: order.customerName, phone: order.phone, total: order.total, items });
    saveState(state);
    return { ...order, order };
  }
  if (pathname.startsWith('/api/orders/') && pathname.endsWith('/status') && method === 'GET') {
    const id = decodeURIComponent(pathname.split('/')[3]);
    const pos = getPosState();
    const posOrder = (pos.orders || []).find((o) => String(o.id) === id);
    if (posOrder) {
      const receiptInfo = pos.receipts?.[posOrder.tableNumber] || null;
      const sentMs = receiptInfo?.sentAt ? Date.parse(receiptInfo.sentAt) : NaN;
      const createdMs = posOrder.createdAt ? Date.parse(posOrder.createdAt) : NaN;
      const receiptMatchesOrder =
        !Number.isNaN(sentMs)
        && (receiptInfo?.tableSessionId && posOrder.tableSessionId
          ? receiptInfo.tableSessionId === posOrder.tableSessionId
          : Number.isNaN(createdMs) || sentMs >= createdMs);
      const receiptSentAt =
        posOrder.receiptSentAt
        || (receiptMatchesOrder ? receiptInfo.sentAt : null);
      return {
        order: {
          id: posOrder.id,
          orderNumber: posOrder.orderNumber,
          tableNumber: posOrder.tableNumber,
          stage: posOrder.stage,
          orderStatus: posOrder.orderStatus || posOrder.status,
          status: posOrder.stage === 'confirmed' ? 'Received' : stageToCustomerStatus(posOrder.orderStatus || posOrder.status || posOrder.stage),
          paid: Boolean(posOrder.paid),
          paymentStatus: posOrder.paid ? 'paid' : 'unpaid',
          paymentMethod: posOrder.paymentMethod,
          checkNumber: posOrder.checkNumber || null,
          subtotal: Number(posOrder.subtotal || 0),
          discountPct: Number(posOrder.discountPct || 0),
          discountAmount: Number(posOrder.discountAmount || 0),
          tax: Number(posOrder.tax ?? posOrder.gstAmount ?? 0),
          grandTotal: Number(posOrder.grandTotal ?? posOrder.total ?? posOrder.subtotal ?? 0),
          total: Number(posOrder.grandTotal ?? posOrder.total ?? posOrder.subtotal ?? 0),
          items: Array.isArray(posOrder.items) ? posOrder.items : [],
          receiptSentAt,
          createdAt: posOrder.createdAt,
          updatedAt: posOrder.updatedAt,
        },
      };
    }
    const found = state.orders.find((o) => String(o.id) === id);
    if (found) return { order: found };
    const err = new Error('Order not found');
    err.status = 404;
    throw err;
  }
  if (pathname.startsWith('/api/orders/') && method === 'PATCH') {
    const id = decodeURIComponent(pathname.split('/')[3]);
    const found = state.orders.find((o) => String(o.id) === id);
    if (found) {
      Object.assign(found, body);
      saveState(state);
    }
    return { order: found };
  }

  // CASHIER PAY
  if (pathname.startsWith('/api/cashier/orders/') && pathname.endsWith('/pay') && method === 'POST') {
    const id = decodeURIComponent(pathname.split('/')[4]);
    const found = state.orders.find((o) => String(o.id) === id);
    if (found) {
      const pm = String(body.method || found.paymentMethod || 'cash').toLowerCase();
      const isCashPay = pm === 'cash' || pm === 'counter' || pm === 'pay_at_counter';
      const rate = isCashPay ? Number(state.settings.cashTaxPercentage ?? 16) : Number(state.settings.taxPercentage ?? 5);
      found.paymentMethod = isCashPay ? 'cash' : pm;
      found.tax = Math.round((Number(found.subtotal || 0) * rate) / 100);
      found.total = Number(found.subtotal || 0) + found.tax;
      found.paymentStatus = 'paid';
      saveState(state);
    }
    return { ok: true, order: found };
  }

  // SERVICE REQUESTS
  if (pathname === '/api/service-requests' && method === 'GET') {
    return { requests: state.serviceRequests.filter((r) => r.status !== 'acknowledged') };
  }
  if (pathname === '/api/service-requests' && method === 'POST') {
    const tableNumber = Number(body.tableNumber || sessionStorage.getItem('brew-house-table') || 5);
    const reqObj = { id: `sr-${Date.now()}`, tableNumber, requestType: body.requestType || 'waiter', status: 'open', createdAt: new Date().toISOString() };
    state.serviceRequests.unshift(reqObj);
    saveState(state);
    return { request: reqObj };
  }
  if (pathname.startsWith('/api/service-requests/') && method === 'PATCH') {
    const id = decodeURIComponent(pathname.split('/')[3]);
    const found = state.serviceRequests.find((r) => String(r.id) === id);
    if (found) {
      found.status = body.status || 'acknowledged';
      saveState(state);
    }
    return { ok: true };
  }

  // RESERVATIONS
  if (pathname === '/api/reservations/availability') {
    return { slots: DEFAULT_TIME_SLOTS };
  }
  if (pathname === '/api/reservations' && method === 'GET') {
    const date = url.searchParams.get('date');
    const reservations = date ? state.reservations.filter((r) => r.date === date) : state.reservations;
    return { reservations };
  }
  if (pathname === '/api/reservations' && method === 'POST') {
    const code = `RES-${Math.floor(1000 + Math.random() * 9000)}`;
    const resObj = { id: `res-${Date.now()}`, bookingCode: code, status: 'confirmed', ...body };
    state.reservations.unshift(resObj);
    saveState(state);
    return { bookingCode: code, reservation: resObj };
  }
  if (pathname.startsWith('/api/reservations/') && method === 'PATCH') {
    const id = decodeURIComponent(pathname.split('/')[3]);
    const found = state.reservations.find((r) => String(r.id) === id);
    if (found) {
      Object.assign(found, body);
      saveState(state);
    }
    return { ok: true };
  }

  // CUSTOMERS
  if (pathname === '/api/customers/loyalty' && method === 'GET') {
    const rawPhone = String(url.searchParams.get('phone') || '').trim();
    const digits = canonicalPhoneDigits(rawPhone);
    const target = 6;
    if (digits.length < 7) {
      return { found: false, stamps: 0, target, freeRewardReady: false };
    }
    const pos = getPosState();
    const posGuest = (pos.guests || []).find((g) => canonicalPhoneDigits(g.phone) === digits);
    const crmGuest = state.customers.find((c) => canonicalPhoneDigits(c.phone) === digits);
    const visits = posGuest ? Number(posGuest.visits || 0) : (crmGuest ? Number(crmGuest.visitCount || 0) : 0);
    const found = Boolean(posGuest || crmGuest) && visits > 0;
    const stamps = found ? (visits % target === 0 ? target : visits % target) : 0;
    return {
      found,
      visits,
      stamps,
      target,
      freeRewardReady: found && visits >= target && visits % target === 0,
    };
  }
  if (pathname === '/api/customers' && method === 'GET') {
    const search = (url.searchParams.get('search') || '').trim().toLowerCase();
    const list = search
      ? state.customers.filter((c) => `${c.name} ${c.phone} ${(c.tags || []).join(' ')}`.toLowerCase().includes(search))
      : state.customers;
    return { customers: list };
  }
  if (pathname.startsWith('/api/customers/')) {
    const id = decodeURIComponent(pathname.split('/')[3]);
    const cust = state.customers.find((c) => String(c.id) === id);
    if (method === 'PATCH' && cust) {
      Object.assign(cust, body);
      saveState(state);
      return { customer: cust };
    }
    if (cust) {
      const orderHistory = state.orders.filter(
        (o) => (cust.phone && o.phone === cust.phone) || String(o.customerName || '').toLowerCase() === cust.name.toLowerCase(),
      );
      return { customer: { ...cust, orderHistory } };
    }
  }

  // ANALYTICS & Z-REPORT
  if (pathname === '/api/analytics/z-report') {
    const an = buildAnalytics(state);
    const cancelled = state.orders.filter((o) => String(o.status).toLowerCase() === 'cancelled');
    return {
      date: url.searchParams.get('date') || todayDateStr(),
      cashSales: an.summary.cashSales,
      cardDigitalSales: an.summary.cardSales + an.summary.raastSales,
      taxCollected: an.summary.taxCollected,
      netPaidSales: an.summary.sales,
      unpaidOpenTotal: an.summary.unpaidTotal,
      cancelledCount: cancelled.length,
      cancelledValue: cancelled.reduce((s, o) => s + Number(o.total || 0), 0),
      refundedTotal: 0,
      topItems: an.topItems,
    };
  }
  if (pathname === '/api/analytics') {
    return buildAnalytics(state);
  }

  // FEEDBACK
  if (pathname === '/api/feedback' && method === 'GET') {
    return { feedback: state.feedback };
  }
  if (pathname === '/api/feedback' && method === 'POST') {
    const entry = { id: `fb-${Date.now()}`, status: 'new', createdAt: new Date().toISOString(), ...body };
    state.feedback.unshift(entry);
    saveState(state);
    return { feedback: entry };
  }
  if (pathname.startsWith('/api/feedback/') && method === 'PATCH') {
    const id = decodeURIComponent(pathname.split('/')[3]);
    const found = state.feedback.find((f) => String(f.id) === id);
    if (found) {
      found.status = body.status || 'read';
      saveState(state);
    }
    return { ok: true };
  }

  return { ok: true };
}
