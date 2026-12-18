import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../config/mysql.js';
import { requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { HttpError } from '../utils/errors.js';
import { resolveTaxRateForPayment } from '../utils/order.js';
import { normalizePhone } from '../utils/phone.js';
import { syncCustomerStats } from '../utils/crmSync.js';

const router = Router();
const cashier = requireRole('owner', 'manager', 'cashier');

function parseOrderId(raw) {
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(400, 'Invalid order id');
  return id;
}

router.get('/orders', cashier, asyncHandler(async (req, res) => {
  const orders = await query(`
    SELECT id, order_number, table_number, customer_name, phone, subtotal, tax, total,
           payment_method, payment_status, status, order_note, created_at
    FROM orders
    WHERE payment_status = 'unpaid' AND status <> 'cancelled'
    ORDER BY created_at ASC
    LIMIT 100
  `);
  res.json({
    orders: orders.map(row => ({
      id: String(row.id),
      orderNumber: row.order_number,
      tableNumber: row.table_number ?? null,
      customerName: row.customer_name,
      phone: row.phone || '',
      subtotal: Number(row.subtotal),
      tax: Number(row.tax),
      total: Number(row.total),
      paymentMethod: row.payment_method,
      paymentStatus: row.payment_status,
      status: row.status,
      orderNote: row.order_note || '',
      createdAt: row.created_at,
    })),
  });
}));

router.post('/orders/:id/pay', cashier, validateBody(z.object({ method: z.enum(['cash', 'card', 'online', 'raast']) }).strict()), asyncHandler(async (req, res) => {
  const orderId = parseOrderId(req.params.id);
  const paidBy = Number(req.session.user.id) || null;
  const settlementMethod = req.body.method === 'raast' ? 'online' : req.body.method;
  const taxRate = await resolveTaxRateForPayment(settlementMethod);

  const updatedOrder = await withTransaction(async conn => {
    const [rows] = await conn.execute('SELECT * FROM orders WHERE id = ? FOR UPDATE', [orderId]);
    const order = rows[0];
    if (!order) throw new HttpError(404, 'Order not found');
    if (order.status === 'cancelled') throw new HttpError(409, 'Cancelled orders cannot be paid');
    if (order.payment_status === 'paid') throw new HttpError(409, 'Order is already paid');

    const subtotal = Number(order.subtotal);
    const [calcRows] = await conn.execute(
      'SELECT fn_calculate_order_total_with_tax(?, ?) AS total_with_tax',
      [subtotal, taxRate],
    );
    const recalculatedTotal = Number(calcRows[0]?.total_with_tax ?? Number((subtotal * (1 + taxRate)).toFixed(2)));
    const recalculatedTax = Number((recalculatedTotal - subtotal).toFixed(2));

    await conn.execute(
      'INSERT INTO payments (order_id, method, amount, status, paid_by) VALUES (?, ?, ?, ?, ?)',
      [orderId, settlementMethod, recalculatedTotal, 'paid', paidBy],
    );
    await conn.execute(
      "UPDATE orders SET payment_method = ?, tax = ?, total = ?, payment_status = 'paid', paid_at = NOW() WHERE id = ?",
      [settlementMethod, recalculatedTax, recalculatedTotal, orderId],
    );

    const phone = normalizePhone(order.phone);
    if (phone) {
      if (phone !== order.phone) {
        await conn.execute('UPDATE orders SET phone = ? WHERE id = ?', [phone, orderId]);
      }
      await syncCustomerStats(conn, phone, order.customer_name);
    }

    const [refreshed] = await conn.execute('SELECT * FROM orders WHERE id = ?', [orderId]);
    return refreshed[0];
  });

  const itemRows = await query('SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC', [orderId]);
  const payload = {
    id: String(updatedOrder.id),
    orderNumber: updatedOrder.order_number,
    customerName: updatedOrder.customer_name,
    phone: updatedOrder.phone || '',
    tableNumber: updatedOrder.table_number ?? null,
    status: updatedOrder.status,
    paymentMethod: updatedOrder.payment_method,
    paymentStatus: updatedOrder.payment_status,
    total: Number(updatedOrder.total),
    items: itemRows.map(r => ({ id: r.menu_item_id, name: r.item_name, quantity: r.quantity, unitPrice: Number(r.unit_price), itemNote: r.item_note || '' })),
    createdAt: updatedOrder.created_at,
  };
  const io = req.app.get('io');
  if (io) {
    io.to('staff').emit('order:status', { order: payload });
    io.to('staff').emit('order_updated', payload);
    if (updatedOrder.table_number) io.to('staff').emit('table:updated', { tableNumber: updatedOrder.table_number, reason: 'order_paid' });
    if (updatedOrder.phone) io.to('staff').emit('customer:updated', { phone: updatedOrder.phone });
  }
  res.json({ order: payload });
}));

router.post('/orders/:id/refund', requireRole('owner', 'manager'), asyncHandler(async (req, res) => {
  const orderId = parseOrderId(req.params.id);
  const refundedOrder = await withTransaction(async conn => {
    const [rows] = await conn.execute('SELECT * FROM orders WHERE id = ? FOR UPDATE', [orderId]);
    const order = rows[0];
    if (!order) throw new HttpError(404, 'Order not found');
    if (order.payment_status !== 'paid') throw new HttpError(409, 'Only paid orders can be refunded');

    await conn.execute("UPDATE orders SET payment_status = 'refunded' WHERE id = ?", [orderId]);
    await conn.execute("UPDATE payments SET status = 'refunded' WHERE order_id = ? AND status = 'paid'", [orderId]);

    const phone = normalizePhone(order.phone);
    if (phone) {
      await syncCustomerStats(conn, phone, order.customer_name);
    }
    const [refreshed] = await conn.execute('SELECT * FROM orders WHERE id = ?', [orderId]);
    return refreshed[0];
  });
  res.json({ order: { id: String(refundedOrder.id), orderNumber: refundedOrder.order_number, paymentStatus: refundedOrder.payment_status, total: Number(refundedOrder.total) } });
}));

export default router;
