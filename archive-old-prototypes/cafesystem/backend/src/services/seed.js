import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { connectMongo, closeMongo } from '../config/mongo.js';
import { connectMysql, closeMysql, query } from '../config/mysql.js';
import Category from '../models/Category.js';
import MenuItem from '../models/MenuItem.js';
import Setting from '../models/Setting.js';

const demoPassword = process.env.SEED_DEMO_PASSWORD || 'CafeDemo2026!';

const staffAccounts = [
  { name: 'Brew House Owner',   email: 'owner@brewhouse.local',   role: 'owner' },
  { name: 'Floor Manager',      email: 'manager@brewhouse.local', role: 'manager' },
  { name: 'Front Counter',      email: 'cashier@brewhouse.local', role: 'cashier' },
  { name: 'Barista & Kitchen',  email: 'kitchen@brewhouse.local', role: 'kitchen' },
];

const COFFEE_SLUGS = new Set(['hot-coffee', 'iced-coffee', 'milk-based-coffee', 'specialty-coffee']);
const BEV_SLUGS = new Set([...COFFEE_SLUGS, 'tea-and-chai', 'cold-drinks-and-shakes']);
const FOOD_SLUGS = new Set(['sandwiches', 'burgers', 'wraps-and-paninis', 'pasta', 'breakfast', 'sides']);

function optionsFor(slug) {
  return {
    sizes: BEV_SLUGS.has(slug)
      ? [{ name: 'Regular', priceDelta: 0 }, { name: 'Large', priceDelta: 150 }]
      : [],
    milks: COFFEE_SLUGS.has(slug) || slug === 'tea-and-chai'
      ? [{ name: 'Regular', priceDelta: 0 }, { name: 'Oat', priceDelta: 100 }, { name: 'Almond', priceDelta: 100 }, { name: 'Soy', priceDelta: 80 }]
      : [],
    syrups: COFFEE_SLUGS.has(slug)
      ? [{ name: 'None', priceDelta: 0 }, { name: 'Vanilla', priceDelta: 80 }, { name: 'Caramel', priceDelta: 80 }, { name: 'Hazelnut', priceDelta: 80 }]
      : [],
    addOns: FOOD_SLUGS.has(slug)
      ? [{ name: 'None', priceDelta: 0 }, { name: 'Extra Cheese', priceDelta: 120 }, { name: 'Garlic Dip', priceDelta: 60 }]
      : [],
    extraShotPrice: COFFEE_SLUGS.has(slug) ? 150 : null,
  };
}

