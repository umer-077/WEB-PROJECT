import mysql from 'mysql2/promise';

let pool = null;

function buildMysqlConfig() {
  const shared = {
    waitForConnections: true,
    connectionLimit: Number(process.env.MYSQL_POOL_LIMIT || 10),
    queueLimit: 0,
    decimalNumbers: true,
    timezone: 'Z',
    connectTimeout: Number(process.env.MYSQL_CONNECT_TIMEOUT_MS || 10000),
    enableKeepAlive: true,
    keepAliveInitialDelay: 10000,
  };
  if (process.env.MYSQL_URL) {
    return {
      uri: process.env.MYSQL_URL,
      ...shared,
    };
  }
  return {
    host: process.env.MYSQL_HOST || '127.0.0.1',
    port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER || 'root',
    password: process.env.MYSQL_PASSWORD || '',
    database: process.env.MYSQL_DATABASE || 'brew_house_cafe',
    ...shared,
    ...(process.env.MYSQL_SSL === 'true' ? { ssl: { rejectUnauthorized: process.env.MYSQL_SSL_REJECT_UNAUTHORIZED !== 'false' } } : {}),
  };
}

export function getPool() {
  if (!pool) {
    const config = buildMysqlConfig();
    pool = config.uri ? mysql.createPool(config.uri) : mysql.createPool(config);
  }
  return pool;
}

export async function connectMysql() {
  const activePool = getPool();
  const connection = await activePool.getConnection();
  try {
    await connection.ping();
    console.info('Connected to MySQL');
  } finally {
    connection.release();
  }
  return activePool;
}

export async function closeMysql() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

export async function query(sql, params = []) {
  const [rows] = await getPool().execute(sql, params);
  return rows;
}

export async function withTransaction(callback) {
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const result = await callback(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}
