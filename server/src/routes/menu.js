import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import Category from '../models/Category.js';
import MenuItem from '../models/MenuItem.js';
import { query } from '../config/mysql.js';
import { requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { HttpError } from '../utils/errors.js';
import { menuOptionsForCategory } from '../config/menuOptions.js';
import { bindVerifiedTableSession, clearVerifiedTableSession, markTableOccupiedByNfcTap, verifyTableAndKey } from '../utils/tableSession.js';

const router = Router();
const manager = requireRole('owner', 'manager');
const managerRoles = new Set(['owner', 'manager']);
const optionSchema = z.object({ name: z.string().min(1).max(60), price: z.number().min(0).optional(), priceDelta: z.number().min(0).optional() }).strict();
const imageUrlSchema = z.string().max(2048).refine(
  value => value === '' || /^https?:\/\//i.test(value) || (/^\/images\/(?:[a-zA-Z0-9._-]+\/)*[a-zA-Z0-9._-]+$/.test(value) && !value.includes('..')),
  'Image URL must use http, https, or a local /images/ path',
);
const itemFields = {
  name: z.string().min(1).max(120).optional(), description: z.string().max(1000).optional(),
  category: z.string().min(1).max(80).optional(), category_name: z.string().min(1).max(80).optional(), categoryName: z.string().min(1).max(80).optional(),
  price: z.number().min(0).max(100000).optional(), base_price: z.number().min(0).max(100000).optional(),
  imageUrl: imageUrlSchema.optional(), image: imageUrlSchema.optional(), photo_url: imageUrlSchema.optional(),
  sizes: z.array(optionSchema).max(10).optional(), milks: z.array(optionSchema).max(20).optional(),
  syrups: z.array(optionSchema).max(20).optional(), addOns: z.array(optionSchema).max(30).optional(),
  extraShotPrice: z.number().min(0).nullable().optional(),
  available: z.boolean().optional(), active: z.boolean().optional(), is_active: z.boolean().optional(), is_available: z.boolean().optional(),
  stockCount: z.number().int().min(0).max(500).nullable().optional(),
  tags: z.array(z.string().max(32)).max(8).optional(),
  featured: z.boolean().optional(), sortOrder: z.number().int().min(0).optional(),
};
const itemSchema = z.object({ ...itemFields, name: z.string().min(1).max(120) }).strict().refine(data => Boolean(data.category || data.category_name || data.categoryName) && (data.price !== undefined || data.base_price !== undefined), 'Category and price are required');
const itemPatchSchema = z.object(itemFields).strict();
const idSchema = z.string().regex(/^[a-f\d]{24}$/i);
const collectionPatchSchema = itemPatchSchema.extend({ id: idSchema }).strict();
const availabilitySchema = z.object({ available: z.boolean().optional(), is_available: z.boolean().optional() }).strict().refine(data => data.available !== undefined || data.is_available !== undefined, 'available is required');

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function resolveCategory(value) {
  if (!value) return undefined;
  let category = null;
  if (/^[a-f0-9]{24}$/i.test(value)) category = await Category.findById(value);
  if (!category) category = await Category.findOne({ name: new RegExp(`^${escapeRegex(value.trim())}$`, 'i') });
  if (!category) throw new HttpError(400, 'Category not found');
  return category;
}

async function mapItemInput(input, applyCategoryDefaults = false) {
  const output = { ...input };
  delete output.id;
  const categoryName = input.category ?? input.category_name ?? input.categoryName;
  delete output.category_name;
  delete output.categoryName;
  if (categoryName !== undefined) {
    const category = await resolveCategory(categoryName);
    output.category = category._id;
    if (applyCategoryDefaults) {
      for (const [key, value] of Object.entries(menuOptionsForCategory(category.slug))) {
        if (input[key] === undefined) output[key] = value;
      }
    }
  }
  if (input.price === undefined && input.base_price !== undefined) output.price = input.base_price;
  delete output.base_price;
  const image = input.imageUrl ?? input.image ?? input.photo_url;
  if (image !== undefined) output.imageUrl = image;
  delete output.image;
  delete output.photo_url;
  const available = input.is_available ?? input.available ?? input.is_active ?? input.active;
  if (available !== undefined) output.available = available;
  delete output.active;
  delete output.is_active;
  delete output.is_available;
  return output;
}

function itemDto(item) {
  const category = item.category && typeof item.category === 'object' ? item.category : null;
  return {
    ...item,
    id: String(item._id),
    image: item.imageUrl || '',
    photo_url: item.imageUrl || '',
    base_price: item.price,
    stockCount: item.stockCount ?? null,
    tags: Array.isArray(item.tags) ? item.tags : [],
    is_active: Boolean(item.available),
    is_available: Boolean(item.available),
    categoryId: category?._id ? String(category._id) : String(item.category || ''),
    category_id: category?._id ? String(category._id) : String(item.category || ''),
    categoryName: category?.name || '',
    category_name: category?.name || '',
  };
}

function broadcastMenuUpdate(req) {
  const io = req?.app?.get?.('io');
  if (io) io.emit('menu:updated', { at: new Date().toISOString() });
}

async function createItem(input, req, res) {
  const mapped = await mapItemInput(input, true);
  const item = await MenuItem.create(mapped);
  const populated = await MenuItem.findById(item._id).populate('category', 'name slug').lean();
  broadcastMenuUpdate(req);
  return res.status(201).json({ item: itemDto(populated) });
}

async function updateItem(id, input, req, res) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(400, 'Invalid menu item id');
  const mapped = await mapItemInput(input, false);
  const item = await MenuItem.findByIdAndUpdate(id, mapped, { new: true, runValidators: true }).populate('category', 'name slug').lean();
  if (!item) throw new HttpError(404, 'Menu item not found');
  broadcastMenuUpdate(req);
  return res.json({ item: itemDto(item) });
}