const MENU_SEED = [
  {
    name: 'Hot coffee',
    slug: 'hot-coffee',
    base: 380,
    items: [
      { name: 'Espresso', price: 450, description: 'pure strong coffee', imageUrl: '/images/espresso.jpg', featured: true },
      { name: 'Americano', price: 480, description: 'espresso + hot water', imageUrl: '/images/americano.jpg', featured: true },
      { name: 'Lungo', price: 500, description: 'long espresso, more water', imageUrl: '/images/lungo.jpg', featured: true },
      'Double Espresso', 'Cortado', 'House Filter Coffee', 'Single-Origin Pour Over', 'French Press Coffee',
    ],
  },
  {
    name: 'Iced coffee',
    slug: 'iced-coffee',
    base: 480,
    items: [
      { name: 'Iced Latte', price: 600, description: 'A refreshing coffee drink made with espresso, cold milk, and ice.', imageUrl: '/images/launch-iced-latte.jpg', featured: true },
      'Classic Iced Coffee', 'Iced Americano', 'Iced Mocha', 'Iced Caramel Coffee', 'Vanilla Cold Brew', 'Nitro Cold Brew', 'Iced Spanish Latte',
    ],
  },
  {
    name: 'Milk based coffee',
    slug: 'milk-based-coffee',
    base: 520,
    items: [
      { name: 'Latte', price: 620, description: 'espresso + lots of milk + little foam', imageUrl: '/images/latte.jpg', featured: true },
      { name: 'Macchiato', price: 590, description: 'espresso + small milk foam', imageUrl: '/images/macchiato.jpg', featured: true },
      { name: 'Flat White', price: 600, description: 'espresso + thin layer of milk foam', imageUrl: '/images/flat-white.jpg', featured: true },
      'Cappuccino', 'Cafe au Lait', 'Cafe Mocha', 'Vanilla Latte', 'White Chocolate Mocha',
    ],
  },
  {
    name: 'Specialty coffee',
    slug: 'specialty-coffee',
    base: 650,
    items: [
      { name: 'Irish Coffee', price: 690, description: 'coffee + Irish cream + cream', imageUrl: '/images/irish-coffee.jpg', featured: true },
      { name: 'Vienna Coffee', price: 720, description: 'espresso + whipped cream', imageUrl: '/images/vienna-coffee.jpg', featured: true },
      'Saffron Latte', 'Pistachio Latte', 'Rose Cardamom Latte', 'Cinnamon Honey Latte', 'Salted Caramel Latte', 'Affogato',
    ],
  },
  { name: 'Tea and chai', slug: 'tea-and-chai', base: 240, items: ['Doodh Patti Chai', 'Karak Chai', 'Kashmiri Pink Tea', 'Masala Chai', 'Elaichi Chai', 'English Breakfast Tea', 'Earl Grey Tea', 'Lemon Ginger Tea'] },
  { name: 'Sandwiches', slug: 'sandwiches', base: 650, items: ['Chicken Club Sandwich', 'Grilled Chicken and Cheese', 'Tuna Melt Sandwich', 'Smoked Turkey and Swiss', 'Classic Egg Mayo Sandwich', 'Caprese Mozzarella Sandwich', 'Roast Beef Cheddar Sandwich', 'Crispy Chicken Sandwich'] },
  { name: 'Burgers', slug: 'burgers', base: 850, items: ['Classic Beef Burger', 'Brew House Smash Burger', 'BBQ Bacon Beef Burger', 'Mushroom Swiss Burger', 'Crispy Chicken Burger', 'Spicy Zinger Burger', 'Grilled Chicken Burger', 'Black Bean Veggie Burger'] },
  { name: 'Wraps and paninis', slug: 'wraps-and-paninis', base: 650, items: ['Chicken Caesar Wrap', 'Spicy Chicken Wrap', 'Grilled Vegetable Wrap', 'Chicken Pesto Panini', 'Three Cheese Panini', 'Turkey Avocado Panini', 'Falafel Hummus Wrap', 'BBQ Chicken Panini'] },
  { name: 'Pasta', slug: 'pasta', base: 880, items: ['Chicken Alfredo Pasta', 'Penne Arrabbiata', 'Creamy Mushroom Fettuccine', 'Chicken Pesto Penne', 'Beef Lasagna', 'Macaroni and Cheese', 'Spaghetti Bolognese', 'Roasted Vegetable Pasta'] },
  { name: 'Breakfast', slug: 'breakfast', base: 520, items: ['Anda Paratha Breakfast Plate', 'Omelette and Toast', 'Avocado and Egg Toast', 'Fluffy Buttermilk Pancakes', 'French Toast with Fruit', 'Shakshuka with Sourdough', 'Granola Yogurt Bowl', 'Chicken Sausage Breakfast Roll'] },
  { name: 'Desserts and bakery', slug: 'desserts-and-bakery', base: 280, items: ['Chocolate Fudge Brownie', 'New York Cheesecake', 'Red Velvet Cake Slice', 'Butter Croissant', 'Almond Croissant', 'Cinnamon Roll', 'Blueberry Muffin', 'Chocolate Chip Cookie'] },
  { name: 'Cold drinks and shakes', slug: 'cold-drinks-and-shakes', base: 360, items: ['Fresh Lemonade', 'Mint Margarita', 'Mango Lassi', 'Strawberry Milkshake', 'Chocolate Milkshake', 'Oreo Cookie Shake', 'Fresh Orange Juice', 'Mango Smoothie'] },
  { name: 'Sides', slug: 'sides', base: 280, items: ['French Fries', 'Loaded Cheese Fries', 'Onion Rings', 'Chicken Nuggets', 'Mozzarella Sticks', 'Garlic Bread', 'Coleslaw', 'Side Garden Salad'] },
];

