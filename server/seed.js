import 'dotenv/config';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { connectDatabase } from './src/config/database.js';
import { connectMysql, closeMysql, query } from './src/config/mysql.js';
import Category from './src/models/Category.js';
import MenuItem from './src/models/MenuItem.js';
import Setting from './src/models/Setting.js';
import { menuOptionsForCategory } from './src/config/menuOptions.js';
import { normalizePhone } from './src/utils/phone.js';

const sharedDemoPassword = String(process.env.SEED_DEMO_PASSWORD || '').trim();
const staffAccounts = [
  { name: 'Umer Aqeel', email: 'owner@brewhouse.local', role: 'owner', password: String(process.env.STAFF_OWNER_PASSWORD || sharedDemoPassword).trim() },
  { name: 'Hamza Raza', email: 'manager@brewhouse.local', role: 'manager', password: String(process.env.STAFF_MANAGER_PASSWORD || sharedDemoPassword).trim() },
  { name: 'Sana Tariq', email: 'cashier@brewhouse.local', role: 'cashier', password: String(process.env.STAFF_CASHIER_PASSWORD || sharedDemoPassword).trim() },
  { name: 'Demo Kitchen', email: 'kitchen@brewhouse.local', role: 'kitchen', password: String(process.env.STAFF_KITCHEN_PASSWORD || sharedDemoPassword).trim() },
];
if (staffAccounts.some((acc) => !acc.password)) {
  throw new Error('Missing staff seed passwords. Set SEED_DEMO_PASSWORD or STAFF_*_PASSWORD in server/.env before running seed.');
}

