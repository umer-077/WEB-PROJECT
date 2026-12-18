import mongoose from 'mongoose';

const choiceSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    priceDelta: { type: Number, default: 0, min: 0 },
  },
  { _id: false },
);

const menuItemSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, default: '', trim: true, maxlength: 600 },
    // ObjectId reference linking each MenuItem document to its Category document
    category: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', required: true, index: true },
    price: { type: Number, required: true, min: 0, max: 100000 },
    imageUrl: { type: String, default: '', trim: true, maxlength: 2048 },
    available: { type: Boolean, default: true, index: true },
    featured: { type: Boolean, default: false },
    sortOrder: { type: Number, default: 0, min: 0 },
    // Flexible item-specific customization options (why MongoDB fits the catalog!)
    sizes: { type: [choiceSchema], default: [] },
    milks: { type: [choiceSchema], default: [] },
    syrups: { type: [choiceSchema], default: [] },
    addOns: { type: [choiceSchema], default: [] },
    extraShotPrice: { type: Number, default: null, min: 0 },
  },
  { timestamps: true },
);

menuItemSchema.index({ category: 1, sortOrder: 1, name: 1 });
// MongoDB text index powering customer_app search by item name or description
menuItemSchema.index({ name: 'text', description: 'text' }, { weights: { name: 5, description: 2 } });

export default mongoose.model('MenuItem', menuItemSchema);
