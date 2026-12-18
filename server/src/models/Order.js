import mongoose from 'mongoose';

const orderItemSchema = new mongoose.Schema({
  menuItem: { type: mongoose.Schema.Types.ObjectId, ref: 'MenuItem' },
  name: { type: String, required: true },
  quantity: { type: Number, required: true, min: 1, max: 50 },
  unitPrice: { type: Number, required: true, min: 0 },
  size: { type: String, default: '' },
  milk: { type: String, default: '' },
  extraShot: { type: Boolean, default: false },
  syrup: { type: String, default: '' },
  addOn: { type: String, default: '' },
  itemNote: { type: String, default: '' },
}, { _id: false });

const orderSchema = new mongoose.Schema({
  orderNumber: { type: String, required: true, unique: true, index: true },
  customerName: { type: String, required: true, trim: true, maxlength: 120 },
  phone: { type: String, default: '', trim: true, maxlength: 40 },
  tableNumber: { type: Number, default: null },
  items: { type: [orderItemSchema], required: true, validate: value => value.length > 0 },
  subtotal: { type: Number, required: true, min: 0 },
  tax: { type: Number, default: 0, min: 0 },
  total: { type: Number, required: true, min: 0 },
  paymentMethod: { type: String, enum: ['cash', 'card', 'online', 'unpaid'], default: 'unpaid' },
  paymentStatus: { type: String, enum: ['unpaid', 'paid', 'refunded'], default: 'unpaid' },
  orderNote: { type: String, default: '', maxlength: 500 },
  status: { type: String, enum: ['received', 'preparing', 'ready', 'served', 'cancelled'], default: 'received', index: true },
  accessTokenHash: { type: String, select: false },
  source: { type: String, enum: ['customer', 'staff'], default: 'customer' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  paidAt: { type: Date, default: null },
}, { timestamps: true });

orderSchema.index({ createdAt: -1, status: 1 });
export default mongoose.models.Order || mongoose.model('Order', orderSchema);