const menu = [
  {
    name: 'Hot Coffee',
    slug: 'hot-coffee',
    base: 450,
    image: 'photo-1509042239860-f550ce710b93',
    items: [
      { name: 'Espresso', price: 450, description: 'Rich double-pulled house roast with velvety golden crema.', imageUrl: '/images/card-espresso.jpg', featured: true },
      { name: 'Americano', price: 480, description: 'Bold espresso lengthened with hot filtered water for a clean finish.', imageUrl: '/images/card-americano.jpg', featured: true },
      { name: 'Latte', price: 620, description: 'Smooth house espresso poured into silky steamed milk.', imageUrl: '/images/card-house-latte.jpg', featured: true },
      { name: 'Flat White', price: 600, description: 'Double ristretto folded with glossy micro-foamed milk.', imageUrl: '/images/card-flat-white.jpg', featured: true },
      { name: 'Cappuccino', price: 590, description: 'Balanced espresso topped with thick, airy steamed milk foam.', imageUrl: '/images/card-macchiato.jpg', featured: true },
    ],
  },
  {
    name: 'Iced Coffee',
    slug: 'iced-coffee',
    base: 600,
    image: 'photo-1461023058943-07fcbe16d735',
    items: [
      { name: 'Iced Latte', price: 600, description: 'Chilled espresso swirled with cold milk over crystal ice.', imageUrl: '/images/card-iced-latte.jpg', featured: true },
      { name: 'Iced Spanish Latte', price: 650, description: 'Velvety sweetened condensed milk and double espresso poured over ice.', imageUrl: '/images/launch-iced-latte.jpg', featured: true },
      { name: 'Iced Caramel Coffee', price: 660, description: 'Buttery golden caramel ribboned through iced espresso and creamy milk.', imageUrl: '/images/card-macchiato.jpg', featured: true },
      { name: 'Vanilla Cold Brew', price: 620, description: '18-hour slow-steeped cold brew kissed with Madagascar vanilla cream.', imageUrl: '/images/hero-table.jpg', featured: false },
    ],
  },
  {
    name: 'Specialty Coffee',
    slug: 'specialty-coffee',
    base: 690,
    image: 'photo-1511920170033-f8396924c348',
    items: [
      { name: 'Pistachio Latte', price: 720, description: 'Creamy roasted pistachio folded into silky milk and house espresso.', imageUrl: '/images/card-flat-white.jpg', featured: true },
      { name: 'Salted Caramel Latte', price: 690, description: 'Warm sea-salted caramel balanced against bold double espresso.', imageUrl: '/images/card-macchiato.jpg', featured: true },
      { name: 'Irish Coffee', price: 690, description: 'Aromatic espresso infused with non-alcoholic Irish cream and thick whip.', imageUrl: '/images/card-irish.jpg', featured: true },
      { name: 'Vienna Coffee', price: 720, description: 'Rich espresso crowned with a cloud of freshly whipped cream.', imageUrl: '/images/card-vienna.jpg', featured: true },
    ],
  },
  {
    name: 'Tea & Chai',
    slug: 'tea-and-chai',
    base: 280,
    image: 'photo-1571934811356-5cc061b6821f',
    items: [
      { name: 'Karak Chai', price: 280, description: 'Slow-brewed strong tea simmered with creamy milk and crushed cardamom.', imageUrl: 'https://images.unsplash.com/photo-1571934811356-5cc061b6821f?auto=format&fit=crop&w=900&q=80', featured: true },
      { name: 'Kashmiri Pink Tea', price: 350, description: 'Velvety blush-pink chai finished with crushed pistachios and almonds.', imageUrl: 'https://images.unsplash.com/photo-1544787219-7f47ccb76574?auto=format&fit=crop&w=900&q=80', featured: false },
      { name: 'Iced Matcha Latte', price: 680, description: 'Ceremonial Japanese green tea whisked over cold milk and ice.', imageUrl: 'https://images.unsplash.com/photo-1515823064-d6e0c04616a7?auto=format&fit=crop&w=900&q=80', featured: false },
    ],
  },
  {
    name: 'Sandwiches & Toast',
    slug: 'sandwiches-and-toast',
    base: 720,
    image: 'photo-1528735602780-2552fd46c7af',
    items: [
      { name: 'Chicken Club Sandwich', price: 790, description: 'Triple-decker toasted club with grilled chicken, egg, cheddar & house spread.', imageUrl: 'https://images.unsplash.com/photo-1528735602780-2552fd46c7af?auto=format&fit=crop&w=900&q=80', featured: true },
      { name: 'Chicken Pesto Panini', price: 820, description: 'Pressed sourdough stuffed with basil pesto chicken and melted mozzarella.', imageUrl: 'https://images.unsplash.com/photo-1509722747041-616f39b57569?auto=format&fit=crop&w=900&q=80', featured: true },
      { name: 'Grilled Chicken & Cheese Sandwich', price: 760, description: 'Warm artisan loaf layered with herb-grilled chicken and melted cheddar.', imageUrl: 'https://images.unsplash.com/photo-1550507992-eb63ffee0847?auto=format&fit=crop&w=900&q=80', featured: false },
      { name: 'Smoked Turkey & Swiss Sandwich', price: 850, description: 'Toasted sourdough stacked with smoked turkey, Swiss cheese & Dijon mustard.', imageUrl: 'https://images.unsplash.com/photo-1553909489-cd47e0907980?auto=format&fit=crop&w=900&q=80', featured: false },
      { name: 'Avocado & Egg Toast', price: 720, description: 'Toasted country sourdough topped with smashed avocado and poached eggs.', imageUrl: 'https://images.unsplash.com/photo-1525351484163-7529414344d8?auto=format&fit=crop&w=900&q=80', featured: false },
    ],
  },
  {
    name: 'Bakery & Pastries',
    slug: 'bakery-and-pastries',
    base: 380,
    image: 'photo-1578985545062-69928b1d9587',
    items: [
      { name: 'Butter Croissant', price: 380, description: 'Flaky French-butter pastry baked golden fresh every morning.', imageUrl: '/images/hero-croissants.jpg', featured: true },
      { name: 'Almond Croissant', price: 450, description: 'Twice-baked croissant filled with sweet almond frangipane and toasted flakes.', imageUrl: 'https://images.unsplash.com/photo-1555507036-ab1f4038808a?auto=format&fit=crop&w=900&q=80', featured: false },
      { name: 'Chocolate Fudge Brownie', price: 420, description: 'Warm gooey dark-chocolate brownie with a crackly fudgy top.', imageUrl: 'https://images.unsplash.com/photo-1564355808539-22fda35bed7e?auto=format&fit=crop&w=900&q=80', featured: true },
      { name: 'New York Cheesecake', price: 580, description: 'Silky baked vanilla cheesecake on a buttery biscuit crust.', imageUrl: 'https://images.unsplash.com/photo-1533134242443-d4fd215305ad?auto=format&fit=crop&w=900&q=80', featured: false },
    ],
  },
];

