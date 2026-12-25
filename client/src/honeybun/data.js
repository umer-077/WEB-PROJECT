// Brew House Cafe — NFC Table Ordering & Specialty Coffee Content Collections

import { CANONICAL_CATALOG } from '../../lib/menuCatalog.js';

export const SITE_CONFIG = {
  brand: 'Brew House',
  fullName: 'Brew House Cafe',
  tagline: 'Tap your table, sip in minutes',
  street: 'MM Alam Road, Gulberg III, Lahore',
  phoneDisplay: '+92 300 4128901',
  phoneHref: 'tel:+923004128901',
  email: 'hello@brewhouse.pk',
  instagramHandle: '@brewhouselahore',
  instagramUrl: 'https://instagram.com/brewhouselahore',
  nfcDemoHref: '/table',
  announcement: {
    enabled: false,
    text: 'Sitting inside Brew House? Open our live table menu, pick your table (1–12), and order straight to your seat.',
    linkText: 'Order at table',
    linkTo: '/table',
  },
};

// 0 = Sunday ... 6 = Saturday
export const OPENING_HOURS = [
  { dayIndex: 1, day: 'Monday', open: '08:00', close: '23:30', display: '8:00am – 11:30pm', closed: false },
  { dayIndex: 2, day: 'Tuesday', open: '08:00', close: '23:30', display: '8:00am – 11:30pm', closed: false },
  { dayIndex: 3, day: 'Wednesday', open: '08:00', close: '23:30', display: '8:00am – 11:30pm', closed: false },
  { dayIndex: 4, day: 'Thursday', open: '08:00', close: '23:30', display: '8:00am – 11:30pm', closed: false },
  { dayIndex: 5, day: 'Friday', open: '08:00', close: '23:59', display: '8:00am – 12:00am', closed: false },
  { dayIndex: 6, day: 'Saturday', open: '08:00', close: '23:59', display: '8:00am – 12:00am', closed: false },
  { dayIndex: 0, day: 'Sunday', open: '09:00', close: '23:30', display: '9:00am – 11:30pm', closed: false },
];

export const HOLIDAY_HOURS = [
  { label: 'Ramadan Evenings', hours: 'Iftar – 2:00am (Sahur coffee bar open)' },
  { label: 'Eid Day 1', hours: '5:00pm – 12:00am' },
  { label: 'Public Holidays', hours: '9:00am – 11:30pm' },
];

export function getLiveOpenStatus(now = new Date()) {
  const dayIdx = now.getDay();
  const today = OPENING_HOURS.find((h) => h.dayIndex === dayIdx) || OPENING_HOURS[0];
  if (today.closed) {
    return { isOpen: false, label: 'Closed today', today };
  }
  const [oh, om] = today.open.split(':').map(Number);
  const [ch, cm] = today.close.split(':').map(Number);
  const mins = now.getHours() * 60 + now.getMinutes();
  const openMins = oh * 60 + om;
  const closeMins = ch * 60 + cm;
  if (mins >= openMins && mins < closeMins) {
    const closeDisplay = today.display.split('–')[1]?.trim() || today.close;
    return { isOpen: true, label: `Open until ${closeDisplay}`, today };
  }
  if (mins < openMins) {
    const openDisplay = today.display.split('–')[0]?.trim() || today.open;
    return { isOpen: false, label: `Opens at ${openDisplay}`, today };
  }
  return { isOpen: false, label: 'Closed for tonight', today };
}

export const PHOTOS = {
  heroOven: '/images/hero-bar.jpg',
  storyThen: '/images/hero-table.jpg',
  storyNow: '/images/hero-latte-pour.jpg',
  celebrationCake: '/images/preorder-box.jpg',
  birthdayCake: '/images/preorder-box.jpg',
  storefront: '/images/hero-bar.jpg',
};

export const MARQUEE_ITEMS = [
  'Tap NFC to order',
  'Iced Latte',
  'Espresso',
  'Flat White',
  'Vienna Coffee',
  'Irish Coffee',
  'Macchiato',
  'Live kitchen sync',
  'Raast · Card · Cash',
  'Butter Croissant',
];

