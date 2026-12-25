import os from 'node:os';
import { Router } from 'express';
import { z } from 'zod';
import Setting from '../models/Setting.js';
import { requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { minutesFromTime } from '../utils/dates.js';
import { HttpError } from '../utils/errors.js';

const router = Router();
const VALID_DAYS = new Set(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']);
const hhmmSchema = z.string().regex(/^\d{2}:\d{2}$/).refine(val => Number.isFinite(minutesFromTime(val)), 'Expected valid 24-hour HH:MM time');
const openingDaySchema = z.object({
  open: hhmmSchema,
  close: hhmmSchema,
  closed: z.boolean(),
}).strict().refine(day => day.closed || minutesFromTime(day.open) < minutesFromTime(day.close), 'Opening time must be before closing time');
const logoUrlSchema = z.string().max(2048).refine(value => value === '' || /^https?:\/\//i.test(value), 'Logo URL must use http or https');
const settingsSchema = z.object({
  cafeName: z.string().min(1).max(120).optional(),
  currency: z.string().regex(/^[A-Za-z]{2,3}$/).optional(),
  taxRate: z.number().min(0).max(1).optional(),
  taxPercentage: z.number().min(0).max(100).optional(),
  cashTaxRate: z.number().min(0).max(1).optional(),
  cashTaxPercentage: z.number().min(0).max(100).optional(),
  logoUrl: logoUrlSchema.optional(),
  wifiName: z.string().max(80).optional(),
  wifiPassword: z.string().max(80).optional(),
  googlePlaceId: z.string().max(180).optional(),
  raastAccount: z.string().max(60).optional(),
  raastName: z.string().max(120).optional(),
  address: z.string().max(300).optional(),
  phone: z.string().max(40).optional(),
  reservationRules: z.union([z.string().max(2000), z.array(z.string().max(300)).max(30)]).optional(),
  reservationIntervalMinutes: z.number().int().min(15).max(120).optional(),
  reservationDurationMinutes: z.number().int().min(30).max(360).optional(),
  openingHours: z.record(z.string(), openingDaySchema)
    .refine(hours => Object.keys(hours).every(day => VALID_DAYS.has(day)), 'openingHours keys must be sun..sat')
    .optional(),
}).strict()
  .refine(data => !(data.taxRate !== undefined && data.taxPercentage !== undefined), 'Use either taxRate or taxPercentage, not both')
  .refine(data => !(data.cashTaxRate !== undefined && data.cashTaxPercentage !== undefined), 'Use either cashTaxRate or cashTaxPercentage, not both');

function detectLanIp() {
  const ifaces = os.networkInterfaces();
  let fallback = '';
  for (const [name, addrs] of Object.entries(ifaces)) {
    if (/loopback|vethernet|wsl|docker|vmware|virtual/i.test(name)) continue;
    for (const info of addrs || []) {
      if (info.family !== 'IPv4' || info.internal) continue;
      if (info.address.startsWith('169.254.')) continue;
      if (/wi-?fi|wlan|en0|ethernet/i.test(name) && /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(info.address)) {
        return info.address;
      }
      if (!fallback) fallback = info.address;
    }
  }
  return fallback;
}

function publicSettings(settings, includeLan = false) {
  const lanIp = includeLan ? detectLanIp() : '';
  const safe = {
    cafeName: settings?.cafeName || 'Brew House',
    currency: settings?.currency || 'Rs',
    taxRate: settings?.taxRate ?? 0.05,
    taxPercentage: Number(((settings?.taxRate ?? 0.05) * 100).toFixed(2)),
    cashTaxRate: settings?.cashTaxRate ?? 0.16,
    cashTaxPercentage: Number(((settings?.cashTaxRate ?? 0.16) * 100).toFixed(2)),
    logoUrl: settings?.logoUrl || '',
    wifiName: settings?.wifiName || 'BrewHouse_Guest_5G',
    wifiPassword: settings?.wifiPassword || 'FreshBeans2026',
    lanIp,
    lanUrl: lanIp ? `http://${lanIp}:5173` : '',
    googlePlaceId: settings?.googlePlaceId || 'ChIJN1t_tDeuEmsRUsoyG83frY4',
    raastAccount: settings?.raastAccount || '0300-4128901',
    raastName: settings?.raastName || 'Brew House Cafe Lahore',
    address: settings?.address || 'MM Alam Road, Gulberg III, Lahore',
    phone: settings?.phone || '+92 300 4128901',
    reservationRules: settings?.reservationRules || [],
    reservationIntervalMinutes: settings?.reservationIntervalMinutes || 30,
    reservationDurationMinutes: settings?.reservationDurationMinutes || 90,
    openingHours: settings?.openingHours || {},
  };
  return { settings: safe, ...safe };
}

async function updateSettings(req, res) {
  const update = { ...req.body };
  if (update.taxPercentage !== undefined) {
    update.taxRate = update.taxPercentage / 100;
    delete update.taxPercentage;
  }
  if (update.cashTaxPercentage !== undefined) {
    update.cashTaxRate = update.cashTaxPercentage / 100;
    delete update.cashTaxPercentage;
  }
  if (update.currency) update.currency = update.currency.toUpperCase();
  update.updatedBy = req.session?.user?.id != null ? String(req.session.user.id) : null;
  const settings = await Setting.findOneAndUpdate({ key: 'main' }, { $set: update, $setOnInsert: { key: 'main' } }, { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true });
  if (!settings) throw new HttpError(500, 'Unable to save settings');
  res.json(publicSettings(settings.toObject(), process.env.NODE_ENV !== 'production'));
}

router.get('/', asyncHandler(async (req, res) => {
  const settings = await Setting.findOne({ key: 'main' }).lean();
  const includeLan = process.env.NODE_ENV !== 'production' || Boolean(req.session?.user);
  res.json(publicSettings(settings, includeLan));
}));
router.get('/public', asyncHandler(async (req, res) => {
  const settings = await Setting.findOne({ key: 'main' }).lean();
  res.json(publicSettings(settings, process.env.NODE_ENV !== 'production'));
}));
router.patch('/', requireRole('owner', 'manager'), validateBody(settingsSchema), asyncHandler(updateSettings));
router.put('/', requireRole('owner', 'manager'), validateBody(settingsSchema), asyncHandler(updateSettings));
export default router;
