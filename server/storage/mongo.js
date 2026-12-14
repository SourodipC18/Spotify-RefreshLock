const mongoose = require('mongoose');
const MongoStore = require('connect-mongo');
const Archive = require('../models/Archive');
const Tracking = require('../models/Tracking');

async function connect() {
  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/spotify-refresh-lock';
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
  return MongoStore.create({ client: mongoose.connection.getClient(), dbName: mongoose.connection.name });
}

const archives = {
  get: id => Archive.findById(id),
  async insert({ id, ...fields }) {
    try {
      return await Archive.create({ _id: id, ...fields });
    } catch (error) {
      if (error.code !== 11000) throw error;
      return Archive.findById(id);
    }
  },
  claim: (id, lease, leaseUntil) => Archive.findOneAndUpdate({
    _id: id, complete: false,
    $or: [{ leaseUntil: null }, { leaseUntil: { $lt: new Date() } }]
  }, { $set: { lease, leaseUntil } }, { new: true }),
  async checkpoint(id, lease, fields, leaseUntil) {
    const result = await Archive.updateOne({ _id: id, lease }, { $set: { ...fields, leaseUntil } });
    return result.matchedCount;
  },
  release: (id, lease) => Archive.updateOne({ _id: id, lease }, { $unset: { lease: 1, leaseUntil: 1 } }),
  detail: (userId, sourceId, snapshot) => Archive.findOne({
    userId, sourceId, $or: [{ snapshot }, { complete: false }]
  }).sort({ complete: 1, createdAt: -1 }),
  history: (userId, sourceId) => Archive.find({ userId, complete: true, ...(sourceId && { sourceId }) })
    .select('sourceId name copied destinationId savedAt createdAt').lean()
};

const match = job => ({ _id: job.id, sessionId: job.sessionId });
const tracking = {
  get: id => Tracking.findById(id),
  remove: id => Tracking.deleteOne({ _id: id }),
  enable: (id, userId, sourceId, sessionId) => Tracking.updateOne({ _id: id }, {
    $set: { sessionId, nextCheck: new Date() }, $setOnInsert: { userId, sourceId }
  }, { upsert: true }),
  due: limit => Tracking.find({ nextCheck: { $lte: new Date() } }).sort({ nextCheck: 1 }).limit(limit),
  async claim(job, nextCheck) {
    const result = await Tracking.updateOne({ ...match(job), nextCheck: job.nextCheck }, { $set: { nextCheck } });
    return result.modifiedCount;
  },
  pause: job => Tracking.updateOne(match(job), { $unset: { sessionId: 1, nextCheck: 1 } }),
  exists: job => Tracking.exists(match(job)),
  record: (job, lastSnapshot) => Tracking.updateOne(match(job), { $set: { lastSnapshot } })
};

function sessions(collection = mongoose.connection.db.collection('sessions')) {
  const live = id => ({ _id: id, expires: { $gt: new Date() } });
  return {
    async read(id) {
      return (await collection.findOne(live(id)))?.session;
    },
    async replace(id, original, session) {
      const result = await collection.updateOne({ ...live(id), session: original },
        { $set: { session: JSON.stringify(session) } });
      return result.matchedCount;
    }
  };
}

async function disconnect(userId) {
  await Tracking.deleteMany({ userId });
  await Archive.deleteMany({ userId });
  await require('../models/Playlist').deleteMany({ user_id: userId });
  // connect-mongo serializes session objects as JSON. Match the parsed user, never a substring.
  const collection = mongoose.connection.db.collection('sessions');
  for await (const row of collection.find({}, { projection: { session: 1 } })) {
    const data = typeof row.session === 'string' ? JSON.parse(row.session) : row.session;
    if (data?.user?.id === userId) await collection.deleteOne({ _id: row._id, session: row.session });
  }
}

module.exports = { disconnect, connect, archives, tracking, sessions, ping: () => mongoose.connection.db.command({ ping: 1 }) };