export const OUR_PICKS = [
  {
    id: 'iced-latte',
    name: 'Iced Latte',
    price: 'Rs 600',
    badge: 'Best seller',
    dietary: 'Oat available',
    description: 'Double house espresso over cold milk and crystal ice — smooth, crisp, and balanced.',
    image: '/images/card-iced-latte.jpg',
  },
  {
    id: 'espresso',
    name: 'Espresso',
    price: 'Rs 450',
    badge: 'Pure roast',
    dietary: 'Vegan',
    description: 'Pure strong coffee pulled with thick tiger-striped crema and dark cocoa notes.',
    image: '/images/card-espresso.jpg',
  },
  {
    id: 'flat-white',
    name: 'Flat White',
    price: 'Rs 600',
    badge: 'Barista pick',
    dietary: 'Oat available',
    description: 'Rich double espresso folded into a thin, velvety layer of micro-foam.',
    image: '/images/card-flat-white.jpg',
  },
  {
    id: 'latte',
    name: 'House Latte',
    price: 'Rs 620',
    badge: 'Smooth',
    dietary: 'Oat available',
    description: 'Espresso with plenty of silky steamed milk and a light finish of foam.',
    image: '/images/card-house-latte.jpg',
  },
  {
    id: 'irish-coffee',
    name: 'Irish Coffee',
    price: 'Rs 690',
    badge: 'Specialty',
    dietary: 'Halal cream',
    description: 'Freshly brewed coffee layered with rich Irish cream flavour and chilled cream.',
    image: '/images/card-irish.jpg',
  },
  {
    id: 'vienna-coffee',
    name: 'Vienna Coffee',
    price: 'Rs 720',
    badge: 'Signature',
    dietary: 'House fav',
    description: 'Bold double espresso crowned with softly whipped vanilla cream.',
    image: '/images/card-vienna.jpg',
  },
];

const CATEGORY_META = {
  'hot-coffee': {
    subtitle: 'Dialled in every morning with single-origin medium-dark beans.',
    dietary: ['Oat available'],
    allergens: 'Milk (oat/almond available)',
  },
  'iced-coffee': {
    subtitle: 'Chilled espresso favourites built for warm Lahore afternoons.',
    dietary: ['Oat available'],
    allergens: 'Milk (oat/almond available)',
  },
  'specialty-coffee': {
    subtitle: 'House creations crafted exclusively at Brew House Gulberg.',
    dietary: ['Signature'],
    allergens: 'Milk, nuts (pistachio latte)',
  },
  'ramen-and-asian': {
    subtitle: 'Slow-simmered broths, dim sum baskets, and crispy pan-seared gyoza.',
    dietary: ['Hot kitchen'],
    allergens: 'Wheat, egg, soya',
  },
  'tea-and-chai': {
    subtitle: 'Slow-brewed karak, Kashmiri pink tea, and ceremonial matcha.',
    dietary: ['House brewed'],
    allergens: 'Milk, nuts (Kashmiri chai)',
  },
  'sandwiches-and-burgers': {
    subtitle: 'Smashed burgers, pressed sourdough paninis, clubs, and pasta.',
    dietary: ['Halal'],
    allergens: 'Wheat, milk, egg',
  },
  'breakfast-and-sides': {
    subtitle: 'All-day sourdough toast, buttermilk pancakes, and loaded sides.',
    dietary: ['Fresh kitchen'],
    allergens: 'Wheat, milk, egg',
  },
  'bakery-and-desserts': {
    subtitle: 'Warm croissants, fudgy brownies, cheesecake, and brioche rolls.',
    dietary: ['Vegetarian'],
    allergens: 'Wheat, milk, egg',
  },
  'coolers-and-shakes': {
    subtitle: 'Freshly squeezed citrus coolers and hand-spun gelato shakes.',
    dietary: ['Chilled'],
    allergens: 'Milk (shakes)',
  },
};

function formatCatalogPrice(price) {
  return `Rs ${Number(price || 0).toLocaleString('en-PK')}`;
}

