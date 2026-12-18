import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { QRCodeSVG } from 'qrcode.react';
import { api, hasLiveSocketBackend } from '../lib/api.js';
import { idOf, money, statusLabel } from '../lib/constants.js';
import { fetchPublicTableTab, getPosState, stageToCustomerStatus, subscribePos } from '../lib/posStore.js';
import { Button, Modal, Notice, TextAreaField } from './UI.jsx';

export function WifiModal({ settings, onClose }) {
  const [copied, setCopied] = useState(false);
  const ssid = settings?.wifiName || 'BrewHouse_Guest_5G';
  const pass = settings?.wifiPassword || 'FreshBeans2026';
  const qrPayload = `WIFI:T:WPA;S:${ssid};P:${pass};;`;

  function copyPass() {
    navigator.clipboard?.writeText(pass).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  return (
    <Modal title="Free Cafe Wi-Fi" onClose={onClose}>
      <div className="wifi-modal-body">
        <p className="muted">Scan with your phone camera to connect automatically, or copy the password below.</p>
        <div className="wifi-qr-box">
          <QRCodeSVG value={qrPayload} size={156} level="M" includeMargin />
        </div>
        <div className="wifi-creds">
          <div className="wifi-cred-row"><span>Network: </span><strong>{ssid}</strong></div>
          <div className="wifi-cred-row"><span>Password: </span><strong>{pass}</strong></div>
        </div>
        <div className="modal-actions">
          <Button type="button" onClick={copyPass}>{copied ? '✓ Password Copied!' : 'Copy Password'}</Button>
          <Button type="button" variant="light" onClick={onClose}>Done</Button>
        </div>
      </div>
    </Modal>
  );
}

export function TableTabModal({ tableNumber, nfcKey = '', onClose }) {
  const [tab, setTab] = useState({ orders: [], grandTotal: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const num = Number(tableNumber);

    const readLocalPosTab = () => {
      const pos = getPosState();
      const orders = (pos.orders || [])
        .filter((o) => Number(o.tableNumber) === num && !o.paid && String(o.stage || '').toLowerCase() !== 'cancelled' && String(o.status || '').toUpperCase() !== 'CANCELLED')
        .map((o) => ({
          id: o.id,
          orderNumber: o.orderNumber,
          customerName: o.guestName || o.customerName || 'Guest',
          status: stageToCustomerStatus(o.orderStatus || o.status || o.stage),
          paymentStatus: o.paid ? 'paid' : 'unpaid',
          total: Number(o.grandTotal || o.total || o.subtotal || 0),
          createdAt: o.createdAt,
          items: o.items || [],
        }));
      const grandTotal = orders.reduce((sum, o) => sum + Number(o.total || 0), 0);
      return { orders, grandTotal };
    };

    if (!hasLiveSocketBackend()) {
      const initial = readLocalPosTab();
      setTab(initial);
      setLoading(false);
      const pullCloudTab = () => {
        if (!Number.isInteger(num) || num < 1 || num > 12) return;
        fetchPublicTableTab(num, nfcKey).then((cloudTab) => {
          if (!active || !cloudTab) return;
          const mapped = (cloudTab.orders || []).map((o) => ({
            id: o.id,
            orderNumber: o.orderNumber,
            customerName: `Table ${String(num).padStart(2, '0')} Guest`,
            status: stageToCustomerStatus(o.orderStatus || o.status || o.stage),
            paymentStatus: o.paid ? 'paid' : 'unpaid',
            total: Number(o.grandTotal || o.total || o.subtotal || 0),
            createdAt: o.createdAt,
            items: o.items || [],
          }));
          const grandTotal = mapped.reduce((sum, o) => sum + Number(o.total || 0), 0);
          setTab({ orders: mapped, grandTotal });
        });
      };
      pullCloudTab();
      const pollTimer = Number.isInteger(num) && num >= 1 && num <= 12
        ? window.setInterval(() => {
          if (!document.hidden) pullCloudTab();
        }, 3500)
        : null;
      const unsub = subscribePos(() => {
        if (active) setTab(readLocalPosTab());
      });
      return () => {
        active = false;
        if (pollTimer) window.clearInterval(pollTimer);
        unsub();
      };
    }

    api(`/api/orders/table-tab?table=${encodeURIComponent(String(tableNumber || ''))}`)
      .then((data) => {
        if (active) setTab({ orders: data?.orders || [], grandTotal: Number(data?.grandTotal || 0) });
      })
      .catch((err) => {
        if (active) setError(err.message || 'Could not load table tab.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, [tableNumber, nfcKey]);

  return (
    <Modal title={`Table #${tableNumber} Shared Tab`} onClose={onClose}>
      <div className="tab-modal-body">
        <p className="muted">Everyone at Table #{tableNumber} shares this live running bill.</p>
        {error && <Notice tone="error">{error}</Notice>}
        {loading ? <p className="muted">Loading table tab…</p> : tab.orders.length === 0 ? (
          <p className="muted">No active orders on Table #{tableNumber} yet. Add items from the menu to start your tab!</p>
        ) : (
          <>
            <div className="tab-order-list">
              {tab.orders.map(order => (
                <article className="tab-order-row" key={order.id}>
                  <div className="tab-order-top">
                    <strong>{order.customerName} · {order.orderNumber}</strong>
                    <span className={`status-pill status-${String(order.status || 'received').toLowerCase()}`}>{statusLabel(order.status)}</span>
                  </div>
                  <div className="tab-order-bottom">
                    <small>{(order.items || []).map(i => `${i.quantity}× ${i.name}`).join(', ')}</small>
                    <b>{money(order.total)} · {order.paymentStatus === 'paid' ? 'Paid' : 'Unpaid'}</b>
                  </div>
                </article>
              ))}
            </div>
            <div className="tab-grand-total">
              <span>Running Table Total</span>
              <strong>{money(tab.grandTotal)}</strong>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

export function CoffeeMoodPicker({ items, onPick }) {
  const [open, setOpen] = useState(false);
  const [temp, setTemp] = useState('');
  const [body, setBody] = useState('');
  const [sweet, setSweet] = useState('');

  const picks = useMemo(() => {
    if (!temp || !body || !sweet) return [];
    const available = items.filter(i => i.available !== false && i.isAvailable !== false);
    const byName = (pattern) => available.find(i => pattern.test(i.name || ''));
    const chosen = [];
    if (temp === 'iced') {
      if (sweet === 'sweet') chosen.push(byName(/iced spanish latte|iced caramel/i), byName(/iced latte/i));
      else if (body === 'strong') chosen.push(byName(/iced americano|cold brew/i), byName(/espresso/i));
      else chosen.push(byName(/^iced latte$/i), byName(/iced mocha|classic iced/i));
    } else {
      if (sweet === 'sweet') chosen.push(byName(/vienna coffee/i), byName(/irish coffee|salted caramel/i));
      else if (body === 'strong') chosen.push(byName(/^espresso$/i), byName(/lungo|americano|macchiato/i));
      else chosen.push(byName(/flat white/i), byName(/^latte$|cappuccino/i));
    }
    const unique = [];
    for (const c of chosen) {
      if (c && !unique.some(u => idOf(u) === idOf(c))) unique.push(c);
    }
    if (unique.length < 2) {
      for (const fallback of available) {
        if (!unique.some(u => idOf(u) === idOf(fallback))) unique.push(fallback);
        if (unique.length === 2) break;
      }
    }
    return unique.slice(0, 2);
  }, [temp, body, sweet, items]);

  return (
    <section className="mood-picker-card">
      <div className="mood-picker-head">
        <div>
          <span className="eyebrow">3-tap barista recommender</span>
          <h3>Not sure what to order?</h3>
        </div>
        <button type="button" className="button button-light" onClick={() => setOpen(o => !o)}>
          {open ? 'Hide Picker' : '☕ Help Me Pick'}
        </button>
      </div>
      {open && (
        <div className="mood-picker-body">
          <div className="mood-steps">
            <div className="mood-step">
              <span>1. Temperature</span>
              <div className="mood-chips">
                <button type="button" className={temp === 'hot' ? 'active' : ''} onClick={() => setTemp('hot')}>Hot &amp; Cozy</button>
                <button type="button" className={temp === 'iced' ? 'active' : ''} onClick={() => setTemp('iced')}>Iced &amp; Chilled</button>
              </div>
            </div>
            <div className="mood-step">
              <span>2. Strength</span>
              <div className="mood-chips">
                <button type="button" className={body === 'strong' ? 'active' : ''} onClick={() => setBody('strong')}>Bold &amp; Strong</button>
                <button type="button" className={body === 'creamy' ? 'active' : ''} onClick={() => setBody('creamy')}>Smooth &amp; Creamy</button>
              </div>
            </div>
            <div className="mood-step">
              <span>3. Flavour</span>
              <div className="mood-chips">
                <button type="button" className={sweet === 'classic' ? 'active' : ''} onClick={() => setSweet('classic')}>Classic Coffee</button>
                <button type="button" className={sweet === 'sweet' ? 'active' : ''} onClick={() => setSweet('sweet')}>Sweet &amp; Indulgent</button>
              </div>
            </div>
          </div>
          {picks.length > 0 && (
            <div className="mood-results">
              <p className="mood-results-label">Our barista recommends for you:</p>
              <div className="mood-picks-grid">
                {picks.map(item => (
                  <article className="mood-pick-item" key={idOf(item)}>
                    <div>
                      <strong>{item.name}</strong>
                      <small>{item.description}</small>
                    </div>
                    <Button type="button" onClick={() => onPick(item)}>+ {money(item.price)}</Button>
                  </article>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export function LoyaltyStampCard({ phone }) {
  const [loyalty, setLoyalty] = useState(null);

  useEffect(() => {
    const clean = String(phone || '').trim();
    if (clean.length < 7) { setLoyalty(null); return; }
    api(`/api/customers/loyalty?phone=${encodeURIComponent(clean)}`)
      .then(setLoyalty)
      .catch(() => setLoyalty(null));
  }, [phone]);

  const target = loyalty?.target || 6;
  const filled = loyalty?.found ? Math.min(target, loyalty.stamps || 0) : 0;
  const remaining = Math.max(0, target - filled);
  const rewardReady = Boolean(loyalty?.freeRewardReady);

  return (
    <section className="stamp-card" aria-label="Brew House Coffee Stamp Card">
      <div className="stamp-card-head">
        <div>
          <span className="eyebrow">Brew House Rewards</span>
          <h3>{rewardReady ? '🎉 Free Signature Coffee Unlocked!' : `${filled} / ${target} Coffee Stamps`}</h3>
        </div>
        <small>
          {rewardReady
            ? 'Show this card at the counter'
            : filled > 0
              ? `${remaining} more visit${remaining === 1 ? '' : 's'} for a free cup`
              : `Enter your phone at checkout — every ${target}th coffee is on us`}
        </small>
      </div>
      <div className="stamp-slots">
        {Array.from({ length: target }).map((_, idx) => (
          <span key={idx} className={`stamp-dot ${idx < filled ? 'filled' : ''}`} aria-hidden="true">
            {idx < filled ? '☕' : idx + 1}
          </span>
        ))}
      </div>
    </section>
  );
}

export function PrivateFeedbackBox({ orderNumber = '', defaultName = '', defaultPhone = '' }) {
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();
    if (!comment.trim()) return;
    setBusy(true); setError('');
    try {
      await api('/api/feedback', {
        method: 'POST',
        body: { rating, comment: comment.trim(), customerName: defaultName, phone: defaultPhone, orderNumber },
      });
      setSent(true);
      setComment('');
    } catch (err) {
      setError(err.message || 'Could not send feedback right now.');
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return <Notice tone="success">Thank you! Your private note went straight to the Brew House manager.</Notice>;
  }

  return (
    <form className="private-feedback-box" onSubmit={submit}>
      <span className="eyebrow">Private note to manager</span>
      <h3>Anything we can make even better?</h3>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="star-row" role="radiogroup" aria-label="Rating">
        {[1, 2, 3, 4, 5].map(star => (
          <button
            key={star}
            type="button"
            className={`star-btn ${star <= rating ? 'active' : ''}`}
            onClick={() => setRating(star)}
            aria-label={`${star} star${star === 1 ? '' : 's'}`}
          >★</button>
        ))}
      </div>
      <TextAreaField label="Your feedback" placeholder="Tell us about your coffee, wait time, or service…" required maxLength={600} value={comment} onChange={e => setComment(e.target.value)} />
      <Button type="submit" variant="light" disabled={busy || !comment.trim()}>{busy ? 'Sending…' : 'Send Private Feedback'}</Button>
    </form>
  );
}

export function FloatingBasketPill({ count, total, onOpen }) {
  if (!count || count <= 0) return null;
  return (
    <motion.div
      className="floating-basket-wrap hb-phone-checkout-dock"
      initial={{ y: 84, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ type: 'spring', stiffness: 420, damping: 26 }}
    >
      <button type="button" className="floating-basket-pill hb-phone-checkout-btn" onClick={onOpen}>
        <span className="floating-basket-badge">{count}</span>
        <strong>View Basket &amp; Order</strong>
        <span className="floating-basket-total">{money(total)} →</span>
      </button>
    </motion.div>
  );
}
