import { randomInt } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAdminClient } from '@/lib/supabase/admin';

const schema = z.object({
  name: z.string().trim().min(2).max(70),
  phone: z.string().trim().min(7).max(24).regex(/^[+()\d\s-]+$/, 'Enter a valid phone number.'),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), time: z.string().regex(/^\d{2}:\d{2}$/),
  guests: z.number().int().min(1).max(20), area: z.enum(['Indoor','Outdoor','Window']).nullable(), note: z.string().trim().max(300).default(''),
});

export async function POST(request: NextRequest) {
  try {
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the reservation details.' }, { status: 400 });
    const input = parsed.data;
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
    const dateValue = new Date(`${input.date}T00:00:00Z`);
    const validDate = !Number.isNaN(dateValue.valueOf()) && dateValue.toISOString().slice(0, 10) === input.date;
    const latestDate = new Date(`${today}T00:00:00+05:00`);
    latestDate.setDate(latestDate.getDate() + 30);
    const latest = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(latestDate);
    const slotMinutes = Number(input.time.slice(0, 2)) * 60 + Number(input.time.slice(3, 5));
    const minutePart = Number(input.time.slice(3, 5));
    const validSlot = slotMinutes >= 11 * 60 && slotMinutes <= 21 * 60 + 30 && (minutePart === 0 || minutePart === 30);
    const currentTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
    if (!validDate || input.date < today || input.date > latest || !validSlot) {
      return NextResponse.json({ error: 'Choose a valid future date and one of the available cafe time slots.' }, { status: 400 });
    }
    if (input.date === today && input.time <= currentTime) {
      return NextResponse.json({ error: 'That time has already passed. Please choose a later slot.' }, { status: 409 });
    }
    const db = getAdminClient();
    const { data: existing, error: availabilityError } = await db.from('reservations').select('guests').eq('reservation_date', input.date).eq('reservation_time', input.time).in('status', ['pending', 'confirmed', 'arrived']);
    if (availabilityError) throw availabilityError;
    const alreadyBooked = (existing ?? []).reduce((total, reservation) => total + Number(reservation.guests), 0);
    if (alreadyBooked + input.guests > 30) return NextResponse.json({ error: 'That slot just filled up. Please choose another available time.' }, { status: 409 });
    const { data: customer, error: customerError } = await db.from('customers').upsert({ name: input.name, phone: input.phone }, { onConflict: 'phone' }).select('id').single();
    if (customerError) throw customerError;
    const bookingCode = `BH-${randomInt(100000,999999)}`;
    const { error } = await db.from('reservations').insert({ booking_code: bookingCode, customer_id: customer.id, customer_name: input.name, customer_phone: input.phone, reservation_date: input.date, reservation_time: input.time, guests: input.guests, preferred_area: input.area, customer_note: input.note });
    if (error) throw error;
    return NextResponse.json({ bookingCode }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Reservation could not be created.';
    return NextResponse.json({ error: message }, { status: message.includes('not configured') ? 503 : 400 });
  }
}
