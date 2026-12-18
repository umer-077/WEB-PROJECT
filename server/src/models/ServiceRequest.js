import mongoose from 'mongoose';

const serviceRequestSchema = new mongoose.Schema({
  tableNumber: { type: Number, required: true, min: 1 },
  requestType: { type: String, enum: ['waiter', 'bill'], required: true },
  status: { type: String, enum: ['open', 'acknowledged', 'fulfilled', 'cancelled'], default: 'open', index: true },
  handledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

export default mongoose.models.ServiceRequest || mongoose.model('ServiceRequest', serviceRequestSchema);
