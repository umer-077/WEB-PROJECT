import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import { buildMysqlConfig } from '../config/mysql.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbDir = path.resolve(__dirname, '../../../database');

/**
 * Splits a SQL script that may contain MySQL CLI `DELIMITER //` directives into
 * executable statements compatible with mysql2.
 */
function splitSqlStatements(sqlText) {
  const statements = [];
  let delimiter = ';';
  let buffer = '';

  for (const rawLine of sqlText.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('--')) continue;
    const delimMatch = trimmed.match(/^DELIMITER\s+(\S+)$/i);
    if (delimMatch) {
      if (buffer.trim()) {
        statements.push(buffer.trim());
        buffer = '';
      }
      delimiter = delimMatch[1];
      continue;
    }

    buffer += (buffer ? '\n' : '') + rawLine;
    if (buffer.trimEnd().endsWith(delimiter)) {
      const stmt = buffer.trimEnd().slice(0, -delimiter.length).trim();
      if (stmt) statements.push(stmt);
      buffer = '';
    }
  }
  if (buffer.trim()) statements.push(buffer.trim());
  return statements;
}

async function runSqlFile(conn, filePath, skipCreateAndUse = false) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const statements = splitSqlStatements(raw);
  for (const stmt of statements) {
    if (skipCreateAndUse && (/^CREATE\s+DATABASE\b/i.test(stmt) || /^USE\b/i.test(stmt))) {
      continue;
    }
    await conn.query(stmt);
  }
}

async function initMysql() {
  const hasUrl = Boolean((process.env.MYSQL_URL || '').trim());
  const cfg = buildMysqlConfig(hasUrl);
  const conn = cfg.uri ? await mysql.createConnection(cfg.uri) : await mysql.createConnection(cfg);
  try {
    console.info('Running database/mysql_schema.sql ...');
    await runSqlFile(conn, path.join(dbDir, 'mysql_schema.sql'), hasUrl);
    console.info('Running database/mysql_seed.sql ...');
    await runSqlFile(conn, path.join(dbDir, 'mysql_seed.sql'), hasUrl);
    console.info('MySQL schema, stored function, stored procedure, and sample tables initialized.');
  } finally {
    await conn.end();
  }
}

initMysql().catch(error => {
  console.error('MySQL init failed:', error);
  process.exitCode = 1;
});
