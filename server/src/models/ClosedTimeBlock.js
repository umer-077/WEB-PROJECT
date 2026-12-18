import mongoose from 'mongoose';

const closedTimeBlockSchema = new mongoose.Schema({
  date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/, index: true },
  startTime: { type: String, required: true, match: /^\d{2}:\d{2}$/ },
  endTime: { type: String, required: true, match: /^\d{2}:\d{2}$/ },
  area: { type: String, default: '', trim: true },
  reason: { type: String, default: '', maxlength: 250 },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

export default mongoose.models.ClosedTimeBlock || mongoose.model('ClosedTimeBlock', closedTimeBlockSchema);
