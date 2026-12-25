import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api } from './lib/api.js';
import { money } from './lib/constants.js';
import { buildFallbackMenu } from './lib/defaultMenu.js';
import {
  SHIFT_WAITERS,
  addNewStockItem,
  adjustStockItem,
  advancePosOrderStage,
  applyVipDiscountToGuest,
  approveOrderByCashier,
  assignWaiterToOrder,
  cancelPosOrder,
  clearShiftData,
  dispatchTableBarista,
  formatTableCode,
  getComputedPosMetrics,
  getElapsedMinutes,
  getPosState,
  getPosSyncStatus,
  gstRateForPayment,
  normalizeOrderStatus,
  punchCashierOrder,
  sendCompToGuest,
  sendDigitalReceipt,
  settlePosTable,
  startPosCloudSync,
  subscribePos,
  syncPosFromCloud,
  togglePinOrder,
  undoStockLogEntry,
} from './lib/posStore.js';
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

function playNewOrderChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedChimeCtx || sharedChimeCtx.state === 'closed') {
      sharedChimeCtx = new AudioCtx();
    }
    if (sharedChimeCtx.state === 'suspended') {
      sharedChimeCtx.resume().catch(() => {});
    }
    const ctx = sharedChimeCtx;
    const now = ctx.currentTime;
    [659.25, 880].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.11);
      gain.gain.setValueAtTime(0.001, now + i * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.08, now + i * 0.11 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.11 + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.11);
      osc.stop(now + i * 0.11 + 0.26);
    });
  } catch { /* ignore */ }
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
      tag: 'Stock & Floor',
      email: 'manager@brewhouse.local',
      desc: 'Controls Stock In/Out, Low-Stock Reorders & SKUs, and monitors Kitchen/Floor speed.',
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
    setStatusMsg(`${card.role} selected — enter your ${card.role.toLowerCase()} password to continue.`);
  }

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
        <main className="bhpos-login-card">
          <aside className="bhpos-login-brand">
            <div className="bhpos-login-brand-top">
              <div className="bhpos-brand-row">
                <div className="bhpos-brand-lockup">
                  <div className="bhpos-monogram-lg">BH</div>
                  <div>
                    <p className="bhpos-brand-name">Brew House</p>
                    <p className="bhpos-brand-loc">MM Alam Road · Cloud POS</p>
                  </div>
                </div>
                <span className="bhpos-live-pill">
                  <span className="bhpos-live-dot" aria-hidden="true" />
                  Cloud Live
                </span>
              </div>

              <div>
                <h2 className="bhpos-login-tagline">Clear roles. Live cloud orders.</h2>
                <p className="bhpos-login-desc">
                  Phone NFC orders sync straight to the Cashier counter in real time — every role has one clear job:
                </p>

                <div className="bhpos-org-chain" aria-label="Café hierarchy">
                  <div className={`bhpos-org-tier ${selectedRole === 'Owner' ? 'is-highlighted' : ''}`}>
                    <span className="bhpos-org-num">1</span>
                    <div>
                      <strong>Owner (Top Executive)</strong>
                      <span>Audits Cashier Cash Flow, Manager Stock Spend, Guest CRM &amp; Shift Reset.</span>
                    </div>
                  </div>
                  <div className={`bhpos-org-tier ${selectedRole === 'Manager' ? 'is-highlighted' : ''}`}>
                    <span className="bhpos-org-num">2</span>
                    <div>
                      <strong>Manager (Stock &amp; Floor Supervisor)</strong>
                      <span>Manages Stock In/Out, Low-Stock Reorders &amp; supervises Kitchen load.</span>
                    </div>
                  </div>
                  <div className={`bhpos-org-tier ${selectedRole === 'Cashier' ? 'is-highlighted' : ''}`}>
                    <span className="bhpos-org-num">3</span>
                    <div>
                      <strong>Cashier (Live POS, KOT &amp; Guest Check GC)</strong>
                      <span>Receives NFC orders, Punches counter orders, prints KOT &amp; GC, settles Cash/Card/QR.</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="bhpos-login-stats">
              <div>
                <p className="bhpos-login-stat-label">Access Control</p>
                <p className="bhpos-login-stat-val bhpos-text-sage">
                  3 Staff Roles
                </p>
              </div>
              <div>
                <p className="bhpos-login-stat-label">Order Sync</p>
                <p className="bhpos-login-stat-val bhpos-text-cream">
                  Real-time
                </p>
              </div>
              <div>
                <p className="bhpos-login-stat-label">Tax Rules</p>
                <p className="bhpos-login-stat-val bhpos-text-brass">
                  PRA 16% / 5%
                </p>
              </div>
            </div>
          </aside>

          <section className="bhpos-login-form-pane bhpos-bistro-grid-fine">
            <div>
              <div className="bhpos-login-head">
                <p className="bhpos-eyebrow">Brew House Private POS &amp; CRM</p>
                <h1 className="bhpos-login-title">Staff sign in</h1>
                <p className="bhpos-login-sub">
                  Pick your role below and sign in to open your focused terminal.
                </p>
              </div>

              <div className="bhpos-role-box" style={{ borderTop: 0, paddingTop: 0, marginTop: 14 }}>
                <div className="bhpos-role-head">
                  <p className="bhpos-role-hint">1. Select your role:</p>
                  <span className="bhpos-role-selected">{selectedRole} selected</span>
                </div>

                <div className="bhpos-role-grid" role="group" aria-label="Select staff role">
                  {roleCards.map((card) => (
                    <button
                      key={card.role}
                      type="button"
                      onClick={() => selectQuickRole(card)}
                      className={`bhpos-role-btn ${selectedRole === card.role ? 'is-active' : ''}`}
                    >
                      <span>{card.role}</span>
                      <span className="bhpos-role-tag">{card.tag}</span>
                    </button>
                  ))}
                </div>
              </div>

              <form onSubmit={handleSubmit} className="bhpos-form">
                <div className="bhpos-field">
                  <label htmlFor="bhpos-email" className="bhpos-label">2. Staff Email</label>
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
                    <label htmlFor="bhpos-password" className="bhpos-label">3. Password</label>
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
                    placeholder="Enter your staff password"
                    autoComplete="current-password"
                    required
                    className="bhpos-input"
                  />
                </div>

                <button type="submit" disabled={busy} className="bhpos-submit-btn">
                  {busy ? 'Verifying…' : `Open ${selectedRole} Terminal →`}
                </button>
              </form>

              <p className="bhpos-status-line" aria-live="polite">{statusMsg}</p>
            </div>

            <div className="bhpos-login-footer">
              <span className="bhpos-role-hint" style={{ fontFamily: 'var(--pos-font-mono)', fontSize: 11 }}>
                Private Internal Terminal · Cross-Device Cloud Sync Enabled
              </span>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}