export function getActiveNfcMenuHref(query = '') {
  let baseHref = SITE_CONFIG.nfcDemoHref;
  try {
    const savedTable = sessionStorage.getItem('brew-house-table') || '';
    const savedKey = sessionStorage.getItem('brew-house-table-key') || '';
    const num = Number(savedTable);
    if (/^\d{1,2}$/.test(savedTable) && num >= 1 && num <= 12) {
      baseHref = savedKey ? `/t/${num}?k=${encodeURIComponent(savedKey)}` : `/table?table=${num}`;
    }
  } catch { /* ignore */ }
  if (!query) return baseHref;
  return `${baseHref}${baseHref.includes('?') ? '&' : '?'}q=${encodeURIComponent(query)}`;
}

const COFFEE_TASTING_PROFILES = {
  espresso: { notes: 'Dark cocoa · Thick crema', strength: 5 },
  'double espresso': { notes: 'Bold roast · Bittersweet', strength: 5 },
  americano: { notes: 'Clean · Toasted almond', strength: 4 },
  lungo: { notes: 'Smooth · Roasted walnut', strength: 4 },
  cortado: { notes: 'Balanced · Warm caramel', strength: 4 },
  'flat white': { notes: 'Velvety microfoam · Cocoa', strength: 4 },
  cappuccino: { notes: 'Airy foam · Nutty finish', strength: 3 },
  latte: { notes: 'Silky milk · Soft sweet', strength: 3 },
  'house latte': { notes: 'Silky milk · Soft sweet', strength: 3 },
  macchiato: { notes: 'Espresso kiss · Rich', strength: 4 },
  'iced latte': { notes: 'Chilled · Crisp & creamy', strength: 3 },
  'iced americano': { notes: 'Bright · Refreshing roast', strength: 4 },
  'cold brew': { notes: '18-hr steep · Chocolatey', strength: 5 },
  'spanish latte': { notes: 'Condensed milk · Sweet', strength: 3 },
  'pistachio latte': { notes: 'Roasted pistachio · Silky', strength: 3 },
  'salted caramel latte': { notes: 'Sea salt · Golden toffee', strength: 3 },
  'irish coffee': { notes: 'Velvet cream · Warm spice', strength: 4 },
  'vienna coffee': { notes: 'Bold shot · Vanilla cream', strength: 4 },
};

export const MENU_CATEGORIES = CANONICAL_CATALOG.map((cat) => {
  const meta = CATEGORY_META[cat.slug] || {
    subtitle: 'Prepared fresh to order at Brew House Gulberg.',
    dietary: ['House menu'],
    allergens: 'Ask barista for allergen details',
  };
  return {
    id: cat.slug,
    title: cat.name,
    subtitle: meta.subtitle,
    items: cat.items.map((item) => {
      const isBlackCoffee = /espresso|americano|cold brew/i.test(item.name);
      const tasting = COFFEE_TASTING_PROFILES[item.name.toLowerCase()] || null;
      return {
        name: item.name,
        price: formatCatalogPrice(item.price),
        description: item.description,
        dietary: isBlackCoffee ? ['Vegan'] : meta.dietary,
        allergens: isBlackCoffee ? 'None' : meta.allergens,
        image: item.imageUrl,
        tasting,
      };
    }),
  };
});

export const CATERING_PACKAGES = [
  {
    id: 'coffee-flask-box',
    name: 'Office Coffee & Croissant Box',
    price: 'Rs 6,500',
    serves: 'Serves 8–10',
    description: '2L insulated filter/latte flask, cups, sugar, oat/dairy milk, and 10 warm butter croissants.',
  },
  {
    id: 'iced-latte-crate',
    name: 'Iced Latte Party Crate',
    price: 'Rs 7,800',
    serves: '12 chilled bottles',
    description: '12 sealed 300ml bottles of Iced Latte, Spanish Latte & Cold Brew ready to pour over ice.',
  },
  {
    id: 'study-group-table',
    name: 'Reserved Group Table Bundle',
    price: 'Rs 5,400',
    serves: '6–8 guests',
    description: 'Guaranteed window table with power outlets, 5G Wi-Fi, 6 signature coffees & shared pastry platter.',
  },
  {
    id: 'event-barista-spread',
    name: 'Studio & Meetup Spread',
    price: 'From Rs 14,500',
    serves: 'Serves 20–30',
    description: 'Hot & iced coffee dispensers plus assorted sandwiches, brownies, and allergen-labelled boxes.',
  },
];

