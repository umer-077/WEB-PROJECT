import { query } from '../config/mysql.js';
import { normalizePhone } from './phone.js';

async function run(conn, sql, params = []) {
  if (!conn) return query(sql, params);
  const [rows] = await conn.execute(sql, params);
  return rows;
}

/**
 * Recomputes a CRM customer's visit count, lifetime spend, last visit timestamp,
 * and top 5 favorite items directly from all non-cancelled, non-refunded orders.
 * Guarantees instant live CRM updates on NFC order creation with zero double-counting on payment.
 */
export async function syncCustomerStats(conn, rawPhone, customerName = '') {
  const phone = normalizePhone(rawPhone);
  if (!phone) return null;

  await run(
    conn,
    `INSERT INTO customers (name, phone)
     VALUES (?, ?)
     ON DUPLICATE KEY UPDATE name = IF(VALUES(name) <> '', VALUES(name), name)`,
    [customerName || '', phone],
  );

  const aggRows = await run(
    conn,
    `SELECT COUNT(*) AS visits,
            COALESCE(SUM(total), 0) AS lifetime_spend,
            MAX(created_at) AS last_visit_at
     FROM orders
     WHERE phone = ? AND status <> 'cancelled' AND payment_status <> 'refunded'`,
    [phone],
  );
  const agg = aggRows[0] || { visits: 0, lifetime_spend: 0, last_visit_at: null };

  const favRows = await run(
    conn,
    `SELECT oi.item_name, SUM(oi.quantity) AS total_qty
     FROM order_items oi
     INNER JOIN orders o ON o.id = oi.order_id
     WHERE o.phone = ? AND o.status <> 'cancelled' AND o.payment_status <> 'refunded'
     GROUP BY oi.item_name
     ORDER BY total_qty DESC, oi.item_name ASC
     LIMIT 5`,
    [phone],
  );

  await run(
    conn,
    `UPDATE customers
     SET visits = ?,
         lifetime_spend = ?,
         last_visit_at = COALESCE(?, last_visit_at),
         favorite_items_json = ?
     WHERE phone = ?`,
    [
      Number(agg.visits || 0),
      Number(agg.lifetime_spend || 0),
      agg.last_visit_at || null,
      JSON.stringify(favRows.map(r => r.item_name)),
      phone,
    ],
  );

  const custRows = await run(conn, 'SELECT id FROM customers WHERE phone = ? LIMIT 1', [phone]);
  return custRows[0]?.id ?? null;
}
