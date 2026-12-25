import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import Category from '../models/Category.js';
import MenuItem from '../models/MenuItem.js';
import { requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { HttpError } from '../utils/errors.js';

const router = Router();
const manager = requireRole('owner', 'manager');
const categorySchema = z.object({
  name: z.string().min(1).max(80),
  slug: z.string().min(1).max(100).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).optional(),
  description: z.string().max(500).optional(), sortOrder: z.number().int().min(0).optional(),
  active: z.boolean().optional(), available: z.boolean().optional(),
}).strict();
const makeSlug = value => value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const categoryDto = category => ({ ...category, id: String(category._id), available: category.active });
const broadcastMenuUpdate = req => {
  const io = req?.app?.get?.('io');
  if (io) io.emit('menu:updated', { at: new Date().toISOString() });
};

router.get('/', asyncHandler(async (req, res) => {
  const managerView = ['owner', 'manager'].includes(req.session?.user?.role);
  const categories = await Category.find(managerView ? {} : { active: true }).sort({ sortOrder: 1, name: 1 }).lean();
  res.json({ categories: categories.map(category => ({ ...categoryDto(category), sort_order: category.sortOrder })) });
}));
router.post('/', manager, validateBody(categorySchema), asyncHandler(async (req, res) => {
  const active = req.body.available ?? req.body.active ?? true;
  const slug = req.body.slug || makeSlug(req.body.name);
  if (!slug) throw new HttpError(400, 'Category name must include letters or numbers, or provide an explicit slug');
  const category = await Category.create({ ...req.body, slug, active });
  broadcastMenuUpdate(req);
  res.status(201).json({ category: categoryDto(category.toObject()) });
}));
router.patch('/:id', manager, validateBody(categorySchema.partial()), asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new HttpError(400, 'Invalid category id');
  const update = { ...req.body };
  if (!update.slug && update.name) {
    const derived = makeSlug(update.name);
    if (!derived) throw new HttpError(400, 'Category name must include letters or numbers, or provide an explicit slug');
    update.slug = derived;
  }
  if (update.available !== undefined) update.active = update.available;
  delete update.available;
  const category = await Category.findByIdAndUpdate(req.params.id, update, { new: true, runValidators: true });
  if (!category) throw new HttpError(404, 'Category not found');
  broadcastMenuUpdate(req);
  res.json({ category: categoryDto(category.toObject()) });
}));
router.delete('/:id', manager, asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new HttpError(400, 'Invalid category id');
  const used = await MenuItem.exists({ category: req.params.id });
  if (used) throw new HttpError(409, 'Category contains menu items; move or remove them first');
  const category = await Category.findByIdAndDelete(req.params.id);
  if (!category) throw new HttpError(404, 'Category not found');
  broadcastMenuUpdate(req);
  res.status(204).end();
}));

export default router;
