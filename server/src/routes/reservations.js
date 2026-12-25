import { Router } from 'express';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import Setting from '../models/Setting.js';
import { query, withTransaction } from '../config/mysql.js';
import { requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { validDate, minutesFromTime, karachiDate, karachiMinutesNow } from '../utils/dates.js';
import { HttpError } from '../utils/errors.js';
import { normalizePhone } from '../utils/phone.js';

const router = Router();
const managers = requireRole('owner', 'manager', 'cashier');
const activeReservationStatuses = ['pending', 'confirmed', 'seated'];

const validTimeSchema = z.string().regex(/^\d{2}:\d{2}$/).refine(val => Number.isFinite(minutesFromTime(val)), 'Expected a valid 24-hour HH:MM time');
const availabilitySchema = z.object({ date: z.string().refine(validDate, 'Expected a valid YYYY-MM-DD date'), guests: z.number().int().min(1).max(30), area: z.string().max(60).optional() }).strict();
const bookingSchema = z.object({
  name: z.string().min(1).max(120),
  phone: z.string().min(1).max(40),
  date: z.string().refine(validDate),
  time: validTimeSchema,
  guests: z.number().int().min(1).max(30),
  area: z.union([z.string().max(60), z.null()]).optional().transform(value => value || ''),
  preferredTable: z.number().int().positive().max(1000).nullable().optional(),
  note: z.string().max(500).optional().default(''),
}).strict();
const blockSchema = z.object({ date: z.string().refine(validDate), startTime: validTimeSchema, endTime: validTimeSchema, area: z.string().max(60).optional().default(''), reason: z.string().max(250).optional().default('') }).strict();

function normalizeStatus(status) {
  if (!status) return undefined;
  const s = String(status).toLowerCase();
  if (s === 'arrived') return 'seated';
  if (s === 'no_show') return 'no-show';
  return s;
}

function formatSqlDate(val) {
  return val instanceof Date ? val.toISOString().slice(0, 10) : String(val ?? '').slice(0, 10);
}

function reservationDto(row) {
  const dateStr = formatSqlDate(row.reservation_date);
  return {
    id: String(row.id),
    bookingCode: row.booking_code,
    name: row.name,
    phone: row.phone,
    date: dateStr,
    time: row.reservation_time,
    guests: row.guests,
    area: row.area || '',
    preferredTable: row.preferred_table ?? null,
    status: row.status,
    note: row.note || '',
    createdAt: row.created_at,
  };
}

async function runQuery(conn, sql, params = []) {
  if (!conn) return query(sql, params);
  const [rows] = await conn.execute(sql, params);
  return rows;
}

async function withDateLock(date, fn) {
  return withTransaction(async conn => {
    const lockName = `brew_res_${String(date).slice(0, 10)}`;
    const [lockRows] = await conn.execute('SELECT GET_LOCK(?, 5) AS acquired', [lockName]);
    if (Number(lockRows[0]?.acquired) !== 1) {
      throw new HttpError(503, 'Reservation system is busy; please retry in a moment');
    }
    try {
      return await fn(conn);
    } finally {
      await conn.execute('SELECT RELEASE_LOCK(?)', [lockName]).catch(() => {});
    }
  });
}

async function calculateSlots({ date, guests, area }, excludeReservationId = null, conn = null) {
  if (date < karachiDate()) return [];
  const settings = await Setting.findOne({ key: 'main' }).lean();
  const dayNames = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  const day = dayNames[new Date(`${date}T12:00:00.000Z`).getUTCDay()];
  const hours = settings?.openingHours?.[day] || { open: '08:00', close: '22:00', closed: false };
  if (hours.closed) return [];
  const open = minutesFromTime(hours.open);
  const close = minutesFromTime(hours.close);
  const interval = settings?.reservationIntervalMinutes || 30;
  const duration = settings?.reservationDurationMinutes || 90;
  if (!Number.isFinite(open) || !Number.isFinite(close) || close <= open) return [];

  const tables = area
    ? await runQuery(conn, 'SELECT table_number, seats, area FROM cafe_tables WHERE active = 1 AND seats >= ? AND area = ?', [guests, area])
    : await runQuery(conn, 'SELECT table_number, seats, area FROM cafe_tables WHERE active = 1 AND seats >= ?', [guests]);
  if (!tables.length) return [];

  const reservations = excludeReservationId
    ? await runQuery(conn, "SELECT reservation_time AS time, guests, area, preferred_table FROM reservations WHERE reservation_date = ? AND status IN ('pending', 'confirmed', 'seated') AND id <> ?", [date, excludeReservationId])
    : await runQuery(conn, "SELECT reservation_time AS time, guests, area, preferred_table FROM reservations WHERE reservation_date = ? AND status IN ('pending', 'confirmed', 'seated')", [date]);

  const blocks = await runQuery(conn, 'SELECT start_time, end_time, area FROM closed_time_blocks WHERE block_date = ?', [date]);
  const slots = [];
  const currentMinutes = date === karachiDate() ? karachiMinutesNow() : -1;

  for (let start = open; start + duration <= close; start += interval) {
    if (start <= currentMinutes) continue;
    const end = start + duration;
    const overlaps = (from, to) => from < end && to > start;
    const blocked = blocks.some(block => (!block.area || (area && block.area === area)) && overlaps(minutesFromTime(block.start_time), minutesFromTime(block.end_time)));
    if (blocked) continue;
    const booked = reservations.filter(reservation => {
      const reservationStart = minutesFromTime(reservation.time);
      return (!area || !reservation.area || reservation.area === area) && overlaps(reservationStart, reservationStart + duration);
    });
    const bookedTables = new Set(booked.map(r => r.preferred_table).filter(Boolean));
    const availableTables = tables.filter(t => !bookedTables.has(t.table_number)).length - booked.filter(r => !r.preferred_table).length;
    if (availableTables > 0) slots.push(`${String(Math.floor(start / 60)).padStart(2, '0')}:${String(start % 60).padStart(2, '0')}`);
  }
  return slots;
}

router.post('/availability', validateBody(availabilitySchema), asyncHandler(async (req, res) => {
  res.json({ slots: await calculateSlots(req.body) });
}));
router.get('/availability', asyncHandler(async (req, res) => {
  const area = typeof req.query.area === 'string' && req.query.area.trim() ? req.query.area.trim() : undefined;
  const parsed = availabilitySchema.safeParse({ date: req.query.date, guests: Number(req.query.guests), ...(area ? { area } : {}) });
  if (!parsed.success) throw new HttpError(400, 'Invalid availability query', parsed.error.flatten());
  res.json({ slots: await calculateSlots(parsed.data) });
}));

async function validatePreferredTable({ date, time, guests, area, preferredTable }, excludeReservationId = null, conn = null) {
  if (!preferredTable) return;
  const tables = area
    ? await runQuery(conn, 'SELECT id FROM cafe_tables WHERE table_number = ? AND active = 1 AND seats >= ? AND area = ? LIMIT 1', [preferredTable, guests, area])
    : await runQuery(conn, 'SELECT id FROM cafe_tables WHERE table_number = ? AND active = 1 AND seats >= ? LIMIT 1', [preferredTable, guests]);
  if (!tables[0]) throw new HttpError(400, 'Preferred table is not available for this party');
  const duration = (await Setting.findOne({ key: 'main' }).lean())?.reservationDurationMinutes || 90;
  const start = minutesFromTime(time);
  const existing = excludeReservationId
    ? await runQuery(conn, "SELECT reservation_time AS time FROM reservations WHERE reservation_date = ? AND preferred_table = ? AND status IN ('pending', 'confirmed', 'seated') AND id <> ?", [date, preferredTable, excludeReservationId])
    : await runQuery(conn, "SELECT reservation_time AS time FROM reservations WHERE reservation_date = ? AND preferred_table = ? AND status IN ('pending', 'confirmed', 'seated')", [date, preferredTable]);
  const conflicts = existing.some(r => {
    const existingStart = minutesFromTime(r.time);
    return existingStart < start + duration && existingStart + duration > start;
  });
  if (conflicts) throw new HttpError(409, 'Preferred table is already reserved at that time');
}

router.post('/', validateBody(bookingSchema), asyncHandler(async (req, res) => {
  const input = req.body;
  const phone = normalizePhone(input.phone);
  if (!phone || phone.replace(/\D/g, '').length < 7) throw new HttpError(400, 'Enter a valid phone number');
  if (input.date < karachiDate()) throw new HttpError(400, 'Reservation date cannot be in the past');
  const bookingCode = `BH-${randomBytes(4).toString('hex').toUpperCase()}`;

  await withDateLock(input.date, async conn => {
    const slots = await calculateSlots({ date: input.date, guests: input.guests, area: input.area }, null, conn);
    if (!slots.includes(input.time)) throw new HttpError(409, 'That reservation time is unavailable');
    await validatePreferredTable(input, null, conn);

    await conn.execute(
      `INSERT INTO customers (name, phone) VALUES (?, ?) ON DUPLICATE KEY UPDATE name = VALUES(name)`,
      [input.name, phone],
    );
    const [custRows] = await conn.execute('SELECT id FROM customers WHERE phone = ? LIMIT 1', [phone]);

    await conn.execute(
      `INSERT INTO reservations (booking_code, customer_id, name, phone, reservation_date, reservation_time, guests, area, preferred_table, status, note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
      [bookingCode, custRows[0]?.id ?? null, input.name, phone, input.date, input.time, input.guests, input.area || '', input.preferredTable ?? null, input.note || ''],
    );
  });
  const io = req.app.get('io');
  if (io) {
    io.to('staff').emit('reservation:new', { bookingCode, date: input.date, time: input.time, guests: input.guests });
    if (input.preferredTable) io.to('staff').emit('table:updated', { tableNumber: input.preferredTable, reason: 'reservation_created' });
  }
  res.status(201).json({ bookingCode });
}));

router.get('/', managers, asyncHandler(async (req, res) => {
  const clauses = [];
  const params = [];
  if (req.query.date !== undefined && req.query.date !== '') {
    if (typeof req.query.date !== 'string' || !validDate(req.query.date)) throw new HttpError(400, 'Invalid date filter');
    clauses.push('reservation_date = ?');
    params.push(req.query.date);
  }
  if (req.query.status !== undefined && req.query.status !== '' && req.query.status !== 'all') {
    if (typeof req.query.status !== 'string') throw new HttpError(400, 'Invalid status filter');
    const st = normalizeStatus(req.query.status);
    if (!['pending', 'confirmed', 'seated', 'cancelled', 'no-show'].includes(st)) throw new HttpError(400, 'Invalid status filter');
    clauses.push('status = ?');
    params.push(st);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = await query(`SELECT * FROM reservations ${where} ORDER BY reservation_date ASC, reservation_time ASC`, params);
  res.json({ reservations: rows.map(reservationDto) });
}));

router.get('/closed-blocks', managers, asyncHandler(async (req, res) => {
  if (req.query.date !== undefined && req.query.date !== '') {
    if (typeof req.query.date !== 'string' || !validDate(req.query.date)) {
      throw new HttpError(400, 'Invalid date filter');
    }
  }
  const dateFilter = typeof req.query.date === 'string' && req.query.date ? req.query.date : null;
  const rows = dateFilter
    ? await query('SELECT * FROM closed_time_blocks WHERE block_date = ? ORDER BY block_date ASC, start_time ASC', [dateFilter])
    : await query('SELECT * FROM closed_time_blocks ORDER BY block_date ASC, start_time ASC');
  res.json({ blocks: rows.map(b => ({ id: String(b.id), date: formatSqlDate(b.block_date), startTime: b.start_time, endTime: b.end_time, area: b.area, reason: b.reason })) });
}));

router.post('/closed-blocks', managers, validateBody(blockSchema), asyncHandler(async (req, res) => {
  const startTime = minutesFromTime(req.body.startTime);
  const endTime = minutesFromTime(req.body.endTime);
  if (!Number.isFinite(startTime) || !Number.isFinite(endTime) || startTime >= endTime) throw new HttpError(400, 'Block times must be valid and the end time must be after the start time');
  const result = await query(
    'INSERT INTO closed_time_blocks (block_date, start_time, end_time, area, reason, created_by) VALUES (?, ?, ?, ?, ?, ?)',
    [req.body.date, req.body.startTime, req.body.endTime, req.body.area || '', req.body.reason || '', Number(req.session.user.id) || null],
  );
  res.status(201).json({ block: { id: String(result.insertId), ...req.body } });
}));

router.delete('/closed-blocks/:id', managers, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(400, 'Invalid closed-time block id');
  const result = await query('DELETE FROM closed_time_blocks WHERE id = ?', [id]);
  if (!result.affectedRows) throw new HttpError(404, 'Closed-time block not found');
  res.status(204).end();
}));

router.get('/closures', managers, asyncHandler(async (req, res) => {
  const rows = await query("SELECT * FROM closed_time_blocks WHERE start_time = '00:00' AND end_time = '23:59' ORDER BY block_date ASC");
  res.json({ closures: rows.map(b => ({ id: String(b.id), date: formatSqlDate(b.block_date), note: b.reason, area: b.area })) });
}));

router.post('/closures', managers, validateBody(z.object({ date: z.string().refine(validDate), note: z.string().max(250).optional().default('') }).strict()), asyncHandler(async (req, res) => {
  const result = await query(
    "INSERT INTO closed_time_blocks (block_date, start_time, end_time, area, reason, created_by) VALUES (?, '00:00', '23:59', '', ?, ?)",
    [req.body.date, req.body.note || '', Number(req.session.user.id) || null],
  );
  res.status(201).json({ closure: { id: String(result.insertId), date: req.body.date, note: req.body.note, area: '' } });
}));

router.delete('/closures/:id', managers, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(400, 'Invalid closure id');
  const result = await query('DELETE FROM closed_time_blocks WHERE id = ?', [id]);
  if (!result.affectedRows) throw new HttpError(404, 'Closure not found');
  res.status(204).end();
}));

router.patch('/:id', managers, validateBody(z.object({
  status: z.enum(['pending', 'confirmed', 'seated', 'arrived', 'cancelled', 'no-show', 'no_show']).optional(),
  name: z.string().min(1).max(120).optional(),
  phone: z.string().min(1).max(40).optional(),
  date: z.string().refine(validDate).optional(),
  time: validTimeSchema.optional(),
  guests: z.number().int().min(1).max(30).optional(),
  area: z.string().max(60).optional(),
  preferredTable: z.number().int().positive().max(1000).nullable().optional(),
  note: z.string().max(500).optional(),
}).strict().refine(data => Object.keys(data).length > 0, 'At least one field is required')), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(400, 'Invalid reservation id');
  const peekRows = await query('SELECT reservation_date FROM reservations WHERE id = ? LIMIT 1', [id]);
  if (!peekRows[0]) throw new HttpError(404, 'Reservation not found');
  const lockDate = req.body.date ?? formatSqlDate(peekRows[0].reservation_date);

  const updatedRow = await withDateLock(lockDate, async conn => {
    const [lockedRows] = await conn.execute('SELECT * FROM reservations WHERE id = ? FOR UPDATE', [id]);
    if (!lockedRows[0]) throw new HttpError(404, 'Reservation not found');
    const current = reservationDto(lockedRows[0]);
    const nextStatus = req.body.status ? normalizeStatus(req.body.status) : current.status;
    const targetDate = req.body.date ?? current.date;

    const changesAvailability = ['date', 'time', 'guests', 'area', 'preferredTable'].some(k => req.body[k] !== undefined);
    const reactivating = req.body.status !== undefined && activeReservationStatuses.includes(nextStatus) && !activeReservationStatuses.includes(current.status);
    if ((changesAvailability || reactivating) && !['cancelled', 'no-show'].includes(nextStatus)) {
      const nextBooking = {
        date: targetDate,
        time: req.body.time ?? current.time,
        guests: req.body.guests ?? current.guests,
        area: req.body.area ?? current.area,
        preferredTable: req.body.preferredTable !== undefined ? req.body.preferredTable : current.preferredTable,
      };
      if (nextBooking.date < karachiDate()) throw new HttpError(400, 'Reservation date cannot be in the past');
      const slots = await calculateSlots(nextBooking, id, conn);
      if (!slots.includes(nextBooking.time)) throw new HttpError(409, 'That reservation time is unavailable');
      await validatePreferredTable(nextBooking, id, conn);
    }

    const nextPhone = req.body.phone !== undefined ? normalizePhone(req.body.phone) : current.phone;
    if (!nextPhone || nextPhone.replace(/\D/g, '').length < 7) throw new HttpError(400, 'Enter a valid phone number');

    await conn.execute(
      `UPDATE reservations
       SET status = ?, name = ?, phone = ?, reservation_date = ?, reservation_time = ?, guests = ?, area = ?, preferred_table = ?, note = ?
       WHERE id = ?`,
      [
        nextStatus,
        req.body.name ?? current.name,
        nextPhone,
        targetDate,
        req.body.time ?? current.time,
        req.body.guests ?? current.guests,
        req.body.area ?? current.area,
        req.body.preferredTable !== undefined ? req.body.preferredTable : current.preferredTable,
        req.body.note ?? current.note,
        id,
      ],
    );
    const [updated] = await conn.execute('SELECT * FROM reservations WHERE id = ?', [id]);
    return updated[0];
  });
  res.json({ reservation: reservationDto(updatedRow) });
}));

router.delete('/:id', managers, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(400, 'Invalid reservation id');
  const result = await query("UPDATE reservations SET status = 'cancelled' WHERE id = ?", [id]);
  if (!result.affectedRows) throw new HttpError(404, 'Reservation not found');
  const rows = await query('SELECT * FROM reservations WHERE id = ?', [id]);
  const dto = reservationDto(rows[0]);
  const io = req.app.get('io');
  if (io) {
    io.to('staff').emit('reservation:updated', { reservation: dto });
    if (dto.preferredTable) io.to('staff').emit('table:updated', { tableNumber: dto.preferredTable, reason: 'reservation_cancelled' });
  }
  res.json({ reservation: dto });
}));

export default router;
