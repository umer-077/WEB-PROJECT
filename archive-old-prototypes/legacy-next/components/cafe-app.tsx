'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Bell, Coffee, Minus, Plus, ShoppingBasket, X } from 'lucide-react';
import type { CartLine, Category, MenuItem } from '@/lib/types';

type MenuResponse = { categories: Category[]; items: MenuItem[]; table: { id: string; table_number: number; area: string } | null; tableValid: boolean | null; error?: string };
const money = (amount: number) => `Rs ${amount.toLocaleString('en-PK')}`;
const freshLine = (item: MenuItem): CartLine => ({ key: crypto.randomUUID(), item, quantity: 1, size: 'Regular', milk: 'Regular', extraShot: false, syrup: 'None', addOn: 'None', itemNote: '', unitPrice: item.base_price });

export default function CafeApp({ tableNumber }: { tableNumber: number | null }) {
  const [menu, setMenu] = useState<MenuResponse | null>(null);
  const [menuError, setMenuError] = useState('');
  const [activeCategory, setActiveCategory] = useState('All');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [selected, setSelected] = useState<CartLine | null>(null);
  const [checkout, setCheckout] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'pay_at_counter'|'online_placeholder'>('pay_at_counter');
  const [orderNote, setOrderNote] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [requestBusy, setRequestBusy] = useState(false);
  const [requested, setRequested] = useState('');

  useEffect(() => {
    const query = tableNumber === null ? '' : `?table=${encodeURIComponent(String(tableNumber))}`;
    fetch(`/api/menu${query}`).then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? 'Menu is unavailable.');
      setMenu(data);
    }).catch((cause: unknown) => setMenuError(cause instanceof Error ? cause.message : 'Menu is unavailable.'));
  }, [tableNumber]);

  const visibleItems = useMemo(() => (menu?.items ?? []).filter((item) => activeCategory === 'All' || item.category_id === activeCategory), [menu, activeCategory]);
  const subtotal = cart.reduce((total, line) => total + line.unitPrice * line.quantity, 0);
  const itemCount = cart.reduce((total, line) => total + line.quantity, 0);

  function customize(item: MenuItem) {
    setError('');
    setSelected(freshLine(item));
  }
  function calcPrice(line: CartLine) {
    return line.item.base_price + (line.size === 'Large' ? 150 : 0) + ({ Regular: 0, Oat: 100, Almond: 100, Soy: 80 }[line.milk]) + (line.extraShot ? 150 : 0) + (line.syrup === 'None' ? 0 : 80) + ({ None: 0, Cheese: 120, 'Extra sauce': 50 }[line.addOn]);
  }
  function addSelected() {
    if (!selected) return;
    setCart((current) => [...current, { ...selected, unitPrice: calcPrice(selected) }]);
    setSelected(null);
    setMessage(`${selected.item.name} added to your basket.`);
    window.setTimeout(() => setMessage(''), 2200);
  }
  function setQuantity(key: string, delta: number) {
    setCart((current) => current.flatMap((line) => line.key !== key ? [line] : line.quantity + delta <= 0 ? [] : [{ ...line, quantity: line.quantity + delta }]));
  }
  async function placeOrder(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const response = await fetch('/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        customerName, phone, tableNumber: tableNumber && tableNumber > 0 ? tableNumber : null, paymentMethod, orderNote,
        items: cart.map((line) => ({ id: line.item.id, quantity: line.quantity, size: line.size, milk: line.milk, extraShot: line.extraShot, syrup: line.syrup, addOn: line.addOn, itemNote: line.itemNote })),
      }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? 'Order could not be placed.');
      localStorage.setItem(`brew-order-${data.id}`, data.accessToken);
      window.location.assign(`/order/${data.id}`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Order could not be placed.'); }
    finally { setBusy(false); }
  }
  async function requestService(type: 'waiter'|'bill') {
    if (tableNumber === null || tableNumber < 1) return;
    setRequestBusy(true); setError(''); setRequested('');
    try {
      const response = await fetch('/api/service-requests', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tableNumber, requestType: type }) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error ?? 'Request could not be sent.');
      setRequested(type === 'waiter' ? 'A team member has been called to your table.' : 'Your bill request has been sent.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Request could not be sent.'); }
    finally { setRequestBusy(false); }
  }

  return <>
    <header id="top" className="wrap">
      <nav className="nav"><Link href="/" className="logo">Brew House</Link><div className="navlinks"><a href="#menu">Menu</a><Link href="/reserve">Reserve a table</Link><Link href="/dashboard">Staff</Link></div><button className="btn" onClick={() => setCartOpen(true)}><ShoppingBasket size={18}/> Basket ({itemCount})</button></nav>
      <section className="grid items-center gap-8 py-8 md:grid-cols-[1.05fr_.95fr] md:py-14">
        <div><p className="hand mb-2 text-3xl text-berry">Good coffee, good company</p><h1 className="max-w-xl text-5xl font-extrabold tracking-tight md:text-7xl">A little cup of happy.</h1><p className="my-5 max-w-lg text-lg">Tap your table tag, pick something lovely, and we’ll bring it over. No app, no fuss.</p><a className="btn" href="#menu">Explore the menu <Coffee size={18}/></a>
          {tableNumber !== null && tableNumber > 0 && <p className="mt-4"><span className="pill">You’re ordering for table {tableNumber}{menu?.table?.area ? ` · ${menu.table.area}` : ''}</span></p>}
          {tableNumber === null && <p className="mt-4 muted">Dining in? Scan the NFC tag at your table to link your order.</p>}
        </div>
        <div className="relative rounded-[48%_52%_44%_56%] border-2 border-ink bg-sky p-5 md:p-8"><img className="h-64 w-full rounded-[45%_55%_45%_55%] object-cover md:h-80" src="https://images.unsplash.com/photo-1509042239860-f550ce710b93?auto=format&fit=crop&w=1200&q=85" alt="A freshly poured cup of coffee"/><span className="absolute -bottom-3 right-3 rotate-3 rounded-2xl border-2 border-ink bg-butter px-4 py-2 font-bold shadow-sketch">Brewed fresh, always</span></div>
      </section>
    </header>
    <div className="bg-ink py-3 text-center text-paper"><span className="hand text-xl">Made with care · Served with a smile · From Pakistan, with love</span></div>
    <main id="menu" className="wrap py-12 md:py-16">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4"><div><p className="hand text-2xl text-berry">Something for every mood</p><h2 className="text-4xl font-extrabold md:text-5xl">Our menu</h2></div><span className="pill">Prices in Rs</span></div>
      {tableNumber === -1 && <div className="error mb-5">That table number is not valid. Please scan the QR again or ask a team member for help.</div>}
      {menu && tableNumber !== null && tableNumber > 0 && menu.tableValid === false && <div className="error mb-5">Table {tableNumber} isn’t in our system. Please ask the team to check the table tag.</div>}
      {(error || menuError) && <div className="error mb-5">{error || menuError}{menuError.includes('not configured') && <span> Follow the setup steps in README.md to connect Supabase.</span>}</div>}
      {message && <div className="success mb-4" role="status">{message}</div>}
      {tableNumber && tableNumber > 0 && menu?.tableValid && <div className="mb-5 flex flex-wrap gap-3"><button className="btn secondary" disabled={requestBusy} onClick={() => requestService('waiter')}><Bell size={17}/> Call waiter</button><button className="btn secondary" disabled={requestBusy} onClick={() => requestService('bill')}>Ask for the bill</button>{requested && <span className="success self-center">{requested}</span>}</div>}
      {!menu && !menuError && <div className="card p-8 text-center">Loading today’s menu…</div>}
      {menu && <>
        <div className="mb-6 flex gap-2 overflow-x-auto pb-3" aria-label="Menu categories"><button className={`pill shrink-0 ${activeCategory === 'All' ? '!bg-ink !text-white' : ''}`} onClick={() => setActiveCategory('All')}>Everything</button>{menu.categories.map((category) => <button key={category.id} className={`pill shrink-0 ${activeCategory === category.id ? '!bg-ink !text-white' : ''}`} onClick={() => setActiveCategory(category.id)}>{category.name}</button>)}</div>
        {visibleItems.length === 0 ? <div className="card p-8 text-center">Nothing in this category just now. Try another one.</div> : <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{visibleItems.map((item) => <article key={item.id} className="card flex flex-col p-3"><img className="menu-photo" loading="lazy" src={item.photo_url || 'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=700&q=75'} alt={item.name}/><div className="flex flex-1 flex-col px-1 pt-3"><p className="mb-1 text-xs font-bold uppercase tracking-wide text-berry">{item.category_name}</p><h3 className="mb-1 text-xl font-bold">{item.name}</h3><p className="mb-4 flex-1 text-sm muted">{item.description}</p><div className="flex items-center justify-between gap-2"><strong>{money(item.base_price)}</strong><button className="btn !px-3 !py-2 text-sm" disabled={!item.is_available || tableNumber === -1 || (tableNumber !== null && menu.tableValid === false)} onClick={() => customize(item)}>{item.is_available ? 'Customize' : 'Sold out'}</button></div></div></article>)}</div>}
      </>}
    </main>
    <section className="border-y-2 border-ink bg-butter py-10"><div className="wrap flex flex-wrap items-center justify-between gap-5"><div><p className="hand text-2xl text-berry">Planning a catch-up?</p><h2 className="text-3xl font-extrabold">Save a seat for your people.</h2></div><Link className="btn secondary" href="/reserve">Make a reservation</Link></div></section>
    <footer className="bg-ink py-7 text-paper"><div className="wrap flex flex-wrap items-center justify-between gap-3"><span className="logo">Brew House</span><span className="text-sm opacity-80">Coffee, comfort, and a place to pause.</span><a className="text-sm underline" href="#top">Back to top ↑</a></div></footer>

    {selected && <div className="fixed inset-0 z-40 grid place-items-end bg-ink/60 p-0 sm:place-items-center sm:p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelected(null); }}><section className="max-h-[94vh] w-full overflow-y-auto rounded-t-3xl border-2 border-ink bg-paper p-5 shadow-sketch sm:max-w-lg sm:rounded-3xl" role="dialog" aria-modal="true" aria-labelledby="customize-title"><div className="mb-4 flex items-start justify-between"><div><p className="hand text-xl text-berry">Make it yours</p><h2 id="customize-title" className="text-2xl font-extrabold">{selected.item.name}</h2></div><button aria-label="Close" className="rounded-full border border-ink p-2" onClick={() => setSelected(null)}><X size={18}/></button></div><div className="grid gap-3 sm:grid-cols-2">
      <label className="field">Size<select value={selected.size} onChange={(e) => setSelected({ ...selected, size: e.target.value as CartLine['size'] })}><option>Regular</option><option>Large</option></select></label>
      <label className="field">Milk<select value={selected.milk} onChange={(e) => setSelected({ ...selected, milk: e.target.value as CartLine['milk'] })}><option>Regular</option><option>Oat</option><option>Almond</option><option>Soy</option></select></label>
      <label className="field">Syrup<select value={selected.syrup} onChange={(e) => setSelected({ ...selected, syrup: e.target.value as CartLine['syrup'] })}><option>None</option><option>Vanilla</option><option>Caramel</option><option>Hazelnut</option></select></label>
      <label className="field">Add-on<select value={selected.addOn} onChange={(e) => setSelected({ ...selected, addOn: e.target.value as CartLine['addOn'] })}><option>None</option><option>Cheese</option><option>Extra sauce</option></select></label>
      <label className="flex items-center gap-2 rounded-xl border border-ink/30 p-3"><input type="checkbox" checked={selected.extraShot} onChange={(e) => setSelected({ ...selected, extraShot: e.target.checked })}/> Extra espresso shot (+Rs 150)</label>
      <label className="field sm:col-span-2">A note for the kitchen<input maxLength={160} placeholder="e.g. no ice, sauce on the side" value={selected.itemNote} onChange={(e) => setSelected({ ...selected, itemNote: e.target.value })}/></label>
      </div><button className="btn mt-5 w-full" onClick={addSelected}>Add to basket · {money(calcPrice(selected))}</button><p className="mt-2 text-center text-xs muted">Option prices are calculated again by the server.</p></section></div>}

    {cartOpen && <div className="fixed inset-0 z-40 grid place-items-end bg-ink/60 sm:place-items-center sm:p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setCartOpen(false); }}><section className="max-h-[95vh] w-full overflow-y-auto rounded-t-3xl border-2 border-ink bg-paper p-5 sm:max-w-xl sm:rounded-3xl" role="dialog" aria-modal="true" aria-labelledby="basket-title"><div className="mb-5 flex items-center justify-between"><div><p className="hand text-xl text-berry">Your picks</p><h2 id="basket-title" className="text-3xl font-extrabold">Basket</h2></div><button className="rounded-full border border-ink p-2" onClick={() => setCartOpen(false)} aria-label="Close basket"><X size={18}/></button></div>
      {cart.length === 0 ? <div className="rounded-xl bg-white p-6 text-center">Your basket is empty. Add something tasty from the menu.</div> : <><ul className="mb-4 divide-y divide-ink/20">{cart.map((line) => <li key={line.key} className="flex items-start justify-between gap-3 py-3"><div><strong>{line.item.name}</strong><p className="mb-1 text-xs muted">{line.size} · {line.milk} milk{line.extraShot ? ' · extra shot' : ''}{line.syrup !== 'None' ? ` · ${line.syrup}` : ''}{line.addOn !== 'None' ? ` · ${line.addOn}` : ''}</p>{line.itemNote && <p className="mb-0 text-xs">Note: {line.itemNote}</p>}<strong className="text-sm">{money(line.unitPrice * line.quantity)}</strong></div><div className="flex items-center gap-2"><button className="rounded-full border border-ink p-1" onClick={() => setQuantity(line.key,-1)} aria-label="Remove one"><Minus size={15}/></button><span>{line.quantity}</span><button className="rounded-full border border-ink p-1" onClick={() => setQuantity(line.key,1)} aria-label="Add one"><Plus size={15}/></button></div></li>)}</ul><div className="mb-5 flex justify-between border-t-2 border-ink pt-3 text-xl font-extrabold"><span>Subtotal</span><span>{money(subtotal)}</span></div>
      <form className="grid gap-3" onSubmit={placeOrder}><div className="grid gap-3 sm:grid-cols-2"><label className="field">Your name<input required minLength={2} maxLength={70} autoComplete="name" value={customerName} onChange={(e) => setCustomerName(e.target.value)}/></label><label className="field">Mobile number<input required minLength={7} maxLength={24} inputMode="tel" autoComplete="tel" placeholder="03xx xxxxxxx" value={phone} onChange={(e) => setPhone(e.target.value)}/></label></div><label className="field">Order note<textarea maxLength={300} placeholder="Anything we should know?" value={orderNote} onChange={(e) => setOrderNote(e.target.value)}/></label><fieldset className="rounded-xl border border-ink/40 p-3"><legend className="px-1 font-bold">Payment</legend><label className="flex gap-2 py-1"><input type="radio" checked={paymentMethod === 'pay_at_counter'} onChange={() => setPaymentMethod('pay_at_counter')}/> Pay at counter</label><label className="flex gap-2 py-1"><input type="radio" checked={paymentMethod === 'online_placeholder'} onChange={() => setPaymentMethod('online_placeholder')}/> Pay online (coming soon)</label>{paymentMethod === 'online_placeholder' && <p className="mb-0 text-xs text-berry">Online payment isn’t connected yet; the order will be recorded as unpaid.</p>}</fieldset>{error && <div className="error">{error}</div>}<button className="btn w-full" disabled={busy}>{busy ? 'Sending your order…' : `Place order · ${money(subtotal)}`}</button></form></>}
      </section></div>}
  </>;
}