export const REVIEWS = [
  {
    id: 'rev-1',
    quote: 'Tapped the NFC sticker on Table 5, ordered two Iced Lattes and croissants in 20 seconds, and they arrived steaming hot.',
    author: 'Ayesha K.',
    source: 'Gulberg guest',
  },
  {
    id: 'rev-2',
    quote: 'Best Flat White on MM Alam Road — and the live order tracker plus instant Raast QR checkout makes it effortless.',
    author: 'Hamza R.',
    source: 'Gulberg guest',
  },
  {
    id: 'rev-3',
    quote: 'We shared one Table Tab across four friends, called the waiter with one tap, and got free 5G Wi-Fi automatically.',
    author: 'Zainab M.',
    source: 'Gulberg guest',
  },
  {
    id: 'rev-4',
    quote: 'Booked an Office Coffee & Croissant Box for our Monday standup — arrived hot, sealed, and every cup clearly labelled.',
    author: 'Bilal T.',
    source: 'Gulberg guest',
  },
  {
    id: 'rev-5',
    quote: 'The Vienna Coffee and warm butter croissant are my daily ritual. Zero queue, zero waiting for the bill.',
    author: 'Sana F.',
    source: 'Gulberg guest',
  },
];

export const GALLERY_TABS = [
  {
    id: 'awning',
    label: 'Gulberg III storefront',
    caption: 'Our warm neighbourhood espresso bar on MM Alam Road, Gulberg III, Lahore.',
    image: '/images/hero-bar.jpg',
  },
  {
    id: 'espresso',
    label: 'The espresso bar',
    caption: 'Single-origin shots pulled fresh and synced live with our kitchen display.',
    image: '/images/hero-latte-pour.jpg',
  },
  {
    id: 'nfc-tables',
    label: 'NFC-enabled tables',
    caption: '12 verified indoor, window, and patio tables — just tap your phone to order.',
    image: '/images/hero-table.jpg',
  },
  {
    id: 'pastry',
    label: 'Morning bakes',
    caption: 'Flaky croissants, fudge brownies, and warm bites baked fresh daily.',
    image: '/images/hero-croissants.jpg',
  },
];

export const FAQS = [
  {
    id: 'how-nfc',
    question: 'How does NFC or QR table ordering work?',
    answer: 'Every table at Brew House has both an NFC sticker and a QR code card with a unique verified key. Tap your phone to the NFC tag — or if your phone does not have NFC, simply scan the QR code with your camera. Your table menu opens immediately and displays our Free 5G Wi-Fi password right at the top.',
  },
  {
    id: 'no-app',
    question: 'Do I need to download an app?',
    answer: 'No app required! Everything runs cleanly in Safari or Chrome. You can customize milk, syrups, and extra shots, view your shared Table Tab, connect to Free Guest Wi-Fi, or call a waiter with one tap.',
  },
  {
    id: 'payment',
    question: 'How do I pay — Cash, Card, or Raast?',
    answer: 'You can pay Cash at Counter (16% PRA GST), Card at Table/Counter (5% PRA GST), or scan our instant Raast / JazzCash / EasyPaisa QR code right inside your basket (5% PRA GST).',
  },
  {
    id: 'split-tab',
    question: 'Can my friends and I share one table tab?',
    answer: 'Yes! Everyone at the same table can tap the NFC tag on their own phone and add drinks or food. Tap "Table Tab" anytime to see everything ordered for your table in real time.',
  },
  {
    id: 'reserve',
    question: 'How far ahead should I reserve a table or group order?',
    answer: 'Walk-ins are always welcome, and you can book a seat instantly online with zero deposit. For office coffee boxes or groups of 8+, send us a request at least 24 hours ahead.',
  },
  {
    id: 'milk-allergens',
    question: 'Do you offer oat/almond milk and allergen info?',
    answer: 'Yes — oat, almond, and soy milk are available for every espresso drink. Our kitchen handles milk, wheat, eggs, soya, and tree nuts daily, so please add any allergy note right in your order or ask our baristas.',
  },
];
