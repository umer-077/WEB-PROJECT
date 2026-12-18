import mongoose from 'mongoose';

const dayHoursSchema = new mongoose.Schema(
  {
    open: { type: String, default: '08:00' },
    close: { type: String, default: '23:30' },
    closed: { type: Boolean, default: false },
  },
  { _id: false },
);

const settingSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'main', unique: true },
    cafeName: { type: String, default: 'Brew House', trim: true, maxlength: 120 },
    tagline: { type: String, default: 'Coffee · Comfort · Community', trim: true, maxlength: 160 },
    logoUrl: { type: String, default: '', trim: true, maxlength: 1024 },
    address: { type: String, default: 'MM Alam Road, Gulberg III, Lahore, Pakistan', trim: true, maxlength: 300 },
    googleMapsUrl: { type: String, default: 'https://maps.google.com/?q=Gulberg+III+Lahore', trim: true, maxlength: 1024 },
    phone: { type: String, default: '+92 300 4128901', trim: true, maxlength: 40 },
    socialLinks: {
      instagram: { type: String, default: 'https://instagram.com/brewhouselahore', trim: true },
      facebook: { type: String, default: 'https://facebook.com/brewhouselahore', trim: true },
      tiktok: { type: String, default: '', trim: true },
    },
    wifiName: { type: String, default: 'BrewHouse_Guest_5G', trim: true, maxlength: 80 },
    wifiPassword: { type: String, default: 'FreshBeans2026', trim: true, maxlength: 80 },
    googlePlaceId: { type: String, default: 'ChIJN1t_tDeuEmsRUsoyG83frY4', trim: true, maxlength: 180 },
    offersBanner: {
      active: { type: Boolean, default: true },
      badge: { type: String, default: '20% Launch Offer', trim: true, maxlength: 60 },
      title: { type: String, default: 'New Iced Latte — Rs 600', trim: true, maxlength: 120 },
      subtitle: { type: String, default: 'Espresso, cold milk & ice with Vanilla, Caramel, or Hazelnut syrup.', trim: true, maxlength: 240 },
    },
    currency: { type: String, default: 'Rs', trim: true, maxlength: 10 },
    taxPercentage: { type: Number, default: 5, min: 0, max: 35 },
    baseWebUrl: { type: String, default: 'http://localhost:5173', trim: true, maxlength: 300 },
    reservationIntervalMinutes: { type: Number, default: 30, min: 15, max: 120 },
    reservationDurationMinutes: { type: Number, default: 90, min: 30, max: 240 },
    maxGuestsPerReservation: { type: Number, default: 8, min: 1, max: 30 },
    openingHours: {
      mon: { type: dayHoursSchema, default: () => ({ open: '08:00', close: '23:30', closed: false }) },
      tue: { type: dayHoursSchema, default: () => ({ open: '08:00', close: '23:30', closed: false }) },
      wed: { type: dayHoursSchema, default: () => ({ open: '08:00', close: '23:30', closed: false }) },
      thu: { type: dayHoursSchema, default: () => ({ open: '08:00', close: '23:30', closed: false }) },
      fri: { type: dayHoursSchema, default: () => ({ open: '08:00', close: '23:59', closed: false }) },
      sat: { type: dayHoursSchema, default: () => ({ open: '08:30', close: '23:59', closed: false }) },
      sun: { type: dayHoursSchema, default: () => ({ open: '09:00', close: '23:30', closed: false }) },
    },
  },
  { timestamps: true },
);

export default mongoose.model('Setting', settingSchema);
