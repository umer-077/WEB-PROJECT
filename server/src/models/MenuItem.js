import mongoose from 'mongoose';


const priceOptionSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 60 },
  price: { type: Number, min: 0 },
  priceDelta: { type: Number, min: 0 },
}, { _id: false });

const menuItemSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, default: '', maxlength: 1000 },
  category: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', required: true, index: true },
  price: { type: Number, required: true, min: 0 },
  imageUrl: { type: String, default: '', maxlength: 2048 },
  sizes: { type: [priceOptionSchema], default: () => [] },
  milks: { type: [priceOptionSchema], default: () => [] },
  syrups: { type: [priceOptionSchema], default: () => [] },
  addOns: { type: [priceOptionSchema], default: () => [] },
  extraShotPrice: { type: Number, min: 0, default: null },
  available: { type: Boolean, default: true },
  stockCount: { type: Number, min: 0, default: null },
  tags: { type: [String], default: () => [] },
  featured: { type: Boolean, default: false },
  sortOrder: { type: Number, default: 0 },
}, { timestamps: true });

menuItemSchema.index({ name: 'text', description: 'text' });

export default mongoose.models.MenuItem || mongoose.model('MenuItem', menuItemSchema);