/* ==========================================================================
   SHARED CRIMSON TOP BAR (CLEAN ROLE-SCOPED NAVIGATION + LIVE CLOUD SYNC)
   ========================================================================== */

function PosTopBar({ user, metrics, syncStatus, syncing, onManualSync, onSignOut }) {
  const location = useLocation();
  const path = location.pathname;
  const role = user?.role || 'cashier';

  const navByRole = {
    owner: [
      { to: PORTAL_BASE, label: 'Owner Command', match: (p) => p === PORTAL_BASE || p === `${PORTAL_BASE}/` || p === `${PORTAL_BASE}/overview` },
      { to: `${PORTAL_BASE}/cashflow`, label: 'Cash Flow & GC', match: (p) => p.startsWith(`${PORTAL_BASE}/cashflow`) },
      { to: `${PORTAL_BASE}/pos`, label: 'Live POS', badge: metrics.activeKitchenOrders.length || metrics.alertCount || null, match: (p) => p.startsWith(`${PORTAL_BASE}/pos`) || p.startsWith(`${PORTAL_BASE}/floor`) || p.startsWith(`${PORTAL_BASE}/orders`) },
      { to: `${PORTAL_BASE}/stock`, label: 'Stock Audit', badge: metrics.lowStockItems.length || null, match: (p) => p.startsWith(`${PORTAL_BASE}/stock`) },
      { to: `${PORTAL_BASE}/crm`, label: 'CRM', match: (p) => p.startsWith(`${PORTAL_BASE}/crm`) },
    ],
    manager: [
      { to: `${PORTAL_BASE}/stock`, label: 'Stock Control', badge: metrics.lowStockItems.length || null, match: (p) => p.startsWith(`${PORTAL_BASE}/stock`) },
      { to: `${PORTAL_BASE}/monitor`, label: 'Floor & Kitchen Monitor', badge: metrics.activeKitchenOrders.length || null, match: (p) => p.startsWith(`${PORTAL_BASE}/monitor`) },
    ],
    cashier: [
      { to: `${PORTAL_BASE}/pos`, label: 'POS Counter & Live Orders', badge: metrics.activeKitchenOrders.length || metrics.alertCount || null, match: (p) => p.startsWith(`${PORTAL_BASE}/pos`) || p.startsWith(`${PORTAL_BASE}/floor`) || p.startsWith(`${PORTAL_BASE}/orders`) },
      { to: `${PORTAL_BASE}/checks`, label: 'Guest Checks (GC) & Drawer', badge: metrics.settledChecksCount || null, match: (p) => p.startsWith(`${PORTAL_BASE}/checks`) },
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
          <div className="bhpos-monogram-sm">BH</div>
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
              <span>{item.label}</span>
              {item.badge != null && <span className="bhpos-nav-badge">{item.badge}</span>}
            </Link>
          ))}
        </nav>

        <div className="bhpos-topbar-actions">
          <button
            type="button"
            onClick={onManualSync}
            className="bhpos-sync-pill"
            title={isError && syncStatus?.lastError ? syncStatus.lastError : 'Pull latest NFC orders from cloud now'}
          >
            <span className={`bhpos-sync-dot ${isOffline || isError ? 'is-offline' : ''}`} aria-hidden="true" />
            <span>{syncing ? 'Syncing…' : isError ? 'Sync Rejected' : isOffline ? 'Local Cache' : 'Cloud Live'}</span>
          </button>

          <span className="bhpos-badge bhpos-badge-sage-clean" style={{ padding: '5px 11px', fontSize: 11 }}>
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
  const [selectedTableNum, setSelectedTableNum] = useState(5);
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

  // Menu filtering for inline Quick-Punch (covers all 9 canonical categories with zero truncation)
  const punchMenuItems = useMemo(() => {
    const q = punchSearch.trim().toLowerCase();
    const list = catalog.items || [];
    return list.filter((item) => {
      const cat = String(item.categoryName || '').toLowerCase();
      if (punchCat === 'Coffee' && !/hot coffee|milk based|specialty/i.test(cat)) return false;
      if (punchCat === 'Iced & Coolers' && !/iced|cold|cooler|shake|frappe/i.test(cat)) return false;
      if (punchCat === 'Tea & Chai' && !/tea|chai/i.test(cat)) return false;
      if (punchCat === 'Ramen' && !/ramen|asian/i.test(cat)) return false;
      if (punchCat === 'Kitchen & Burgers' && !/sandwich|burger|breakfast|side|pasta|wrap/i.test(cat)) return false;
      if (punchCat === 'Bakery' && !/bakery|pastry|dessert/i.test(cat)) return false;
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

  const isPunchPaidNow = selectedTableNum === 0 ? true : punchPaidNow;
  function handlePunchSubmit(e) {
    e.preventDefault();
    if (!punchCart.length) return;
    const effectivePaidNow = isPunchPaidNow;
    const nextState = punchCashierOrder({
      idempotencyKey: makePosIdempotencyKey(),
      tableNumber: selectedTableNum,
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
      `Punched ${newestOrder?.orderNumber || ''} (${formatTableCode(selectedTableNum)}) · ${money(effectivePaidNow ? punchTotal : punchSubtotal)} → KOT fired to Kitchen & Stock deducted!`
    );
    if (effectivePaidNow && nextState.settledChecks?.[0]) {
      setLastSettledCheck(nextState.settledChecks[0]);
    } else if (selectedTableNum > 0) {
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
      {/* Clear Role & 4-Step Operational Guide */}
      <div className="bhpos-role-banner">
        <div className="bhpos-role-banner-copy">
          <strong>
            {user?.role === 'owner'
              ? 'Owner Intervention Mode — Live POS Counter'
              : 'Cashier Front Desk — Live NFC Orders, Punching, KOT & Guest Check (GC)'}
          </strong>
          <span>
            Orders placed from any customer phone appear on the left automatically. Punch walk-in/table orders or print Guest Checks (GC) on the right.
          </span>
        </div>
        <div className="bhpos-stepper-inline" aria-label="Order workflow">
          <span className={`bhpos-stepper-node ${metrics.awaitingApprovalCount > 0 ? 'is-live' : ''}`}>1. NFC / Punch</span>
          <span className="bhpos-stepper-sep" aria-hidden="true">→</span>
          <span className="bhpos-stepper-node">2. ✓ OK &amp; KOT</span>
          <span className="bhpos-stepper-sep" aria-hidden="true">→</span>
          <span className="bhpos-stepper-node">3. Brew &amp; Serve</span>
          <span className="bhpos-stepper-sep" aria-hidden="true">→</span>
          <span className="bhpos-stepper-node">4. Print GC &amp; Pay</span>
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
                    {selectedTableNum === 0 ? 'Counter / Takeaway' : `Punch for ${formatTableCode(selectedTableNum)}`}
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
                  value={selectedTableNum}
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
                placeholder="Search espresso, iced latte, ramen, croissant..."
                className="bhpos-dark-input"
              />

              <div className="bhpos-cat-chip-row">
                {['All', 'Coffee', 'Iced & Coolers', 'Tea & Chai', 'Ramen', 'Kitchen & Burgers', 'Bakery'].map((c) => (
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
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: selectedTableNum === 0 ? 'not-allowed' : 'pointer', opacity: selectedTableNum === 0 ? 0.85 : 1 }}>
                  <input
                    id="bhpos-inline-paid"
                    name="inlinePaid"
                    type="checkbox"
                    checked={selectedTableNum === 0 ? true : punchPaidNow}
                    disabled={selectedTableNum === 0}
                    onChange={(e) => setPunchPaidNow(e.target.checked)}
                  />
                  {selectedTableNum === 0 ? 'Paid Now (Counter settles immediately)' : 'Paid Now (Generate GC)'}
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
          <p className="bhpos-eyebrow">Cashier Shift Drawer · Auto-Synced to Owner Cash Flow</p>
          <h1 className="bhpos-page-title">Guest Checks (GC) &amp; Shift Drawer</h1>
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
            <span className="bhpos-kpi-label">Settled Checks (GC)</span>
            <span className="bhpos-badge bhpos-badge-espresso">{checks.length} GCs</span>
          </div>
          <p className="bhpos-kpi-val bhpos-tabular">{money(metrics.settledCashFlow)}</p>
          <p className="bhpos-kpi-foot"><span>Total collected this shift</span></p>
        </article>
      </section>

      <section className="bhpos-panel">
        <div className="bhpos-panel-head">
          <div>
            <h2 className="bhpos-panel-title">Settled Guest Checks (GC Archive)</h2>
            <p className="bhpos-panel-sub">Click any check to view or reprint the 80mm thermal receipt</p>
          </div>
        </div>

        <div className="bhpos-stack">
          {checks.length === 0 ? (
            <div className="bhpos-empty">
              No Guest Checks (GC) settled yet this shift. Settle any table bill or punch a paid counter order to generate your first GC!
            </div>
          ) : (
            <div className="bhpos-table-wrap">
              <table className="bhpos-table">
                <caption className="bhpos-table-caption">Settled Guest Checks (GC Archive)</caption>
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
                  {checks.map((chk) => (
                    <tr key={chk.id}>
                      <td>
                        <span className="bhpos-badge bhpos-badge-espresso">{chk.checkNumber}</span>
                      </td>
                      <td>
                        <strong style={{ fontSize: 13.5 }}>{chk.tableCode} · {chk.guestName}</strong>
                      </td>
                      <td>
                        <span className={`bhpos-badge ${chk.voided ? 'bhpos-badge-crimson' : 'bhpos-badge-sage'}`}>
                          {chk.voided ? 'VOIDED' : chk.paymentMethod}
                        </span>
                      </td>
                      <td className="bhpos-guest-sub">
                        {(chk.orderNumbers || []).join(', ')} · Cashier: {chk.cashier} · Waiter: {chk.waiter} · {formatClock(chk.settledAt)}
                      </td>
                      <td>
                        <strong className="bhpos-delta-in bhpos-tabular">{money(chk.total)}</strong>
                      </td>
                      <td>
                        <button type="button" onClick={() => openCheck(chk)} className="bhpos-btn-ivory">
                          🧾 Reprint GC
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
          <p className="bhpos-eyebrow">Owner Executive Command · Supervising Manager &amp; Cashier</p>
          <h1 className="bhpos-page-title">Organization Live Pulse</h1>
        </div>

        <div className="bhpos-head-meta">
          <button type="button" onClick={() => navigate(`${PORTAL_BASE}/pos`)} className="bhpos-btn-crimson">
            Open Live POS →
          </button>
          {!confirmClear ? (
            <button type="button" onClick={() => setConfirmClear(true)} className="bhpos-btn-ivory">
              Reset Shift
            </button>
          ) : (
            <div className="bhpos-btn-row">
              <button type="button" onClick={handleClearShift} className="bhpos-btn-crimson">
                Confirm Clear All
              </button>
              <button type="button" onClick={() => setConfirmClear(false)} className="bhpos-btn-ivory">
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {toast && <p className="bhpos-toast" aria-live="polite">{toast}</p>}

      {/* 3-Department Accountability Grid — Zero Confusion Over Who Manages What */}
      <section aria-label="Department accountability" className="bhpos-dept-grid">
        <button type="button" onClick={() => navigate(`${PORTAL_BASE}/cashflow`)} className="bhpos-dept-card">
          <div className="bhpos-dept-head">
            <div>
              <p className="bhpos-eyebrow">Department 1 · Front Counter</p>
              <h2 className="bhpos-dept-title">Cashier Cash Flow</h2>
              <p className="bhpos-dept-owner">Led by Sana Tariq · POS, KOT &amp; GC</p>
            </div>
            <span className="bhpos-badge bhpos-badge-sage">Audit →</span>
          </div>
          <div className="bhpos-dept-metrics">
            <div className="bhpos-dept-stat">
              <small>Collected Today</small>
              <strong className="bhpos-tabular">{money(metrics.settledCashFlow)}</strong>
            </div>
            <div className="bhpos-dept-stat">
              <small>Open Unpaid Tabs</small>
              <strong className="bhpos-tabular">{money(metrics.openBillsTotal)}</strong>
            </div>
          </div>
          <p className="bhpos-guest-sub" style={{ margin: 0 }}>
            Cash {formatCompactRs(metrics.cashCollected)} · Card {formatCompactRs(metrics.cardCollected)} · QR {formatCompactRs(metrics.qrCollected)} · {plural(metrics.settledChecksCount, 'GC')}
          </p>
        </button>

        <button type="button" onClick={() => navigate(`${PORTAL_BASE}/stock`)} className="bhpos-dept-card">
          <div className="bhpos-dept-head">
            <div>
              <p className="bhpos-eyebrow">Department 2 · Supply &amp; Inventory</p>
              <h2 className="bhpos-dept-title">Manager Stock Control</h2>
              <p className="bhpos-dept-owner">Led by Hamza Raza · Stock In / Out</p>
            </div>
            <span className={`bhpos-badge ${metrics.lowStockItems.length > 0 ? 'bhpos-badge-crimson' : 'bhpos-badge-sage'}`}>
              {metrics.lowStockItems.length > 0 ? `${metrics.lowStockItems.length} Low` : 'Healthy'}
            </span>
          </div>
          <div className="bhpos-dept-metrics">
            <div className="bhpos-dept-stat">
              <small>Inventory Value</small>
              <strong className="bhpos-tabular">{formatCompactRs(metrics.totalInventoryValue)}</strong>
            </div>
            <div className="bhpos-dept-stat">
              <small>Restock Spend</small>
              <strong className="bhpos-tabular" style={{ color: 'var(--pos-crimson)' }}>−{formatCompactRs(metrics.stockSpendTotal)}</strong>
            </div>
          </div>
          <p className="bhpos-guest-sub" style={{ margin: 0 }}>
            {plural(metrics.stockItems.length, 'active SKU')} · {metrics.stockInToday} Stock In · {metrics.stockOutToday} Out / Auto-deducted
          </p>
        </button>

        <button type="button" onClick={() => navigate(`${PORTAL_BASE}/pos`)} className="bhpos-dept-card">
          <div className="bhpos-dept-head">
            <div>
              <p className="bhpos-eyebrow">Department 3 · Dining Floor</p>
              <h2 className="bhpos-dept-title">Live NFC Floor &amp; CRM</h2>
              <p className="bhpos-dept-owner">12 NFC Tables · Cloud Synced</p>
            </div>
            <span className="bhpos-badge bhpos-badge-brass">
              {metrics.activeKitchenOrders.length} active
            </span>
          </div>
          <div className="bhpos-dept-metrics">
            <div className="bhpos-dept-stat">
              <small>Occupied Tables</small>
              <strong className="bhpos-tabular">{metrics.occupiedCount} / {posState.tables.length}</strong>
            </div>
            <div className="bhpos-dept-stat">
              <small>Net Shift Cash</small>
              <strong className="bhpos-tabular">{formatCompactRs(metrics.netCashFlow)}</strong>
            </div>
          </div>
          <p className="bhpos-guest-sub" style={{ margin: 0 }}>
            {plural(metrics.totalOrdersCount, 'shift order')} · {plural(posState.guests.length, 'CRM guest')}
          </p>
        </button>
      </section>

      {/* Bottom Split: Recent Cash Flow Stream + Live Shift Sales Pace */}
      <section className="bhpos-split-6-6 bhpos-split-equal">
        <div className="bhpos-panel" style={{ justifyContent: 'flex-start' }}>
          <div className="bhpos-panel-head">
            <div>
              <h2 className="bhpos-panel-title">Live Cash Flow &amp; Stock Spend</h2>
              <p className="bhpos-panel-sub">Every rupee collected by Cashier or spent by Manager</p>
            </div>
            <button type="button" onClick={() => navigate(`${PORTAL_BASE}/cashflow`)} className="bhpos-btn-ivory">
              Full Audit →
            </button>
          </div>

          <div className="bhpos-stack" style={{ flex: 1 }}>
            {(posState.cashflowLog || []).length === 0 ? (
              <div className="bhpos-empty" style={{ padding: '22px 18px' }}>
                No cash flow entries yet. As soon as Cashier settles a Guest Check (GC) or Manager logs a restock, it streams here in real time.
              </div>
            ) : (
              posState.cashflowLog.slice(0, 5).map((entry) => (
                <div key={entry.id} className="bhpos-ledger-row">
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: 13 }}>{entry.tableCode} · {entry.guestName}</strong>
                      <span className={`bhpos-badge ${entry.type === 'outflow' ? 'bhpos-badge-crimson' : 'bhpos-badge-linen'}`}>
                        {entry.paymentMethod}
                      </span>
                    </div>
                    <p className="bhpos-guest-sub">
                      {entry.actor} · {entry.note} · {formatClock(entry.at)}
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

        <div className="bhpos-panel" style={{ justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
            <div>
              <h2 className="bhpos-panel-title">Live Shift Sales Pace</h2>
              <p className="bhpos-panel-sub">Real NFC phone orders &amp; Cashier-punched sales</p>
            </div>
            <span className="bhpos-ticket-table bhpos-tabular">Avg {money(metrics.avgOrderValue)} / order</span>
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
            <span>Drinks: <strong style={{ color: 'var(--pos-crimson)' }}>{metrics.drinkSharePct}%</strong></span>
            <span>Bakes &amp; Food: <strong>{metrics.bakeSharePct}%</strong></span>
            <span>Net Cash: <strong className="bhpos-tabular">{money(metrics.netCashFlow)}</strong></span>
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
          <p className="bhpos-eyebrow">Owner Financial Audit · Real-Time Cashier Drawer &amp; Stock Spend</p>
          <h1 className="bhpos-page-title">Cash Flow &amp; Guest Check Audit</h1>
        </div>

        <div className="bhpos-filter-group">
          {[
            { id: 'all', label: `All (${(posState.cashflowLog || []).length})` },
            { id: 'inflow', label: 'Cashier Inflows' },
            { id: 'cash', label: 'Cash Drawer' },
            { id: 'digital', label: 'Card & QR' },
            { id: 'outflow', label: 'Manager Stock Spend' },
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
      <div className="bhpos-role-banner">
        <div className="bhpos-role-banner-copy">
          <strong>
            {isOwner
              ? 'Owner Stock Audit — Live Inventory Valuation & Supply Ledger'
              : 'Manager Inventory Control — Stock In, Stock Out & Auto-Deduction'}
          </strong>
          <span>
            {isOwner
              ? 'Audit live inventory balances, restock spend posted to Cash Flow, and automatic KOT recipe deductions across all SKUs.'
              : 'Every KOT-approved NFC order & Cashier punch auto-deducts beans, milk, cups & bakes once. Log supplier deliveries (+ In) — purchase cost automatically posts to Owner Cash Flow.'}
          </span>
        </div>
        <div className="bhpos-static-tags" aria-label="Inventory tracking modes">
          <span className="bhpos-static-tag">+ Supplier Delivery</span>
          <span className="bhpos-static-tag">− Waste / Usage</span>
          <span className="bhpos-static-tag">Auto-Deduct on KOT</span>
        </div>
      </div>

      <div className="bhpos-page-head">
        <div>
          <p className="bhpos-eyebrow">
            {isOwner ? 'Owner Stock Audit · Supply Valuation & Spend Verification' : 'Manager Inventory Control · Incoming & Outgoing Stock'}
          </p>
          <h1 className="bhpos-page-title">
            {isOwner ? 'Owner Stock Audit' : 'Manager Inventory Control'}
          </h1>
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
      <div className="bhpos-role-banner">
        <div className="bhpos-role-banner-copy">
          <strong>Manager Supervisory Monitor (Read-Only Floor &amp; Kitchen)</strong>
          <span>
            Monitor table occupancy, waiter coverage, and kitchen KOT load. Order approval, punching &amp; bill settlement are handled exclusively by the Cashier.
          </span>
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
          <p className="bhpos-eyebrow">Guest Directory &amp; Loyalty</p>
          <h1 className="bhpos-page-title">Customer CRM</h1>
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
   ROOT PRIVATE STAFF POS & CRM TERMINAL
   ========================================================================== */

export default function StaffApp() {
  const navigate = useNavigate();
  const [user, setUser] = useState(() => readStaffSession());
  const [posState, setPosState] = useState(() => getPosState());
  const [syncStatus, setSyncStatus] = useState(() => getPosSyncStatus());
  const [syncing, setSyncing] = useState(false);
  const [activeTicket, setActiveTicket] = useState(null);
  const lastEventTsRef = useRef(posState.lastEvent?.at || 0);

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
          playNewOrderChime();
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
          onManualSync={handleManualSync}
          onSignOut={handleSignOut}
        />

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
              role === 'owner' || role === 'cashier'
                ? <UnifiedPosCounterView posState={posState} metrics={metrics} user={user} onPrintTicket={setActiveTicket} />
                : <Navigate to={fallbackRoute} replace />
            }
          />
          {/* Backwards-compatible redirects from old /floor and /orders routes */}
          <Route path="floor" element={<Navigate to={role === 'manager' ? `${PORTAL_BASE}/monitor` : `${PORTAL_BASE}/pos`} replace />} />
          <Route path="orders" element={<Navigate to={role === 'manager' ? `${PORTAL_BASE}/monitor` : `${PORTAL_BASE}/pos`} replace />} />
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
