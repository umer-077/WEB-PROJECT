import { createHash, randomBytes, randomInt } from 'node:crypto';
import MenuItem from '../models/MenuItem.js';
import Setting from '../models/Setting.js';
import { HttpError } from './errors.js';

export const hashAccessToken = token => createHash('sha256').update(token).digest('hex');
export const createAccessToken = () => randomBytes(32).toString('hex');
export const createOrderNumber = () => `BH-${Date.now().toString(36).toUpperCase()}-${randomInt(100, 1000)}`;

function selectedOption(options, requested, itemName, label, priceField = 'price') {
  if (!requested) return { name: '', price: 0 };
  const option = (Array.isArray(options) ? options : []).find(entry => entry.name.toLowerCase() === requested.toLowerCase());
  if (!option) throw new HttpError(400, `Invalid ${label} for ${itemName}`);
  const fallbackField = priceField === 'price' ? 'priceDelta' : 'price';
  return { name: option.name, price: Number(option[priceField] ?? option[fallbackField] ?? 0) };
}

export async function resolveTaxRateForPayment(paymentMethod = 'card') {
  const settings = await Setting.findOne({ key: 'main' }).lean();
  const isCash = ['cash', 'counter', 'pay_at_counter'].includes(String(paymentMethod || '').toLowerCase());
  return isCash ? (settings?.cashTaxRate ?? 0.16) : (settings?.taxRate ?? 0.05);
}

export async function calculateOrderItems(inputItems, paymentMethod = 'card') {
  const ids = [...new Set(inputItems.map(item => item.id))];
  const records = await MenuItem.find({ _id: { $in: ids }, available: true }).populate('category', 'name');
  const byId = new Map(records.map(record => [String(record._id), record]));

  // Check aggregate quantities per item against optional daily batch stockCount
  const requestedTotals = new Map();
  for (const input of inputItems) {
    requestedTotals.set(input.id, (requestedTotals.get(input.id) || 0) + Number(input.quantity || 0));
  }

  const items = inputItems.map(input => {
    const record = byId.get(input.id);
    if (!record) throw new HttpError(400, `Menu item ${input.id} is unavailable`);
    if (record.stockCount !== null && record.stockCount !== undefined) {
      const totalReq = requestedTotals.get(input.id) || input.quantity;
      if (record.stockCount < totalReq) {
        throw new HttpError(409, `Only ${record.stockCount} left in stock for ${record.name}`);
      }
    }
    let unitPrice = record.price;

    const size = selectedOption(record.sizes, input.size, record.name, 'size', 'priceDelta');
    const milk = selectedOption(record.milks, input.milk, record.name, 'milk', 'priceDelta');
    const syrup = selectedOption(record.syrups, input.syrup, record.name, 'syrup', 'price');
    const addOn = selectedOption(record.addOns, input.addOn, record.name, 'add-on', 'price');
    unitPrice += size.price + milk.price + syrup.price + addOn.price;

    if (input.extraShot) {
      if (record.extraShotPrice === null || record.extraShotPrice === undefined) {
        throw new HttpError(400, `Extra shot is not available for ${record.name}`);
      }
      unitPrice += record.extraShotPrice;
    }
    if (!Number.isFinite(unitPrice) || unitPrice < 0) throw new HttpError(400, `Invalid configured price for ${record.name}`);

    return {
      menuItem: String(record._id),
      name: record.name,
      categoryName: record.category?.name || 'Uncategorized',
      quantity: input.quantity,
      unitPrice: Number(unitPrice.toFixed(2)),
      size: size.name,
      milk: milk.name,
      extraShot: Boolean(input.extraShot),
      syrup: syrup.name,
      addOn: addOn.name,
      itemNote: input.itemNote || '',
    };
  });
  const subtotal = Number(items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0).toFixed(2));
  const taxRate = await resolveTaxRateForPayment(paymentMethod);
  const tax = Number((subtotal * taxRate).toFixed(2));
  return { items, subtotal, taxRate, tax, total: Number((subtotal + tax).toFixed(2)) };
}

/**
 * Atomically decrements daily batch stockCount for limited bakery/fresh items.
 * Automatically flips available=false when stock hits 0 and broadcasts menu:updated via Socket.IO.
 */
export async function decrementBatchStock(items, io = null) {
  const byId = new Map();
  for (const item of items) {
    byId.set(item.menuItem, (byId.get(item.menuItem) || 0) + Number(item.quantity || 0));
  }
  let changed = false;
  for (const [id, qty] of byId.entries()) {
    const updated = await MenuItem.findOneAndUpdate(
      { _id: id, stockCount: { $ne: null, $gte: qty } },
      { $inc: { stockCount: -qty } },
      { new: true },
    );
    if (updated) {
      changed = true;
      if (updated.stockCount <= 0 && updated.available) {
        updated.available = false;
        updated.stockCount = 0;
        await updated.save();
      }
    }
  }
  if (changed && io) {
    io.emit('menu:updated', { at: new Date().toISOString() });
  }
}
