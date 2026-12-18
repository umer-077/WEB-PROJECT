import mongoose from 'mongoose';

const reservationSchema = new mongoose.Schema({
  bookingCode: { type: String, required: true, unique: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  phone: { type: String, required: true, trim: true, maxlength: 40, index: true },
  date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/, index: true },
  time: { type: String, required: true, match: /^\d{2}:\d{2}$/ },
  guests: { type: Number, required: true, min: 1, max: 30 },
  area: { type: String, default: 'indoor', trim: true },
  preferredTable: { type: Number, default: null },
  note: { type: String, default: '', maxlength: 500 },
  status: { type: String, enum: ['pending', 'confirmed', 'seated', 'cancelled', 'no-show'], default: 'confirmed', index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

reservationSchema.index({ date: 1, time: 1, status: 1 });
export default mongoose.models.Reservation || mongoose.model('Reservation', reservationSchema);
