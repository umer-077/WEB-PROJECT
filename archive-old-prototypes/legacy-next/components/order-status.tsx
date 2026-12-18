'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2 } from 'lucide-react';
import { STATUS_LABELS, type OrderStatus } from '@/lib/types';

type StatusData = { id: string; order_number: string; status: OrderStatus; total: number; created_at: string; updated_at: string };
const steps: OrderStatus[] = ['received','preparing','ready','served'];

export default function OrderStatusView({ id }: { id: string }) {
  const [order, setOrder] = useState<StatusData | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    const load = async () => {
      const token = localStorage.getItem(`brew-order-${id}`);
      if (!token) { if (active) setError('This order can only be viewed on the device it was placed on. Please ask a staff member for an update.'); return; }
      try {
        const response = await fetch(`/api/orders/${id}?token=${encodeURIComponent(token)}`, { cache: 'no-store' });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? 'Could not load this order.');
        if (active) { setOrder(data.order); setError(''); }
      } catch (cause) { if (active) setError(cause instanceof Error ? cause.message : 'Could not load this order.'); }
    };
    void load();
    const timer = window.setInterval(load, 5000);
    return () => { active = false; window.clearInterval(timer); };
  }, [id]);
  return <main className="wrap grid min-h-screen place-items-center py-10"><section className="card w-full max-w-xl p-6 sm:p-9"><Link href="/" className="mb-7 inline-flex items-center gap-2 text-sm font-bold"><ArrowLeft size={16}/> Back to menu</Link><p className="hand mb-1 text-2xl text-berry">We’ve got it from here</p><h1 className="mb-2 text-4xl font-extrabold">Your order</h1>{error && <div className="error mt-5">{error}</div>}{!order && !error && <p className="mt-6">Checking your order…</p>}{order && <><div className="mt-5 rounded-2xl bg-sky/50 p-4"><p className="mb-1 text-sm muted">Order number</p><strong className="text-2xl">{order.order_number}</strong><p className="mb-0 mt-2">Total: <strong>Rs {Number(order.total).toLocaleString('en-PK')}</strong></p></div><div className="my-7 grid gap-4">{steps.map((step, index) => { const active = steps.indexOf(order.status) >= index; return <div key={step} className={`flex items-center gap-3 ${active ? '' : 'opacity-40'}`}><CheckCircle2 className={active ? 'text-green-700' : 'text-ink/40'} size={24}/><div><strong>{STATUS_LABELS[step]}</strong>{step === order.status && <span className="ml-2 pill">Current status</span>}</div></div>; })}{order.status === 'cancelled' && <div className="error">This order was cancelled. Please speak with our team.</div>}</div><p className="mb-0 text-sm muted">This page checks for live updates every few seconds. You can keep it open.</p></>}</section></main>;
}