async function deleteItem(id, req, res) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(400, 'Invalid menu item id');
  const item = await MenuItem.findByIdAndDelete(id);
  if (!item) throw new HttpError(404, 'Menu item not found');
  broadcastMenuUpdate(req);
  return res.status(204).end();
}

router.get('/', asyncHandler(async (req, res) => {
  let table = null;
  let tableValid = true;
  let tableReason = null;
  if (req.query.table !== undefined) {
    const tableNumber = Number(req.query.table);
    const queryKey = typeof req.query.k === 'string' ? req.query.k.trim() : '';
    const sessionKey = req.session?.verifiedTable?.tableNumber === tableNumber ? req.session.verifiedTable.nfcKey : '';
    const keyToCheck = queryKey || sessionKey;
    const verification = await verifyTableAndKey(tableNumber, keyToCheck);
    tableValid = verification.valid;
    tableReason = verification.reason;
    table = verification.table;
    if (verification.valid) {
      bindVerifiedTableSession(req, verification.table);
      await markTableOccupiedByNfcTap(verification.table, req.app.get('io'));
    } else {
      clearVerifiedTableSession(req);
    }
  }
  const managerView = managerRoles.has(req.session?.user?.role);
  const categoryFilter = managerView ? {} : { active: true };
  const categories = await Category.find(categoryFilter).sort({ sortOrder: 1, name: 1 }).lean();
  const itemFilter = { category: { $in: categories.map(category => category._id) } };
  if (!managerView) itemFilter.available = true;

  const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 80) : '';
  let rawItems = [];
  if (search) {
    // Primary search via MongoDB text index on { name: 'text', description: 'text' }
    rawItems = await MenuItem.find({ ...itemFilter, $text: { $search: search } })
      .populate('category', 'name slug')
      .sort({ score: { $meta: 'textScore' }, sortOrder: 1, name: 1 })
      .lean();
    if (rawItems.length === 0) {
      const partial = new RegExp(escapeRegex(search), 'i');
      rawItems = await MenuItem.find({ ...itemFilter, $or: [{ name: partial }, { description: partial }] })
        .populate('category', 'name slug')
        .sort({ sortOrder: 1, name: 1 })
        .lean();
    }
  } else {
    rawItems = await MenuItem.find(itemFilter).populate('category', 'name slug').sort({ sortOrder: 1, name: 1 }).lean();
  }

  const queueRows = await query("SELECT COUNT(*) AS cnt FROM orders WHERE status IN ('received', 'preparing')");
  const activeQueueCount = Number(queueRows[0]?.cnt || 0);
  const etaMinutes = Math.min(35, 4 + activeQueueCount * 2);

  res.json({
    categories: categories.map(category => ({ ...category, id: String(category._id), available: category.active, sort_order: category.sortOrder })),
    items: rawItems.map(itemDto),
    table: table ? { id: String(table.id), tableNumber: table.table_number, table_number: table.table_number, seats: table.seats, area: table.area, status: table.status } : null,
    tableValid,
    tableReason,
    etaMinutes,
    activeQueueCount,
  });
}));

router.post('/', manager, validateBody(itemSchema), asyncHandler(async (req, res) => createItem(req.body, req, res)));
router.patch('/', manager, validateBody(collectionPatchSchema), asyncHandler(async (req, res) => updateItem(req.body.id, req.body, req, res)));
router.delete('/', manager, asyncHandler(async (req, res) => deleteItem(req.body?.id || req.query.id, req, res)));
router.patch('/:id/availability', manager, validateBody(availabilitySchema), asyncHandler(async (req, res) => updateItem(req.params.id, { available: req.body.available ?? req.body.is_available }, req, res)));
router.patch('/:id', manager, validateBody(itemPatchSchema), asyncHandler(async (req, res) => updateItem(req.params.id, req.body, req, res)));
router.delete('/:id', manager, asyncHandler(async (req, res) => deleteItem(req.params.id, req, res)));

router.get('/items', manager, asyncHandler(async (req, res) => {
  const items = await MenuItem.find().populate('category', 'name slug').sort({ sortOrder: 1, name: 1 }).lean();
  res.json({ items: items.map(itemDto) });
}));
router.post('/items', manager, validateBody(itemSchema), asyncHandler(async (req, res) => createItem(req.body, req, res)));
router.patch('/items/:id/availability', manager, validateBody(z.object({ available: z.boolean() }).strict()), asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new HttpError(400, 'Invalid menu item id');
  const item = await MenuItem.findByIdAndUpdate(req.params.id, { available: req.body.available }, { new: true, runValidators: true }).populate('category', 'name slug').lean();
  if (!item) throw new HttpError(404, 'Menu item not found');
  broadcastMenuUpdate(req);
  res.json({ item: itemDto(item) });
}));
router.patch('/items/:id', manager, validateBody(itemPatchSchema), asyncHandler(async (req, res) => updateItem(req.params.id, req.body, req, res)));
router.delete('/items/:id', manager, asyncHandler(async (req, res) => deleteItem(req.params.id, req, res)));

export default router;