function fallbackImage(name) {
  if (/iced\s*(spanish\s*)?latte/i.test(name)) return '/images/launch-iced-latte.jpg';
  if (/vienna|affogato/i.test(name)) return '/images/vienna-coffee.jpg';
  if (/irish\s*coffee|mocha/i.test(name)) return '/images/irish-coffee.jpg';
  if (/macchiato|caramel/i.test(name)) return '/images/macchiato.jpg';
  if (/flat\s*white|cappuccino|cortado/i.test(name)) return '/images/flat-white.jpg';
  if (/lungo|pour\s*over|filter|french\s*press|cold\s*brew/i.test(name)) return '/images/lungo.jpg';
  if (/americano/i.test(name)) return '/images/americano.jpg';
  if (/espresso/i.test(name)) return '/images/espresso.jpg';
  if (/latte|au\s*lait/i.test(name)) return '/images/latte.jpg';
  return '';
}

async function seed() {
  await Promise.all([connectMongo(), connectMysql()]);

  // 1. Seed MongoDB: 13 categories x 8 items = 104 items + text index + Cafe Settings
  let totalItems = 0;
  for (let catIdx = 0; catIdx < MENU_SEED.length; catIdx += 1) {
    const catSpec = MENU_SEED[catIdx];
    const category = await Category.findOneAndUpdate(
      { slug: catSpec.slug },
      { $set: { name: catSpec.name, sortOrder: catIdx, active: true, description: `${catSpec.name} freshly prepared at Brew House.` } },
      { upsert: true, new: true, runValidators: true },
    );

    const opts = optionsFor(catSpec.slug);
    for (let i = 0; i < catSpec.items.length; i += 1) {
      const entry = catSpec.items[i];
      const isObj = typeof entry !== 'string';
      const name = isObj ? entry.name : entry;
      const price = isObj ? entry.price : catSpec.base + i * 50;
      const description = isObj ? entry.description : `Freshly prepared ${name.toLowerCase()} with quality ingredients.`;
      const imageUrl = isObj ? (entry.imageUrl || fallbackImage(name)) : fallbackImage(name);
      const featured = isObj ? Boolean(entry.featured) : i === 0;

      await MenuItem.findOneAndUpdate(
        { name, category: category._id },
        {
          $set: {
            name,
            description,
            category: category._id,
            price,
            imageUrl,
            available: true,
            featured,
            sortOrder: i,
            ...opts,
          },
        },
        { upsert: true, new: true, runValidators: true },
      );
      totalItems += 1;
    }
  }
  await MenuItem.syncIndexes();

  await Setting.findOneAndUpdate(
    { key: 'main' },
    { $setOnInsert: { key: 'main' } },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
  );

  // 2. Seed MySQL: 4 role staff accounts (bcrypt hashed)
  const hash = await bcrypt.hash(demoPassword, 12);
  for (const acct of staffAccounts) {
    await query(
      `INSERT INTO users (name, email, password_hash, role, active)
       VALUES (?, ?, ?, ?, 1)
       ON DUPLICATE KEY UPDATE name = VALUES(name), password_hash = VALUES(password_hash), role = VALUES(role), active = 1`,
      [acct.name, acct.email, hash, acct.role],
    );
  }

  console.info(`Seeded MongoDB (${MENU_SEED.length} categories, ${totalItems} menu items, text index, cafe settings) and MySQL (${staffAccounts.length} staff users).`);
  console.info(`Staff demo password: ${demoPassword}`);
  await Promise.all([closeMongo(), closeMysql()]);
}

seed().catch(async error => {
  console.error('Seed failed:', error);
  await Promise.allSettled([closeMongo(), closeMysql()]);
  process.exitCode = 1;
});
