import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api } from './lib/api.js';
import { localDateString, money } from './lib/constants.js';
import { buildFallbackMenu } from './lib/defaultMenu.js';
import {
  SHIFT_WAITERS,
  TABLE_LAYOUT,
  addNewStockItem,
  adjustStockItem,
  advancePosOrderStage,
  applyVipDiscountToGuest,
  approveOrderByCashier,
  assignWaiterToOrder,
  cancelPosOrder,
  cancelStaffReservation,
  clearShiftData,
  completeStaffReservation,
  createStaffReservation,
  dispatchTableBarista,
  formatTableCode,
  getComputedPosMetrics,
  getElapsedMinutes,
  getPosState,
  getPosSyncStatus,
  gstRateForPayment,
  normalizeOrderStatus,
  punchCashierOrder,
  seatStaffReservation,
  sendCompToGuest,
  sendDigitalReceipt,
  settlePosTable,
  startPosCloudSync,
  subscribePos,
  syncPosFromCloud,
  togglePinOrder,
  undoStockLogEntry,
  updateStaffReservation,
} from './lib/posStore.js';
import { findReservationConflict } from '../lib/posReducer.js';
import './honeybun/staff-theme.css';

const STAFF_SESSION_KEY = 'brew-house-ops-session-v4';
const PORTAL_BASE = '/ops-terminal';

const ROLE_META = {
  owner: {
    label: 'Owner',
    title: 'Owner · Top Executive',
    defaultRoute: PORTAL_BASE,
  },
  manager: {
    label: 'Manager',
    title: 'Manager · Stock & Floor Supervisor',
    defaultRoute: `${PORTAL_BASE}/stock`,
  },
  cashier: {
    label: 'Cashier',
    title: 'Cashier · Live POS, KOT & Guest Check (GC)',
    defaultRoute: `${PORTAL_BASE}/pos`,
  },
};

const STOCK_CATEGORIES = ['Coffee & Beans', 'Dairy & Milk', 'Bakery & Kitchen', 'Syrups & Packaging'];

function readStaffSession() {
  try {
    const raw = sessionStorage.getItem(STAFF_SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeStaffSession(user) {
  try {
    if (!user) sessionStorage.removeItem(STAFF_SESSION_KEY);
    else sessionStorage.setItem(STAFF_SESSION_KEY, JSON.stringify(user));
  } catch { /* ignore */ }
}

function formatCompactRs(amount) {
  const n = Number(amount) || 0;
  if (n >= 1000) {
    const k = n / 1000;
    return `Rs ${k >= 100 ? Math.round(k) : k.toFixed(1).replace(/\.0$/, '')}k`;
  }
  return money(n);
}

function formatClock(iso) {
  if (!iso) return 'Just now';
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return 'Just now';
  }
}

let sharedChimeCtx = null;

function ensureAudioUnlocked() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedChimeCtx || sharedChimeCtx.state === 'closed') {
      sharedChimeCtx = new AudioCtx();
    }
    if (sharedChimeCtx.state === 'suspended') {
      sharedChimeCtx.resume().catch(() => {});
    }
    return sharedChimeCtx;
  } catch {
    return null;
  }
}

function playNewOrderChime(kind = 'new_order') {
  try {
    const ctx = ensureAudioUnlocked();
    if (!ctx || ctx.state === 'suspended') return false;
    const now = ctx.currentTime;
    // Distinct, café-audible counter bell: 3-tone rising bell for new orders, 2-tone for waiter/bill
    const notes = kind === 'waiter_call' || kind === 'bill_request'
      ? [783.99, 1174.66]
      : [1046.5, 1318.51, 1567.98];

    notes.forEach((freq, i) => {
      const start = now + i * 0.13;
      const osc = ctx.createOscillator();
      const harm = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      harm.type = 'sine';
      harm.frequency.setValueAtTime(freq * 2, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.26, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.42);

      osc.connect(gain);
      harm.connect(gain);
      gain.connect(ctx.destination);

      osc.start(start);
      harm.start(start);
      osc.stop(start + 0.45);
      harm.stop(start + 0.45);
    });
    return true;
  } catch {
    return false;
  }
}

function shortGuestName(fullName = '') {
  const parts = String(fullName).trim().split(/\s+/);
  if (parts.length <= 1) return parts[0] || 'Guest';
  return `${parts[0]} ${parts[1][0]}.`;
}

function plural(n, singular, pluralWord = `${singular}s`) {
  return `${n} ${Number(n) === 1 ? singular : pluralWord}`;
}

function singularUnit(unit = '') {
  const u = String(unit || '').trim();
  if (/^pcs$/i.test(u)) return 'pc';
  if (/^bottles$/i.test(u)) return 'bottle';
  if (/^packs$/i.test(u)) return 'pack';
  return u;
}

function makePosIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `pos-idem-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/* ==========================================================================
   PRINTABLE 80mm THERMAL RECEIPT MODAL: GUEST CHECK (GC) & KITCHEN TICKET (KOT)
   ========================================================================== */

function BrewHouseMark({ size = 22 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
    >
      {/* Subtle rising espresso aroma */}
      <path
        d="M12.2 10.2C12.2 8.4 13.8 8.2 13.8 6.4"
        stroke="#E0A443"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
      <path
        d="M17.2 9.8C17.2 7.8 18.8 7.5 18.8 5.6"
        stroke="#E0A443"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
      {/* Handcrafted espresso cup & saucer */}
      <path
        d="M7.5 13.5H21.5V18.8C21.5 22.3 18.7 25 15.2 25H13.8C10.3 25 7.5 22.3 7.5 18.8V13.5Z"
        fill="#FFFDF9"
      />
      <path
        d="M21.5 15.2H23.4C25 15.2 26.2 16.4 26.2 18C26.2 19.6 25 20.8 23.4 20.8H21.2"
        stroke="#FFFDF9"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      {/* Brass espresso crema rim */}
      <path
        d="M9.6 15.8H19.4"
        stroke="#A62B1F"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      {/* Clean bistro saucer */}
      <path
        d="M6.5 27.2H22.5"
        stroke="#E0A443"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
    </svg>
  );
}

function ThermalTicketModal({ ticket, onClose }) {
  useEffect(() => {
    if (!ticket) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [ticket, onClose]);

  if (!ticket) return null;
  const isKot = ticket.kind === 'kot';
  const isPaid = Boolean(ticket.paid);
  const isVoided = Boolean(ticket.voided);

  return (
    <div className="bhpos-receipt-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="bhpos-receipt-shell" role="dialog" aria-modal="true" aria-label={isKot ? 'Kitchen Order Ticket' : 'Guest Check'}>
        <div className="bhpos-thermal-paper">
          <div className="bhpos-thermal-center">
            <span className={`bhpos-thermal-badge ${isKot || isVoided ? 'is-kot' : isPaid ? 'is-paid' : ''}`}>
              {isKot
                ? 'KITCHEN ORDER TICKET (KOT)'
                : isVoided
                  ? 'GUEST CHECK (GC) · VOIDED / REFUNDED'
                  : isPaid
                    ? 'GUEST CHECK (GC) · PAID'
                    : 'GUEST CHECK (GC) · OPEN BILL'}
            </span>
            <p style={{ margin: '2px 0 0', fontWeight: 800, fontSize: 16 }}>BREW HOUSE CAFE</p>
            <p style={{ margin: '1px 0 0', fontSize: 11 }}>MM Alam Road, Gulberg III, Lahore</p>
            <p style={{ margin: '1px 0 0', fontSize: 10 }}>Tel: +92 300 4128901 · PRA Registered</p>
          </div>

          <hr className="bhpos-thermal-rule" />

          <div className="bhpos-thermal-row">
            <span>{isKot ? 'KOT #:' : 'Check #:'}</span>
            <strong>{ticket.docNumber}</strong>
          </div>
          <div className="bhpos-thermal-row">
            <span>Order #:</span>
            <strong>{ticket.orderRef}</strong>
          </div>
          <div className="bhpos-thermal-row">
            <span>Table / Service:</span>
            <strong style={{ fontSize: 14 }}>{ticket.tableCode}</strong>
          </div>
          <div className="bhpos-thermal-row">
            <span>Guest:</span>
            <span>{ticket.guestName || 'Walk-in Guest'}</span>
          </div>
          <div className="bhpos-thermal-row">
            <span>Waiter:</span>
            <span>{ticket.waiter || 'Counter / Bar'}</span>
          </div>
          {!isKot && (
            <div className="bhpos-thermal-row">
              <span>Cashier:</span>
              <span>{ticket.cashier || 'Cashier'}</span>
            </div>
          )}
          <div className="bhpos-thermal-row">
            <span>Time:</span>
            <span>{formatClock(ticket.timestamp)}</span>
          </div>

          <hr className="bhpos-thermal-rule" />

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {(ticket.items || []).map((item, idx) => (
              <div key={`${item.name}-${idx}`}>
                <div className="bhpos-thermal-row">
                  <span><strong>{item.quantity}×</strong> {item.name}</span>
                  {!isKot && <span>{money(item.lineTotal ?? (item.unitPrice || 0) * (item.quantity || 1))}</span>}
                </div>
                {item.modifier && item.modifier !== 'Standard' && (
                  <div style={{ fontSize: 10.5, paddingLeft: 18, color: '#5A473E' }}>
                    ↳ {item.modifier}
                  </div>
                )}
              </div>
            ))}
            {!isKot && (ticket.compItems || []).map((c, idx) => (
              <div key={`comp-${idx}`} className="bhpos-thermal-row">
                <span>{c}</span>
                <span>Rs 0</span>
              </div>
            ))}
          </div>

          {ticket.note && (
            <>
              <hr className="bhpos-thermal-rule" />
              <div style={{ fontWeight: 700 }}>
                NOTE: {ticket.note}
              </div>
            </>
          )}

          {!isKot && (
            <>
              <hr className="bhpos-thermal-rule" />
              <div className="bhpos-thermal-row">
                <span>Subtotal:</span>
                <span>{money(ticket.subtotal || 0)}</span>
              </div>
              {ticket.discountAmount > 0 && (
                <div className="bhpos-thermal-row">
                  <span>VIP Discount ({ticket.discountPct}%):</span>
                  <span>−{money(ticket.discountAmount)}</span>
                </div>
              )}
              <div className="bhpos-thermal-row">
                <span>PRA GST ({ticket.gstPct ?? 16}% {ticket.paymentMethod || 'Cash'}):</span>
                <span>{money(ticket.tax || 0)}</span>
              </div>
              <hr className="bhpos-thermal-rule" />
              <div className="bhpos-thermal-row" style={{ fontSize: 15, fontWeight: 800 }}>
                <span>GRAND TOTAL</span>
                <span>{money(ticket.total || 0)}</span>
              </div>
              <div className="bhpos-thermal-row" style={{ marginTop: 4, fontSize: 11 }}>
                <span>Payment:</span>
                <strong>{ticket.paymentMethod || 'Cash'} · {isVoided ? 'VOIDED / REFUNDED' : isPaid ? 'SETTLED' : 'DUE AT COUNTER'}</strong>
              </div>
            </>
          )}

          <hr className="bhpos-thermal-rule" />
          <p className="bhpos-thermal-center" style={{ margin: 0, fontSize: 10.5 }}>
            {isKot ? '— PREPARE IMMEDIATELY · BREW HOUSE BAR —' : 'Thank you for visiting Brew House Lahore!'}
          </p>
        </div>

        <div className="bhpos-btn-row" style={{ justifyContent: 'center' }}>
          <button type="button" onClick={() => window.print()} className="bhpos-btn-crimson" style={{ flex: 1 }}>
            🖨️ Print / Save PDF
          </button>
          <button type="button" onClick={onClose} className="bhpos-btn-ivory">
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

/* ==========================================================================
   SCREEN 1: PRIVATE STAFF SIGN IN (CLEAR 3-ROLE HIERARCHY & PERMISSIONS)
   ========================================================================== */

function StaffSignIn({ onSignedIn }) {
  const [selectedRole, setSelectedRole] = useState('Cashier');
  const [email, setEmail] = useState('cashier@brewhouse.local');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const roleCards = [
    {
      role: 'Owner',
      tag: 'Executive',
      email: 'owner@brewhouse.local',
      desc: 'Sees entire café: Cashier Cash Flow & GC audit, Manager Stock spend, CRM, and Shift Reset.',
    },
    {
      role: 'Manager',
      tag: 'Stock, Bookings & Floor',
      email: 'manager@brewhouse.local',
      desc: 'Controls Table Reservations (seat/edit/cancel), Stock In/Out & SKUs, and monitors Live Floor speed.',
    },
    {
      role: 'Cashier',
      tag: 'POS & GC',
      email: 'cashier@brewhouse.local',
      desc: 'Handles Live NFC Orders, Punches Walk-in Orders, Prints KOT & Guest Checks (GC), Settles Bills.',
    },
  ];

  function selectQuickRole(card) {
    setSelectedRole(card.role);
    setEmail(card.email);
    setPassword('');
    setStatusMsg('');
  }

  const activeRoleCard = roleCards.find((c) => c.role === selectedRole) || roleCards[0];

  async function handleSubmit(e) {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    const cleanPw = password.trim();
    if (!cleanEmail || !cleanPw) {
      setStatusMsg('Please enter your authorized staff email and password.');
      return;
    }
    setBusy(true);
    setStatusMsg('Verifying staff credentials…');

    try {
      const res = await api('/api/auth/login', {
        method: 'POST',
        body: { email: cleanEmail, password: cleanPw },
      });
      const userObj = res?.user;
      const allowedRoles = ['owner', 'manager', 'cashier', 'admin'];
      if (userObj && userObj.email && !res?.demoFallback && allowedRoles.includes(userObj.role)) {
        const mappedRole = userObj.role === 'admin' ? 'owner' : userObj.role;
        const meta = ROLE_META[mappedRole] || ROLE_META.cashier;
        const mapped = {
          email: userObj.email,
          name: userObj.name || selectedRole,
          role: mappedRole,
          label: userObj.label || meta.label,
          title: userObj.title || meta.title,
          defaultRoute: userObj.defaultRoute || meta.defaultRoute,
          ...(res?.token ? { token: res.token } : {}),
        };
        writeStaffSession(mapped);
        onSignedIn(mapped);
        return;
      }
      setStatusMsg('Invalid staff email or password. Access denied.');
    } catch (err) {
      if (err?.status && err.status !== 401) {
        setStatusMsg(err.message || 'Authentication service unavailable. Please try again.');
      } else {
        setStatusMsg('Invalid staff email or password. Access denied.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bhpos-root bhpos-terracotta-grid">
      <div className="bhpos-login-shell">
        <main className="bhpos-login-card bhpos-login-editorial">
          <aside className="bhpos-login-visual">
            <img
              src="/images/hero-bar.jpg"
              alt=""
              className="bhpos-login-visual-img"
              aria-hidden="true"
            />
            <div className="bhpos-login-visual-veil" aria-hidden="true" />

            <div className="bhpos-login-visual-content">
              <div className="bhpos-brand-row">
                <div className="bhpos-brand-lockup">
                  <div className="bhpos-monogram-lg">
                    <BrewHouseMark size={26} />
                  </div>
                  <div>
                    <p className="bhpos-brand-name">Brew House</p>
                    <p className="bhpos-brand-loc">Gulberg III · Lahore</p>
                  </div>
                </div>
                <span className="bhpos-live-pill">
                  <span className="bhpos-live-dot" aria-hidden="true" />
                  Live
                </span>
              </div>

              <div className="bhpos-login-visual-foot">
                <h2 className="bhpos-login-visual-title">Crafted for<br />the floor.</h2>
                <div className="bhpos-login-brass-rule" aria-hidden="true" />
                <p className="bhpos-login-role-caption">
                  <strong>{activeRoleCard.role}</strong> — {activeRoleCard.desc}
                </p>
              </div>
            </div>
          </aside>

          <section className="bhpos-login-form-pane bhpos-login-form-editorial">
            <div className="bhpos-login-head">
              <h1 className="bhpos-login-title">Welcome back</h1>
              <p className="bhpos-login-sub">
                Select your terminal role to continue.
              </p>
            </div>

            <div className="bhpos-role-segmented" role="group" aria-label="Select staff role">
              {roleCards.map((card) => (
                <button
                  key={card.role}
                  type="button"
                  onClick={() => selectQuickRole(card)}
                  className={`bhpos-role-seg-btn ${selectedRole === card.role ? 'is-active' : ''}`}
                >
                  {card.role}
                </button>
              ))}
            </div>

            <form onSubmit={handleSubmit} className="bhpos-form">
              <div className="bhpos-field">
                <label htmlFor="bhpos-email" className="bhpos-label">Email</label>
                <input
                  id="bhpos-email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={(e) => {
                    const nextEmail = e.target.value;
                    setEmail(nextEmail);
                    const low = nextEmail.trim().toLowerCase();
                    const matched = roleCards.find((c) => c.email === low);
                    if (matched) setSelectedRole(matched.role);
                  }}
                  required
                  className="bhpos-input"
                />
              </div>

              <div className="bhpos-field">
                <div className="bhpos-field-head">
                  <label htmlFor="bhpos-password" className="bhpos-label">Password</label>
                  <button type="button" className="bhpos-text-btn" onClick={() => setShowPw((v) => !v)}>
                    {showPw ? 'Hide' : 'Show'}
                  </button>
                </div>
                <input
                  id="bhpos-password"
                  name="password"
                  type={showPw ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter staff password"
                  autoComplete="current-password"
                  required
                  className="bhpos-input"
                />
              </div>

              <button type="submit" disabled={busy} className="bhpos-submit-btn">
                {busy ? 'Verifying…' : `Sign in as ${selectedRole} →`}
              </button>
            </form>

            {statusMsg && (
              <p className="bhpos-status-line" role="alert" aria-live="polite">{statusMsg}</p>
            )}
          </section>
        </main>
      </div>
    </div>
  );
}

/* ==========================================================================
   SHARED CRIMSON TOP BAR (CLEAN ROLE-SCOPED NAVIGATION + LIVE CLOUD SYNC)
   ========================================================================== */

function PosTopBar({
  user,
  metrics,
  syncStatus,
  syncing,
  alarmEnabled,
  audioUnlocked,
  onToggleAlarm,
  onManualSync,
  onSignOut,
}) {
  const location = useLocation();
  const path = location.pathname;
  const role = user?.role || 'cashier';

  const navByRole = {
    owner: [
      { to: PORTAL_BASE, label: 'Overview', match: (p) => p === PORTAL_BASE || p === `${PORTAL_BASE}/` || p === `${PORTAL_BASE}/overview` },
      { to: `${PORTAL_BASE}/cashflow`, label: 'Cash Flow', match: (p) => p.startsWith(`${PORTAL_BASE}/cashflow`) },
      { to: `${PORTAL_BASE}/monitor`, label: 'Live Floor', badge: metrics.activeKitchenOrders.length || metrics.alertCount || null, match: (p) => p.startsWith(`${PORTAL_BASE}/monitor`) || p.startsWith(`${PORTAL_BASE}/floor`) || p.startsWith(`${PORTAL_BASE}/orders`) },
      { to: `${PORTAL_BASE}/reservations`, label: 'Reservations', badge: metrics.activeReservationsCount || null, match: (p) => p.startsWith(`${PORTAL_BASE}/reservations`) },
      { to: `${PORTAL_BASE}/stock`, label: 'Stock', badge: metrics.lowStockItems.length || null, match: (p) => p.startsWith(`${PORTAL_BASE}/stock`) },
      { to: `${PORTAL_BASE}/crm`, label: 'CRM', match: (p) => p.startsWith(`${PORTAL_BASE}/crm`) },
    ],
    manager: [
      { to: `${PORTAL_BASE}/stock`, label: 'Stock', badge: metrics.lowStockItems.length || null, match: (p) => p.startsWith(`${PORTAL_BASE}/stock`) },
      { to: `${PORTAL_BASE}/reservations`, label: 'Reservations', badge: metrics.activeReservationsCount || null, match: (p) => p.startsWith(`${PORTAL_BASE}/reservations`) },
      { to: `${PORTAL_BASE}/monitor`, label: 'Monitor', badge: metrics.activeKitchenOrders.length || null, match: (p) => p.startsWith(`${PORTAL_BASE}/monitor`) },
    ],
    cashier: [
      { to: `${PORTAL_BASE}/monitor`, label: 'Live Floor', badge: metrics.activeKitchenOrders.length || metrics.alertCount || null, match: (p) => p.startsWith(`${PORTAL_BASE}/monitor`) || p.startsWith(`${PORTAL_BASE}/floor`) || p.startsWith(`${PORTAL_BASE}/orders`) },
      { to: `${PORTAL_BASE}/checks`, label: 'Checks', badge: metrics.settledChecksCount || null, match: (p) => p.startsWith(`${PORTAL_BASE}/checks`) },
    ],
  };

  const navItems = navByRole[role] || navByRole.cashier;
  const homeLink = navItems[0]?.to || PORTAL_BASE;
  const isOffline = syncStatus?.status === 'offline';
  const isError = syncStatus?.status === 'error';

  return (
    <header className="bhpos-topbar">
      <div className="bhpos-topbar-inner">
        <Link to={homeLink} className="bhpos-topbar-brand">
          <div className="bhpos-monogram-sm">
            <BrewHouseMark size={22} />
          </div>
          <div>
            <span className="bhpos-topbar-title">Brew House POS</span>
            <span className="bhpos-topbar-loc">{user?.label || 'Staff'} Terminal</span>
          </div>
        </Link>

        <nav aria-label="Dashboard sections" className="bhpos-nav">
          {navItems.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className={`bhpos-nav-link ${item.match(path) ? 'is-active' : ''}`}
            >
              <span className="bhpos-nav-label">{item.label}</span>
              {item.badge != null && <span className="bhpos-nav-badge">{item.badge}</span>}
            </Link>
          ))}
        </nav>

        <div className="bhpos-topbar-actions">
          <button
            type="button"
            onClick={onToggleAlarm}
            className={`bhpos-alarm-pill ${alarmEnabled ? (audioUnlocked ? 'is-on' : 'is-needs-tap') : 'is-muted'}`}
            title={
              !alarmEnabled
                ? 'Order alarm muted — click to turn ON and test bell'
                : audioUnlocked
                  ? 'Order alarm active — click to mute'
                  : 'Click once to enable loud browser order bell'
            }
            aria-pressed={alarmEnabled}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {alarmEnabled ? (
                <>
                  <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                  <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
                </>
              ) : (
                <>
                  <path d="M8.7 3A6 6 0 0 1 18 8a21.3 21.3 0 0 0 .6 5" />
                  <path d="M17 17H3s3-2 3-9a4.67 4.67 0 0 1 .3-1.7" />
                  <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
                  <line x1="2" x2="22" y1="2" y2="22" />
                </>
              )}
            </svg>
            <span>
              {!alarmEnabled ? 'Muted' : audioUnlocked ? 'Alarm On' : 'Enable Bell'}
            </span>
          </button>

          <button
            type="button"
            onClick={onManualSync}
            className="bhpos-sync-pill"
            title={isError && syncStatus?.lastError ? syncStatus.lastError : 'Pull latest NFC orders from cloud now'}
          >
            <span className={`bhpos-sync-dot ${isOffline || isError ? 'is-offline' : ''}`} aria-hidden="true" />
            <span>{syncing ? 'Syncing…' : isError ? 'Sync Rejected' : isOffline ? 'Local Cache' : 'Cloud Live'}</span>
          </button>

          <span className="bhpos-user-chip">
            {user?.label} · {user?.name?.split(' ')[0]}
          </span>

          <button type="button" onClick={onSignOut} className="bhpos-signout-btn">
            Sign out
          </button>
        </div>
      </div>

      <nav aria-label="Mobile dashboard sections" className="bhpos-mobile-nav">
        {navItems.map((item) => (
          <Link
            key={item.to}
            to={item.to}
            className={`bhpos-mobile-nav-pill ${item.match(path) ? 'is-active' : ''}`}
          >
            <span>{item.label}</span>
            {item.badge != null && <span className="bhpos-nav-badge">{item.badge}</span>}
          </Link>
        ))}
      </nav>
    </header>
  );
}

/* ==========================================================================
   SCREEN 2: UNIFIED POS COUNTER — LIVE ORDERS + INLINE PUNCH + GUEST CHECK (GC)
   (Primary workspace for Cashier; accessible to Owner for live intervention)
   ========================================================================== */

function UnifiedPosCounterView({ posState, metrics, user, onPrintTicket }) {
  const catalog = useMemo(() => buildFallbackMenu(5, 't5r8e1'), []);
  const [selectedTableNum, setSelectedTableNum] = useState(null);
  const [stageFilter, setStageFilter] = useState('all');
  const [railMode, setRailMode] = useState('gc'); // 'punch' | 'gc'
  const [toast, setToast] = useState('');

  // Inline Quick-Punch state
  const [punchSearch, setPunchSearch] = useState('');
  const [punchCat, setPunchCat] = useState('All');
  const [punchGuestName, setPunchGuestName] = useState('');
  const [punchPhone, setPunchPhone] = useState('');
  const [punchNote, setPunchNote] = useState('');
  const [punchWaiter, setPunchWaiter] = useState(SHIFT_WAITERS[0]);
  const [punchPay, setPunchPay] = useState('Cash');
  const [punchPinned, setPunchPinned] = useState(false);
  const [punchPaidNow, setPunchPaidNow] = useState(false);
  const [punchCart, setPunchCart] = useState([]);

  // Guest Check (GC) Settlement payment method
  const [gcPay, setGcPay] = useState('Cash');
  const [lastSettledCheck, setLastSettledCheck] = useState(null);

  const selectedTable = useMemo(
    () => (selectedTableNum > 0
      ? metrics.tableSummaries.find((t) => t.tableNumber === selectedTableNum) || null
      : null),
    [metrics.tableSummaries, selectedTableNum]
  );

  // Sync punchPaidNow automatically when switching between Counter (0) and Dine-in Table (1..12)
  function handleSelectTable(tableNum) {
    setSelectedTableNum(tableNum);
    setLastSettledCheck(null);
    if (tableNum === 0) {
      setPunchPaidNow(true);
      setRailMode('punch');
    } else {
      setPunchPaidNow(false);
      const t = metrics.tableSummaries.find((tbl) => tbl.tableNumber === tableNum);
      if (t && (t.occupied || t.items.length > 0)) {
        setRailMode('gc');
      }
    }
  }

  // Active live orders (strictly PENDING, PREPARING, READY — SERVED/PAID/CANCELLED leave the active kitchen queue)
  const activeBoardOrders = useMemo(
    () => metrics.sortedOrders.filter((o) => {
      const st = normalizeOrderStatus(o.orderStatus || o.status, o.stage);
      return st === 'PENDING' || st === 'PREPARING' || st === 'READY';
    }),
    [metrics.sortedOrders]
  );

  const visibleOrders = useMemo(() => {
    if (stageFilter === 'new') return activeBoardOrders.filter((o) => normalizeOrderStatus(o.orderStatus || o.status, o.stage) === 'PENDING');
    if (stageFilter === 'brewing') return activeBoardOrders.filter((o) => normalizeOrderStatus(o.orderStatus || o.status, o.stage) === 'PREPARING');
    if (stageFilter === 'ready') return activeBoardOrders.filter((o) => normalizeOrderStatus(o.orderStatus || o.status, o.stage) === 'READY');
    return activeBoardOrders;
  }, [activeBoardOrders, stageFilter]);

  // Menu filtering for inline Quick-Punch (covers all 6 canonical café categories)
  const punchMenuItems = useMemo(() => {
    const q = punchSearch.trim().toLowerCase();
    const list = catalog.items || [];
    return list.filter((item) => {
      const cat = String(item.categoryName || '').toLowerCase();
      if (punchCat === 'Hot Coffee' && !/hot coffee|specialty/i.test(cat)) return false;
      if (punchCat === 'Iced Coffee' && !/iced|cold/i.test(cat)) return false;
      if (punchCat === 'Tea & Chai' && !/tea|chai/i.test(cat)) return false;
      if (punchCat === 'Sandwiches' && !/sandwich|toast|panini/i.test(cat)) return false;
      if (punchCat === 'Bakery' && !/bakery|pastry|pastries|dessert/i.test(cat)) return false;
      if (!q) return true;
      return item.name.toLowerCase().includes(q) || cat.includes(q);
    });
  }, [catalog.items, punchSearch, punchCat]);

  function addPunchItem(item) {
    setPunchCart((prev) => {
      const idx = prev.findIndex((c) => c.id === item._id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
        return next;
      }
      return [...prev, { id: item._id, name: item.name, unitPrice: Number(item.price) || 0, quantity: 1 }];
    });
  }

  function changePunchQty(id, delta) {
    setPunchCart((prev) =>
      prev
        .map((c) => (c.id === id ? { ...c, quantity: c.quantity + delta } : c))
        .filter((c) => c.quantity > 0)
    );
  }

  const punchItemCount = punchCart.reduce((s, c) => s + c.quantity, 0);
  const punchSubtotal = punchCart.reduce((s, c) => s + c.unitPrice * c.quantity, 0);
  const punchGstPct = gstRateForPayment(punchPay);
  const punchTax = Math.round((punchSubtotal * punchGstPct) / 100);
  const punchTotal = punchSubtotal + punchTax;

  const effectivePunchTable = selectedTableNum ?? 0;
  const isPunchPaidNow = effectivePunchTable === 0 ? true : punchPaidNow;
  function handlePunchSubmit(e) {
    e.preventDefault();
    if (!punchCart.length) return;
    const effectivePaidNow = isPunchPaidNow;
    const nextState = punchCashierOrder({
      idempotencyKey: makePosIdempotencyKey(),
      tableNumber: effectivePunchTable,
      guestName: punchGuestName.trim(),
      guestPhone: punchPhone.trim(),
      items: punchCart,
      paymentMethod: punchPay,
      orderNote: punchNote.trim(),
      assignedWaiter: punchWaiter,
      pinned: punchPinned,
      paidNow: effectivePaidNow,
      actorName: user?.name || 'Cashier',
    });
    const newestOrder = nextState.orders[0];
    setPunchCart([]);
    setPunchGuestName('');
    setPunchPhone('');
    setPunchNote('');
    setPunchPinned(false);
    setToast(
      `Punched ${newestOrder?.orderNumber || ''} (${formatTableCode(effectivePunchTable)}) · ${money(effectivePaidNow ? punchTotal : punchSubtotal)} → KOT fired to Kitchen & Stock deducted!`
    );
    if (effectivePaidNow && nextState.settledChecks?.[0]) {
      setLastSettledCheck(nextState.settledChecks[0]);
    } else if (effectivePunchTable > 0) {
      setRailMode('gc');
    }
  }

  // Dynamic Guest Check (GC) calculation: pure subtotal + dynamic PRA GST (Cash=16%, Card/QR=5%)
  const gcGstPct = gstRateForPayment(gcPay);
  const gcSubtotal = selectedTable?.rawItemsSubtotal || 0;
  const gcDiscount = Math.round((gcSubtotal * (selectedTable?.discountPct || 0)) / 100);
  const gcTaxable = Math.max(0, gcSubtotal - gcDiscount);
  const gcTax = Math.round((gcTaxable * gcGstPct) / 100);
  const gcGrandTotal = gcTaxable + gcTax;

  function openKotForOrder(order) {
    onPrintTicket({
      kind: 'kot',
      docNumber: order.kotNumber || `KOT-${order.orderNumber?.replace(/\D/g, '') || '101'}`,
      orderRef: order.orderNumber,
      tableCode: formatTableCode(order.tableNumber),
      guestName: order.guestName,
      waiter: order.assignedWaiter || 'Unassigned',
      items: order.items || [],
      note: order.orderNote,
      timestamp: order.createdAt,
    });
  }

  function openProformaGcForTable() {
    if (!selectedTable || !selectedTable.items.length) return;
    onPrintTicket({
      kind: 'gc',
      paid: false,
      docNumber: `OPEN-${selectedTable.code}`,
      orderRef: selectedTable.unpaidOrders.map((o) => o.orderNumber).join(', '),
      tableCode: selectedTable.code,
      guestName: selectedTable.guestName,
      waiter: selectedTable.assignedWaiter || 'Floor Staff',
      cashier: user?.name || 'Cashier',
      paymentMethod: gcPay,
      gstPct: gcGstPct,
      subtotal: gcSubtotal,
      tax: gcTax,
      discountPct: selectedTable.discountPct || 0,
      discountAmount: gcDiscount,
      total: gcGrandTotal,
      items: selectedTable.items,
      compItems: selectedTable.compItems || [],
      timestamp: new Date().toISOString(),
    });
  }

  function openPaidGcTicket(chk) {
    if (!chk) return;
    onPrintTicket({
      kind: 'gc',
      paid: !chk.voided,
      voided: Boolean(chk.voided),
      docNumber: chk.checkNumber,
      orderRef: (chk.orderNumbers || []).join(', '),
      tableCode: chk.tableCode,
      guestName: chk.guestName,
      waiter: chk.waiter,
      cashier: chk.cashier,
      paymentMethod: chk.paymentMethod,
      gstPct: chk.gstPct,
      subtotal: chk.subtotal,
      tax: chk.tax,
      discountPct: chk.discountPct || 0,
      discountAmount: chk.discountAmount || 0,
      total: chk.total,
      items: chk.items || [],
      compItems: chk.compItems || [],
      timestamp: chk.settledAt,
    });
  }

  function handleSettleSelectedTable() {
    if (!selectedTable || (!selectedTable.occupied && selectedTable.items.length === 0)) {
      setToast('Selected table has no open bill to settle.');
      return;
    }
    const hadBill = selectedTable.items.length > 0 && gcGrandTotal > 0;
    const nextState = settlePosTable(selectedTable.tableNumber, gcPay, user?.name || 'Cashier');
    const createdCheck = hadBill ? (nextState.settledChecks?.[0] || null) : null;
    setLastSettledCheck(createdCheck);
    setToast(
      hadBill
        ? `Settled ${selectedTable.code} · ${createdCheck?.checkNumber || 'GC'} (${money(gcGrandTotal)} via ${gcPay}) → Logged in Owner Cash Flow!`
        : `Cleared ${selectedTable.code} back to Open.`
    );
  }

  return (
    <main className="bhpos-main">
      <div className="bhpos-page-head">
        <div>
          <h1 className="bhpos-page-title">Live POS</h1>
          <p className="bhpos-page-sub">Live table floor, NFC orders, KOT dispatch, and checks</p>
        </div>
      </div>

      {/* Compact Live Table & Counter Strip */}
      <section className="bhpos-panel" style={{ padding: '14px 16px', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <div>
            <h2 className="bhpos-panel-title" style={{ fontSize: 18 }}>Select Table or Counter</h2>
            <p className="bhpos-panel-sub" style={{ fontSize: 12 }}>
              Click any table to view its Guest Check (GC) or punch items straight to it
            </p>
          </div>
          <div className="bhpos-legend">
            <span className="bhpos-legend-item"><span className="bhpos-legend-swatch sw-crimson" />New NFC / Alert</span>
            <span className="bhpos-legend-item"><span className="bhpos-legend-swatch sw-sage" />Active ({metrics.occupiedCount})</span>
            <span className="bhpos-legend-item"><span className="bhpos-legend-swatch sw-brass" />Bill Req ({metrics.billRequestCount})</span>
            <span className="bhpos-legend-item"><span className="bhpos-legend-swatch sw-linen" />Open ({metrics.openCount})</span>
          </div>
        </div>

        <div className="bhpos-floor-strip">
          <button
            type="button"
            onClick={() => handleSelectTable(0)}
            className={`bhpos-table-pill ${selectedTableNum === 0 ? 'is-selected' : ''}`}
          >
            <span className="bhpos-table-pill-code">COUNTER</span>
            <span className="bhpos-table-pill-meta">Walk-in</span>
          </button>

          {metrics.tableSummaries.map((t) => {
            const hasPendingNfc = metrics.pendingNfcOrders.some((o) => o.tableNumber === t.tableNumber);
            const isSelected = selectedTableNum === t.tableNumber;
            return (
              <button
                key={t.code}
                type="button"
                onClick={() => handleSelectTable(t.tableNumber)}
                className={`bhpos-table-pill state-${t.statusKey} ${hasPendingNfc ? 'has-new' : ''} ${isSelected ? 'is-selected' : ''}`}
              >
                <span className="bhpos-table-pill-code">{t.code}</span>
                <span className="bhpos-table-pill-meta bhpos-tabular">
                  {hasPendingNfc
                    ? 'NEW NFC!'
                    : t.statusKey === 'waiter'
                      ? 'Waiter!'
                      : t.statusKey === 'bill'
                        ? `Bill · ${money(t.total)}`
                        : t.occupied
                          ? money(t.total)
                          : 'Open'}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {toast && (
        <div className="bhpos-selected-bar" style={{ background: 'var(--pos-sage)', borderColor: 'var(--pos-espresso)' }}>
          <p className="bhpos-selected-text">{toast}</p>
          <div className="bhpos-btn-row">
            {lastSettledCheck && (
              <button type="button" onClick={() => openPaidGcTicket(lastSettledCheck)} className="bhpos-btn-espresso">
                🧾 Print Paid {lastSettledCheck.checkNumber}
              </button>
            )}
            <button type="button" onClick={() => setToast('')} className="bhpos-btn-ivory" style={{ padding: '4px 10px' }}>
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Main Split: LEFT = Live Orders Pipeline (7 cols) | RIGHT = Permanent Punch + Guest Check (GC) Desk (5 cols) */}
      <section className="bhpos-split-7-5" style={{ alignItems: 'start' }}>
        {/* LEFT: Live Incoming Orders & Kitchen Dispatch */}
        <div className="bhpos-panel">
          <div className="bhpos-panel-head">
            <div>
              <h2 className="bhpos-panel-title">Live Orders &amp; Kitchen Queue</h2>
              <p className="bhpos-panel-sub">Real-time phone NFC orders &amp; Cashier-punched tickets</p>
            </div>
            <div className="bhpos-filter-group">
              <button type="button" onClick={() => setStageFilter('all')} className={`bhpos-filter-pill bhpos-filter-pill-sm ${stageFilter === 'all' ? 'is-active' : ''}`}>
                All ({activeBoardOrders.length})
              </button>
              <button type="button" onClick={() => setStageFilter('new')} className={`bhpos-filter-pill bhpos-filter-pill-sm ${stageFilter === 'new' ? 'is-active' : ''}`}>
                New NFC ({metrics.awaitingApprovalCount})
              </button>
              <button type="button" onClick={() => setStageFilter('brewing')} className={`bhpos-filter-pill bhpos-filter-pill-sm ${stageFilter === 'brewing' ? 'is-active' : ''}`}>
                Preparing ({metrics.preparingOrders.length})
              </button>
              <button type="button" onClick={() => setStageFilter('ready')} className={`bhpos-filter-pill bhpos-filter-pill-sm ${stageFilter === 'ready' ? 'is-active' : ''}`}>
                Ready ({metrics.readyOrders.length})
              </button>
            </div>
          </div>

          {visibleOrders.length === 0 ? (
            <div className="bhpos-empty">
              No active orders in this column right now. Place an order on any phone NFC menu (<strong>/t/5</strong>) or use the <strong>+ Punch Order</strong> panel on the right — it will appear here in real time!
            </div>
          ) : (
            <div className="bhpos-stack">
              {visibleOrders.map((order) => {
                const mins = getElapsedMinutes(order.createdAt);
                const status = normalizeOrderStatus(order.orderStatus || order.status, order.stage);
                const isPending = status === 'PENDING';
                const badgeClass =
                  isPending
                    ? 'bhpos-badge-crimson'
                    : status === 'READY'
                      ? 'bhpos-badge-espresso'
                      : 'bhpos-badge-brass';
                const badgeText =
                  isPending
                    ? `PENDING · ${mins}m`
                    : status === 'PREPARING'
                      ? `PREPARING · ${mins}m`
                      : 'READY AT PASS';

                return (
                  <article
                    key={order.id}
                    className={`bhpos-order-card ${status === 'READY' ? 'is-ready' : ''} ${order.pinned ? 'is-pinned' : ''} ${isPending ? 'is-new' : ''}`}
                    style={{ padding: 15, gap: 11 }}
                  >
                    <div className="bhpos-order-head">
                      <div>
                        <span className="bhpos-order-code">
                          {order.orderNumber} · {formatTableCode(order.tableNumber)}
                        </span>
                        <p className="bhpos-order-guest">
                          <strong>{order.guestName}</strong> · {order.source === 'NFC' ? '📱 NFC Order' : `🖥️ POS (${order.punchedBy})`} · {order.kotNumber || 'KOT'}
                          {order.inventoryDeducted ? ' · Stock ✓' : ' · Awaiting OK'}
                        </p>
                      </div>
                      <span className={`bhpos-badge ${badgeClass}`}>{badgeText}</span>
                    </div>

                    <ul className="bhpos-order-list" style={{ marginTop: 0 }}>
                      {(order.items || []).map((item, idx) => (
                        <li key={`${order.id}-${idx}`} className="bhpos-order-line">
                          <span><strong>{item.quantity}×</strong> {item.name}</span>
                          <span className="bhpos-order-mod">{item.modifier || 'Standard'}</span>
                        </li>
                      ))}
                    </ul>

                    {order.orderNote && <p className="bhpos-order-note">Note: {order.orderNote}</p>}

                    <div className="bhpos-ticket-toolbar">
                      <button
                        type="button"
                        onClick={() => {
                          togglePinOrder(order.id);
                          setToast(order.pinned ? `Unpinned ${order.orderNumber}.` : `Pinned ${order.orderNumber} to top priority.`);
                        }}
                        className={`bhpos-pin-btn ${order.pinned ? 'is-pinned' : ''}`}
                      >
                        {order.pinned ? '📌 Pinned' : '📌 Pin'}
                      </button>

                      <select
                        id={`bhpos-waiter-${order.id}`}
                        name={`waiter-${order.id}`}
                        aria-label={`Assign waiter for ${order.orderNumber}`}
                        value={order.assignedWaiter || ''}
                        onChange={(e) => {
                          assignWaiterToOrder(order.id, e.target.value);
                          setToast(e.target.value ? `Assigned ${e.target.value} to ${order.orderNumber}.` : `Cleared waiter on ${order.orderNumber}.`);
                        }}
                        className="bhpos-select"
                      >
                        <option value="">Assign Waiter…</option>
                        {SHIFT_WAITERS.map((w) => (
                          <option key={w} value={w}>{w}</option>
                        ))}
                      </select>

                      {order.kotFired && (
                        <button
                          type="button"
                          onClick={() => openKotForOrder(order)}
                          className="bhpos-btn-ivory"
                          style={{ padding: '5px 10px', fontSize: 11 }}
                        >
                          🖨️ KOT
                        </button>
                      )}
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontFamily: 'var(--pos-font-mono)', fontSize: 11.5, color: 'var(--pos-ink-muted)' }}>
                      <span>{order.paid ? `${order.paymentMethod} · Paid ✓` : 'Open Table Tab (GST at pay)'}</span>
                      <strong className="bhpos-tabular" style={{ color: 'var(--pos-espresso)', fontSize: 13 }}>
                        {order.paid ? money(order.grandTotal ?? order.total) : `Sub ${money(order.subtotal ?? order.total)}`}
                      </strong>
                    </div>

                    <div className="bhpos-action-pair">
                      {isPending ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              approveOrderByCashier(order.id, user?.name || 'Cashier', order.assignedWaiter || SHIFT_WAITERS[0]);
                              setToast(`✓ OK ${order.orderNumber} → Fired KOT to Kitchen & deducted stock once!`);
                              openKotForOrder({ ...order, assignedWaiter: order.assignedWaiter || SHIFT_WAITERS[0] });
                            }}
                            className="bhpos-advance-btn stage-brewing"
                          >
                            ✓ OK &amp; Fire KOT
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              cancelPosOrder(order.id, user?.name || 'Cashier');
                              setToast(`Cancelled ${order.orderNumber} while PENDING (zero stock deducted).`);
                            }}
                            className="bhpos-btn-ivory"
                          >
                            Cancel
                          </button>
                        </>
                      ) : status === 'PREPARING' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              advancePosOrderStage(order.id, 'READY');
                              setToast(`${order.orderNumber} marked READY at pass!`);
                            }}
                            className="bhpos-advance-btn stage-brewing"
                          >
                            ✓ Mark Ready
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              cancelPosOrder(order.id, user?.name || 'Cashier');
                              setToast(
                                order.paid
                                  ? `Voided & refunded ${order.orderNumber} (${money(order.grandTotal ?? order.total)} reversed in ${order.paymentMethod}) → Logged VOID / WASTE.`
                                  : `Voided ${order.orderNumber} after cooking → Logged VOID / WASTE.`
                              );
                            }}
                            className="bhpos-btn-ivory"
                          >
                            {order.paid ? 'Void & Refund' : 'Void (Waste)'}
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              advancePosOrderStage(order.id, 'SERVED');
                              if (!order.paid && order.tableNumber > 0) {
                                setSelectedTableNum(order.tableNumber);
                                setRailMode('gc');
                              }
                              setToast(
                                order.paid
                                  ? `${order.orderNumber} handed over to guest (already paid ✓).`
                                  : `${order.orderNumber} SERVED! Guest Check (GC) ready on right panel.`
                              );
                            }}
                            className="bhpos-advance-btn stage-ready"
                          >
                            {order.paid ? '✓ Hand Over (Paid)' : '🍽️ Mark Served → GC'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              cancelPosOrder(order.id, user?.name || 'Cashier');
                              setToast(
                                order.paid
                                  ? `Voided & refunded ${order.orderNumber} (${money(order.grandTotal ?? order.total)} reversed in ${order.paymentMethod}) → Logged VOID / WASTE.`
                                  : `Voided ${order.orderNumber} → Logged VOID / WASTE.`
                              );
                            }}
                            className="bhpos-btn-ivory"
                          >
                            {order.paid ? 'Void & Refund' : 'Void'}
                          </button>
                        </>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* RIGHT STICKY ESPRESSO RAIL: Permanent "+ Punch Order" | "Guest Check (GC) & Pay" */}
        <aside className="bhpos-panel-dark" style={{ position: 'sticky', top: 76 }}>
          <div className="bhpos-rail-tabs" role="tablist" aria-label="POS right desk mode">
            <button
              type="button"
              role="tab"
              aria-selected={railMode === 'punch'}
              onClick={() => setRailMode('punch')}
              className={`bhpos-rail-tab ${railMode === 'punch' ? 'is-active-crimson' : ''}`}
            >
              + Punch Order
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={railMode === 'gc'}
              onClick={() => setRailMode('gc')}
              className={`bhpos-rail-tab ${railMode === 'gc' ? 'is-active' : ''}`}
            >
              🧾 Guest Check (GC)
            </button>
          </div>

          {railMode === 'punch' ? (
            <form onSubmit={handlePunchSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div>
                  <p className="bhpos-eyebrow" style={{ color: 'var(--pos-sage)' }}>Step 1 · Cashier Order Punch</p>
                  <h2 className="bhpos-panel-title" style={{ fontSize: 20 }}>
                    {effectivePunchTable === 0 ? 'Counter / Takeaway' : `Punch for ${formatTableCode(effectivePunchTable)}`}
                  </h2>
                </div>
                <span className="bhpos-badge bhpos-badge-brass bhpos-tabular">
                  {plural(punchItemCount, 'item')}
                </span>
              </div>

              <div className="bhpos-form-grid-2">
                <select
                  id="bhpos-inline-table"
                  name="inlineTable"
                  aria-label="Select table for order punch"
                  value={effectivePunchTable}
                  onChange={(e) => handleSelectTable(Number(e.target.value))}
                  className="bhpos-dark-input"
                >
                  <option value={0}>Counter / Takeaway</option>
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>Table {formatTableCode(n)}</option>
                  ))}
                </select>

                <select
                  id="bhpos-inline-waiter"
                  name="inlineWaiter"
                  aria-label="Assign waiter"
                  value={punchWaiter}
                  onChange={(e) => setPunchWaiter(e.target.value)}
                  className="bhpos-dark-input"
                >
                  {SHIFT_WAITERS.map((w) => (
                    <option key={w} value={w}>{w}</option>
                  ))}
                </select>
              </div>

              <input
                id="bhpos-inline-search"
                name="inlineMenuSearch"
                type="search"
                value={punchSearch}
                onChange={(e) => setPunchSearch(e.target.value)}
                placeholder="Search espresso, iced latte, sandwich, croissant..."
                className="bhpos-dark-input"
              />

              <div className="bhpos-cat-chip-row">
                {['All', 'Hot Coffee', 'Iced Coffee', 'Tea & Chai', 'Sandwiches', 'Bakery'].map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setPunchCat(c)}
                    className={`bhpos-cat-chip ${punchCat === c ? 'is-active' : ''}`}
                  >
                    {c}
                  </button>
                ))}
              </div>

              <div className="bhpos-inline-menu-list">
                {punchMenuItems.map((item) => (
                  <button
                    key={item._id}
                    type="button"
                    onClick={() => addPunchItem(item)}
                    className="bhpos-inline-item-btn"
                  >
                    <strong>{item.name}</strong>
                    <span className="bhpos-tabular">+ {money(item.price)}</span>
                  </button>
                ))}
              </div>

              <div className="bhpos-dark-box" style={{ maxHeight: 135, overflowY: 'auto', padding: 11 }}>
                <p className="bhpos-dark-eyebrow">Current Ticket ({plural(punchItemCount, 'item')})</p>
                {punchCart.length === 0 ? (
                  <p style={{ margin: 0, fontSize: 12, color: 'var(--pos-espresso-muted)' }}>
                    Tap menu items above to build the ticket.
                  </p>
                ) : (
                  punchCart.map((c) => (
                    <div key={c.id} className="bhpos-punch-qty-row">
                      <span style={{ flex: 1, minWidth: 0 }}>{c.name}</span>
                      <div className="bhpos-qty-stepper">
                        <button type="button" onClick={() => changePunchQty(c.id, -1)} className="bhpos-qty-btn">−</button>
                        <span className="bhpos-tabular" style={{ minWidth: 16, textAlign: 'center', fontFamily: 'var(--pos-font-mono)' }}>{c.quantity}</span>
                        <button type="button" onClick={() => changePunchQty(c.id, 1)} className="bhpos-qty-btn">+</button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="bhpos-form-grid-2">
                <input
                  id="bhpos-inline-guest"
                  name="inlineGuest"
                  type="text"
                  value={punchGuestName}
                  onChange={(e) => setPunchGuestName(e.target.value)}
                  placeholder="Guest name (opt)"
                  className="bhpos-dark-input"
                />
                <input
                  id="bhpos-inline-phone"
                  name="inlinePhone"
                  type="tel"
                  value={punchPhone}
                  onChange={(e) => setPunchPhone(e.target.value)}
                  placeholder="Phone for CRM (opt)"
                  className="bhpos-dark-input"
                />
              </div>

              <input
                id="bhpos-inline-note"
                name="inlineNote"
                type="text"
                value={punchNote}
                onChange={(e) => setPunchNote(e.target.value)}
                placeholder="Kitchen note (opt)"
                className="bhpos-dark-input"
              />

              <div className="bhpos-pay-grid">
                {['Cash', 'Card', 'QR Pay'].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPunchPay(m)}
                    className={`bhpos-pay-pill ${punchPay === m ? 'is-active' : ''}`}
                  >
                    {m} ({m === 'Cash' ? '16%' : '5%'})
                  </button>
                ))}
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, fontSize: 11.5, color: 'var(--pos-espresso-muted)' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input id="bhpos-inline-pin" name="inlinePin" type="checkbox" checked={punchPinned} onChange={(e) => setPunchPinned(e.target.checked)} />
                  📌 Rush / Pin
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: effectivePunchTable === 0 ? 'not-allowed' : 'pointer', opacity: effectivePunchTable === 0 ? 0.85 : 1 }}>
                  <input
                    id="bhpos-inline-paid"
                    name="inlinePaid"
                    type="checkbox"
                    checked={effectivePunchTable === 0 ? true : punchPaidNow}
                    disabled={effectivePunchTable === 0}
                    onChange={(e) => setPunchPaidNow(e.target.checked)}
                  />
                  {effectivePunchTable === 0 ? 'Paid Now (Counter settles immediately)' : 'Paid Now (Generate GC)'}
                </label>
              </div>

              {punchCart.length > 0 && (
                <div className="bhpos-punch-totals bhpos-tabular">
                  <div className="bhpos-punch-totals-row">
                    <span>Subtotal ({plural(punchItemCount, 'item')})</span>
                    <strong>{money(punchSubtotal)}</strong>
                  </div>
                  <div className="bhpos-punch-totals-row">
                    <span>Est. PRA GST ({punchGstPct}% {punchPay})</span>
                    <span>{money(punchTax)}</span>
                  </div>
                  <div className="bhpos-punch-totals-row is-grand">
                    <strong>{isPunchPaidNow ? 'Total Payable Now' : 'Est. Total (GST finalized at pay)'}</strong>
                    <strong className="bhpos-text-sage">{money(punchTotal)}</strong>
                  </div>
                </div>
              )}

              <button type="submit" disabled={punchCart.length === 0} className="bhpos-dark-cta-primary bhpos-tabular">
                {isPunchPaidNow
                  ? `Punch, Pay & Generate GC · ${money(punchTotal)}`
                  : `Punch & Send KOT · Sub ${money(punchSubtotal)}`}
              </button>
            </form>
          ) : (
            /* GUEST CHECK (GC) & SETTLEMENT PANEL */
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="bhpos-panel-head">
                <div>
                  <p className="bhpos-eyebrow" style={{ color: 'var(--pos-sage)' }}>Step 4 · Guest Check (GC) &amp; Pay</p>
                  <h2 className="bhpos-panel-title" style={{ fontSize: 22 }}>
                    {selectedTable ? `Table ${selectedTable.code}` : 'Select a Table'}
                  </h2>
                  <p className="bhpos-panel-sub">
                    {selectedTable
                      ? `${selectedTable.guestName} · ${selectedTable.occupied ? `${plural(selectedTable.items.length, 'line')} open` : selectedTable.label}`
                      : 'Choose T-01 to T-12 above to print its Guest Check (GC)'}
                  </p>
                </div>
                {selectedTable && (
                  <span className="bhpos-badge bhpos-badge-brass bhpos-tabular" style={{ fontSize: 13, padding: '5px 11px' }}>
                    {money(gcGrandTotal)}
                  </span>
                )}
              </div>

              {selectedTable && selectedTable.isAlert && (
                <button
                  type="button"
                  onClick={() => {
                    dispatchTableBarista(selectedTable.tableNumber);
                    setToast(
                      selectedTable.statusKey === 'bill'
                        ? `Bill request alert cleared for ${selectedTable.code}.`
                        : `Waiter call cleared for ${selectedTable.code}.`
                    );
                  }}
                  className="bhpos-dark-cta-secondary"
                  style={{ borderColor: 'var(--pos-brass)', color: 'var(--pos-brass)' }}
                >
                  {selectedTable.statusKey === 'bill' ? '✓ Acknowledge Bill Request' : '✓ Acknowledge Waiter Call'}
                </button>
              )}

              {!selectedTable || selectedTable.items.length === 0 ? (
                <div className="bhpos-dark-box">
                  <p style={{ margin: 0, fontSize: 13, color: 'var(--pos-espresso-muted)', lineHeight: 1.5 }}>
                    {selectedTable
                      ? `${selectedTable.code} has no open bill right now. Switch to "+ Punch Order" to add items or wait for a live NFC order.`
                      : 'Click any occupied table in the top strip to view its Guest Check (GC) and settle payment.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setRailMode('punch')}
                    className="bhpos-dark-cta-secondary"
                    style={{ marginTop: 10, borderColor: 'var(--pos-sage)', color: 'var(--pos-sage)' }}
                  >
                    + Punch Order for {selectedTable ? selectedTable.code : 'Counter'}
                  </button>
                </div>
              ) : (
                <>
                  <div className="bhpos-dark-box">
                    <p className="bhpos-dark-eyebrow">Itemized Guest Check (GC)</p>
                    <ul className="bhpos-dark-items">
                      {selectedTable.items.map((item, idx) => (
                        <li key={`${item.orderNumber}-${idx}`} className="bhpos-dark-item-row">
                          <span>
                            <strong>{item.quantity}×</strong> {item.name}
                            {item.modifier && item.modifier !== 'Standard' ? ` (${item.modifier})` : ''}
                          </span>
                          <span className="bhpos-tabular" style={{ fontFamily: 'var(--pos-font-mono)', fontSize: 12 }}>
                            {money(item.lineTotal)}
                          </span>
                        </li>
                      ))}
                      {(selectedTable.compItems || []).map((comp, idx) => (
                        <li key={`comp-${idx}`} className="bhpos-dark-item-row bhpos-text-sage">
                          <span>{comp}</span>
                          <span style={{ fontFamily: 'var(--pos-font-mono)', fontSize: 12 }}>Rs 0</span>
                        </li>
                      ))}
                      <li className="bhpos-dark-item-row" style={{ borderTop: '1px dashed rgba(247,239,226,0.2)', paddingTop: 7 }}>
                        <span>Subtotal</span>
                        <span className="bhpos-tabular">{money(gcSubtotal)}</span>
                      </li>
                      {gcDiscount > 0 && (
                        <li className="bhpos-dark-item-row bhpos-text-brass">
                          <span>VIP Discount ({selectedTable.discountPct}%)</span>
                          <span className="bhpos-tabular">−{money(gcDiscount)}</span>
                        </li>
                      )}
                      <li className="bhpos-dark-item-row">
                        <span>PRA GST ({gcGstPct}% {gcPay})</span>
                        <span className="bhpos-tabular">{money(gcTax)}</span>
                      </li>
                      <li className="bhpos-dark-item-row" style={{ borderTop: '1px solid rgba(247,239,226,0.28)', paddingTop: 7, fontSize: 15 }}>
                        <strong>Total Due</strong>
                        <strong className="bhpos-tabular bhpos-text-sage">{money(gcGrandTotal)}</strong>
                      </li>
                    </ul>
                  </div>

                  {(() => {
                    const activeInKitchen = (selectedTable.unpaidOrders || []).filter((o) => {
                      const st = normalizeOrderStatus(o.orderStatus || o.status, o.stage);
                      return st === 'PENDING' || st === 'PREPARING' || st === 'READY';
                    }).length;
                    if (!activeInKitchen) return null;
                    return (
                      <p style={{ margin: 0, fontSize: 11.5, color: 'var(--pos-brass)', fontWeight: 600 }}>
                        ⚠ {plural(activeInKitchen, 'order')} still active in kitchen — settling now will finalize stock &amp; close the table.
                      </p>
                    );
                  })()}

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <p className="bhpos-dark-eyebrow">Payment Tender (Updates PRA GST &amp; Owner Cash Flow)</p>
                    <div className="bhpos-pay-grid" role="group" aria-label="Guest check payment method">
                      {['Cash', 'Card', 'QR Pay'].map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setGcPay(m)}
                          className={`bhpos-pay-pill ${gcPay === m ? 'is-active' : ''}`}
                        >
                          {m} ({m === 'Cash' ? '16%' : '5%'})
                        </button>
                      ))}
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <button type="button" onClick={handleSettleSelectedTable} className="bhpos-dark-cta-primary bhpos-tabular">
                      ✓ Settle Bill &amp; Close {selectedTable.code} · {money(gcGrandTotal)}
                    </button>
                    <div className="bhpos-form-grid-2">
                      <button type="button" onClick={openProformaGcForTable} className="bhpos-dark-cta-secondary">
                        🧾 Print Guest Check (GC)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          sendDigitalReceipt(selectedTable.tableNumber);
                          setToast(`Digital Guest Check pushed to ${selectedTable.code} phone.`);
                        }}
                        className="bhpos-dark-cta-secondary"
                      >
                        📱 Digital GC
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </aside>
      </section>
    </main>
  );
}

/* ==========================================================================
   SCREEN 3: CASHIER GUEST CHECKS (GC) HISTORY & SHIFT DRAWER
   ========================================================================== */

function CashierChecksDrawerView({ posState, metrics, onPrintTicket }) {
  const checks = posState.settledChecks || [];
  const [payFilter, setPayFilter] = useState('all');
  const [search, setSearch] = useState('');

  const filteredChecks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return checks.filter((chk) => {
      if (payFilter === 'cash' && chk.paymentMethod !== 'Cash') return false;
      if (payFilter === 'card' && chk.paymentMethod !== 'Card') return false;
      if (payFilter === 'qr' && chk.paymentMethod !== 'QR Pay') return false;
      if (!q) return true;
      const hay = `${chk.checkNumber} ${chk.tableCode} ${chk.guestName} ${(chk.orderNumbers || []).join(' ')} ${chk.cashier} ${chk.waiter}`.toLowerCase();
      return hay.includes(q);
    });
  }, [checks, payFilter, search]);

  const shiftTaxTotals = useMemo(() => {
    return checks.reduce(
      (acc, c) => {
        if (c.voided) return acc;
        acc.subtotal += Number(c.subtotal || 0);
        acc.tax += Number(c.tax || 0);
        acc.total += Number(c.total || 0);
        return acc;
      },
      { subtotal: 0, tax: 0, total: 0 }
    );
  }, [checks]);

  function formatCheckGuest(chk) {
    const raw = String(chk.guestName || '').trim();
    if (!raw) return 'Walk-in Guest';
    const stripped = raw.replace(new RegExp(`^Table\\s*${chk.tableCode}\\s*`, 'i'), '').trim();
    return stripped || 'Table Guest';
  }

  function handleExportCsv() {
    if (!checks.length) return;
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [
      ['Check #', 'Table', 'Guest', 'Payment', 'Orders', 'Subtotal (PKR)', 'PRA GST (PKR)', 'Total (PKR)', 'Cashier', 'Waiter', 'Time'],
      ...checks.map((c) => [
        c.checkNumber,
        c.tableCode,
        formatCheckGuest(c),
        c.voided ? 'VOIDED' : c.paymentMethod,
        (c.orderNumbers || []).join(' '),
        Number(c.subtotal || 0),
        Number(c.tax || 0),
        Number(c.total || 0),
        c.cashier || '',
        c.waiter || '',
        c.settledAt || '',
      ]),
    ];
    const csv = rows.map((r) => r.map(esc).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `brew-house-checks-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function openCheck(chk) {
    onPrintTicket({
      kind: 'gc',
      paid: !chk.voided,
      voided: Boolean(chk.voided),
      docNumber: chk.checkNumber,
      orderRef: (chk.orderNumbers || []).join(', '),
      tableCode: chk.tableCode,
      guestName: chk.guestName,
      waiter: chk.waiter,
      cashier: chk.cashier,
      paymentMethod: chk.paymentMethod,
      gstPct: chk.gstPct,
      subtotal: chk.subtotal,
      tax: chk.tax,
      discountPct: chk.discountPct || 0,
      discountAmount: chk.discountAmount || 0,
      total: chk.total,
      items: chk.items || [],
      compItems: chk.compItems || [],
      timestamp: chk.settledAt,
    });
  }

  return (
    <main className="bhpos-main">
      <div className="bhpos-page-head">
        <div>
          <h1 className="bhpos-page-title">Guest Checks</h1>
          <p className="bhpos-page-sub">Shift drawer totals, PRA GST breakdown, and settled receipts</p>
        </div>

        <div className="bhpos-head-meta">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={checks.length === 0}
            className="bhpos-btn-ivory"
          >
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="bhpos-btn-crimson"
          >
            Print Shift Summary
          </button>
        </div>
      </div>

      <section className="bhpos-kpi-grid">
        <article className="bhpos-kpi-card is-anchor">
          <div className="bhpos-kpi-top">
            <span className="bhpos-kpi-label">Cash in Drawer</span>
            <span className="bhpos-badge bhpos-badge-sage-clean">Cash</span>
          </div>
          <p className="bhpos-kpi-val bhpos-tabular">{money(metrics.cashCollected)}</p>
          <p className="bhpos-kpi-foot"><span>Hand over to Owner at shift close</span></p>
        </article>

        <article className="bhpos-kpi-card">
          <div className="bhpos-kpi-top">
            <span className="bhpos-kpi-label">Card Terminal</span>
            <span className="bhpos-badge bhpos-badge-linen">POS Machine</span>
          </div>
          <p className="bhpos-kpi-val bhpos-tabular">{money(metrics.cardCollected)}</p>
          <p className="bhpos-kpi-foot"><span>5% PRA GST card slips</span></p>
        </article>

        <article className="bhpos-kpi-card">
          <div className="bhpos-kpi-top">
            <span className="bhpos-kpi-label">QR / Raast</span>
            <span className="bhpos-badge bhpos-badge-brass">Digital</span>
          </div>
          <p className="bhpos-kpi-val bhpos-tabular">{money(metrics.qrCollected)}</p>
          <p className="bhpos-kpi-foot"><span>Raast / JazzCash / EasyPaisa</span></p>
        </article>

        <article className="bhpos-kpi-card">
          <div className="bhpos-kpi-top">
            <span className="bhpos-kpi-label">Settled Checks</span>
            <span className="bhpos-badge bhpos-badge-espresso">{plural(checks.length, 'Check')}</span>
          </div>
          <p className="bhpos-kpi-val bhpos-tabular">{money(metrics.settledCashFlow)}</p>
          <p className="bhpos-kpi-foot">
            <span className="bhpos-tabular">
              Subtotal {money(shiftTaxTotals.subtotal)} · GST {money(shiftTaxTotals.tax)}
            </span>
          </p>
        </article>
      </section>

      <section className="bhpos-panel">
        <div className="bhpos-panel-head bhpos-checks-head">
          <div>
            <h2 className="bhpos-panel-title">Settled Receipts</h2>
            <p className="bhpos-panel-sub">Click any check to view or reprint the 80mm thermal receipt</p>
          </div>

          <div className="bhpos-checks-toolbar">
            <div className="bhpos-filter-group" role="group" aria-label="Filter receipts by payment method">
              {[
                { id: 'all', label: `All (${checks.length})` },
                { id: 'cash', label: 'Cash' },
                { id: 'card', label: 'Card' },
                { id: 'qr', label: 'QR / Raast' },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setPayFilter(f.id)}
                  className={`bhpos-filter-pill ${payFilter === f.id ? 'is-active' : ''}`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search GC#, table, guest…"
              aria-label="Search settled guest checks"
              className="bhpos-checks-search"
            />
          </div>
        </div>

        <div className="bhpos-stack">
          {checks.length === 0 ? (
            <div className="bhpos-empty">
              No Guest Checks settled yet this shift. Settle any table bill or punch a paid counter order to generate your first receipt.
            </div>
          ) : filteredChecks.length === 0 ? (
            <div className="bhpos-empty">
              No settled receipts match your current filter.
            </div>
          ) : (
            <div className="bhpos-table-wrap">
              <table className="bhpos-table">
                <caption className="bhpos-table-caption">Settled Guest Checks Archive</caption>
                <thead>
                  <tr>
                    <th scope="col">Check</th>
                    <th scope="col">Table &amp; Guest</th>
                    <th scope="col">Payment</th>
                    <th scope="col">Details</th>
                    <th scope="col">Total</th>
                    <th scope="col">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredChecks.map((chk) => (
                    <tr key={chk.id} className="bhpos-check-row" onClick={() => openCheck(chk)}>
                      <td>
                        <span className="bhpos-badge bhpos-badge-espresso">{chk.checkNumber}</span>
                      </td>
                      <td>
                        <strong style={{ fontSize: 13.5 }}>{chk.tableCode} · {formatCheckGuest(chk)}</strong>
                      </td>
                      <td>
                        <span className={`bhpos-badge ${chk.voided ? 'bhpos-badge-crimson' : 'bhpos-badge-sage'}`}>
                          {chk.voided ? 'VOIDED' : chk.paymentMethod}
                        </span>
                      </td>
                      <td className="bhpos-guest-sub">
                        {(chk.orderNumbers || []).join(', ')} · {chk.cashier} · {chk.waiter} · {formatClock(chk.settledAt)}
                      </td>
                      <td>
                        <strong className="bhpos-delta-in bhpos-tabular">{money(chk.total)}</strong>
                      </td>
                      <td>
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); openCheck(chk); }}
                          className="bhpos-btn-ivory bhpos-print-btn"
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <polyline points="6 9 6 2 18 2 18 9" />
                            <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
                            <rect width="12" height="8" x="6" y="14" />
                          </svg>
                          <span>Print Receipt</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}

/* ==========================================================================
   SCREEN 4: OWNER COMMAND OVERVIEW (3-DEPARTMENT ACCOUNTABILITY BOARD)
   ========================================================================== */

function OwnerOverviewView({ posState, metrics }) {
  const navigate = useNavigate();
  const [confirmClear, setConfirmClear] = useState(false);
  const [toast, setToast] = useState('');

  const maxHourly = useMemo(
    () => Math.max(1, ...posState.hourlySales.map((h) => h.amount)),
    [posState.hourlySales]
  );

  function handleClearShift() {
    clearShiftData();
    setConfirmClear(false);
    setToast('Shift cleared across cloud & all devices — reset to clean Rs 0 state.');
  }

  return (
    <main className="bhpos-main">
      <div className="bhpos-page-head">
        <div>
          <h1 className="bhpos-page-title">Overview</h1>
          <p className="bhpos-page-sub">Live shift sales, floor activity, and stock health</p>
        </div>

        <div className="bhpos-head-meta">
          <button type="button" onClick={() => navigate(`${PORTAL_BASE}/monitor`)} className="bhpos-btn-crimson">
            Live Floor →
          </button>
          {!confirmClear ? (
            <button type="button" onClick={() => setConfirmClear(true)} className="bhpos-btn-ivory">
              Reset Shift
            </button>
          ) : (
            <div className="bhpos-btn-row">
              <button type="button" onClick={handleClearShift} className="bhpos-btn-crimson">
                Confirm Clear
              </button>
              <button type="button" onClick={() => setConfirmClear(false)} className="bhpos-btn-ivory">
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {toast && <p className="bhpos-toast" aria-live="polite">{toast}</p>}

      {/* Scannable 4-Metric Executive KPI Strip (Click any card to drill in) */}
      <section aria-label="Key shift metrics" className="bhpos-kpi-grid">
        <button
          type="button"
          onClick={() => navigate(`${PORTAL_BASE}/cashflow`)}
          className="bhpos-kpi-card is-anchor is-interactive"
        >
          <div className="bhpos-kpi-top">
            <span className="bhpos-kpi-label">Today&apos;s Sales</span>
            <span className="bhpos-badge bhpos-badge-sage-clean">{plural(metrics.settledChecksCount, 'check')}</span>
          </div>
          <p className="bhpos-kpi-val bhpos-tabular">{money(metrics.settledCashFlow)}</p>
          <p className="bhpos-kpi-foot">
            <span>Cash {formatCompactRs(metrics.cashCollected)} · Card/QR {formatCompactRs(metrics.cardCollected + metrics.qrCollected)}</span>
          </p>
        </button>

        <button
          type="button"
          onClick={() => navigate(`${PORTAL_BASE}/monitor`)}
          className="bhpos-kpi-card is-interactive"
        >
          <div className="bhpos-kpi-top">
            <span className="bhpos-kpi-label">Open Tabs</span>
            <span className="bhpos-badge bhpos-badge-brass">{metrics.occupiedCount}/{posState.tables.length} tables</span>
          </div>
          <p className="bhpos-kpi-val bhpos-tabular">{money(metrics.openBillsTotal)}</p>
          <p className="bhpos-kpi-foot">
            <span>{plural(metrics.activeKitchenOrders.length, 'active order')} · {plural(posState.guests.length, 'guest')}</span>
          </p>
        </button>

        <button
          type="button"
          onClick={() => navigate(`${PORTAL_BASE}/cashflow`)}
          className="bhpos-kpi-card is-interactive"
        >
          <div className="bhpos-kpi-top">
            <span className="bhpos-kpi-label">Net Cash Flow</span>
            <span className="bhpos-badge bhpos-badge-linen">After stock</span>
          </div>
          <p className="bhpos-kpi-val bhpos-tabular">{money(metrics.netCashFlow)}</p>
          <p className="bhpos-kpi-foot">
            <span>Restock spend −{formatCompactRs(metrics.stockSpendTotal)}</span>
          </p>
        </button>

        <button
          type="button"
          onClick={() => navigate(`${PORTAL_BASE}/stock`)}
          className="bhpos-kpi-card is-interactive"
        >
          <div className="bhpos-kpi-top">
            <span className="bhpos-kpi-label">Inventory</span>
            <span className={`bhpos-badge ${metrics.lowStockItems.length > 0 ? 'bhpos-badge-crimson' : 'bhpos-badge-sage'}`}>
              {metrics.lowStockItems.length > 0 ? `${metrics.lowStockItems.length} low` : 'Healthy'}
            </span>
          </div>
          <p className="bhpos-kpi-val bhpos-tabular">{formatCompactRs(metrics.totalInventoryValue)}</p>
          <p className="bhpos-kpi-foot">
            <span>{plural(metrics.stockItems.length, 'SKU')} · {metrics.stockInToday} in / {metrics.stockOutToday} out</span>
          </p>
        </button>
      </section>

      {/* Bottom Split: Sales Pace + Recent Activity */}
      <section className="bhpos-split-6-6 bhpos-split-equal">
        <div className="bhpos-panel" style={{ justifyContent: 'space-between' }}>
          <div className="bhpos-panel-head">
            <div>
              <h2 className="bhpos-panel-title">Sales Pace</h2>
              <p className="bhpos-panel-sub">Hourly shift revenue</p>
            </div>
            <span className="bhpos-ticket-table bhpos-tabular">Avg {money(metrics.avgOrderValue)}</span>
          </div>

          <div className="bhpos-chart-bars">
            {posState.hourlySales.map((slot) => {
              const hasData = slot.amount > 0;
              const pct = hasData ? Math.max(20, Math.round((slot.amount / maxHourly) * 100)) : 8;
              const isPeak = hasData && slot.amount >= maxHourly * 0.85;
              const tone = !hasData ? 'tone-linen' : isPeak ? 'tone-crimson' : 'tone-sage';
              return (
                <div key={slot.label} className="bhpos-bar-col">
                  <span className={`bhpos-bar-val bhpos-tabular ${isPeak ? 'is-peak' : ''}`}>
                    {hasData ? formatCompactRs(slot.amount) : 'Rs 0'}
                  </span>
                  <div className="bhpos-bar-track">
                    <div className={`bhpos-bar-fill ${tone}`} style={{ height: `${pct}%` }} />
                  </div>
                  <span className={`bhpos-bar-label ${isPeak ? 'is-peak' : ''}`}>{slot.label}</span>
                </div>
              );
            })}
          </div>

          <div className="bhpos-chart-foot">
            <span>Drinks <strong style={{ color: 'var(--pos-crimson)' }}>{metrics.drinkSharePct}%</strong></span>
            <span>Food <strong>{metrics.bakeSharePct}%</strong></span>
            <span>Orders <strong className="bhpos-tabular">{metrics.totalOrdersCount}</strong></span>
          </div>
        </div>

        <div className="bhpos-panel" style={{ justifyContent: 'flex-start' }}>
          <div className="bhpos-panel-head">
            <div>
              <h2 className="bhpos-panel-title">Recent Activity</h2>
              <p className="bhpos-panel-sub">Latest check settlements &amp; restocks</p>
            </div>
            <button type="button" onClick={() => navigate(`${PORTAL_BASE}/cashflow`)} className="bhpos-btn-ivory">
              View all →
            </button>
          </div>

          <div className="bhpos-stack" style={{ flex: 1 }}>
            {(posState.cashflowLog || []).length === 0 ? (
              <div className="bhpos-empty" style={{ padding: '28px 18px' }}>
                No activity yet this shift. Settled checks and stock deliveries will appear here in real time.
              </div>
            ) : (
              posState.cashflowLog.slice(0, 5).map((entry) => (
                <div key={entry.id} className="bhpos-ledger-row">
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: 13.5 }}>{entry.tableCode} · {entry.guestName}</strong>
                      <span className={`bhpos-badge ${entry.type === 'outflow' ? 'bhpos-badge-crimson' : 'bhpos-badge-linen'}`}>
                        {entry.paymentMethod}
                      </span>
                    </div>
                    <p className="bhpos-guest-sub">
                      {entry.actor} · {formatClock(entry.at)}
                    </p>
                  </div>
                  <span className={entry.type === 'outflow' ? 'bhpos-delta-out bhpos-tabular' : 'bhpos-delta-in bhpos-tabular'}>
                    {entry.type === 'outflow' ? `−${money(entry.amount)}` : `+${money(entry.amount)}`}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </section>
    </main>
  );
}

/* ==========================================================================
   SCREEN 5: OWNER CASH FLOW & GUEST CHECK (GC) RECONCILIATION
   ========================================================================== */

function OwnerCashFlowView({ posState, metrics, onPrintTicket }) {
  const [filter, setFilter] = useState('all');

  const filteredEntries = useMemo(() => {
    const log = posState.cashflowLog || [];
    if (filter === 'inflow') return log.filter((e) => e.type === 'inflow');
    if (filter === 'outflow') return log.filter((e) => e.type === 'outflow');
    if (filter === 'cash') return log.filter((e) => e.paymentMethod === 'Cash');
    if (filter === 'digital') return log.filter((e) => e.paymentMethod === 'Card' || e.paymentMethod === 'QR Pay');
    return log;
  }, [posState.cashflowLog, filter]);

  function findCheck(checkNumber) {
    return (posState.settledChecks || []).find((c) => c.checkNumber === checkNumber);
  }

  return (
    <main className="bhpos-main">
      <div className="bhpos-page-head">
        <div>
          <h1 className="bhpos-page-title">Cash Flow</h1>
          <p className="bhpos-page-sub">Shift inflows, guest checks, and stock spend</p>
        </div>

        <div className="bhpos-filter-group">
          {[
            { id: 'all', label: `All (${(posState.cashflowLog || []).length})` },
            { id: 'inflow', label: 'Inflows' },
            { id: 'cash', label: 'Cash' },
            { id: 'digital', label: 'Card & QR' },
            { id: 'outflow', label: 'Stock Spend' },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`bhpos-filter-pill ${filter === f.id ? 'is-active' : ''}`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <section className="bhpos-kpi-grid">
        <article className="bhpos-kpi-card is-anchor">
          <div className="bhpos-kpi-top">
            <span className="bhpos-kpi-label">Physical Cash Drawer</span>
            <span className="bhpos-badge bhpos-badge-sage-clean">Cashier</span>
          </div>
          <p className="bhpos-kpi-val bhpos-tabular">{money(metrics.cashCollected)}</p>
          <p className="bhpos-kpi-foot"><span>Physical cash held by Cashier</span></p>
        </article>

        <article className="bhpos-kpi-card">
          <div className="bhpos-kpi-top">
            <span className="bhpos-kpi-label">Card &amp; QR Pay</span>
            <span className="bhpos-badge bhpos-badge-linen">Bank / Raast</span>
          </div>
          <p className="bhpos-kpi-val bhpos-tabular">{money(metrics.cardCollected + metrics.qrCollected)}</p>
          <p className="bhpos-kpi-foot">
            <span>Card {money(metrics.cardCollected)} · QR {money(metrics.qrCollected)}</span>
          </p>
        </article>

        <article className="bhpos-kpi-card">
          <div className="bhpos-kpi-top">
            <span className="bhpos-kpi-label">Unpaid Open Tabs</span>
            <span className="bhpos-badge bhpos-badge-brass">{metrics.openBillsCount} open</span>
          </div>
          <p className="bhpos-kpi-val bhpos-tabular">{money(metrics.openBillsTotal)}</p>
          <p className="bhpos-kpi-foot"><span>Pending Cashier GC settlement</span></p>
        </article>

        <article className="bhpos-kpi-card">
          <div className="bhpos-kpi-top">
            <span className="bhpos-kpi-label">Net Shift Cash Flow</span>
            <span className="bhpos-badge bhpos-badge-crimson">After Stock</span>
          </div>
          <p className="bhpos-kpi-val bhpos-tabular">{money(metrics.netCashFlow)}</p>
          <p className="bhpos-kpi-foot"><span>Manager restock: −{money(metrics.stockSpendTotal)}</span></p>
        </article>
      </section>

      <section className="bhpos-split-7-5 bhpos-split-equal">
        <div className="bhpos-panel">
          <div className="bhpos-panel-head">
            <div>
              <h2 className="bhpos-panel-title">Live Transaction Ledger</h2>
              <p className="bhpos-panel-sub">Every settled Guest Check (GC) &amp; Manager stock delivery</p>
            </div>
          </div>

          <div className="bhpos-stack" style={{ flex: 1 }}>
            {filteredEntries.length === 0 ? (
              <div className="bhpos-empty">
                No transactions recorded yet in this view.
              </div>
            ) : (
              filteredEntries.map((entry) => {
                const matchedCheck = entry.checkNumber ? findCheck(entry.checkNumber) : null;
                return (
                  <div key={entry.id} className="bhpos-ledger-row">
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: 13.5 }}>{entry.tableCode} · {entry.guestName}</strong>
                        <span className={`bhpos-badge ${entry.type === 'outflow' ? 'bhpos-badge-crimson' : 'bhpos-badge-sage'}`}>
                          {entry.paymentMethod}
                        </span>
                        {entry.checkNumber && (
                          <span style={{ fontFamily: 'var(--pos-font-mono)', fontSize: 11, color: 'var(--pos-ink-muted)' }}>
                            {entry.checkNumber}
                          </span>
                        )}
                      </div>
                      <p className="bhpos-guest-sub">
                        By <strong>{entry.actor}</strong> · {entry.note} · {formatClock(entry.at)}
                      </p>
                    </div>
                    <div className="bhpos-btn-row">
                      {matchedCheck && (
                        <button
                          type="button"
                          onClick={() => onPrintTicket({
                            kind: 'gc',
                            paid: !matchedCheck.voided,
                            voided: Boolean(matchedCheck.voided),
                            docNumber: matchedCheck.checkNumber,
                            orderRef: (matchedCheck.orderNumbers || []).join(', '),
                            tableCode: matchedCheck.tableCode,
                            guestName: matchedCheck.guestName,
                            waiter: matchedCheck.waiter,
                            cashier: matchedCheck.cashier,
                            paymentMethod: matchedCheck.paymentMethod,
                            gstPct: matchedCheck.gstPct,
                            subtotal: matchedCheck.subtotal,
                            tax: matchedCheck.tax,
                            discountPct: matchedCheck.discountPct || 0,
                            discountAmount: matchedCheck.discountAmount || 0,
                            total: matchedCheck.total,
                            items: matchedCheck.items || [],
                            compItems: matchedCheck.compItems || [],
                            timestamp: matchedCheck.settledAt,
                          })}
                          className="bhpos-btn-ivory"
                          style={{ padding: '4px 9px', fontSize: 11 }}
                        >
                          🧾 GC
                        </button>
                      )}
                      <span className={entry.type === 'outflow' ? 'bhpos-delta-out bhpos-tabular' : 'bhpos-delta-in bhpos-tabular'}>
                        {entry.type === 'outflow' ? `−${money(entry.amount)}` : `+${money(entry.amount)}`}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        <aside className="bhpos-panel-dark">
          <div className="bhpos-panel-head">
            <div>
              <p className="bhpos-eyebrow" style={{ color: 'var(--pos-sage)' }}>Shift Reconciliation</p>
              <h2 className="bhpos-panel-title">Verified Drawer Balance</h2>
              <p className="bhpos-panel-sub">Owner audit across Cashier &amp; Manager</p>
            </div>
          </div>

          <div className="bhpos-dark-box">
            <ul className="bhpos-dark-items">
              <li className="bhpos-dark-item-row">
                <span>Cashier Cash Drawer</span>
                <strong className="bhpos-tabular bhpos-text-sage">{money(metrics.cashCollected)}</strong>
              </li>
              <li className="bhpos-dark-item-row">
                <span>Card Terminal</span>
                <strong className="bhpos-tabular">{money(metrics.cardCollected)}</strong>
              </li>
              <li className="bhpos-dark-item-row">
                <span>QR / Raast</span>
                <strong className="bhpos-tabular">{money(metrics.qrCollected)}</strong>
              </li>
              <li className="bhpos-dark-item-row" style={{ borderTop: '1px dashed rgba(247,239,226,0.2)', paddingTop: 8 }}>
                <span>Total Cashier Inflow</span>
                <strong className="bhpos-tabular bhpos-text-brass">{money(metrics.settledCashFlow)}</strong>
              </li>
              <li className="bhpos-dark-item-row">
                <span>Manager Stock Spend</span>
                <strong className="bhpos-tabular" style={{ color: '#F69A8D' }}>−{money(metrics.stockSpendTotal)}</strong>
              </li>
              <li className="bhpos-dark-item-row" style={{ borderTop: '1px solid rgba(247,239,226,0.25)', paddingTop: 8, fontSize: 15 }}>
                <strong>Net Shift Cash Flow</strong>
                <strong className="bhpos-tabular bhpos-text-sage">{money(metrics.netCashFlow)}</strong>
              </li>
            </ul>
          </div>
        </aside>
      </section>
    </main>
  );
}

/* ==========================================================================
   SCREEN 6: MANAGER STOCK & INVENTORY CONTROL (INCOMING / OUTGOING)
   ========================================================================== */

function StockControlView({ posState, metrics, user }) {
  const isOwner = user?.role === 'owner';
  const [catFilter, setCatFilter] = useState('all');
  const [customQty, setCustomQty] = useState({});
  const [customNote, setCustomNote] = useState({});
  const [qtyError, setQtyError] = useState({});
  const [newName, setNewName] = useState('');
  const [newCat, setNewCat] = useState(STOCK_CATEGORIES[0]);
  const [newQty, setNewQty] = useState('10');
  const [newUnit, setNewUnit] = useState('pcs');
  const [newMin, setNewMin] = useState('5');
  const [newCost, setNewCost] = useState('500');
  const [toast, setToast] = useState('');

  const filteredStock = useMemo(() => {
    return (posState.stock || []).filter((item) => {
      if (catFilter === 'low') return item.quantity <= item.minLevel;
      if (catFilter === 'all') return true;
      return item.category === catFilter;
    });
  }, [posState.stock, catFilter]);

  function handleAdjust(item, type) {
    const raw = String(customQty[item.id] ?? '').trim();
    const qty = Number(raw);
    if (!raw || !Number.isFinite(qty) || qty <= 0) {
      setQtyError((prev) => ({
        ...prev,
        [item.id]: `Enter a valid quantity > 0 before clicking ${type === 'in' ? '+ In' : '− Out'}.`,
      }));
      return;
    }
    if (type === 'out' && qty > Number(item.quantity || 0)) {
      setQtyError((prev) => ({
        ...prev,
        [item.id]: `Only ${item.quantity} ${item.unit} in stock — cannot deduct ${qty}.`,
      }));
      return;
    }
    setQtyError((prev) => {
      if (!prev[item.id]) return prev;
      const next = { ...prev };
      delete next[item.id];
      return next;
    });
    const note = customNote[item.id] || '';
    adjustStockItem({
      itemId: item.id,
      delta: qty,
      type,
      note,
      actor: user?.name || (isOwner ? 'Owner' : 'Manager'),
    });
    setCustomQty((prev) => ({ ...prev, [item.id]: '' }));
    setCustomNote((prev) => ({ ...prev, [item.id]: '' }));
    setToast(
      type === 'in'
        ? `Stock IN: +${qty} ${item.unit} added to ${item.name} (logged to Owner Cash Flow).`
        : `Stock OUT: −${qty} ${item.unit} deducted from ${item.name}.`
    );
  }

  function handleUndoLog(log) {
    undoStockLogEntry(log.id);
    setToast(`Undid "${log.itemName}" (${log.delta > 0 ? `+${log.delta}` : log.delta} ${log.unit}) and restored stock balance.`);
  }

  function handleAddSku(e) {
    e.preventDefault();
    const cleanName = newName.trim();
    if (!cleanName) return;
    if ((posState.stock || []).some((s) => s.name.toLowerCase() === cleanName.toLowerCase())) {
      setToast(`SKU "${cleanName}" already exists — adjust its quantity directly in the stock list.`);
      return;
    }
    const parsedQty = Number(newQty);
    const parsedMin = Number(newMin);
    const parsedCost = Number(newCost);
    if (!Number.isFinite(parsedQty) || parsedQty < 0 || !Number.isFinite(parsedMin) || parsedMin < 1 || !Number.isFinite(parsedCost) || parsedCost < 0) {
      setToast('Please enter valid non-negative quantity/cost and minimum alert level >= 1.');
      return;
    }
    addNewStockItem({
      name: cleanName,
      category: newCat,
      quantity: parsedQty,
      unit: newUnit.trim() || 'pcs',
      minLevel: parsedMin,
      unitCost: parsedCost,
      actor: user?.name || (isOwner ? 'Owner' : 'Manager'),
    });
    setToast(`Added new stock SKU "${cleanName}" (${parsedQty} ${newUnit.trim() || 'pcs'}).`);
    setNewName('');
    setNewQty('10');
    setNewMin('5');
    setNewCost('500');
  }

  return (
    <main className="bhpos-main">
      <div className="bhpos-page-head">
        <div>
          <h1 className="bhpos-page-title">
            {isOwner ? 'Inventory' : 'Stock Control'}
          </h1>
          <p className="bhpos-page-sub">
            {isOwner
              ? 'Live stock valuation, deliveries, and KOT auto-deductions'
              : 'Log deliveries (+ In), manual usage (− Out), and low-stock alerts'}
          </p>
        </div>

        <div className="bhpos-filter-group">
          <button type="button" onClick={() => setCatFilter('all')} className={`bhpos-filter-pill ${catFilter === 'all' ? 'is-active' : ''}`}>
            All ({metrics.stockItems.length})
          </button>
          <button type="button" onClick={() => setCatFilter('low')} className={`bhpos-filter-pill ${catFilter === 'low' ? 'is-active' : ''}`}>
            Low Stock ({metrics.lowStockItems.length})
          </button>
          {STOCK_CATEGORIES.map((c) => (
            <button key={c} type="button" onClick={() => setCatFilter(c)} className={`bhpos-filter-pill ${catFilter === c ? 'is-active' : ''}`}>
              {c.split(' ')[0]}
            </button>
          ))}
        </div>
      </div>

      {toast && <p className="bhpos-toast" aria-live="polite">{toast}</p>}

      <section className="bhpos-kpi-grid">
        <article className="bhpos-kpi-card is-anchor">
          <div className="bhpos-kpi-top">
            <span className="bhpos-kpi-label">Inventory SKUs</span>
            <span className="bhpos-badge bhpos-badge-sage-clean">Cloud Synced</span>
          </div>
          <p className="bhpos-kpi-val bhpos-tabular">{plural(metrics.stockItems.length, 'item')}</p>
          <p className="bhpos-kpi-foot"><span>Total value {money(metrics.totalInventoryValue)}</span></p>
        </article>

        <article className="bhpos-kpi-card">
          <div className="bhpos-kpi-top">
            <span className="bhpos-kpi-label">Low Stock Alerts</span>
            <span className={`bhpos-badge ${metrics.lowStockItems.length > 0 ? 'bhpos-badge-crimson' : 'bhpos-badge-sage'}`}>
              {metrics.lowStockItems.length > 0 ? 'Reorder' : 'OK'}
            </span>
          </div>
          <p className="bhpos-kpi-val bhpos-tabular">{plural(metrics.lowStockItems.length, 'alert')}</p>
          <p className="bhpos-kpi-foot"><span>At or below minimum level</span></p>
        </article>

        <article className="bhpos-kpi-card">
          <div className="bhpos-kpi-top">
            <span className="bhpos-kpi-label">Stock In (Deliveries)</span>
            <span className="bhpos-badge bhpos-badge-sage">+ Restock</span>
          </div>
          <p className="bhpos-kpi-val bhpos-tabular">{plural(metrics.stockInToday, 'log')}</p>
          <p className="bhpos-kpi-foot"><span>Spend: {money(metrics.stockSpendTotal)}</span></p>
        </article>

        <article className="bhpos-kpi-card">
          <div className="bhpos-kpi-top">
            <span className="bhpos-kpi-label">Stock Out (Usage)</span>
            <span className="bhpos-badge bhpos-badge-brass">− Usage</span>
          </div>
          <p className="bhpos-kpi-val bhpos-tabular">{plural(metrics.stockOutToday, 'log')}</p>
          <p className="bhpos-kpi-foot"><span>Auto-deducted by KOT + manual</span></p>
        </article>
      </section>

      <section className="bhpos-split-7-5" style={{ alignItems: 'start' }}>
        <div className="bhpos-panel">
          <div className="bhpos-panel-head">
            <div>
              <h2 className="bhpos-panel-title">Café Stock Levels</h2>
              <p className="bhpos-panel-sub">Enter a positive quantity and click + In (delivery) or − Out (usage/waste)</p>
            </div>
          </div>

          <div className="bhpos-stack">
            {filteredStock.map((item) => {
              const isOut = item.quantity <= 0;
              const isLow = !isOut && item.quantity <= item.minLevel;
              return (
                <div key={item.id} className={`bhpos-stock-row ${isOut ? 'is-out' : isLow ? 'is-low' : ''}`}>
                  <div style={{ minWidth: 200, flex: '1 1 240px' }}>
                    <div className="bhpos-stock-head-row">
                      <strong style={{ fontFamily: 'var(--pos-font-display)', fontSize: 17 }}>{item.name}</strong>
                      <span className={`bhpos-badge ${isOut ? 'bhpos-badge-crimson' : isLow ? 'bhpos-badge-brass' : 'bhpos-badge-sage'}`} style={{ flexShrink: 0 }}>
                        {isOut ? 'Out of Stock' : isLow ? 'Low Stock' : 'Healthy'}
                      </span>
                    </div>
                    <p className="bhpos-guest-sub bhpos-tabular">
                      {item.category} · Current: <strong>{item.quantity} {item.unit}</strong> (Min {item.minLevel}) · {money(item.unitCost)}/{singularUnit(item.unit)}
                    </p>
                    {qtyError[item.id] && (
                      <p className="bhpos-stock-err" role="alert">{qtyError[item.id]}</p>
                    )}
                  </div>

                  <div className="bhpos-stock-controls">
                    <input
                      id={`bhpos-stk-qty-${item.id}`}
                      name={`stockQty-${item.id}`}
                      type="number"
                      step="any"
                      min="0.1"
                      placeholder="Qty"
                      aria-label={`Quantity for ${item.name}`}
                      value={customQty[item.id] ?? ''}
                      onChange={(e) => {
                        setCustomQty((p) => ({ ...p, [item.id]: e.target.value }));
                        if (qtyError[item.id]) {
                          setQtyError((prev) => {
                            const next = { ...prev };
                            delete next[item.id];
                            return next;
                          });
                        }
                      }}
                      className="bhpos-search-input"
                      style={{ width: 72, padding: '5px 8px', fontSize: 12 }}
                    />
                    <input
                      id={`bhpos-stk-note-${item.id}`}
                      name={`stockNote-${item.id}`}
                      type="text"
                      placeholder="Supplier / note"
                      aria-label={`Note for ${item.name}`}
                      value={customNote[item.id] ?? ''}
                      onChange={(e) => setCustomNote((p) => ({ ...p, [item.id]: e.target.value }))}
                      className="bhpos-search-input"
                      style={{ width: 125, padding: '5px 8px', fontSize: 12 }}
                    />
                    <button type="button" onClick={() => handleAdjust(item, 'in')} className="bhpos-stock-btn-in">
                      + In
                    </button>
                    <button type="button" onClick={() => handleAdjust(item, 'out')} className="bhpos-stock-btn-out">
                      − Out
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <aside className="bhpos-panel-dark">
            <div className="bhpos-panel-head">
              <div>
                <p className="bhpos-eyebrow" style={{ color: 'var(--pos-sage)' }}>Add Inventory Item</p>
                <h2 className="bhpos-panel-title">New Stock SKU</h2>
              </div>
            </div>

            <form onSubmit={handleAddSku} style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
              <div className="bhpos-dark-field">
                <label htmlFor="bhpos-new-sku-name" className="bhpos-dark-label">SKU Name</label>
                <input
                  id="bhpos-new-sku-name"
                  name="newSkuName"
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g., Ceremonial Matcha Powder"
                  className="bhpos-dark-input"
                />
              </div>
              <div className="bhpos-form-grid-2">
                <div className="bhpos-dark-field">
                  <label htmlFor="bhpos-new-sku-cat" className="bhpos-dark-label">Category</label>
                  <select
                    id="bhpos-new-sku-cat"
                    name="newSkuCategory"
                    value={newCat}
                    onChange={(e) => setNewCat(e.target.value)}
                    className="bhpos-dark-input"
                  >
                    {STOCK_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div className="bhpos-dark-field">
                  <label htmlFor="bhpos-new-sku-unit" className="bhpos-dark-label">Unit (e.g. pcs, kg, L)</label>
                  <input
                    id="bhpos-new-sku-unit"
                    name="newSkuUnit"
                    type="text"
                    value={newUnit}
                    onChange={(e) => setNewUnit(e.target.value)}
                    placeholder="pcs, kg, L, bottle"
                    className="bhpos-dark-input"
                  />
                </div>
              </div>
              <div className="bhpos-form-grid-2">
                <div className="bhpos-dark-field">
                  <label htmlFor="bhpos-new-sku-qty" className="bhpos-dark-label">Initial Qty</label>
                  <input
                    id="bhpos-new-sku-qty"
                    name="newSkuQty"
                    type="number"
                    min="0"
                    step="any"
                    value={newQty}
                    onChange={(e) => setNewQty(e.target.value)}
                    placeholder="e.g., 10"
                    className="bhpos-dark-input"
                  />
                </div>
                <div className="bhpos-dark-field">
                  <label htmlFor="bhpos-new-sku-min" className="bhpos-dark-label">Min Alert Level</label>
                  <input
                    id="bhpos-new-sku-min"
                    name="newSkuMin"
                    type="number"
                    min="1"
                    value={newMin}
                    onChange={(e) => setNewMin(e.target.value)}
                    placeholder="e.g., 5"
                    className="bhpos-dark-input"
                  />
                </div>
              </div>
              <div className="bhpos-dark-field">
                <label htmlFor="bhpos-new-sku-cost" className="bhpos-dark-label">Unit Cost (Rs)</label>
                <input
                  id="bhpos-new-sku-cost"
                  name="newSkuCost"
                  type="number"
                  min="0"
                  value={newCost}
                  onChange={(e) => setNewCost(e.target.value)}
                  placeholder="e.g., 500"
                  className="bhpos-dark-input"
                />
              </div>
              <button type="submit" className="bhpos-dark-cta-primary">+ Add Stock Item</button>
            </form>
          </aside>

          <div className="bhpos-panel">
            <div className="bhpos-panel-head">
              <div>
                <h2 className="bhpos-panel-title">Stock In / Out History</h2>
                <p className="bhpos-panel-sub">Incoming deliveries, KOT auto-deductions &amp; voids</p>
              </div>
            </div>

            <div className="bhpos-stack" style={{ maxHeight: 340, overflowY: 'auto' }}>
              {(posState.stockLog || []).length === 0 ? (
                <div className="bhpos-empty">
                  No stock movements yet. Approve an NFC order, punch a POS order, or log a restock to see live inventory tracking!
                </div>
              ) : (
                posState.stockLog.slice(0, 25).map((log) => {
                  const isWaste = log.type === 'waste';
                  const isAuto = !isWaste && (log.type === 'auto' || log.manual === false);
                  const canUndo = (log.type === 'in' || log.type === 'out') && log.manual !== false;
                  return (
                    <div key={log.id} className="bhpos-ledger-row">
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: 13 }}>{log.itemName}</strong>
                          {isWaste && <span className="bhpos-badge bhpos-badge-crimson">VOID / WASTE</span>}
                          {isAuto && <span className="bhpos-badge bhpos-badge-linen">KOT Auto</span>}
                        </div>
                        <p className="bhpos-guest-sub">{log.actor} · {log.note} · {formatClock(log.at)}</p>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                        <div style={{ textAlign: 'right' }}>
                          <span className={log.type === 'in' ? 'bhpos-delta-in bhpos-tabular' : 'bhpos-delta-out bhpos-tabular'}>
                            {isWaste ? 'Waste' : `${log.delta > 0 ? `+${log.delta}` : log.delta} ${log.unit}`}
                          </span>
                          {!isWaste && (
                            <p className="bhpos-guest-sub bhpos-tabular" style={{ margin: 0 }}>Bal: {log.resultingQty}</p>
                          )}
                        </div>
                        {canUndo && (
                          <button
                            type="button"
                            onClick={() => handleUndoLog(log)}
                            className="bhpos-undo-btn"
                            title="Undo this manual stock entry"
                          >
                            Undo
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}

/* ==========================================================================
   SCREEN 7: MANAGER SUPERVISORY FLOOR & KITCHEN MONITOR (READ-ONLY)
   ========================================================================== */

function ManagerMonitorView({ posState, metrics }) {
  const activeKotOrders = metrics.activeKotTickets || [];

  return (
    <main className="bhpos-main">
      <div className="bhpos-page-head">
        <div>
          <h1 className="bhpos-page-title">Floor &amp; Kitchen</h1>
          <p className="bhpos-page-sub">Live table occupancy and active KOT queue (read-only)</p>
        </div>
      </div>

      <section className="bhpos-split-7-5 bhpos-split-equal">
        <div className="bhpos-panel">
          <div className="bhpos-panel-head">
            <div>
              <h2 className="bhpos-panel-title">Live Floor Status ({metrics.occupiedCount}/{posState.tables.length})</h2>
              <p className="bhpos-panel-sub">Real-time dining room overview</p>
            </div>
          </div>
          <div className="bhpos-floor-grid-4">
            {metrics.tableSummaries.map((t) => (
              <div key={t.code} className={`bhpos-table-tile state-${t.statusKey}`} style={{ cursor: 'default' }}>
                <div className="bhpos-tile-top">
                  <span className="bhpos-tile-code">{t.code}</span>
                  <span className="bhpos-tile-tag">{t.occupied ? `${t.elapsedMins}m` : 'Open'}</span>
                </div>
                <p className="bhpos-tile-total bhpos-tabular">
                  {t.occupied ? shortGuestName(t.guestName) : t.label}
                </p>
                <p className="bhpos-tile-sub">
                  {t.occupied ? (t.assignedWaiter || money(t.total)) : 'Ready to seat'}
                </p>
              </div>
            ))}
          </div>
        </div>

        <div className="bhpos-panel">
          <div className="bhpos-panel-head">
            <div>
              <h2 className="bhpos-panel-title">Active Kitchen Tickets ({activeKotOrders.length})</h2>
              <p className="bhpos-panel-sub">
                Live KOT-fired tickets in preparation
                {metrics.awaitingApprovalCount > 0
                  ? ` · ${plural(metrics.awaitingApprovalCount, 'NFC order')} awaiting Cashier ✓ OK`
                  : ''}
              </p>
            </div>
          </div>
          <div className="bhpos-stack" style={{ flex: 1 }}>
            {activeKotOrders.length === 0 ? (
              <div className="bhpos-empty">
                Kitchen KOT queue is clear — zero active tickets.
                {metrics.awaitingApprovalCount > 0 && (
                  <> ({plural(metrics.awaitingApprovalCount, 'new NFC order')} waiting at Cashier desk.)</>
                )}
              </div>
            ) : (
              activeKotOrders.map((o) => {
                const st = normalizeOrderStatus(o.orderStatus || o.status, o.stage);
                return (
                  <div key={o.id} className="bhpos-ledger-row">
                    <div style={{ minWidth: 0 }}>
                      <strong style={{ fontSize: 13 }}>
                        {o.kotNumber || o.orderNumber} · {formatTableCode(o.tableNumber)} ({o.guestName})
                      </strong>
                      <p className="bhpos-guest-sub">
                        {(o.items || []).map((i) => `${i.quantity}× ${i.name}`).join(' · ')}
                      </p>
                      <p className="bhpos-guest-sub">
                        {o.orderNumber} · Waiter: <strong>{o.assignedWaiter || 'Assigned'}</strong> · {getElapsedMinutes(o.createdAt)}m ago
                      </p>
                    </div>
                    <span className={`bhpos-badge ${st === 'READY' ? 'bhpos-badge-espresso' : 'bhpos-badge-brass'}`}>
                      {st}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </section>
    </main>
  );
}

/* ==========================================================================
   SCREEN 8: OWNER CUSTOMER CRM (REAL AUTO-POPULATED GUESTS)
   ========================================================================== */

function CustomerCrmView({ posState }) {
  const [tierFilter, setTierFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [selectedGuestId, setSelectedGuestId] = useState(null);
  const [toast, setToast] = useState('');
  const profileRef = useRef(null);

  const vipCount = posState.guests.filter((g) => (g.visits || 0) >= 5).length;
  const seatedCount = posState.guests.filter((g) => g.seatedTable != null).length;

  const filteredGuests = useMemo(() => {
    const q = query.trim().toLowerCase();
    return posState.guests.filter((g) => {
      if (tierFilter === 'vip' && (g.visits || 0) < 5) return false;
      if (tierFilter === 'seated' && g.seatedTable == null) return false;
      if (!q) return true;
      const hay = `${g.name} ${g.usualOrder} ${g.phone} ${g.seatedTable ? formatTableCode(g.seatedTable) : ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [posState.guests, tierFilter, query]);

  const selectedGuest = useMemo(
    () => posState.guests.find((g) => g.id === selectedGuestId) || filteredGuests[0] || posState.guests[0] || null,
    [posState.guests, filteredGuests, selectedGuestId]
  );

  function handleSelectGuest(guestId) {
    setSelectedGuestId(guestId);
    setToast('');
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      window.requestAnimationFrame(() => {
        profileRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    }
  }

  return (
    <main className="bhpos-main">
      <div className="bhpos-page-head">
        <div>
          <h1 className="bhpos-page-title">Customer CRM</h1>
          <p className="bhpos-page-sub">Guest visits, favourites, and lifetime spend</p>
        </div>

        <div className="bhpos-filter-group" role="group" aria-label="Guest filter">
          <button type="button" onClick={() => setTierFilter('all')} className={`bhpos-filter-pill ${tierFilter === 'all' ? 'is-active' : ''}`}>
            All Guests ({posState.guests.length})
          </button>
          <button type="button" onClick={() => setTierFilter('vip')} className={`bhpos-filter-pill ${tierFilter === 'vip' ? 'is-active' : ''}`}>
            VIP 5+ Visits ({vipCount})
          </button>
          <button type="button" onClick={() => setTierFilter('seated')} className={`bhpos-filter-pill ${tierFilter === 'seated' ? 'is-active' : ''}`}>
            Seated Now ({seatedCount})
          </button>
        </div>
      </div>

      {posState.guests.length === 0 ? (
        <div className="bhpos-panel">
          <div className="bhpos-crm-search-bar">
            <input
              id="bhpos-crm-search-empty"
              name="crmSearch"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search guest name, table, or favorite drink..."
              aria-label="Search guests by name or phone"
              className="bhpos-search-input"
            />
          </div>
          <div className="bhpos-empty">
            No guests recorded yet. As soon as guests place orders from the NFC Table Menu or Cashier terminal, their visit history, favorite items, and lifetime spend populate here automatically.
          </div>
        </div>
      ) : (
        <section className="bhpos-split-7-5">
          <div className="bhpos-panel bhpos-crm-directory">
            <div className="bhpos-crm-search-bar">
              <input
                id="bhpos-crm-search"
                name="crmSearch"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search guest name, table, or favorite drink..."
                aria-label="Search guests by name or phone"
                className="bhpos-search-input"
              />
            </div>

            <div className="bhpos-stack">
              {filteredGuests.length === 0 ? (
                <div className="bhpos-empty">
                  No guests match &ldquo;{query.trim()}&rdquo; in this filter.
                </div>
              ) : (
                filteredGuests.map((g) => {
                  const isVip = (g.visits || 0) >= 5;
                  const isSelected = selectedGuest?.id === g.id;
                  const badgeClass = g.seatedTable && isVip
                    ? 'bhpos-badge-sage'
                    : isVip
                      ? 'bhpos-badge-brass'
                      : 'bhpos-badge-ivory';
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => handleSelectGuest(g.id)}
                      className={`bhpos-guest-row ${isSelected ? 'is-selected' : ''}`}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div className="bhpos-guest-name-row">
                          <span className="bhpos-guest-name">{g.name}</span>
                          <span className={`bhpos-badge ${badgeClass}`}>
                            {isVip ? 'VIP' : 'Regular'}{g.seatedTable ? ` · ${formatTableCode(g.seatedTable)}` : ''}
                          </span>
                        </div>
                        <p className="bhpos-guest-sub">
                          {g.phone ? `${g.phone} · ` : ''}Usual: {g.usualOrder} · {plural(g.visits, 'visit')}
                        </p>
                      </div>
                      <span className="bhpos-guest-spend bhpos-tabular">{money(g.lifetimeSpend)}</span>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {selectedGuest && (
            <aside ref={profileRef} className="bhpos-panel-dark bhpos-crm-profile">
              <div className="bhpos-panel-head">
                <div>
                  <p className="bhpos-eyebrow" style={{ color: 'var(--pos-sage)' }}>
                    {selectedGuest.seatedTable ? `Seated at Table ${formatTableCode(selectedGuest.seatedTable)}` : selectedGuest.lastVisit}
                  </p>
                  <h2 className="bhpos-panel-title">{selectedGuest.name}</h2>
                  <p className="bhpos-panel-sub bhpos-tabular" style={{ fontFamily: 'var(--pos-font-mono)' }}>
                    {selectedGuest.visits} {selectedGuest.visits === 1 ? 'visit' : 'visits'} · Lifetime {money(selectedGuest.lifetimeSpend)}
                  </p>
                </div>
                <span className="bhpos-badge bhpos-badge-brass" style={{ fontSize: 12, padding: '5px 12px' }}>
                  {(selectedGuest.visits || 0) >= 10 ? 'Gold' : (selectedGuest.visits || 0) >= 5 ? 'VIP' : 'Member'}
                </span>
              </div>

              <div className="bhpos-dark-box">
                <p className="bhpos-dark-eyebrow">Usual Order</p>
                <p style={{ margin: 0, fontSize: 14, fontWeight: 700, color: 'var(--pos-on-espresso)' }}>
                  {selectedGuest.usualOrder}
                </p>
              </div>

              <div className="bhpos-dark-box">
                <p className="bhpos-dark-eyebrow">Hospitality Notes</p>
                <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.55, color: 'var(--pos-espresso-muted)' }}>
                  {selectedGuest.note}
                </p>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 4 }}>
                <button
                  type="button"
                  disabled={!selectedGuest.seatedTable}
                  onClick={() => {
                    if (!selectedGuest.seatedTable) return;
                    sendCompToGuest(selectedGuest.id);
                    setToast(`Complimentary pastry sent to ${selectedGuest.name} at ${formatTableCode(selectedGuest.seatedTable)}.`);
                  }}
                  className="bhpos-dark-cta-primary"
                >
                  Send Complimentary Pastry
                </button>
                <button
                  type="button"
                  disabled={!selectedGuest.seatedTable}
                  onClick={() => {
                    if (!selectedGuest.seatedTable) return;
                    const willActivate = !selectedGuest.vipDiscountActive;
                    applyVipDiscountToGuest(selectedGuest.id);
                    setToast(
                      willActivate
                        ? `10% VIP discount applied to ${selectedGuest.name}'s ${formatTableCode(selectedGuest.seatedTable)} tab.`
                        : `10% VIP discount removed from ${selectedGuest.name}'s ${formatTableCode(selectedGuest.seatedTable)} tab.`
                    );
                  }}
                  className="bhpos-dark-cta-secondary"
                >
                  {selectedGuest.vipDiscountActive ? 'Remove 10% VIP Table Discount ✓' : 'Apply 10% VIP Table Discount'}
                </button>
                {!selectedGuest.seatedTable && (
                  <p style={{ margin: 0, fontSize: 11.5, color: 'var(--pos-espresso-muted)' }}>
                    Table comp &amp; VIP tab discounts require an actively seated dine-in table.
                  </p>
                )}
              </div>

              <p className="bhpos-dark-toast" aria-live="polite">{toast}</p>
            </aside>
          )}
        </section>
      )}
    </main>
  );
}

/* ==========================================================================
   MANAGER & OWNER LIVE TABLE RESERVATIONS PANEL (ADD / EDIT / SEAT / CANCEL)
   ========================================================================== */

const STAFF_RESERVATION_SLOTS = [
  '10:00 AM',
  '12:00 PM',
  '02:00 PM',
  '04:00 PM',
  '06:00 PM',
  '07:30 PM',
  '09:00 PM',
  '10:30 PM',
];

const STAFF_RESERVATION_ZONES = ['Any Spot', 'Window', 'Indoor', 'Patio'];

function ReservationsManagerView({ posState, user }) {
  const today = localDateString();
  const reservations = useMemo(
    () => (Array.isArray(posState?.reservations) ? posState.reservations : []),
    [posState?.reservations],
  );

  const [statusFilter, setStatusFilter] = useState('all'); // all | confirmed | seated | completed | cancelled
  const [dateFilter, setDateFilter] = useState('');
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingCode, setEditingCode] = useState('');
  const [guestName, setGuestName] = useState('');
  const [phone, setPhone] = useState('');
  const [date, setDate] = useState(today);
  const [time, setTime] = useState('07:30 PM');
  const [guestsCount, setGuestsCount] = useState('2');
  const [zone, setZone] = useState('Any Spot');
  const [tableCode, setTableCode] = useState('');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState('');
  const [toast, setToast] = useState('');

  const kpis = useMemo(() => {
    const confirmed = reservations.filter((r) => (r.status || 'confirmed') === 'confirmed');
    const seated = reservations.filter((r) => r.status === 'seated');
    const cancelled = reservations.filter((r) => r.status === 'cancelled');
    const active = [...confirmed, ...seated];
    const todayActive = active.filter((r) => r.date === today);
    const expectedGuests = active.reduce((sum, r) => sum + (Number(r.guestsCount) || Number(String(r.guests || '').match(/\d+/)?.[0]) || 2), 0);
    return {
      activeCount: active.length,
      confirmedCount: confirmed.length,
      seatedCount: seated.length,
      todayCount: todayActive.length,
      expectedGuests,
      cancelledCount: cancelled.length,
    };
  }, [reservations, today]);

  const filteredReservations = useMemo(() => {
    const q = search.trim().toLowerCase();
    return reservations.filter((r) => {
      const st = String(r.status || 'confirmed').toLowerCase();
      if (statusFilter !== 'all' && st !== statusFilter) return false;
      if (dateFilter && String(r.date || '') !== dateFilter) return false;
      if (!q) return true;
      const hay = `${r.code} ${r.guestName} ${r.phone} ${r.date} ${r.time} ${r.zone} ${r.tableCode || ''} ${r.preferredTable || ''} ${r.note || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [reservations, statusFilter, dateFilter, search]);

  function resetForm() {
    setEditingCode('');
    setGuestName('');
    setPhone('');
    setDate(today);
    setTime('07:30 PM');
    setGuestsCount('2');
    setZone('Any Spot');
    setTableCode('');
    setNote('');
    setFormError('');
  }

  function openNewBookingForm() {
    resetForm();
    setShowForm(true);
  }

  function openEditBookingForm(booking) {
    setEditingCode(booking.code);
    setGuestName(booking.guestName || '');
    setPhone(booking.phone || '');
    setDate(booking.date || today);
    setTime(booking.time || '07:30 PM');
    const gm = String(booking.guestsCount || booking.guests || '2').match(/\d+/);
    setGuestsCount(gm ? gm[0] : '2');
    setZone(booking.zone || 'Any Spot');
    setTableCode(booking.tableCode || '');
    setNote(booking.note || '');
    setFormError('');
    setShowForm(true);
  }

  function handleSaveBooking(e) {
    e.preventDefault();
    const cleanName = guestName.trim();
    const cleanPhone = phone.trim();
    if (cleanName.length < 2) {
      setFormError('Please enter guest name (at least 2 characters).');
      return;
    }
    if (cleanPhone.replace(/\D/g, '').length < 7) {
      setFormError('Please enter a valid phone number (at least 7 digits).');
      return;
    }
    if (!date) {
      setFormError('Please pick a booking date.');
      return;
    }

    const conflict = findReservationConflict(reservations, {
      date,
      time,
      tableCode,
      excludeCode: editingCode,
    });
    if (conflict.conflict) {
      setFormError(conflict.message);
      return;
    }

    const assignedTable = conflict.assignedTable || tableCode || 'T1';
    const countNum = Number(guestsCount) || 2;
    const payload = {
      code: editingCode || `BH-${Math.floor(1000 + Math.random() * 9000)}`,
      guestName: cleanName,
      phone: cleanPhone,
      date,
      time,
      guestsCount: countNum,
      guests: countNum === 1 ? '1 guest' : `${countNum} guests`,
      zone,
      tableCode: assignedTable,
      preferredTable: assignedTable,
      note: note.trim(),
    };

    if (editingCode) {
      updateStaffReservation(payload);
      setToast(`Updated reservation ${payload.code} (${assignedTable} · ${date} ${time}).`);
    } else {
      createStaffReservation(payload);
      setToast(`Created reservation ${payload.code} for ${cleanName} (${assignedTable} · ${date} ${time}).`);
    }
    resetForm();
    setShowForm(false);
  }

  function handleSeat(booking) {
    seatStaffReservation(booking.code, booking.tableCode || '');
    setToast(`${booking.guestName} seated at ${booking.tableCode || 'assigned table'} — Live Floor updated.`);
  }

  function handleComplete(booking) {
    completeStaffReservation(booking.code);
    setToast(`Marked ${booking.code} completed — slot freed.`);
  }

  function handleCancel(booking) {
    cancelStaffReservation(booking.code);
    setToast(`Cancelled ${booking.code} — ${booking.tableCode || 'table'} is now available again.`);
  }

  function badgeClassForStatus(st) {
    switch (String(st || 'confirmed').toLowerCase()) {
      case 'seated': return 'bhpos-badge-brass';
      case 'completed': return 'bhpos-badge-espresso';
      case 'cancelled': return 'bhpos-badge-crimson';
      default: return 'bhpos-badge-sage';
    }
  }

  return (
    <main className="bhpos-main">
      <div className="bhpos-page-head">
        <div>
          <h1 className="bhpos-page-title">Table Reservations</h1>
          <p className="bhpos-page-sub">
            Live synced customer &amp; phone bookings ({user?.label || 'Manager'} Control) — prevent double-booking, seat arrivals onto Live Floor, edit, or cancel
          </p>
        </div>

        <div className="bhpos-head-meta">
          <button
            type="button"
            onClick={() => (showForm ? (resetForm(), setShowForm(false)) : openNewBookingForm())}
            className="bhpos-btn-crimson"
          >
            {showForm ? 'Close Form' : '+ New Phone / Walk-In Booking'}
          </button>
        </div>
      </div>

      {toast && (
        <div
          role="status"
          style={{
            marginBottom: 14,
            padding: '10px 14px',
            borderRadius: 12,
            background: '#ECFDF5',
            border: '1.5px solid #6EE7B7',
            color: '#065F46',
            fontSize: 13,
            fontWeight: 700,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <span>{toast}</span>
          <button type="button" onClick={() => setToast('')} className="bhpos-btn-ivory" style={{ padding: '4px 10px', fontSize: 11.5 }}>
            Dismiss
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <section className="bhpos-kpi-grid">
        <article className="bhpos-kpi-card is-anchor">
          <div className="bhpos-kpi-top">
            <span className="bhpos-kpi-label">Active Bookings</span>
            <span className="bhpos-badge bhpos-badge-sage-clean">Live</span>
          </div>
          <p className="bhpos-kpi-val bhpos-tabular">{kpis.activeCount}</p>
          <p className="bhpos-kpi-foot"><span>{kpis.confirmedCount} confirmed · {kpis.seatedCount} seated now</span></p>
        </article>

        <article className="bhpos-kpi-card">
          <div className="bhpos-kpi-top">
            <span className="bhpos-kpi-label">Today&rsquo;s Arrivals</span>
            <span className="bhpos-badge bhpos-badge-brass">{today}</span>
          </div>
          <p className="bhpos-kpi-val bhpos-tabular">{kpis.todayCount}</p>
          <p className="bhpos-kpi-foot"><span>Scheduled for today</span></p>
        </article>

        <article className="bhpos-kpi-card">
          <div className="bhpos-kpi-top">
            <span className="bhpos-kpi-label">Expected Covers</span>
            <span className="bhpos-badge bhpos-badge-linen">Guests</span>
          </div>
          <p className="bhpos-kpi-val bhpos-tabular">{kpis.expectedGuests}</p>
          <p className="bhpos-kpi-foot"><span>Across active table bookings</span></p>
        </article>

        <article className="bhpos-kpi-card">
          <div className="bhpos-kpi-top">
            <span className="bhpos-kpi-label">Cancelled / Freed</span>
            <span className="bhpos-badge bhpos-badge-espresso">Total {reservations.length}</span>
          </div>
          <p className="bhpos-kpi-val bhpos-tabular">{kpis.cancelledCount}</p>
          <p className="bhpos-kpi-foot"><span>Released back to open floorplan</span></p>
        </article>
      </section>

      {/* Add / Edit Staff Reservation Form */}
      {showForm && (
        <section className="bhpos-panel" style={{ marginBottom: 18 }}>
          <div className="bhpos-panel-head">
            <div>
              <h2 className="bhpos-panel-title">
                {editingCode ? `Edit Reservation ${editingCode}` : 'Create Staff Table Reservation'}
              </h2>
              <p className="bhpos-panel-sub">
                Enforces automatic slot conflict protection across all 12 tables and syncs immediately to Neon Postgres &amp; customer `/reserve`
              </p>
            </div>
          </div>

          {formError && (
            <div
              role="alert"
              style={{
                marginBottom: 12,
                padding: '9px 12px',
                borderRadius: 10,
                background: '#FEF2F2',
                border: '1.5px solid #FCA5A5',
                color: '#991B1B',
                fontSize: 13,
                fontWeight: 700,
              }}
            >
              {formError}
            </div>
          )}

          <form
            onSubmit={handleSaveBooking}
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
              gap: 12,
              alignItems: 'end',
            }}
          >
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 700 }}>
              Guest Name *
              <input
                type="text"
                required
                value={guestName}
                onChange={(e) => { setGuestName(e.target.value); setFormError(''); }}
                placeholder="Ali Raza"
                className="bhpos-checks-search"
                style={{ width: '100%' }}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 700 }}>
              Phone Number *
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => { setPhone(e.target.value); setFormError(''); }}
                placeholder="+92 300 1234567"
                className="bhpos-checks-search"
                style={{ width: '100%' }}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 700 }}>
              Date *
              <input
                type="date"
                required
                value={date}
                onChange={(e) => { setDate(e.target.value); setFormError(''); }}
                className="bhpos-checks-search"
                style={{ width: '100%' }}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 700 }}>
              Time Slot *
              <select
                value={time}
                onChange={(e) => { setTime(e.target.value); setFormError(''); }}
                className="bhpos-checks-search"
                style={{ width: '100%' }}
              >
                {STAFF_RESERVATION_SLOTS.map((slot) => (
                  <option key={slot} value={slot}>{slot}</option>
                ))}
              </select>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 700 }}>
              Guests
              <select
                value={guestsCount}
                onChange={(e) => setGuestsCount(e.target.value)}
                className="bhpos-checks-search"
                style={{ width: '100%' }}
              >
                {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => (
                  <option key={n} value={String(n)}>{n} {n === 1 ? 'guest' : 'guests'}</option>
                ))}
              </select>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 700 }}>
              Zone
              <select
                value={zone}
                onChange={(e) => setZone(e.target.value)}
                className="bhpos-checks-search"
                style={{ width: '100%' }}
              >
                {STAFF_RESERVATION_ZONES.map((z) => (
                  <option key={z} value={z}>{z}</option>
                ))}
              </select>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 700 }}>
              Table Assignment
              <select
                value={tableCode}
                onChange={(e) => { setTableCode(e.target.value); setFormError(''); }}
                className="bhpos-checks-search"
                style={{ width: '100%' }}
              >
                <option value="">Auto-assign open table</option>
                {TABLE_LAYOUT.map((t) => (
                  <option key={t.tableNumber} value={`T${t.tableNumber}`}>
                    T{t.tableNumber} · {t.label}
                  </option>
                ))}
              </select>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 700 }}>
              Notes (optional)
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Highchair, birthday, window…"
                className="bhpos-checks-search"
                style={{ width: '100%' }}
              />
            </label>

            <div style={{ display: 'flex', gap: 8 }}>
              <button type="submit" className="bhpos-btn-crimson" style={{ flex: 1 }}>
                {editingCode ? 'Save Changes' : 'Confirm Booking'}
              </button>
              <button
                type="button"
                className="bhpos-btn-ivory"
                onClick={() => { resetForm(); setShowForm(false); }}
              >
                Cancel
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Live Reservations Directory */}
      <section className="bhpos-panel">
        <div className="bhpos-panel-head bhpos-checks-head">
          <div>
            <h2 className="bhpos-panel-title">Reservation Ledger</h2>
            <p className="bhpos-panel-sub">
              Showing {filteredReservations.length} of {reservations.length} synced reservations
            </p>
          </div>

          <div className="bhpos-checks-toolbar">
            <div className="bhpos-filter-group" role="group" aria-label="Filter reservations by status">
              {[
                { id: 'all', label: `All (${reservations.length})` },
                { id: 'confirmed', label: `Confirmed (${kpis.confirmedCount})` },
                { id: 'seated', label: `Seated (${kpis.seatedCount})` },
                { id: 'completed', label: 'Completed' },
                { id: 'cancelled', label: `Cancelled (${kpis.cancelledCount})` },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setStatusFilter(f.id)}
                  className={`bhpos-filter-pill ${statusFilter === f.id ? 'is-active' : ''}`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              aria-label="Filter reservations by date"
              className="bhpos-checks-search"
              style={{ width: 150 }}
            />
            {dateFilter && (
              <button type="button" onClick={() => setDateFilter('')} className="bhpos-btn-ivory" style={{ padding: '6px 10px', fontSize: 12 }}>
                All Dates
              </button>
            )}
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search BH#, guest, phone, T#…"
              aria-label="Search reservations"
              className="bhpos-checks-search"
            />
          </div>
        </div>

        <div className="bhpos-stack">
          {reservations.length === 0 ? (
            <div className="bhpos-empty">
              No table reservations recorded yet. Guests booking on <strong>/reserve</strong> appear here automatically in real time, or click <strong>+ New Phone / Walk-In Booking</strong> above.
            </div>
          ) : filteredReservations.length === 0 ? (
            <div className="bhpos-empty">
              No reservations match your current status, date, or search filter.
            </div>
          ) : (
            <div className="bhpos-table-wrap">
              <table className="bhpos-table">
                <caption className="bhpos-table-caption">Live Synced Table Reservations</caption>
                <thead>
                  <tr>
                    <th scope="col">Code</th>
                    <th scope="col">Guest &amp; Phone</th>
                    <th scope="col">Date &amp; Slot</th>
                    <th scope="col">Table &amp; Party</th>
                    <th scope="col">Status</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredReservations.map((r) => {
                    const st = String(r.status || 'confirmed').toLowerCase();
                    return (
                      <tr key={r.code}>
                        <td>
                          <span className="bhpos-badge bhpos-badge-espresso">{r.code}</span>
                        </td>
                        <td>
                          <strong style={{ display: 'block', fontSize: 13.5 }}>{r.guestName || 'Guest'}</strong>
                          <span className="bhpos-guest-sub">{r.phone || 'No phone'}{r.note ? ` · ${r.note}` : ''}</span>
                        </td>
                        <td>
                          <strong style={{ display: 'block', fontSize: 13 }}>{r.date}</strong>
                          <span className="bhpos-guest-sub">{r.time}</span>
                        </td>
                        <td>
                          <strong style={{ display: 'block', fontSize: 13 }}>{r.tableCode || r.table || 'Auto'} · {r.zone || 'Any Spot'}</strong>
                          <span className="bhpos-guest-sub">{r.guests || `${r.guestsCount || 2} guests`}</span>
                        </td>
                        <td>
                          <span className={`bhpos-badge ${badgeClassForStatus(st)}`}>
                            {st.toUpperCase()}
                          </span>
                        </td>
                        <td>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                            {st === 'confirmed' && (
                              <button
                                type="button"
                                onClick={() => handleSeat(r)}
                                className="bhpos-btn-crimson"
                                style={{ padding: '5px 10px', fontSize: 12 }}
                              >
                                Seat Guest
                              </button>
                            )}
                            {st === 'seated' && (
                              <button
                                type="button"
                                onClick={() => handleComplete(r)}
                                className="bhpos-btn-crimson"
                                style={{ padding: '5px 10px', fontSize: 12 }}
                              >
                                Complete
                              </button>
                            )}
                            {(st === 'confirmed' || st === 'seated') && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEditBookingForm(r)}
                                  className="bhpos-btn-ivory"
                                  style={{ padding: '5px 10px', fontSize: 12 }}
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleCancel(r)}
                                  className="bhpos-btn-ivory"
                                  style={{ padding: '5px 10px', fontSize: 12, color: '#B83A2E' }}
                                >
                                  Cancel
                                </button>
                              </>
                            )}
                            {(st === 'cancelled' || st === 'completed') && (
                              <button
                                type="button"
                                onClick={() => openEditBookingForm(r)}
                                className="bhpos-btn-ivory"
                                style={{ padding: '5px 10px', fontSize: 12 }}
                              >
                                Re-book
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}

/* ==========================================================================
   ROOT PRIVATE STAFF POS & CRM TERMINAL
   ========================================================================== */

export default function StaffApp() {
  const navigate = useNavigate();
  const [user, setUser] = useState(() => readStaffSession());
  const [posState, setPosState] = useState(() => getPosState());
  const [syncStatus, setSyncStatus] = useState(() => getPosSyncStatus());
  const [syncing, setSyncing] = useState(false);
  const [activeTicket, setActiveTicket] = useState(null);
  const [alarmEnabled, setAlarmEnabled] = useState(() => {
    try {
      return localStorage.getItem('bh-pos-alarm-enabled') !== 'false';
    } catch {
      return true;
    }
  });
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [alarmSilencedUntilEvent, setAlarmSilencedUntilEvent] = useState(0);
  const alarmEnabledRef = useRef(alarmEnabled);
  const lastEventTsRef = useRef(posState.lastEvent?.at || 0);

  useEffect(() => {
    alarmEnabledRef.current = alarmEnabled;
    try {
      localStorage.setItem('bh-pos-alarm-enabled', String(alarmEnabled));
    } catch { /* ignore */ }
  }, [alarmEnabled]);

  // Unlock browser Web Audio on first user interaction so order bells never fail silently
  useEffect(() => {
    if (!user || audioUnlocked) return undefined;
    const unlock = () => {
      const ctx = ensureAudioUnlocked();
      if (ctx && ctx.state === 'running') {
        setAudioUnlocked(true);
      }
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [user, audioUnlocked]);

  useEffect(() => {
    const prevTitle = document.title;
    document.title = 'Brew House — Private POS & CRM Terminal';
    const meta = document.querySelector('meta[name="robots"]');
    const prevRobots = meta?.getAttribute('content') || '';
    if (meta) meta.setAttribute('content', 'noindex,nofollow');
    return () => {
      document.title = prevTitle;
      if (meta) meta.setAttribute('content', prevRobots || 'index,follow');
    };
  }, []);

  useEffect(() => {
    if (!user) return undefined;
    let active = true;
    // Verify restored session against server so forged/expired sessionStorage cannot access POS
    api('/api/auth/me', {
      headers: user?.token ? { Authorization: `Bearer ${user.token}` } : {},
    }).catch((err) => {
      if (active && err?.status === 401) {
        writeStaffSession(null);
        setUser(null);
      }
    });
    const stopCloud = startPosCloudSync(2500);
    const unsub = subscribePos((next, meta) => {
      setPosState(next);
      if (meta) setSyncStatus(meta);
      const ev = next.lastEvent;
      if (ev && ev.at > lastEventTsRef.current) {
        lastEventTsRef.current = ev.at;
        if (ev.type === 'new_order' || ev.type === 'waiter_call' || ev.type === 'bill_request') {
          setAlarmSilencedUntilEvent(0);
          if (alarmEnabledRef.current) {
            const played = playNewOrderChime(ev.type);
            if (played) setAudioUnlocked(true);
          }
        }
      }
    });
    return () => {
      active = false;
      stopCloud();
      unsub();
    };
  }, [user]);

  const metrics = useMemo(() => getComputedPosMetrics(posState), [posState]);
  const pendingAlarmCount = (metrics.awaitingApprovalCount || 0) + (metrics.alertCount || 0);
  const isAlarmRinging = Boolean(
    user
    && pendingAlarmCount > 0
    && alarmSilencedUntilEvent < (posState.lastEvent?.at || 1)
  );

  // Repeat audible order bell every 8s while unacknowledged NFC orders or waiter/bill calls wait
  useEffect(() => {
    if (!isAlarmRinging || !alarmEnabled) return undefined;
    const kind = metrics.awaitingApprovalCount > 0 ? 'new_order' : 'waiter_call';
    const intervalId = window.setInterval(() => {
      if (alarmEnabledRef.current) {
        const played = playNewOrderChime(kind);
        if (played) setAudioUnlocked(true);
      }
    }, 8000);
    return () => window.clearInterval(intervalId);
  }, [isAlarmRinging, alarmEnabled, metrics.awaitingApprovalCount]);

  // Flash browser tab title when new orders or table calls are waiting
  useEffect(() => {
    if (!user) return undefined;
    if (pendingAlarmCount > 0) {
      document.title = `(${pendingAlarmCount}) NEW ORDER — Brew House POS`;
    } else {
      document.title = 'Brew House — Private POS & CRM Terminal';
    }
    return undefined;
  }, [user, pendingAlarmCount]);

  function handleToggleAlarm() {
    if (alarmEnabled && !audioUnlocked) {
      const ctx = ensureAudioUnlocked();
      if (ctx) {
        ctx.resume?.().then(() => {
          setAudioUnlocked(true);
          playNewOrderChime('new_order');
        }).catch(() => {});
      }
      return;
    }
    const next = !alarmEnabled;
    setAlarmEnabled(next);
    if (next) {
      const ctx = ensureAudioUnlocked();
      if (ctx) {
        ctx.resume?.().then(() => {
          setAudioUnlocked(true);
          playNewOrderChime('new_order');
        }).catch(() => {});
      }
    }
  }

  async function handleManualSync() {
    setSyncing(true);
    try {
      const fresh = await syncPosFromCloud({ force: true });
      setPosState(fresh);
      setSyncStatus(getPosSyncStatus());
    } catch {
      setSyncStatus(getPosSyncStatus());
    } finally {
      window.setTimeout(() => setSyncing(false), 350);
    }
  }

  function handleSignedIn(sessionUser) {
    setUser(sessionUser);
    navigate(sessionUser.defaultRoute || PORTAL_BASE, { replace: true });
  }

  function handleSignOut() {
    api('/api/auth/logout', { method: 'POST' }).catch(() => {});
    writeStaffSession(null);
    setUser(null);
    navigate(PORTAL_BASE, { replace: true });
  }

  if (!user) {
    return <StaffSignIn onSignedIn={handleSignedIn} />;
  }

  const role = user.role;
  const fallbackRoute =
    role === 'manager'
      ? `${PORTAL_BASE}/stock`
      : role === 'cashier'
        ? `${PORTAL_BASE}/pos`
        : PORTAL_BASE;

  return (
    <div className="bhpos-root bhpos-bistro-grid">
      <div className="bhpos-shell">
        <PosTopBar
          user={user}
          metrics={metrics}
          syncStatus={syncStatus}
          syncing={syncing}
          alarmEnabled={alarmEnabled}
          audioUnlocked={audioUnlocked}
          onToggleAlarm={handleToggleAlarm}
          onManualSync={handleManualSync}
          onSignOut={handleSignOut}
        />

        {pendingAlarmCount > 0 && (
          <div
            className={`bhpos-alarm-banner ${isAlarmRinging ? 'is-ringing' : ''}`}
            role="alert"
            aria-live="assertive"
          >
            <div className="bhpos-alarm-banner-inner">
              <div className="bhpos-alarm-banner-copy">
                <span className="bhpos-alarm-pulse" aria-hidden="true" />
                <strong>
                  {metrics.awaitingApprovalCount > 0
                    ? `${plural(metrics.awaitingApprovalCount, 'New NFC Order')} Awaiting Approval`
                    : `${plural(metrics.alertCount, 'Table Alert')} Needs Attention`}
                </strong>
                {metrics.awaitingApprovalCount > 0 && metrics.alertCount > 0 && (
                  <span className="bhpos-alarm-meta">
                    · {plural(metrics.alertCount, 'table alert')}
                  </span>
                )}
              </div>
              <div className="bhpos-alarm-banner-actions">
                <button
                  type="button"
                  onClick={() => navigate(role === 'cashier' ? `${PORTAL_BASE}/pos` : `${PORTAL_BASE}/monitor`)}
                  className="bhpos-alarm-cta"
                >
                  {role === 'cashier' ? 'Review Orders →' : 'View Live Floor →'}
                </button>
                {isAlarmRinging && (
                  <button
                    type="button"
                    onClick={() => setAlarmSilencedUntilEvent(posState.lastEvent?.at || Date.now())}
                    className="bhpos-alarm-silence"
                  >
                    Silence
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        <Routes>
          <Route
            index
            element={
              role === 'owner'
                ? <OwnerOverviewView posState={posState} metrics={metrics} />
                : <Navigate to={fallbackRoute} replace />
            }
          />
          <Route
            path="overview"
            element={
              role === 'owner'
                ? <OwnerOverviewView posState={posState} metrics={metrics} />
                : <Navigate to={fallbackRoute} replace />
            }
          />
          <Route
            path="cashflow"
            element={
              role === 'owner'
                ? <OwnerCashFlowView posState={posState} metrics={metrics} onPrintTicket={setActiveTicket} />
                : <Navigate to={fallbackRoute} replace />
            }
          />
          <Route
            path="pos"
            element={
              role === 'cashier'
                ? <UnifiedPosCounterView posState={posState} metrics={metrics} user={user} onPrintTicket={setActiveTicket} />
                : <Navigate to={`${PORTAL_BASE}/monitor`} replace />
            }
          />
          {/* Backwards-compatible redirects from old /floor and /orders routes */}
          <Route path="floor" element={<Navigate to={role === 'cashier' ? `${PORTAL_BASE}/pos` : `${PORTAL_BASE}/monitor`} replace />} />
          <Route path="orders" element={<Navigate to={role === 'cashier' ? `${PORTAL_BASE}/pos` : `${PORTAL_BASE}/monitor`} replace />} />
          <Route
            path="checks"
            element={
              role === 'cashier' || role === 'owner'
                ? <CashierChecksDrawerView posState={posState} metrics={metrics} onPrintTicket={setActiveTicket} />
                : <Navigate to={fallbackRoute} replace />
            }
          />
          <Route
            path="stock"
            element={
              role === 'owner' || role === 'manager'
                ? <StockControlView posState={posState} metrics={metrics} user={user} />
                : <Navigate to={fallbackRoute} replace />
            }
          />
          <Route
            path="reservations"
            element={
              role === 'owner' || role === 'manager' || role === 'cashier'
                ? <ReservationsManagerView posState={posState} user={user} />
                : <Navigate to={fallbackRoute} replace />
            }
          />
          <Route
            path="monitor"
            element={
              role === 'manager' || role === 'owner'
                ? <ManagerMonitorView posState={posState} metrics={metrics} />
                : <Navigate to={fallbackRoute} replace />
            }
          />
          <Route
            path="crm"
            element={
              role === 'owner'
                ? <CustomerCrmView posState={posState} />
                : <Navigate to={fallbackRoute} replace />
            }
          />
          <Route path="*" element={<Navigate to={fallbackRoute} replace />} />
        </Routes>

        <ThermalTicketModal ticket={activeTicket} onClose={() => setActiveTicket(null)} />
      </div>
    </div>
  );
}