const localCoffeeImage = name => {
  if (/iced\s*(spanish\s*)?latte/i.test(name)) return '/images/launch-iced-latte.jpg';
  if (/vienna|affogato/i.test(name)) return '/images/vienna-coffee.jpg';
  if (/irish\s*coffee|mocha/i.test(name)) return '/images/irish-coffee.jpg';
  if (/macchiato|caramel/i.test(name)) return '/images/macchiato.jpg';
  if (/flat\s*white|cappuccino|cortado/i.test(name)) return '/images/flat-white.jpg';
  if (/lungo|pour\s*over|filter\s*coffee|french\s*press|cold\s*brew/i.test(name)) return '/images/lungo.jpg';
  if (/americano|decaf/i.test(name)) return '/images/americano.jpg';
  if (/espresso/i.test(name)) return '/images/espresso.jpg';
  if (/latte|cafe\s*au\s*lait/i.test(name)) return '/images/latte.jpg';
  return '';
};
const imageUrl = (photo, name = '') => localCoffeeImage(name) || `https://images.unsplash.com/${photo}?auto=format&fit=crop&w=900&q=80`;
const legacySlugs = ['ramen-and-asian', 'milk-based-coffee', 'sandwiches-and-burgers', 'breakfast-and-sides', 'bakery-and-desserts', 'coolers-and-shakes', 'burgers', 'wraps-and-paninis', 'pasta', 'sides', 'cold-drinks-and-shakes', 'desserts-and-bakery', 'coffee', 'espresso', 'tea', 'matcha', 'cold-drinks', 'smoothies', 'breakfast', 'bakery', 'sandwiches', 'salads', 'desserts', 'kids', 'retail'];

