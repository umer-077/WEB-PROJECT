'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, CalendarDays, Check } from 'lucide-react';

function karachiToday() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date()); }
type Booking = { bookingCode: string; date: string; time: string; guests: number };

export default function ReservationForm({ bookingCode = '' }: { bookingCode?: string }) {
  const [date, setDate] = useState(karachiToday());
  const [guests, setGuests] = useState(2);
  const [time, setTime] = useState('');
  const [slots, setSlots] = useState<string[]>([]);
  const [availabilityError, setAvailabilityError] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [area, setArea] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [booking, setBooking] = useState<Booking | null>(null);
  const maximumDate = (() => { const current = new Date(`${karachiToday()}T00:00:00+05:00`); current.setDate(current.getDate()+30); return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Karachi'}).format(current); })();

  useEffect(() => {
    let active = true; setSlots([]); setTime(''); setAvailabilityError('');
    fetch(`/api/reservations/availability?date=${encodeURIComponent(date)}&guests=${guests}`).then(async (response) => {
      const data = await response.json(); if (!response.ok) throw new Error(data.error ?? 'Availability is unavailable.');
      if (active) setSlots(data.slots ?? []);
    }).catch((cause: unknown) => { if (active) setAvailabilityError(cause instanceof Error ? cause.message : 'Availability is unavailable.'); });
    return () => { active = false; };
  }, [date, guests]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      if (!time) throw new Error('Please select an available time.');
      const response = await fetch('/api/reservations', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, phone, date, time, guests, area: area || null, note }) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error ?? 'Reservation could not be made.');
      setBooking({ bookingCode: data.bookingCode, date, time, guests });
      window.history.replaceState(null,'',`/reserve?code=${encodeURIComponent(data.bookingCode)}`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Reservation could not be made.'); }
    finally { setBusy(false); }
  }
  if (bookingCode || booking) {
    const current = booking ?? { bookingCode, date: '', time: '', guests: 0 };
    return <main className="wrap grid min-h-[80vh] place-items-center py-10"><section className="card w-full max-w-xl p-7 text-center sm:p-10"><div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-full bg-green-100 text-green-800"><Check/></div><p className="hand text-2xl text-berry">A table is waiting for you</p><h1 className="text-4xl font-extrabold">Reservation received!</h1><p className="mt-4">Show this code to our team when you arrive:</p><div className="my-5 rounded-2xl border-2 border-dashed border-ink bg-butter p-4 text-3xl font-extrabold tracking-widest">{current.bookingCode}</div>{current.date && <p>{current.date} · {current.time} · {current.guests} guests</p>}<p className="text-sm muted">Our team will confirm your booking shortly.</p><Link href="/" className="btn mt-3">Back to the cafe</Link></section></main>;
  }
  return <main className="wrap py-8 md:py-12"><Link href="/" className="mb-5 inline-flex items-center gap-2 text-sm font-bold"><ArrowLeft size={16}/> Back to menu</Link><div className="mx-auto max-w-3xl"><p className="hand text-2xl text-berry">A spot at our table</p><h1 className="mb-2 text-4xl font-extrabold md:text-5xl">Make a reservation</h1><p className="mb-7 muted">Choose a date and party size to see available seating times. All times are Pakistan Standard Time.</p>{error && <div className="error mb-4">{error}</div>}<form onSubmit={submit} className="card grid gap-5 p-5 sm:p-7"><div className="grid gap-4 sm:grid-cols-2"><label className="field">Date<input required type="date" min={karachiToday()} max={maximumDate} value={date} onChange={(e)=>setDate(e.target.value)}/></label><label className="field">Guests<select value={guests} onChange={(e)=>setGuests(Number(e.target.value))}>{Array.from({length:20},(_,i)=><option key={i+1} value={i+1}>{i+1} {i===0?'guest':'guests'}</option>)}</select></label></div><div><p className="mb-2 font-bold"><CalendarDays size={17} className="mr-2 inline"/>Available times</p>{availabilityError && <div className="error">{availabilityError}</div>}{!availabilityError && slots.length === 0 && <p className="rounded-xl bg-white p-3 text-sm">{date ? 'No seats are available for this date and party size, or availability is still loading.' : 'Choose a date to see available times.'}</p>}<div className="flex flex-wrap gap-2">{slots.map((slot)=><button type="button" key={slot} aria-pressed={time===slot} className={`pill ${time===slot?'!bg-ink !text-white':''}`} onClick={()=>setTime(slot)}>{slot}</button>)}</div></div><div className="grid gap-4 sm:grid-cols-2"><label className="field">Your name<input required minLength={2} maxLength={70} autoComplete="name" value={name} onChange={(e)=>setName(e.target.value)}/></label><label className="field">Mobile number<input required minLength={7} maxLength={24} inputMode="tel" autoComplete="tel" placeholder="03xx xxxxxxx" value={phone} onChange={(e)=>setPhone(e.target.value)}/></label></div><label className="field">Preferred area (optional)<select value={area} onChange={(e)=>setArea(e.target.value)}><option value="">No preference</option><option>Indoor</option><option>Outdoor</option><option>Window</option></select></label><label className="field">Anything we should know?<textarea maxLength={300} placeholder="High chair, accessibility needs, celebration…" value={note} onChange={(e)=>setNote(e.target.value)}/></label><button className="btn w-full" disabled={busy || !time}>{busy?'Sending reservation…':'Request this table'}</button></form></div></main>;
}
