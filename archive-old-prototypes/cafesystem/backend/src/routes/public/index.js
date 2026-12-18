import { Router } from 'express';
import Category from '../../models/Category.js';
import MenuItem from '../../models/MenuItem.js';
import Setting from '../../models/Setting.js';
import { asyncHandler } from '../../middleware/errorHandler.js';

const router = Router();

router.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'cafesystem-backend', scope: 'public' });
});

// Public cafe info & settings controlled by manager_app (WiFi, Google Place ID, hours, offers, socials)
router.get('/cafe-info', asyncHandler(async (req, res) => {
  const settings = await Setting.findOne({ key: 'main' }).lean();
  res.json({ settings: settings || { cafeName: 'Brew House', currency: 'Rs', taxPercentage: 5 } });
}));

// Stage 1 menu read check (full NFC table session verification added in Stage 2)
router.get('/menu-preview', asyncHandler(async (req, res) => {
  const [categories, items] = await Promise.all([
    Category.find({ active: true }).sort({ sortOrder: 1, name: 1 }).lean(),
    MenuItem.find({ available: true }).populate('category', 'name slug').sort({ sortOrder: 1, name: 1 }).lean(),
  ]);
  res.json({ categoriesCount: categories.length, itemsCount: items.length, sample: items.slice(0, 5) });
}));

export default router;
