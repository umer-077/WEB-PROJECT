import mongoose from 'mongoose';

const settingSchema = new mongoose.Schema({
  key: { type: String, default: 'main', unique: true },
  cafeName: { type: String, default: 'Brew House', maxlength: 120 },
  currency: { type: String, default: 'PKR', uppercase: true, maxlength: 3 },
  taxRate: { type: Number, default: 0.05, min: 0, max: 1 },
  cashTaxRate: { type: Number, default: 0.16, min: 0, max: 1 },
  logoUrl: { type: String, default: '', maxlength: 2048 },
  wifiName: { type: String, default: 'BrewHouse_Guest_5G', maxlength: 80 },
  wifiPassword: { type: String, default: 'FreshBeans2026', maxlength: 80 },
  googlePlaceId: { type: String, default: 'ChIJN1t_tDeuEmsRUsoyG83frY4', maxlength: 180 },
  raastAccount: { type: String, default: '0300-4128901', maxlength: 60 },
  raastName: { type: String, default: 'Brew House Cafe Lahore', maxlength: 120 },
  address: { type: String, default: 'MM Alam Road, Gulberg III, Lahore', maxlength: 300 },
  phone: { type: String, default: '+92 300 4128901', maxlength: 40 },
  reservationRules: { type: mongoose.Schema.Types.Mixed, default: [] },
  reservationIntervalMinutes: { type: Number, default: 30, min: 15, max: 120 },
  reservationDurationMinutes: { type: Number, default: 90, min: 30, max: 360 },
  openingHours: { type: mongoose.Schema.Types.Mixed, default: {
    mon: { open: '08:00', close: '18:00', closed: false }, tue: { open: '08:00', close: '18:00', closed: false },
    wed: { open: '08:00', close: '18:00', closed: false }, thu: { open: '08:00', close: '18:00', closed: false },
    fri: { open: '08:00', close: '20:00', closed: false }, sat: { open: '09:00', close: '20:00', closed: false },
    sun: { open: '09:00', close: '16:00', closed: false },
  } },
  updatedBy: { type: String, default: null, maxlength: 64 },
}, { timestamps: true });

export default mongoose.models.Setting || mongoose.model('Setting', settingSchema);
