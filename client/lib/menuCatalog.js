/**
 * Canonical Authoritative Menu Pricing & Table NFC Key Catalog
 * Single source of truth shared by:
 *  - Client NFC Menu & Public Menu (`client/src/lib/defaultMenu.js`, `client/src/honeybun/data.js`)
 *  - Vercel Serverless Function (`client/api/pos-sync.js`)
 *  - Local Vite Dev Middleware (`client/vite.config.js`)
 *  - Shared POS Reducer (`client/lib/posReducer.js`)
 *
 * Uses stable slug-based item IDs (never array-index IDs) so items can never morph
 * across NFC Menu, Staff POS, KOT, Guest Checks, and Order Tracker.
 */

export const TABLE_NFC_KEYS = {
  1: 't1k9a2',
  2: 't2m4b8',
  3: 't3p7c5',
  4: 't4q2d9',
  5: 't5r8e1',
  6: 't6s3f4',
  7: 't7u6g7',
  8: 't8v1h2',
  9: 't9w5j6',
  10: 't0x8k3',
  11: 't1y2m9',
  12: 'a8f3c2',
};

export const COFFEE_CATS = new Set(['hot-coffee', 'iced-coffee', 'milk-based-coffee', 'specialty-coffee']);
export const BEVERAGE_CATS = new Set([...COFFEE_CATS, 'tea-and-chai', 'coolers-and-shakes', 'cold-drinks-and-shakes']);
export const ADDON_CATS = new Set([
  'ramen-and-asian',
  'sandwiches-and-burgers',
  'breakfast-and-sides',
  'sandwiches',
  'burgers',
  'wraps-and-paninis',
  'pasta',
  'breakfast',
  'sides',
]);

const SIZE_DELTAS = { regular: 0, medium: 0, large: 150 };
const MILK_DELTAS = { regular: 0, whole: 0, 'full cream': 0, oat: 100, almond: 100, soy: 80 };
const SYRUP_DELTAS = { none: 0, vanilla: 80, caramel: 80, hazelnut: 80 };
const ADDON_DELTAS = { none: 0, cheese: 120, 'extra sauce': 50 };

export function slugifyMenuName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function buildCanonicalItemId(categorySlug, itemName) {
  return `item-${categorySlug}-${slugifyMenuName(itemName)}`;
}

export function optionsForSlug(slug) {
  return {
    sizes: BEVERAGE_CATS.has(slug)
      ? [{ name: 'Regular', priceDelta: 0 }, { name: 'Large', priceDelta: 150 }]
      : [],
    milks: COFFEE_CATS.has(slug) || slug === 'tea-and-chai'
      ? [{ name: 'Regular', priceDelta: 0 }, { name: 'Oat', priceDelta: 100 }, { name: 'Almond', priceDelta: 100 }, { name: 'Soy', priceDelta: 80 }]
      : [],
    syrups: COFFEE_CATS.has(slug)
      ? [{ name: 'None', price: 0 }, { name: 'Vanilla', price: 80 }, { name: 'Caramel', price: 80 }, { name: 'Hazelnut', price: 80 }]
      : [],
    addOns: ADDON_CATS.has(slug)
      ? [{ name: 'None', price: 0 }, { name: 'Cheese', price: 120 }, { name: 'Extra sauce', price: 50 }]
      : [],
    extraShotPrice: COFFEE_CATS.has(slug) ? 150 : null,
  };
}

/**
 * Curated 40-item Brew House Café menu across 9 focused categories.
 * Every single item includes a verified, crisp food/coffee photograph (zero blank cards).
 */
