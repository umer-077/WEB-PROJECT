import mysql from 'mysql2/promise';

let pool = null;

export function buildMysqlConfig(includeDatabase = true) {
  const url = (process.env.MYSQL_URL || '').trim();
  if (url) {
    return {
      uri: url,
      waitForConnections: true,
      connectionLimit: Number(process.env.MYSQL_POOL_LIMIT || 10),
      queueLimit: 0,
      decimalNumbers: true,
      multipleStatements: false,
    };
  }
  const cfg = {
    host: process.env.MYSQL_HOST || '127.0.0.1',
    port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER || 'root',
    password: process.env.MYSQL_PASSWORD ?? '',
    waitForConnections: true,
    connectionLimit: Number(process.env.MYSQL_POOL_LIMIT || 10),
    queueLimit: 0,
    decimalNumbers: true,
  };
  if (includeDatabase) {
    cfg.database = process.env.MYSQL_DATABASE || 'brew_house_system';
  }
  if (process.env.MYSQL_SSL === 'true') {
    cfg.ssl = { rejectUnauthorized: process.env.MYSQL_SSL_REJECT_UNAUTHORIZED !== 'false' };
  }
  return cfg;
}

export async function connectMysql() {
  if (pool) return pool;
  const cfg = buildMysqlConfig(true);
  pool = cfg.uri ? mysql.createPool(cfg.uri) : mysql.createPool(cfg);
  const conn = await pool.getConnection();
  try {
    await conn.ping();
    console.info('Connected to MySQL');
  } finally {
    conn.release();
  }
  return pool;
}

export function getPool() {
  if (!pool) throw new Error('MySQL pool has not been initialized. Call connectMysql() first.');
  return pool;
}

export async function query(sql, params = []) {
  const [rows] = await getPool().execute(sql, params);
  return rows;
}

export async function withTransaction(work) {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const result = await work(conn);
    await conn.commit();
    return result;
  } catch (error) {
    await conn.rollback().catch(() => {});
    throw error;
  } finally {
    conn.release();
  }
}

export async function closeMysql() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}
