import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAdminClient } from '@/lib/supabase/admin';

const querySchema = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), guests: z.coerce.number().int().min(1).max(20) });
const slots = Array.from({ length: 22 }, (_, i) => {
  const minutes = 11 * 60 + i * 30;
  return `${String(Math.floor(minutes / 60)).padStart(2,'0')}:${String(minutes % 60).padStart(2,'0')}`;
}).filter((time) => time <= '21:30');

export async function GET(request: NextRequest) {
  try {
    const parsed = querySchema.safeParse({ date: request.nextUrl.searchParams.get('date'), guests: request.nextUrl.searchParams.get('guests') });
    if (!parsed.success) return NextResponse.json({ error: 'Choose a valid date and guest count.' }, { status: 400 });
    const { date, guests } = parsed.data;
    const now = new Date();
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(now);
    const dateValue = new Date(`${date}T00:00:00Z`);
    if (Number.isNaN(dateValue.valueOf()) || dateValue.toISOString().slice(0, 10) !== date || date < today) return NextResponse.json({ error: 'Choose a valid future date.' }, { status: 400 });
    const maximum = new Date(`${today}T00:00:00+05:00`);
    maximum.setDate(maximum.getDate() + 30);
    const latest = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(maximum);
    if (date > latest) return NextResponse.json({ error: 'Reservations can be made up to 30 days ahead.' }, { status: 400 });
    const db = getAdminClient();
    const { data, error } = await db.from('reservations').select('reservation_time,guests').eq('reservation_date', date).in('status', ['pending','confirmed','arrived']);
    if (error) throw error;
    const booked = new Map<string, number>();
    for (const reservation of data ?? []) {
      const time = String(reservation.reservation_time).slice(0,5);
      booked.set(time, (booked.get(time) ?? 0) + Number(reservation.guests));
    }
    const currentTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
    const available = slots.filter((slot) => (date !== today || slot > currentTime) && (booked.get(slot) ?? 0) + guests <= 30);
    return NextResponse.json({ slots: available });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Availability could not be loaded.';
    return NextResponse.json({ error: message }, { status: message.includes('not configured') ? 503 : 500 });
  }
}
