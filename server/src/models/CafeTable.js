import mongoose from 'mongoose';

const cafeTableSchema = new mongoose.Schema({
  tableNumber: { type: Number, required: true, unique: true, min: 1 },
  seats: { type: Number, default: 2, min: 1, max: 30 },
  area: { type: String, default: 'indoor', trim: true, maxlength: 60 },
  active: { type: Boolean, default: true },
  status: { type: String, enum: ['available', 'occupied', 'reserved'], default: 'available' },
}, { timestamps: true });

export default mongoose.models.CafeTable || mongoose.model('CafeTable', cafeTableSchema);
