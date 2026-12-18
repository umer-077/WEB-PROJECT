import mongoose from 'mongoose';

const customerSchema = new mongoose.Schema({
  name: { type: String, default: '', trim: true, maxlength: 120 },
  phone: { type: String, required: true, unique: true, trim: true, maxlength: 40 },
  email: { type: String, default: '', lowercase: true, trim: true, maxlength: 254 },
  notes: { type: String, default: '', maxlength: 1000 },
  tags: [{ type: String, trim: true, maxlength: 40 }],
  visits: { type: Number, default: 0, min: 0 },
  lifetimeSpend: { type: Number, default: 0, min: 0 },
  favoriteItems: [{ type: String, trim: true, maxlength: 120 }],
  lastVisitAt: { type: Date, default: null },
}, { timestamps: true });

export default mongoose.models.Customer || mongoose.model('Customer', customerSchema);