export const CANONICAL_CATALOG = [
  {
    name: 'Hot Coffee',
    slug: 'hot-coffee',
    base: 450,
    items: [
      { name: 'Espresso', price: 450, description: 'Rich double-pulled house roast with velvety golden crema.', imageUrl: '/images/card-espresso.jpg', featured: true, signatureOrder: 1 },
      { name: 'Americano', price: 480, description: 'Bold espresso lengthened with hot filtered water for a clean finish.', imageUrl: '/images/card-americano.jpg', featured: true, signatureOrder: 2 },
      { name: 'Latte', price: 620, description: 'Smooth house espresso poured into silky steamed milk.', imageUrl: '/images/card-house-latte.jpg', featured: true, signatureOrder: 3 },
      { name: 'Flat White', price: 600, description: 'Double ristretto folded with glossy micro-foamed milk.', imageUrl: '/images/card-flat-white.jpg', featured: true, signatureOrder: 4 },
      { name: 'Cappuccino', price: 590, description: 'Balanced espresso topped with thick, airy steamed milk foam.', imageUrl: '/images/card-macchiato.jpg', featured: true, signatureOrder: 5 },
    ],
  },
  {
    name: 'Iced Coffee',
    slug: 'iced-coffee',
    base: 520,
    items: [
      { name: 'Iced Latte', price: 600, description: 'Chilled espresso swirled with cold milk over crystal ice.', imageUrl: '/images/card-iced-latte.jpg', featured: true, signatureOrder: 6 },
      { name: 'Iced Spanish Latte', price: 650, description: 'Velvety sweetened condensed milk and double espresso poured over ice.', imageUrl: '/images/launch-iced-latte.jpg', featured: true, signatureOrder: 7 },
      { name: 'Iced Caramel Coffee', price: 660, description: 'Buttery golden caramel ribboned through iced espresso and creamy milk.', imageUrl: '/images/card-macchiato.jpg', featured: true, signatureOrder: 8 },
      { name: 'Vanilla Cold Brew', price: 620, description: '18-hour slow-steeped cold brew kissed with Madagascar vanilla cream.', imageUrl: '/images/hero-table.jpg', featured: false },
      { name: 'Iced Americano', price: 520, description: 'Crisp, dark-roast double espresso chilled over ice for pure focus.', imageUrl: '/images/card-americano.jpg', featured: false },
    ],
  },
  {
    name: 'Specialty Coffee',
    slug: 'specialty-coffee',
    base: 690,
    items: [
      { name: 'Pistachio Latte', price: 720, description: 'Creamy roasted pistachio folded into silky milk and house espresso.', imageUrl: '/images/card-flat-white.jpg', featured: true, signatureOrder: 9 },
      { name: 'Salted Caramel Latte', price: 690, description: 'Warm sea-salted caramel balanced against bold double espresso.', imageUrl: '/images/card-macchiato.jpg', featured: true, signatureOrder: 10 },
      { name: 'Irish Coffee', price: 690, description: 'Aromatic espresso infused with non-alcoholic Irish cream and thick whip.', imageUrl: '/images/card-irish.jpg', featured: true, signatureOrder: 11 },
      { name: 'Vienna Coffee', price: 720, description: 'Rich espresso crowned with a cloud of freshly whipped cream.', imageUrl: '/images/card-vienna.jpg', featured: true, signatureOrder: 12 },
    ],
  },
  {
    name: 'Ramen & Asian Fusion',
    slug: 'ramen-and-asian',
    base: 780,
    items: [
      { name: 'Signature Tonkotsu Ramen', price: 1250, description: 'Slow-simmered broth, springy noodles, soft-boiled egg & crispy garlic oil.', imageUrl: 'https://images.unsplash.com/photo-1569718212165-3a8278d5f624?auto=format&fit=crop&w=900&q=80', featured: true, signatureOrder: 13 },
      { name: 'Spicy Miso Ramen', price: 1180, description: 'Rich red miso broth, chili tare, jammy egg, sweet corn & nori sheets.', imageUrl: 'https://images.unsplash.com/photo-1557872943-16a5ac26437e?auto=format&fit=crop&w=900&q=80', featured: true, signatureOrder: 14 },
      { name: 'Steamed Dim Sum Basket', price: 850, description: 'Hand-pleated bamboo basket dumplings served hot with chili-soy dip.', imageUrl: 'https://images.unsplash.com/photo-1563245372-f21724e3856d?auto=format&fit=crop&w=900&q=80', featured: false },
      { name: 'Crispy Pan-Seared Dumplings', price: 780, description: 'Golden-bottom gyoza stuffed with seasoned chicken, ginger & chives.', imageUrl: 'https://images.unsplash.com/photo-1496116218417-1a781b1c416c?auto=format&fit=crop&w=900&q=80', featured: false },
    ],
  },
  {
    name: 'Tea & Chai',
    slug: 'tea-and-chai',
    base: 280,
    items: [
      { name: 'Karak Chai', price: 280, description: 'Slow-brewed strong tea simmered with creamy milk and crushed cardamom.', imageUrl: 'https://images.unsplash.com/photo-1571934811356-5cc061b6821f?auto=format&fit=crop&w=900&q=80', featured: true, signatureOrder: 15 },
      { name: 'Kashmiri Pink Tea', price: 350, description: 'Velvety blush-pink chai finished with crushed pistachios and almonds.', imageUrl: 'https://images.unsplash.com/photo-1544787219-7f47ccb76574?auto=format&fit=crop&w=900&q=80', featured: false },
      { name: 'Masala Chai', price: 300, description: 'Aromatic spiced milk tea brewed with fresh ginger, cinnamon & cloves.', imageUrl: 'https://images.unsplash.com/photo-1561336313-0bd5e0b27ec8?auto=format&fit=crop&w=900&q=80', featured: false },
      { name: 'Iced Matcha Latte', price: 680, description: 'Ceremonial Japanese green tea whisked over cold milk and ice.', imageUrl: 'https://images.unsplash.com/photo-1515823064-d6e0c04616a7?auto=format&fit=crop&w=900&q=80', featured: false },
    ],
  },
  {
    name: 'Sandwiches & Burgers',
    slug: 'sandwiches-and-burgers',
    base: 790,
    items: [
      { name: 'Brew House Smash Burger', price: 950, description: 'Double-seared beef smash patty, melted cheddar, pickles & house sauce.', imageUrl: 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=900&q=80', featured: true, signatureOrder: 16 },
      { name: 'Crispy Chicken Burger', price: 890, description: 'Golden buttermilk crispy chicken fillet with slaw and spicy mayo.', imageUrl: 'https://images.unsplash.com/photo-1606755962773-d324e0a13086?auto=format&fit=crop&w=900&q=80', featured: false },
      { name: 'Chicken Club Sandwich', price: 790, description: 'Triple-decker toasted club with grilled chicken, egg, cheddar & fries.', imageUrl: 'https://images.unsplash.com/photo-1528735602780-2552fd46c7af?auto=format&fit=crop&w=900&q=80', featured: false },
      { name: 'Chicken Pesto Panini', price: 820, description: 'Pressed sourdough stuffed with basil pesto chicken and melted mozzarella.', imageUrl: 'https://images.unsplash.com/photo-1509722747041-616f39b57569?auto=format&fit=crop&w=900&q=80', featured: false },
      { name: 'Chicken Alfredo Pasta', price: 980, description: 'Creamy roasted-garlic parmesan fettuccine topped with herb-grilled chicken.', imageUrl: 'https://images.unsplash.com/photo-1645112411341-6c4fd023714a?auto=format&fit=crop&w=900&q=80', featured: false },
    ],
  },
  {
    name: 'Breakfast & Sides',
    slug: 'breakfast-and-sides',
    base: 380,
    items: [
      { name: 'Avocado & Egg Toast', price: 720, description: 'Toasted country sourdough topped with smashed avocado and poached eggs.', imageUrl: 'https://images.unsplash.com/photo-1525351484163-7529414344d8?auto=format&fit=crop&w=900&q=80', featured: false },
      { name: 'Fluffy Buttermilk Pancakes', price: 680, description: 'Warm golden pancake stack finished with whipped butter and maple syrup.', imageUrl: 'https://images.unsplash.com/photo-1567620905732-2d1ec7ab7445?auto=format&fit=crop&w=900&q=80', featured: false },
      { name: 'Loaded Cheese Fries', price: 520, description: 'Crispy skin-on fries drenched in warm cheddar sauce and jalapeños.', imageUrl: 'https://images.unsplash.com/photo-1573080496219-bb080dd4f877?auto=format&fit=crop&w=900&q=80', featured: false },
      { name: 'Garlic Bread', price: 380, description: 'Oven-toasted herb butter baguette slices with roasted garlic.', imageUrl: 'https://images.unsplash.com/photo-1619535860434-ba1d8fa12536?auto=format&fit=crop&w=900&q=80', featured: false },
    ],
  },
  {
    name: 'Bakery & Desserts',
    slug: 'bakery-and-desserts',
    base: 380,
    items: [
      { name: 'Butter Croissant', price: 380, description: 'Flaky French-butter pastry baked golden fresh every morning.', imageUrl: '/images/hero-croissants.jpg', featured: true, signatureOrder: 17 },
      { name: 'Almond Croissant', price: 450, description: 'Twice-baked croissant filled with sweet almond frangipane and toasted flakes.', imageUrl: 'https://images.unsplash.com/photo-1555507036-ab1f4038808a?auto=format&fit=crop&w=900&q=80', featured: false },
      { name: 'Chocolate Fudge Brownie', price: 420, description: 'Warm gooey dark-chocolate brownie with a crackly fudgy top.', imageUrl: 'https://images.unsplash.com/photo-1564355808539-22fda35bed7e?auto=format&fit=crop&w=900&q=80', featured: true, signatureOrder: 18 },
      { name: 'New York Cheesecake', price: 580, description: 'Silky baked vanilla cheesecake on a buttery biscuit crust.', imageUrl: 'https://images.unsplash.com/photo-1533134242443-d4fd215305ad?auto=format&fit=crop&w=900&q=80', featured: false },
      { name: 'Cinnamon Roll', price: 440, description: 'Warm pillowy brioche swirl glazed with vanilla cream-cheese icing.', imageUrl: 'https://images.unsplash.com/photo-1509365465985-25d11c17e812?auto=format&fit=crop&w=900&q=80', featured: false },
    ],
  },
  {
    name: 'Coolers & Shakes',
    slug: 'coolers-and-shakes',
    base: 350,
    items: [
      { name: 'Mint Margarita', price: 390, description: 'Ice-cold crushed garden mint blended with freshly squeezed lime.', imageUrl: 'https://images.unsplash.com/photo-1513558161293-cdaf765ed2fd?auto=format&fit=crop&w=900&q=80', featured: true, signatureOrder: 19 },
      { name: 'Fresh Lemonade', price: 350, description: 'Bright house-squeezed citrus refresher served over crushed ice.', imageUrl: 'https://images.unsplash.com/photo-1621263764928-df1444c5e859?auto=format&fit=crop&w=900&q=80', featured: false },
      { name: 'Oreo Cookie Shake', price: 550, description: 'Thick, creamy vanilla gelato shake spun with crushed Oreo cookies.', imageUrl: 'https://images.unsplash.com/photo-1572490122747-3968b75cc699?auto=format&fit=crop&w=900&q=80', featured: true, signatureOrder: 20 },
      { name: 'Chocolate Milkshake', price: 520, description: 'Rich Belgian cocoa spun cold with velvety milk and whipped cream.', imageUrl: 'https://images.unsplash.com/photo-1568901839119-631418a3910d?auto=format&fit=crop&w=900&q=80', featured: false },
    ],
  },
];

// Supplemental Express/legacy items indexed strictly by name (never colliding index IDs)
const EXTRA_EXPRESS_ITEMS = [
  { name: 'Wok-Tossed Fried Rice', price: 920, slug: 'ramen-and-asian', categoryName: 'Ramen & Asian Fusion' },
  { name: 'Tokyo Sushi Rolls', price: 1350, slug: 'ramen-and-asian', categoryName: 'Ramen & Asian Fusion' },
  { name: 'Lungo', price: 500, slug: 'hot-coffee', categoryName: 'Hot Coffee' },
  { name: 'Double Espresso', price: 500, slug: 'hot-coffee', categoryName: 'Hot Coffee' },
  { name: 'Cortado', price: 550, slug: 'hot-coffee', categoryName: 'Hot Coffee' },
  { name: 'Macchiato', price: 590, slug: 'hot-coffee', categoryName: 'Hot Coffee' },
  { name: 'Single-Origin Pour Over', price: 650, slug: 'hot-coffee', categoryName: 'Hot Coffee' },
  { name: 'Rose Cardamom Latte', price: 750, slug: 'specialty-coffee', categoryName: 'Specialty Coffee' },
];

const BY_ID = new Map();
const BY_NAME = new Map();

for (const cat of CANONICAL_CATALOG) {
  cat.items.forEach((entry, idx) => {
    const obj = typeof entry === 'string' ? { name: entry } : entry;
    const id = buildCanonicalItemId(cat.slug, obj.name);
    const price = obj.price ?? (cat.base + idx * 50);
    const record = {
      id,
      name: obj.name,
      price,
      slug: cat.slug,
      categoryName: cat.name,
      isBeverage: BEVERAGE_CATS.has(cat.slug),
      isCoffee: COFFEE_CATS.has(cat.slug),
      hasAddOn: ADDON_CATS.has(cat.slug),
    };
    BY_ID.set(id.toLowerCase(), record);
    BY_NAME.set(obj.name.toLowerCase(), record);
  });
}

for (const extra of EXTRA_EXPRESS_ITEMS) {
  const key = extra.name.toLowerCase();
  if (BY_NAME.has(key)) continue;
  const id = buildCanonicalItemId(extra.slug, extra.name);
  const record = {
    id,
    name: extra.name,
    price: extra.price,
    slug: extra.slug,
    categoryName: extra.categoryName,
    isBeverage: BEVERAGE_CATS.has(extra.slug),
    isCoffee: COFFEE_CATS.has(extra.slug),
    hasAddOn: ADDON_CATS.has(extra.slug),
  };
  BY_ID.set(id.toLowerCase(), record);
  BY_NAME.set(key, record);
}

export function validateTableNfcKey(tableNumber, suppliedKey) {
  const num = Number(tableNumber);
  if (!Number.isInteger(num) || num < 1 || num > 12) {
    return { valid: false, reason: 'invalid_table' };
  }
  const expected = TABLE_NFC_KEYS[num];
  if (!expected) return { valid: false, reason: 'invalid_table' };
  const cleanKey = String(suppliedKey || '').trim();
  if (!cleanKey || cleanKey !== expected) {
    return { valid: false, reason: 'invalid_key' };
  }
  return { valid: true, tableNumber: num };
}

/**
 * Validates a customer table request from either:
 *  - A direct NFC/QR shortcut (`/t/:tableNumber?k=...`) — must match TABLE_NFC_KEYS[num]
 *  - The unified single customer link (`/table`, `/order-at-table`, `/t`) — accepts valid tables 1..12
 * Always rejects invalid table numbers outside 1..12 and explicitly mismatched keys.
 */
export function validateUnifiedTableAccess(tableNumber, suppliedKey = '') {
  const num = Number(tableNumber);
  if (!Number.isInteger(num) || num < 1 || num > 12) {
    return { valid: false, reason: 'invalid_table' };
  }
  const expected = TABLE_NFC_KEYS[num];
  if (!expected) return { valid: false, reason: 'invalid_table' };
  const cleanKey = String(suppliedKey || '').trim();
  if (cleanKey && cleanKey !== expected) {
    return { valid: false, reason: 'invalid_key' };
  }
  return { valid: true, tableNumber: num, nfcKey: expected, unified: !cleanKey };
}

export function lookupMenuItem(candidate = {}) {
  const rawId = String(candidate.id || candidate._id || '').trim().toLowerCase();
  if (rawId && BY_ID.has(rawId)) return BY_ID.get(rawId);
  const rawName = String(candidate.name || candidate.itemName || '').trim().toLowerCase();
  if (rawName && BY_NAME.has(rawName)) return BY_NAME.get(rawName);
  return null;
}

export function computeAuthoritativeLine(rawLine = {}) {
  const catalogItem = lookupMenuItem(rawLine);
  const opts = (rawLine.options && typeof rawLine.options === 'object' && !Array.isArray(rawLine.options))
    ? rawLine.options
    : rawLine;
  const rawQty = Number(rawLine.quantity);
  const qty = Number.isFinite(rawQty) ? Math.max(1, Math.min(50, Math.round(rawQty))) : 1;

  const size = typeof opts.size === 'string' ? opts.size.trim().slice(0, 40) : '';
  const milk = typeof opts.milk === 'string' ? opts.milk.trim().slice(0, 40) : '';
  const extraShot = opts.extraShot === true;
  const syrup = typeof opts.syrup === 'string' ? opts.syrup.trim().slice(0, 40) : '';
  const addOn = typeof opts.addOn === 'string' ? opts.addOn.trim().slice(0, 40) : '';
  const itemNote = typeof opts.itemNote === 'string' ? opts.itemNote.trim().slice(0, 180) : '';

  const rawClientPrice = Number(rawLine.unitPrice ?? rawLine.price);
  const safeClientPrice = Number.isFinite(rawClientPrice)
    ? Math.max(0, Math.min(100000, Math.round(rawClientPrice)))
    : 0;
  let basePrice = catalogItem ? catalogItem.price : safeClientPrice;
  let delta = 0;

  if (catalogItem) {
    if (catalogItem.isBeverage && size) {
      delta += SIZE_DELTAS[size.toLowerCase()] || 0;
    }
    if ((catalogItem.isCoffee || catalogItem.slug === 'tea-and-chai') && milk) {
      delta += MILK_DELTAS[milk.toLowerCase()] || 0;
    }
    if (catalogItem.isCoffee && extraShot) {
      delta += 150;
    }
    if (catalogItem.isCoffee && syrup) {
      delta += SYRUP_DELTAS[syrup.toLowerCase()] || 0;
    }
    if (catalogItem.hasAddOn && addOn) {
      delta += ADDON_DELTAS[addOn.toLowerCase()] || 0;
    }
  }

  const unitPrice = basePrice + delta;
  const fallbackName = typeof rawLine.name === 'string'
    ? rawLine.name.trim().slice(0, 120)
    : (typeof rawLine.itemName === 'string' ? rawLine.itemName.trim().slice(0, 120) : '');
  const name = catalogItem ? catalogItem.name : (fallbackName || 'Menu Item');
  const modParts = [];
  if (size && !/^(regular|medium)$/i.test(size)) modParts.push(size);
  if (milk && !/^(regular|whole|full cream)$/i.test(milk)) modParts.push(`${milk} milk`);
  if (extraShot) modParts.push('+1 shot');
  if (syrup && !/^none$/i.test(syrup)) modParts.push(syrup);
  if (addOn && !/^none$/i.test(addOn)) modParts.push(addOn);
  if (itemNote) modParts.push(itemNote);

  return {
    id: catalogItem ? catalogItem.id : String(rawLine.id || name).slice(0, 80),
    name,
    quantity: qty,
    basePrice,
    unitPrice,
    lineTotal: unitPrice * qty,
    options: { size, milk, extraShot, syrup, addOn, itemNote },
    modifier: modParts.length ? modParts.join(' · ') : 'Standard',
    verifiedFromCatalog: Boolean(catalogItem),
  };
}
