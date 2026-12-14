// Pick a single backend for the whole process. Never split writes on a connection failure.
module.exports = process.env.REFRESHLOCK_DATABASE_URL ? require('./postgres') : require('./mongo');
