const { Pool } = require('pg');
const { Store } = require('express-session');

const url = new URL(process.env.REFRESHLOCK_DATABASE_URL);
if (url.searchParams.get('sslmode') === 'require') url.searchParams.set('sslmode', 'verify-full');
const pool = new Pool({ connectionString: url.href, max: 4, connectionTimeoutMillis: 10000, idleTimeoutMillis: 10000 });
pool.on('error', error => console.error('Idle database connection closed', error.code));
const query = (sql, params) => pool.query(sql, params);
const one = async (sql, params) => (await query(sql, params)).rows[0];
const affected = async (sql, params) => (await query(sql, params)).rowCount;

async function connect() {
  // A single transaction serializes schema creation across concurrent cold starts.
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(786512931)');
    await client.query(`
      CREATE TABLE IF NOT EXISTS refreshlock_sessions (
        sid text PRIMARY KEY, payload jsonb NOT NULL, expires timestamptz NOT NULL
      );
      CREATE INDEX IF NOT EXISTS refreshlock_expiry ON refreshlock_sessions(expires);
      CREATE TABLE IF NOT EXISTS refreshlock_archives (
        id text PRIMARY KEY, user_id text NOT NULL, source_id text NOT NULL, snapshot text NOT NULL,
        name text NOT NULL, uris jsonb NOT NULL, skipped jsonb NOT NULL,
        progress jsonb NOT NULL DEFAULT '{"copied":0,"complete":false}',
        created_at timestamptz NOT NULL DEFAULT now(), lease uuid, lease_until timestamptz
      );
      CREATE INDEX IF NOT EXISTS refreshlock_owner ON refreshlock_archives(user_id, source_id);
      CREATE TABLE IF NOT EXISTS refreshlock_tracking (
        id text PRIMARY KEY, user_id text NOT NULL, source_id text NOT NULL,
        session_id text, next_check timestamptz(3), last_snapshot text
      );
      CREATE INDEX IF NOT EXISTS refreshlock_due ON refreshlock_tracking(next_check);
    `);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
  return new SessionStore();
}

const sessions = () => ({
  async read(id) {
    const row = await one('SELECT payload::text AS original FROM refreshlock_sessions WHERE sid=$1 AND expires>now()', [id]);
    return row?.original;
  },
  replace: (id, original, session) => affected(
    'UPDATE refreshlock_sessions SET payload=$3 WHERE sid=$1 AND payload=$2 AND expires>now()', [id, original, session])
});

class SessionStore extends Store {
  get(id, callback) {
    sessions().read(id).then(raw => raw && JSON.parse(raw)).then(data => callback(null, data), callback);
  }
  set(id, session, callback) {
    query(`INSERT INTO refreshlock_sessions(sid,payload,expires) VALUES($1,$2,$3)
      ON CONFLICT(sid) DO UPDATE SET payload=excluded.payload, expires=excluded.expires`,
    [id, JSON.stringify(session), session.cookie.expires]).then(() => callback(), callback);
  }
  destroy(id, callback) {
    query('DELETE FROM refreshlock_sessions WHERE sid=$1', [id]).then(() => callback(), callback);
  }
}

async function archive(sql, params) {
  const row = await one(sql, params);
  return row && { id: row.id, snapshot: row.snapshot, name: row.name, uris: row.uris, skipped: row.skipped, ...row.progress };
}
const archives = {
  get: id => archive('SELECT * FROM refreshlock_archives WHERE id=$1', [id]),
  async insert({ id, userId, sourceId, snapshot, name, uris, skipped }) {
    const saved = await archive(`INSERT INTO refreshlock_archives(id,user_id,source_id,snapshot,name,uris,skipped)
      VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(id) DO NOTHING RETURNING *`,
    [id, userId, sourceId, snapshot, name, JSON.stringify(uris), JSON.stringify(skipped)]);
    return saved || archives.get(id);
  },
  claim: (id, lease, expiry) => archive(`UPDATE refreshlock_archives SET lease=$2,lease_until=$3
    WHERE id=$1 AND progress->>'complete'='false' AND (lease_until IS NULL OR lease_until<now()) RETURNING *`,
  [id, lease, expiry]),
  checkpoint: (id, lease, fields, expiry) => affected(`UPDATE refreshlock_archives SET progress=progress || $3::jsonb,
    lease_until=$4 WHERE id=$1 AND lease=$2`, [id, lease, fields, expiry]),
  release: (id, lease) => query('UPDATE refreshlock_archives SET lease=NULL,lease_until=NULL WHERE id=$1 AND lease=$2', [id, lease]),
  detail: (userId, sourceId, snapshot) => archive(`SELECT * FROM refreshlock_archives
    WHERE user_id=$1 AND source_id=$2 AND (snapshot=$3 OR progress->>'complete'='false')
    ORDER BY progress->>'complete',created_at DESC LIMIT 1`, [userId, sourceId, snapshot]),
  async history(userId, sourceId) {
    return (await query(`SELECT id AS _id, source_id AS "sourceId", name, (progress->>'copied')::integer AS copied,
      progress->>'destinationId' AS "destinationId", (progress->>'savedAt')::timestamptz AS "savedAt", created_at AS "createdAt"
      FROM refreshlock_archives WHERE user_id=$1 AND ($2::text IS NULL OR source_id=$2) AND progress->>'complete'='true'`,
    [userId, sourceId || null])).rows;
  }
};

const tracking = {
  get: id => one('SELECT session_id AS "sessionId" FROM refreshlock_tracking WHERE id=$1', [id]),
  remove: id => query('DELETE FROM refreshlock_tracking WHERE id=$1', [id]),
  enable: (id, userId, sourceId, sessionId) => query(`INSERT INTO refreshlock_tracking(id,user_id,source_id,session_id,next_check)
    VALUES($1,$2,$3,$4,now()) ON CONFLICT(id) DO UPDATE SET session_id=excluded.session_id,next_check=excluded.next_check`,
  [id, userId, sourceId, sessionId]),
  async due(limit) {
    await query('DELETE FROM refreshlock_sessions WHERE expires<=now()');
    return (await query(`SELECT id,user_id AS "userId",source_id AS "sourceId",session_id AS "sessionId",
      next_check AS "nextCheck",last_snapshot AS "lastSnapshot" FROM refreshlock_tracking
      WHERE next_check<=now() ORDER BY next_check LIMIT $1`, [limit])).rows;
  },
  claim: (job, next) => affected(`UPDATE refreshlock_tracking SET next_check=$4
    WHERE id=$1 AND session_id=$2 AND next_check=$3`, [job.id, job.sessionId, job.nextCheck, next]),
  pause: job => query('UPDATE refreshlock_tracking SET session_id=NULL,next_check=NULL WHERE id=$1 AND session_id=$2',
    [job.id, job.sessionId]),
  exists: job => one('SELECT 1 FROM refreshlock_tracking WHERE id=$1 AND session_id=$2', [job.id, job.sessionId]),
  record: (job, snapshot) => query('UPDATE refreshlock_tracking SET last_snapshot=$3 WHERE id=$1 AND session_id=$2',
    [job.id, job.sessionId, snapshot])
};

async function disconnect(userId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM refreshlock_tracking WHERE user_id=$1', [userId]);
    await client.query('DELETE FROM refreshlock_archives WHERE user_id=$1', [userId]);
    await client.query("DELETE FROM refreshlock_sessions WHERE payload->'user'->>'id'=$1", [userId]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { disconnect, connect, archives, tracking, sessions, ping: () => query('SELECT 1'), close: () => pool.end() };
