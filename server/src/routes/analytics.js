import { Router } from 'express';
import { query } from '../config/mysql.js';
import { requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { HttpError } from '../utils/errors.js';
import { validDate } from '../utils/dates.js';

const router = Router();
const analyticsAccess = requireRole('owner', 'manager');

function parseRange(req) {
  const from = req.query.from !== undefined && req.query.from !== '' ? req.query.from : null;
  const to = req.query.to !== undefined && req.query.to !== '' ? req.query.to : null;
  if (from !== null && (typeof from !== 'string' || !validDate(from))) throw new HttpError(400, 'Invalid from date');
  if (to !== null && (typeof to !== 'string' || !validDate(to))) throw new HttpError(400, 'Invalid to date');
  if (from && to && from > to) throw new HttpError(400, 'from must be before or equal to to');
  return { from, to };
}

async function getAnalytics(req) {
  const { from, to } = parseRange(req);
  const dateClause = `
    o.status <> 'cancelled'
    AND (? IS NULL OR DATE(CONVERT_TZ(o.created_at, '+00:00', '+05:00')) >= ?)
    AND (? IS NULL OR DATE(CONVERT_TZ(o.created_at, '+00:00', '+05:00')) <= ?)
  `;
  const rangeParams = [from, from, to, to];

  const [
    spResult,
    summaryRows,
    resCountRows,
    topItems,
    salesByCategory,
    busiestHours,
    customerMixRows,
    walkInRows,
  ] = await Promise.all([
    // Stored Procedure: CALL sp_daily_sales_summary(from, to)
    query('CALL sp_daily_sales_summary(?, ?)', [from, to]),

    // Overall summary with JOIN on payments
    query(`
      SELECT
        COUNT(o.id) AS orderCount,
        SUM(CASE WHEN o.payment_status = 'paid' THEN 1 ELSE 0 END) AS paidOrderCount,
        ROUND(COALESCE(SUM(CASE WHEN o.payment_status = 'paid' THEN COALESCE(p.amount, o.total) ELSE 0 END), 0), 2) AS sales,
        ROUND(COALESCE(AVG(o.total), 0), 2) AS averageOrderValue
      FROM orders o
      LEFT JOIN payments p ON p.order_id = o.id AND p.status = 'paid'
      WHERE ${dateClause}
    `, rangeParams),

    // Active reservations count in date range
    query(`
      SELECT COUNT(*) AS reservationCount
      FROM reservations
      WHERE status NOT IN ('cancelled', 'no-show')
        AND (? IS NULL OR reservation_date >= ?)
        AND (? IS NULL OR reservation_date <= ?)
    `, rangeParams),

    // Top-selling items via INNER JOIN + GROUP BY
    query(`
      SELECT
        oi.item_name AS name,
        SUM(oi.quantity) AS quantity,
        ROUND(SUM(oi.quantity * oi.unit_price), 2) AS sales
      FROM order_items oi
      INNER JOIN orders o ON o.id = oi.order_id
      WHERE ${dateClause}
      GROUP BY oi.item_name
      ORDER BY quantity DESC, sales DESC
      LIMIT 10
    `, rangeParams),

    // Sales by category via INNER JOIN + GROUP BY
    query(`
      SELECT
        oi.category_name AS category,
        SUM(oi.quantity) AS quantity,
        ROUND(SUM(oi.quantity * oi.unit_price), 2) AS sales
      FROM order_items oi
      INNER JOIN orders o ON o.id = oi.order_id
      WHERE ${dateClause}
      GROUP BY oi.category_name
      ORDER BY sales DESC
    `, rangeParams),

    // Busiest hours (Asia/Karachi UTC+05:00)
    query(`
      SELECT
        HOUR(CONVERT_TZ(o.created_at, '+00:00', '+05:00')) AS hour,
        COUNT(o.id) AS orderCount,
        ROUND(COALESCE(SUM(o.total), 0), 2) AS sales
      FROM orders o
      WHERE ${dateClause}
      GROUP BY hour
      ORDER BY orderCount DESC, hour ASC
    `, rangeParams),

    // New vs. returning customers via grouped subquery
    query(`
      SELECT
        COUNT(*) AS customerCount,
        SUM(CASE WHEN per_phone.cnt = 1 THEN 1 ELSE 0 END) AS firstTimeCustomers,
        SUM(CASE WHEN per_phone.cnt > 1 THEN 1 ELSE 0 END) AS returningCustomers
      FROM (
        SELECT o.phone, COUNT(*) AS cnt
        FROM orders o
        WHERE ${dateClause} AND o.phone <> ''
        GROUP BY o.phone
      ) per_phone
    `, rangeParams),

    // Walk-in orders without phone
    query(`
      SELECT COUNT(*) AS walkInOrders
      FROM orders o
      WHERE ${dateClause} AND (o.phone IS NULL OR o.phone = '')
    `, rangeParams),
  ]);

  const dailyRows = Array.isArray(spResult[0]) ? spResult[0] : spResult;
  const salesOverTime = dailyRows.map(row => ({
    date: row.sale_date instanceof Date ? row.sale_date.toISOString().slice(0, 10) : String(row.sale_date),
    sales: Number(row.sales || 0),
    orderCount: Number(row.order_count || 0),
    paidOrderCount: Number(row.paid_order_count || 0),
    itemsSold: Number(row.items_sold || 0),
    averageOrderValue: Number(row.average_order_value || 0),
  }));

  const rawSummary = summaryRows[0] || {};
  const reservationCount = Number(resCountRows[0]?.reservationCount || 0);
  const summary = {
    orderCount: Number(rawSummary.orderCount || 0),
    paidOrderCount: Number(rawSummary.paidOrderCount || 0),
    sales: Number(rawSummary.sales || 0),
    averageOrderValue: Number(rawSummary.averageOrderValue || 0),
    reservationCount,
  };

  const mix = customerMixRows[0] || {};
  return {
    summary,
    sales: summary.sales,
    orderCount: summary.orderCount,
    averageOrderValue: summary.averageOrderValue,
    reservationCount,
    topItems: topItems.map(r => ({ name: r.name, quantity: Number(r.quantity), sales: Number(r.sales) })),
    salesByCategory: salesByCategory.map(r => ({ category: r.category, quantity: Number(r.quantity), sales: Number(r.sales) })),
    busiestHours: busiestHours.map(r => ({ hour: `${String(r.hour).padStart(2, '0')}:00`, orderCount: Number(r.orderCount), orders: Number(r.orderCount), sales: Number(r.sales) })),
    salesOverTime,
    customerMix: {
      customerCount: Number(mix.customerCount || 0),
      firstTimeCustomers: Number(mix.firstTimeCustomers || 0),
      returningCustomers: Number(mix.returningCustomers || 0),
      walkInOrders: Number(walkInRows[0]?.walkInOrders || 0),
    },
  };
}

router.get('/', analyticsAccess, asyncHandler(async (req, res) => res.json(await getAnalytics(req))));
router.get('/summary', analyticsAccess, asyncHandler(async (req, res) => {
  const report = await getAnalytics(req);
  res.json({ summary: report.summary });
}));
router.get('/sales', analyticsAccess, asyncHandler(async (req, res) => {
  const report = await getAnalytics(req);
  res.json({ sales: report.salesOverTime });
}));
router.get('/top-items', analyticsAccess, asyncHandler(async (req, res) => {
  const report = await getAnalytics(req);
  res.json({ items: report.topItems });
}));

// End-of-day Shift Closeout Z-Report (Cash vs Card/Digital reconciliation)
router.get('/z-report', analyticsAccess, asyncHandler(async (req, res) => {
  const rawDate = req.query.date;
  if (rawDate !== undefined && rawDate !== '' && (typeof rawDate !== 'string' || !validDate(rawDate))) {
    throw new HttpError(400, 'Invalid date');
  }
  const targetDate = (typeof rawDate === 'string' && rawDate) || new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' });

  const [totalsRows, cancelledRows, topRows] = await Promise.all([
    query(`
      SELECT
        COUNT(*) AS totalOrders,
        SUM(CASE WHEN payment_status = 'paid' AND payment_method = 'cash' THEN total ELSE 0 END) AS cashSales,
        SUM(CASE WHEN payment_status = 'paid' AND payment_method IN ('card', 'online') THEN total ELSE 0 END) AS cardDigitalSales,
        SUM(CASE WHEN payment_status = 'paid' THEN tax ELSE 0 END) AS taxCollected,
        SUM(CASE WHEN payment_status = 'paid' THEN total ELSE 0 END) AS netPaidSales,
        SUM(CASE WHEN payment_status = 'unpaid' AND status <> 'cancelled' THEN total ELSE 0 END) AS unpaidOpenTotal,
        SUM(CASE WHEN payment_status = 'refunded' THEN total ELSE 0 END) AS refundedTotal
      FROM orders
      WHERE DATE(CONVERT_TZ(created_at, '+00:00', '+05:00')) = ?
    `, [targetDate]),
    query(`
      SELECT COUNT(*) AS cancelledCount, COALESCE(SUM(total), 0) AS cancelledValue
      FROM orders
      WHERE DATE(CONVERT_TZ(created_at, '+00:00', '+05:00')) = ? AND status = 'cancelled'
    `, [targetDate]),
    query(`
      SELECT oi.item_name AS name, SUM(oi.quantity) AS quantity, ROUND(SUM(oi.quantity * oi.unit_price), 2) AS sales
      FROM order_items oi
      INNER JOIN orders o ON o.id = oi.order_id
      WHERE DATE(CONVERT_TZ(o.created_at, '+00:00', '+05:00')) = ? AND o.status <> 'cancelled'
      GROUP BY oi.item_name
      ORDER BY quantity DESC
      LIMIT 5
    `, [targetDate]),
  ]);

  const t = totalsRows[0] || {};
  const c = cancelledRows[0] || {};
  res.json({
    date: targetDate,
    generatedAt: new Date().toISOString(),
    totalOrders: Number(t.totalOrders || 0),
    cashSales: Number(t.cashSales || 0),
    cardDigitalSales: Number(t.cardDigitalSales || 0),
    taxCollected: Number(t.taxCollected || 0),
    netPaidSales: Number(t.netPaidSales || 0),
    unpaidOpenTotal: Number(t.unpaidOpenTotal || 0),
    refundedTotal: Number(t.refundedTotal || 0),
    cancelledCount: Number(c.cancelledCount || 0),
    cancelledValue: Number(c.cancelledValue || 0),
    topItems: topRows.map(r => ({ name: r.name, quantity: Number(r.quantity), sales: Number(r.sales) })),
  });
}));

export default router;
