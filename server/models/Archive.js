const mongoose = require('mongoose');

const archiveSchema = new mongoose.Schema({
  _id: String,
  userId: { type: String, required: true },
  sourceId: { type: String, required: true },
  snapshot: { type: String, required: true },
  name: String,
  uris: [String],
  skipped: [{ _id: false, position: Number, name: String }],
  destinationId: String,
  copied: { type: Number, default: 0 },
  pending: { type: String, enum: ['create', 'append', null], default: null },
  savedAt: Date,
  complete: { type: Boolean, default: false },
  lease: String,
  leaseUntil: Date
}, { timestamps: true });

archiveSchema.index({ userId: 1, sourceId: 1, complete: 1 });
archiveSchema.index({ userId: 1, complete: 1, createdAt: -1 });
module.exports = mongoose.model('Archive', archiveSchema);