async function seed() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEMO_SEED !== 'true') {
    throw new Error('Refusing to seed demo users in production. Set ALLOW_DEMO_SEED=true only for a deliberate, controlled seed run.');
  }

  // 1. Connect both MongoDB (catalog/settings) and MySQL (relational staff/tables/CRM)
  await Promise.all([connectDatabase(), connectMysql()]);

  // 2. Seed MongoDB: 13 categories x 8 items = 104 items + text index + cafe settings
  const seededSlugs = new Set(menu.map(category => category.slug));
  const obsoleteLegacySlugs = legacySlugs.filter(slug => !seededSlugs.has(slug));
  const oldCategories = await Category.find({ slug: { $in: obsoleteLegacySlugs } }).select('_id').lean();
  if (oldCategories.length) {
    const oldIds = oldCategories.map(category => category._id);
    await MenuItem.deleteMany({ category: { $in: oldIds } });
    await Category.deleteMany({ _id: { $in: oldIds } });
  }

  for (let categoryIndex = 0; categoryIndex < menu.length; categoryIndex += 1) {
    const categoryData = menu[categoryIndex];
    const category = await Category.findOneAndUpdate(
      { slug: categoryData.slug },
      { $set: { name: categoryData.name, sortOrder: categoryIndex, active: true, description: `${categoryData.name} at Brew House` } },
      { upsert: true, new: true, runValidators: true },
    );
    const categoryItemNames = categoryData.items.map(entry => (typeof entry === 'string' ? entry : entry.name));
    await MenuItem.deleteMany({ category: category._id, name: { $nin: categoryItemNames } });
    for (let itemIndex = 0; itemIndex < categoryData.items.length; itemIndex += 1) {
      const entry = categoryData.items[itemIndex];
      const name = typeof entry === 'string' ? entry : entry.name;
      const price = typeof entry === 'string' ? (categoryData.base + itemIndex * 50) : entry.price;
      const description = typeof entry === 'string'
        ? `Freshly prepared ${name.toLowerCase()} using quality ingredients.`
        : entry.description;
      const resolvedImage = typeof entry === 'string'
        ? imageUrl(categoryData.image, name)
        : (entry.imageUrl || imageUrl(categoryData.image, name));
      const featured = typeof entry === 'string' ? itemIndex === 0 : Boolean(entry.featured);
      const itemOptions = menuOptionsForCategory(categoryData.slug);
      await MenuItem.findOneAndUpdate(
        { name, category: category._id },
        {
          $set: {
            name,
            description,
            category: category._id,
            price,
            imageUrl: resolvedImage,
            available: true,
            featured,
            sortOrder: itemIndex,
            ...itemOptions,
          },
        },
        { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
      );
    }
  }
  await MenuItem.syncIndexes();
  await Setting.findOneAndUpdate(
    { key: 'main' },
    { $set: { cafeName: 'Brew House', currency: 'Rs', taxRate: 0.05 } },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
  );

  // 3. Seed MySQL: 4 role staff accounts (bcrypt), 12 tables, and sample CRM customers
  for (const account of staffAccounts) {
    const passwordHash = await bcrypt.hash(account.password, 12);
    await query(
      `INSERT INTO users (name, email, password_hash, role, active)
       VALUES (?, ?, ?, ?, 1)
       ON DUPLICATE KEY UPDATE name = VALUES(name), password_hash = VALUES(password_hash), role = VALUES(role), active = 1`,
      [account.name, account.email, passwordHash, account.role],
    );
  }

  const seededTables = [
    { tableNumber: 1, nfcKey: 't1k9a2', seats: 2, area: 'window' },
    { tableNumber: 2, nfcKey: 't2m4b8', seats: 2, area: 'window' },
    { tableNumber: 3, nfcKey: 't3p7c5', seats: 4, area: 'window' },
    { tableNumber: 4, nfcKey: 't4q2d9', seats: 4, area: 'window' },
    { tableNumber: 5, nfcKey: 't5r8e1', seats: 4, area: 'indoor' },
    { tableNumber: 6, nfcKey: 't6s3f4', seats: 4, area: 'indoor' },
    { tableNumber: 7, nfcKey: 't7u6g7', seats: 4, area: 'outdoor' },
    { tableNumber: 8, nfcKey: 't8v1h2', seats: 6, area: 'outdoor' },
    { tableNumber: 9, nfcKey: 't9w5j6', seats: 6, area: 'outdoor' },
    { tableNumber: 10, nfcKey: 't0x8k3', seats: 8, area: 'outdoor' },
    { tableNumber: 11, nfcKey: 't1y2m9', seats: 6, area: 'indoor' },
    { tableNumber: 12, nfcKey: 'a8f3c2', seats: 8, area: 'indoor' },
  ];
  for (const table of seededTables) {
    await query(
      `INSERT INTO cafe_tables (table_number, nfc_key, seats, area, status, active)
       VALUES (?, ?, ?, ?, 'available', 1)
       ON DUPLICATE KEY UPDATE
         seats = VALUES(seats),
         area = VALUES(area),
         nfc_key = IF(nfc_key = '' OR nfc_key IS NULL, VALUES(nfc_key), nfc_key),
         active = 1`,
      [table.tableNumber, table.nfcKey, table.seats, table.area],
    );
  }

  const sampleCustomers = [
    { name: 'Ayesha Siddiqui', phone: '+92 300-4128901', tags: ['VIP', 'Oat Milk'], notes: 'Prefers sunlit window tables.' },
    { name: 'Hamza Tariq', phone: '+92 333-4510922', tags: ['Regular', 'Evening'], notes: 'Orders burgers and espresso with friends.' },
    { name: 'Bilal Ahmed', phone: '+92 301-7723410', tags: ['Corporate', 'Group'], notes: 'Weekly team lunches at Table 6.' },
  ];
  for (const cust of sampleCustomers) {
    await query(
      `INSERT IGNORE INTO customers (name, phone, tags_json, notes) VALUES (?, ?, ?, ?)`,
      [cust.name, normalizePhone(cust.phone), JSON.stringify(cust.tags), cust.notes],
    );
  }

  console.info(`Seeded MongoDB (${menu.length} categories, ${menu.reduce((c, cat) => c + cat.items.length, 0)} items, text index, settings) and MySQL (${staffAccounts.length} staff users, 12 tables, ${sampleCustomers.length} sample CRM guests).`);
  if (process.env.NODE_ENV !== 'production') {
    console.info(sharedDemoPassword
      ? 'Seeded staff accounts using SEED_DEMO_PASSWORD.'
      : 'Seeded staff accounts using role-specific passwords (override via STAFF_*_PASSWORD or SEED_DEMO_PASSWORD).');
  }
  await Promise.all([mongoose.disconnect(), closeMysql()]);
}

seed().catch(async error => {
  console.error('Seed failed:', error);
  await Promise.allSettled([mongoose.disconnect(), closeMysql()]);
  process.exitCode = 1;
});
