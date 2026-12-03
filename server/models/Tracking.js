const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  _id: String,
  userId: { type: String, required: true },
  sourceId: { type: String, required: true },
  sessionId: String,
  nextCheck: { type: Date, index: true },
  lastSnapshot: String
});

module.exports = mongoose.model('Tracking', schema);
