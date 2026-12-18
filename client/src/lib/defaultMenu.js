import {
  CANONICAL_CATALOG,
  TABLE_NFC_KEYS,
  buildCanonicalItemId,
  optionsForSlug,
} from '../../lib/menuCatalog.js';

export const FALLBACK_TABLES = [
  { tableNumber: 1, nfcKey: TABLE_NFC_KEYS[1], seats: 2, area: 'window', active: true },
  { tableNumber: 2, nfcKey: TABLE_NFC_KEYS[2], seats: 2, area: 'window', active: true },
  { tableNumber: 3, nfcKey: TABLE_NFC_KEYS[3], seats: 4, area: 'window', active: true },
  { tableNumber: 4, nfcKey: TABLE_NFC_KEYS[4], seats: 4, area: 'window', active: true },
  { tableNumber: 5, nfcKey: TABLE_NFC_KEYS[5], seats: 4, area: 'indoor', active: true },
  { tableNumber: 6, nfcKey: TABLE_NFC_KEYS[6], seats: 4, area: 'indoor', active: true },
  { tableNumber: 7, nfcKey: TABLE_NFC_KEYS[7], seats: 4, area: 'outdoor', active: true },
  { tableNumber: 8, nfcKey: TABLE_NFC_KEYS[8], seats: 6, area: 'outdoor', active: true },
  { tableNumber: 9, nfcKey: TABLE_NFC_KEYS[9], seats: 6, area: 'outdoor', active: true },
  { tableNumber: 10, nfcKey: TABLE_NFC_KEYS[10], seats: 8, area: 'outdoor', active: true },
  { tableNumber: 11, nfcKey: TABLE_NFC_KEYS[11], seats: 6, area: 'indoor', active: true },
  { tableNumber: 12, nfcKey: TABLE_NFC_KEYS[12], seats: 8, area: 'indoor', active: true },
];

export const DEFAULT_TIME_SLOTS = [
  { time: '10:00 AM', available: true },
  { time: '12:00 PM', available: true },
  { time: '02:00 PM', available: true },
  { time: '04:00 PM', available: true },
  { time: '06:00 PM', available: true },
  { time: '07:30 PM', available: true },
  { time: '09:00 PM', available: true },
  { time: '10:30 PM', available: true },
];

export function buildFallbackMenu(tableNumber, suppliedKey = '', { allowUnified = false } = {}) {
  const num = Number(tableNumber);
  const table = FALLBACK_TABLES.find((t) => t.tableNumber === num) || null;
  let tableReason = null;
  let tableValid = false;
  const cleanKey = String(suppliedKey || '').trim();
  if (!table) {
    tableReason = 'not_found';
  } else if (!table.active) {
    tableReason = 'disabled';
  } else if (cleanKey && cleanKey !== table.nfcKey) {
    tableReason = 'invalid_key';
  } else if (!cleanKey && !allowUnified) {
    tableReason = 'invalid_key';
  } else {
    tableValid = true;
  }

  const categories = CANONICAL_CATALOG.map((cat, index) => ({
    _id: `cat-${cat.slug}`,
    name: cat.name,
    slug: cat.slug,
    sortOrder: index,
    active: true,
  }));

  const signatureItems = [];
  const regularItems = [];

  CANONICAL_CATALOG.forEach((cat, catIndex) => {
    const categoryRef = categories[catIndex];
    const opts = optionsForSlug(cat.slug);
    cat.items.forEach((entry, itemIndex) => {
      const isObj = typeof entry !== 'string';
      const name = isObj ? entry.name : entry;
      const item = {
        _id: buildCanonicalItemId(cat.slug, name),
        name,
        description: isObj
          ? entry.description
          : (/^fresh\b/i.test(name)
            ? `Prepared to order using ${name.toLowerCase()} and quality ingredients.`
            : `Freshly prepared ${name.toLowerCase()} using quality ingredients.`),
        category: categoryRef,
        categoryName: cat.name,
        price: isObj ? entry.price : cat.base + itemIndex * 50,
        imageUrl: isObj ? (entry.imageUrl || '') : '',
        available: true,
        featured: isObj ? Boolean(entry.featured) : itemIndex === 0,
        sortOrder: itemIndex,
        ...opts,
      };
      if (isObj && entry.signatureOrder) {
        signatureItems.push({ order: entry.signatureOrder, item });
      } else {
        regularItems.push(item);
      }
    });
  });

  signatureItems.sort((a, b) => a.order - b.order);
  const items = [...signatureItems.map((entry) => entry.item), ...regularItems];

  return {
    categories,
    items,
    table: tableValid ? table : null,
    tableValid,
    tableReason,
    offlineFallback: true,
  };
}

const LOCAL_ORDERS_KEY = 'brew-house-local-orders-v1';

export function saveLocalOrder(order) {
  try {
    const existing = JSON.parse(localStorage.getItem(LOCAL_ORDERS_KEY) || '{}');
    existing[order.id] = order;
    localStorage.setItem(LOCAL_ORDERS_KEY, JSON.stringify(existing));
  } catch { /* ignore */ }
}

export function readLocalOrder(orderId) {
  try {
    const existing = JSON.parse(localStorage.getItem(LOCAL_ORDERS_KEY) || '{}');
    return existing[orderId] || null;
  } catch {
    return null;
  }
}
