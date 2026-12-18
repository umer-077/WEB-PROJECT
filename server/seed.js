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
    name: 'Ramen & Asian Fusion',
    slug: 'ramen-and-asian',
    base: 850,
    image: 'photo-1569718212165-3a8278d5f624',
    items: [
      { name: 'Signature Tonkotsu Ramen', price: 1250, description: 'Slow-simmered broth, springy noodles, soft-boiled egg, narutomaki & crispy garlic oil.', imageUrl: 'https://images.unsplash.com/photo-1569718212165-3a8278d5f624?auto=format&fit=crop&w=900&q=80', featured: true },
      { name: 'Steamed Dim Sum Basket', price: 850, description: 'Hand-pleated bamboo basket dumplings served hot with chili-soy dipping sauce.', imageUrl: 'https://images.unsplash.com/photo-1563245372-f21724e3856d?auto=format&fit=crop&w=900&q=80', featured: true },
      { name: 'Wok-Tossed Fried Rice', price: 920, description: 'High-flame jasmine rice with toasted sesame, scallions, egg & umami glaze.', imageUrl: 'https://images.unsplash.com/photo-1603133872878-684f208fb84b?auto=format&fit=crop&w=900&q=80', featured: true },
      { name: 'Tokyo Sushi Rolls', price: 1350, description: '8-piece chef selection maki rolls with pickled ginger, wasabi & soy.', imageUrl: 'https://images.unsplash.com/photo-1579871494447-9811cf80d66c?auto=format&fit=crop&w=900&q=80', featured: true },
      { name: 'Crispy Pan-Seared Dumplings', price: 780, description: 'Golden-bottom gyoza stuffed with seasoned chicken, ginger & chives.', imageUrl: 'https://images.unsplash.com/photo-1496116218417-1a781b1c416c?auto=format&fit=crop&w=900&q=80', featured: true },
      { name: 'Spicy Miso Ramen', price: 1180, description: 'Rich red miso broth, chili tare, jammy egg, sweet corn & nori sheets.', imageUrl: 'https://images.unsplash.com/photo-1557872943-16a5ac26437e?auto=format&fit=crop&w=900&q=80', featured: true },
    ],
  },
  {
    name: 'Hot coffee',
    slug: 'hot-coffee',
    base: 350,
    image: 'photo-1509042239860-f550ce710b93',
    items: [
      { name: 'Espresso', price: 450, description: 'pure strong coffee', imageUrl: '/images/espresso.jpg', featured: true },
      { name: 'Americano', price: 480, description: 'espresso + hot water', imageUrl: '/images/americano.jpg', featured: true },
      { name: 'Lungo', price: 500, description: 'long espresso, more water', imageUrl: '/images/lungo.jpg', featured: true },
      'Double Espresso',
      'Cortado',
      'House Filter Coffee',
      'Single-Origin Pour Over',
      'French Press Coffee',
    ],
  },
  {
    name: 'Iced coffee',
    slug: 'iced-coffee',
    base: 450,
    image: 'photo-1461023058943-07fcbe16d735',
    items: [
      {
        name: 'Iced Latte',
        price: 600,
        description: 'A refreshing coffee drink made with espresso, cold milk, and ice. Smooth, light flavor balancing the strength of espresso with the creaminess of milk.',
        imageUrl: '/images/launch-iced-latte.jpg',
        featured: true,
      },
      'Classic Iced Coffee',
      'Iced Americano',
      'Iced Mocha',
      'Iced Caramel Coffee',
      'Vanilla Cold Brew',
      'Nitro Cold Brew',
      'Iced Spanish Latte',
    ],
  },
  {
    name: 'Milk based coffee',
    slug: 'milk-based-coffee',
    base: 500,
    image: 'photo-1570968915860-54d5c301fa9f',
    items: [
      { name: 'Latte', price: 620, description: 'espresso + lots of milk + little foam', imageUrl: '/images/latte.jpg', featured: true },
      { name: 'Macchiato', price: 590, description: 'espresso + small milk foam', imageUrl: '/images/macchiato.jpg', featured: true },
      { name: 'Flat White', price: 600, description: 'espresso + thin layer of milk foam', imageUrl: '/images/flat-white.jpg', featured: true },
      'Cappuccino',
      'Cafe au Lait',
      'Cafe Mocha',
      'Vanilla Latte',
      'White Chocolate Mocha',
    ],
  },
  {
    name: 'Specialty coffee',
    slug: 'specialty-coffee',
    base: 650,
    image: 'photo-1511920170033-f8396924c348',
    items: [
      { name: 'Irish Coffee', price: 690, description: 'coffee + Irish cream + cream', imageUrl: '/images/irish-coffee.jpg', featured: true },
      { name: 'Vienna Coffee', price: 720, description: 'espresso + whipped cream', imageUrl: '/images/vienna-coffee.jpg', featured: true },
      'Saffron Latte',
      'Pistachio Latte',
      'Rose Cardamom Latte',
      'Cinnamon Honey Latte',
      'Salted Caramel Latte',
      'Affogato',
    ],
  },
  { name: 'Tea and chai', slug: 'tea-and-chai', base: 220, image: 'photo-1571934811356-5cc061b6821f', items: ['Doodh Patti Chai', 'Karak Chai', 'Kashmiri Pink Tea', 'Masala Chai', 'Elaichi Chai', 'English Breakfast Tea', 'Earl Grey Tea', 'Lemon Ginger Tea'] },
  { name: 'Sandwiches', slug: 'sandwiches', base: 650, image: 'photo-1528735602780-2552fd46c7af', items: ['Chicken Club Sandwich', 'Grilled Chicken and Cheese', 'Tuna Melt Sandwich', 'Smoked Turkey and Swiss', 'Classic Egg Mayo Sandwich', 'Caprese Mozzarella Sandwich', 'Roast Beef Cheddar Sandwich', 'Crispy Chicken Sandwich'] },
  { name: 'Burgers', slug: 'burgers', base: 850, image: 'photo-1568901346375-23c9450c58cd', items: ['Classic Beef Burger', 'Brew House Smash Burger', 'BBQ Bacon Beef Burger', 'Mushroom Swiss Burger', 'Crispy Chicken Burger', 'Spicy Zinger Burger', 'Grilled Chicken Burger', 'Black Bean Veggie Burger'] },
  { name: 'Wraps and paninis', slug: 'wraps-and-paninis', base: 650, image: 'photo-1529258283598-8d6fe60b27f4', items: ['Chicken Caesar Wrap', 'Spicy Chicken Wrap', 'Grilled Vegetable Wrap', 'Chicken Pesto Panini', 'Three Cheese Panini', 'Turkey Avocado Panini', 'Falafel Hummus Wrap', 'BBQ Chicken Panini'] },
  { name: 'Pasta', slug: 'pasta', base: 850, image: 'photo-1473093295043-cdd812d0e601', items: ['Chicken Alfredo Pasta', 'Penne Arrabbiata', 'Creamy Mushroom Fettuccine', 'Chicken Pesto Penne', 'Beef Lasagna', 'Macaroni and Cheese', 'Spaghetti Bolognese', 'Roasted Vegetable Pasta'] },
  { name: 'Breakfast', slug: 'breakfast', base: 500, image: 'photo-1533089860892-a7c6f0a88666', items: ['Anda Paratha Breakfast Plate', 'Omelette and Toast', 'Avocado and Egg Toast', 'Fluffy Buttermilk Pancakes', 'French Toast with Fruit', 'Shakshuka with Sourdough', 'Granola Yogurt Bowl', 'Chicken Sausage Breakfast Roll'] },
  { name: 'Desserts and bakery', slug: 'desserts-and-bakery', base: 250, image: 'photo-1578985545062-69928b1d9587', items: ['Chocolate Fudge Brownie', 'New York Cheesecake', 'Red Velvet Cake Slice', 'Butter Croissant', 'Almond Croissant', 'Cinnamon Roll', 'Blueberry Muffin', 'Chocolate Chip Cookie'] },
  { name: 'Cold drinks and shakes', slug: 'cold-drinks-and-shakes', base: 350, image: 'photo-1544145945-f90425340c7e', items: ['Fresh Lemonade', 'Mint Margarita', 'Mango Lassi', 'Strawberry Milkshake', 'Chocolate Milkshake', 'Oreo Cookie Shake', 'Fresh Orange Juice', 'Mango Smoothie'] },
  { name: 'Sides', slug: 'sides', base: 250, image: 'photo-1576107232684-1279f390859f', items: ['French Fries', 'Loaded Cheese Fries', 'Onion Rings', 'Chicken Nuggets', 'Mozzarella Sticks', 'Garlic Bread', 'Coleslaw', 'Side Garden Salad'] },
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
const legacySlugs = ['coffee', 'espresso', 'tea', 'matcha', 'cold-drinks', 'smoothies', 'breakfast', 'bakery', 'sandwiches', 'salads', 'desserts', 'kids', 'retail'];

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
