import { randomBytes, timingSafeEqual } from 'node:crypto';
import { query } from '../config/mysql.js';
import { HttpError } from './errors.js';

export function generateNfcKey() {
  return randomBytes(3).toString('hex'); // 6-char hex secret key, e.g. a8f3c2
}

export function keysMatch(supplied, stored) {
  if (typeof supplied !== 'string' || typeof stored !== 'string') return false;
  const a = supplied.trim();
  const b = stored.trim();
  if (!a || !b || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

async function execSql(conn, sql, params = []) {
  if (!conn) return query(sql, params);
  const [rows] = await conn.execute(sql, params);
  return rows;
}

/**
 * Verifies a table number and NFC secret key against MySQL `cafe_tables`.
 * Returns { valid, reason, table } where reason is null | 'invalid_number' | 'not_found' | 'disabled' | 'invalid_key'.
 */
export async function verifyTableAndKey(tableNumber, suppliedKey, conn = null) {
  const num = Number(tableNumber);
  if (!Number.isSafeInteger(num) || num < 1) {
    return { valid: false, reason: 'invalid_number', table: null };
  }
  const rows = await execSql(
    conn,
    'SELECT id, table_number, nfc_key, seats, area, status, active FROM cafe_tables WHERE table_number = ? LIMIT 1',
    [num],
  );
  const row = rows[0];
  if (!row) return { valid: false, reason: 'not_found', table: null };
  if (!row.active) return { valid: false, reason: 'disabled', table: null };
  if (!keysMatch(suppliedKey, row.nfc_key)) return { valid: false, reason: 'invalid_key', table: null };
  return { valid: true, reason: null, table: row };
}

export function bindVerifiedTableSession(req, row) {
  if (!req.session) return;
  req.session.verifiedTable = {
    tableId: row.id,
    tableNumber: row.table_number,
    nfcKey: row.nfc_key,
    area: row.area,
    seats: row.seats,
    verifiedAt: new Date().toISOString(),
  };
}

export function clearVerifiedTableSession(req) {
  if (req.session && 'verifiedTable' in req.session) {
    delete req.session.verifiedTable;
  }
}

/**
 * Called the moment a customer taps a table's NFC sticker (or scans its QR link).
 * Marks the table as occupied immediately, links any matching today's reservation,
 * and broadcasts a live `table:updated` event to the staff dashboard via Socket.IO.
 */
function parseTimeToMinutes(hhmm) {
  const m = String(hhmm || '').trim().match(/^(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

function currentKarachiMinutes() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Karachi',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const hh = Number(parts.find((p) => p.type === 'hour')?.value || 0);
  const mm = Number(parts.find((p) => p.type === 'minute')?.value || 0);
  return hh * 60 + mm;
}

export async function markTableOccupiedByNfcTap(tableRow, io = null) {
  if (!tableRow?.id) return;
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' });
  const nowMinutes = currentKarachiMinutes();
  const AUTO_SEAT_WINDOW_MINS = 45;
  const resRows = await query(
    `SELECT id, name, phone, guests, reservation_time FROM reservations
     WHERE reservation_date = ? AND preferred_table = ? AND status IN ('pending', 'confirmed')
     ORDER BY reservation_time ASC`,
    [today, tableRow.table_number],
  );
  const matchingRes = resRows.find((r) => {
    const resMins = parseTimeToMinutes(r.reservation_time);
    return resMins !== null && Math.abs(resMins - nowMinutes) <= AUTO_SEAT_WINDOW_MINS;
  }) || null;

  if (matchingRes) {
    await query("UPDATE reservations SET status = 'seated' WHERE id = ?", [matchingRes.id]);
    await query(
      `UPDATE cafe_tables
       SET status = 'occupied',
           seated_at = COALESCE(seated_at, NOW()),
           current_guests = ?,
           current_customer_name = IF(current_customer_name = '', ?, current_customer_name),
           current_customer_phone = IF(current_customer_phone = '', ?, current_customer_phone)
       WHERE id = ?`,
      [matchingRes.guests || 2, matchingRes.name || '', matchingRes.phone || '', tableRow.id],
    );
  } else {
    await query(
      `UPDATE cafe_tables
       SET status = 'occupied',
           seated_at = COALESCE(seated_at, NOW()),
           current_guests = IF(current_guests = 0, LEAST(seats, 2), current_guests)
       WHERE id = ?`,
      [tableRow.id],
    );
  }

  if (io) {
    io.to('staff').emit('table:updated', {
      tableNumber: tableRow.table_number,
      status: 'occupied',
      reason: 'nfc_tap',
      at: new Date().toISOString(),
    });
  }
}

/**
 * Reads the customer's verified table exclusively from the server-side Express session
 * and re-verifies against MySQL that the table is still active and its nfc_key has not been rotated.
 */
export async function requireVerifiedTableFromSession(req, conn = null) {
  const sessionTable = req.session?.verifiedTable;
  if (!sessionTable || !sessionTable.tableNumber || !sessionTable.nfcKey) {
    throw new HttpError(403, 'Please tap the NFC tag (or scan the QR code) at your table to verify your seat first.');
  }
  const check = await verifyTableAndKey(sessionTable.tableNumber, sessionTable.nfcKey, conn);
  if (!check.valid) {
    clearVerifiedTableSession(req);
    const msg = check.reason === 'disabled'
      ? 'This table is currently disabled. Please ask a staff member for assistance.'
      : 'Your table link has expired or changed. Please tap the NFC tag on your table again.';
    throw new HttpError(403, msg);
  }
  return check.table;
}
