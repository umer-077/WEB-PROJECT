import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, hasLiveSocketBackend } from './lib/api.js';
import { getSocket } from './lib/socket.js';
import { CATEGORY_NAMES, CUSTOMER_STATUSES, categoryName, idOf, localDateString, money, statusLabel } from './lib/constants.js';
import { buildCartLineKey, useCart } from './components/CartContext.jsx';
import { Button, EmptyState, Field, Loading, Modal, Notice, SelectField, TextAreaField } from './components/UI.jsx';
import { BillIcon, CoffeeBeanDoodle, CoffeeCupDoodle, CroissantDoodle, MenuFallbackDoodle, MiniCoffeeCupIcon, SaleTagIcon, SearchIcon, SparkleDoodle, WaiterIcon } from './components/Doodles.jsx';
import { AnimatePresence, motion } from 'framer-motion';
import { DoodleButton, PhotoMedallion, SectionEdge, StickerBadge } from './honeybun/Shapes.jsx';
import { HeroEntrance, Reveal, ScrollParallaxFrame, SmoothTicker, SpringCard } from './honeybun/Motion.jsx';
import { MARQUEE_ITEMS, PHOTOS, SITE_CONFIG, getLiveOpenStatus } from './honeybun/data.js';

const NFC_HERO_SLIDES = [
  { src: '/images/hero-bar.jpg', alt: 'Friends sharing specialty lattes and iced coffee at Brew House Cafe' },
  { src: '/images/hero-table.jpg', alt: 'Single-origin hand-poured coffee brewed live at Brew House Gulberg' },
  { src: '/images/hero-latte-pour.jpg', alt: 'Freshly ground house espresso ready for extraction' },
  { src: '/images/hero-croissants.jpg', alt: 'Warm artisan loaves and morning bakes fresh from the oven' },
];
import { QRCodeSVG } from 'qrcode.react';
import { resolveMenuPhoto } from './lib/coffeeImages.js';
import { DEFAULT_TIME_SLOTS, buildFallbackMenu, readLocalOrder, saveLocalOrder } from './lib/defaultMenu.js';
import { TABLE_LAYOUT, fetchPublicOrderStatus, getPosState, recordNfcOrderToPos, recordNfcServiceRequest, stageToCustomerStatus, subscribePos } from './lib/posStore.js';
import { findReservationConflict, normalizeReservationTableCode } from '../lib/posReducer.js';
import { FloatingBasketPill, LoyaltyStampCard, PrivateFeedbackBox, TableTabModal, WifiModal } from './components/CustomerExtras.jsx';
const BaristaVoiceAgent = lazy(() =>
  import('./components/BaristaVoiceAgent.jsx').then((m) => ({ default: m.BaristaVoiceAgent })),
);

function readGuestProfile() {
  try {
    const raw = JSON.parse(localStorage.getItem('brew-house-guest-profile') || 'null');
    return raw && typeof raw === 'object' ? { name: '', phone: '', email: '', ...raw } : { name: '', phone: '', email: '' };
  } catch { return { name: '', phone: '', email: '' }; }
}

function saveGuestProfile(name, phone, email = undefined) {
  try {
    const existing = readGuestProfile();
    const nextEmail = email !== undefined ? String(email || '').trim() : (existing.email || '');
    localStorage.setItem('brew-house-guest-profile', JSON.stringify({
      name: String(name || '').trim(),
      phone: String(phone || '').trim(),
      email: nextEmail,
    }));
  } catch { /* ignore */ }
}

const CUSTOMER_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

async function triggerOrderConfirmationEmail({
  to,
  customerName,
  orderId,
  orderNumber,
  tableNumber,
  items,
  subtotal,
  tax,
  total,
  paymentMethod,
}) {
  const cleanEmail = String(to || '').trim().toLowerCase();
  if (!CUSTOMER_EMAIL_RE.test(cleanEmail)) return null;
  try {
    const orderUrl = typeof window !== 'undefined'
      ? `${window.location.origin}/order/${encodeURIComponent(String(orderId || ''))}`
      : '';
    const res = await fetch('/api/send-order-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        to: cleanEmail,
        customerName,
        orderId,
        orderNumber,
        tableNumber,
        items,
        subtotal,
        tax,
        total,
        paymentMethod,
        orderUrl,
        googleReviewUrl: SITE_CONFIG.googleReviewUrl,
      }),
    });
    const data = await res.json().catch(() => null);
    if (data?.ok) {
      try {
        sessionStorage.setItem(`brew-house-email-receipt:${orderId}`, JSON.stringify(data));
      } catch { /* ignore */ }
    }
    return data;
  } catch {
    return null;
  }
}

function rememberedTable(fallback = '') {
  try {
    const value = sessionStorage.getItem('brew-house-table');
    const n = Number(value);
    if (/^\d{1,2}$/.test(value || '') && n >= 1 && n <= 12) return String(n);
  } catch { /* ignore */ }
  return fallback;
}

function rememberedTableKey(tableNumber) {
  try {
    const savedTable = sessionStorage.getItem('brew-house-table');
    const savedKey = sessionStorage.getItem('brew-house-table-key') || '';
    if (savedKey && String(savedTable) === String(tableNumber)) return savedKey;
  } catch { /* ignore */ }
  return '';
}

function persistRememberedTable(tableNumber, key = '') {
  if (!tableNumber) return;
  try {
    sessionStorage.setItem('brew-house-table', String(tableNumber));
    if (key) sessionStorage.setItem('brew-house-table-key', key);
    else sessionStorage.removeItem('brew-house-table-key');
  } catch { /* ignore */ }
}

function rememberedViaQr() {
  try { return sessionStorage.getItem('brew-house-via') === 'qr'; } catch { return false; }
}

function tableHref(tableNumber, explicitKey = '') {
  const num = tableNumber || rememberedTable();
  const key = explicitKey || (num ? rememberedTableKey(num) : '');
  const via = rememberedViaQr() ? '&via=qr' : '';
  if (num && key) return `/t/${num}?k=${encodeURIComponent(key)}${via}`;
  if (num) return `/table?table=${encodeURIComponent(String(num))}${via}`;
  return '/table';
}

function readLastOrder() {
  try {
    const raw = JSON.parse(sessionStorage.getItem('brew-house-last-order') || 'null');
    return raw && raw.id ? raw : null;
  } catch { return null; }
}

function saveLastOrder(order) {
  try { sessionStorage.setItem('brew-house-last-order', JSON.stringify(order)); } catch { /* ignore */ }
}

function MenuCardImage({ item, catLabel }) {
  const [failed, setFailed] = useState(false);
  const srcUrl = resolveMenuPhoto(item, catLabel);
  if (!srcUrl || failed) {
    return (
      <div className={`menu-image-placeholder placeholder-${Math.abs(String(item.name || '').length % 4)}`}>
        <MenuFallbackDoodle name={item.name} category={catLabel} />
      </div>
    );
  }
  return <img src={srcUrl} alt={item.name || ''} loading="lazy" onError={() => setFailed(true)} />;
}

function CustomerHeader({ tableNumber, tableKey = '', viaQr = false, basketCount = 0, cartBounce = false, activeTab = 'menu', onTab, onBasket, onSelectSignature, onCloseOverlays }) {
  const lastOrder = readLastOrder();
  const statusHref = lastOrder ? `/order/${encodeURIComponent(lastOrder.id)}${lastOrder.token ? `?token=${encodeURIComponent(lastOrder.token)}` : ''}` : '';
  const homeHref = tableHref(tableNumber, tableKey);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const tableLabel = tableNumber ? `Table ${String(tableNumber).padStart(2, '0')} · ${viaQr ? 'QR' : 'NFC'} Connected` : 'Gulberg III · Lahore';

  useEffect(() => {
    if (!drawerOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen]);

  return (
    <>
      <header className="hb-qr-header">
        <div className="hb-qr-header-inner">
          <Link className="hb-qr-brand" to="/" aria-label="Brew House Cafe home">
            <span className="hb-qr-brand-title">{SITE_CONFIG.brand}</span>
            <span className="hb-qr-brand-sub">{tableLabel}</span>
          </Link>

          <div className="hb-qr-header-actions">
            {onBasket ? (
              <button
                id="header-basket-btn"
                type="button"
                onClick={() => { setDrawerOpen(false); onBasket(); }}
                className={`hb-qr-basket-pill ${cartBounce ? 'hb-cart-bounce' : ''}`}
                aria-label={`Open basket with ${basketCount} items`}
              >
                <span>Basket</span>
                <span id="header-basket-count" className="hb-qr-basket-badge">{basketCount}</span>
              </button>
            ) : (
              <Link
                className="hb-qr-basket-pill"
                to={homeHref}
                onClick={() => setDrawerOpen(false)}
              >
                <span>Menu</span>
              </Link>
            )}

            <button
              type="button"
              className={`hb-qr-menu-btn ${drawerOpen ? 'is-open' : ''}`}
              aria-expanded={drawerOpen}
              aria-controls="hb-nfc-overlay"
              aria-label={drawerOpen ? 'Close Quick Jump Menu' : 'Open Quick Jump Menu'}
              onClick={() => {
                onCloseOverlays?.();
                setDrawerOpen((o) => !o);
              }}
            >
              {drawerOpen ? (
                <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                  <path d="M4.5 4.5l11 11M15.5 4.5l-11 11" />
                </svg>
              ) : (
                <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                  <path d="M3 5.5h14M3 10h14M3 14.5h14" />
                </svg>
              )}
            </button>
          </div>
        </div>
      </header>

      {typeof document !== 'undefined' && createPortal(
      <AnimatePresence>
        {drawerOpen && (
          <motion.div
            id="hb-nfc-overlay"
            className="hb-qj-overlay"
            role="dialog"
            aria-modal="true"
            aria-label="Brew House Quick Jump Menu"
            initial={{ y: '-100%', opacity: 0.7 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: '-100%', opacity: 0.45 }}
            transition={{ type: 'spring', duration: 0.42, bounce: 0.08 }}
          >
            <div className="hb-qj-shell">
              {/* 1. Brand Red Top Header */}
              <div className="hb-qj-head">
                <Link to="/" className="hb-qj-brand" onClick={() => setDrawerOpen(false)}>
                  <span className="hb-qj-dot" aria-hidden="true" />
                  <span className="hb-qj-brand-name">{SITE_CONFIG.brand}</span>
                </Link>

                <div className="hb-qj-head-actions">
                  {onTab ? (
                    <a
                      href="#nfc-menu-start"
                      className="hb-qj-menu-pill"
                      onClick={(e) => {
                        e.preventDefault();
                        setDrawerOpen(false);
                        onTab('menu');
                        window.setTimeout(() => {
                          document.getElementById('nfc-menu-start')?.scrollIntoView({ behavior: 'smooth' });
                        }, 80);
                      }}
                    >
                      Menu
                    </a>
                  ) : (
                    <Link to={homeHref} className="hb-qj-menu-pill" onClick={() => setDrawerOpen(false)}>
                      Menu
                    </Link>
                  )}

                  <button
                    type="button"
                    className="hb-qj-close-btn"
                    aria-label="Close navigation menu"
                    onClick={() => setDrawerOpen(false)}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M18 6 6 18" />
                      <path d="m6 6 12 12" />
                    </svg>
                  </button>
                </div>
              </div>

              {/* Main Content */}
              <div className="hb-qj-main">
                {/* 2. Eyebrow Row */}
                <div className="hb-qj-eyebrow-row">
                  <span className="hb-qj-eyebrow-left">Dine-In · Quick Jump</span>
                  <span className="hb-qj-eyebrow-right">Gulberg III</span>
                </div>

                {/* 3. Hero Photo Card: Live Table Menu */}
                {onTab ? (
                  <a
                    href="#nfc-menu-start"
                    className="hb-qj-hero"
                    onClick={(e) => {
                      e.preventDefault();
                      setDrawerOpen(false);
                      onTab('menu');
                      window.setTimeout(() => {
                        document.getElementById('nfc-menu-start')?.scrollIntoView({ behavior: 'smooth' });
                      }, 80);
                    }}
                  >
                    <img src="/images/hero-bar.jpg" alt="Brew House Espresso Bar" className="hb-qj-hero-img" />
                    <div className="hb-qj-hero-grad" aria-hidden="true" />
                    <div className="hb-qj-hero-body">
                      <div className="hb-qj-hero-row">
                        <div style={{ minWidth: 0 }}>
                          <span className="hb-qj-hero-kicker">Start Your Order</span>
                          <h2 className="hb-qj-hero-title">Live Table Menu</h2>
                          <p className="hb-qj-hero-sub">Browse coffee, sandwiches &amp; pastries to order</p>
                        </div>
                        <span className="hb-qj-hero-arrow" aria-hidden="true">
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M5 12h14" />
                            <path d="m12 5 7 7-7 7" />
                          </svg>
                        </span>
                      </div>
                    </div>
                  </a>
                ) : (
                  <Link to={homeHref} className="hb-qj-hero" onClick={() => setDrawerOpen(false)}>
                    <img src="/images/hero-bar.jpg" alt="Brew House Espresso Bar" className="hb-qj-hero-img" />
                    <div className="hb-qj-hero-grad" aria-hidden="true" />
                    <div className="hb-qj-hero-body">
                      <div className="hb-qj-hero-row">
                        <div style={{ minWidth: 0 }}>
                          <span className="hb-qj-hero-kicker">Start Your Order</span>
                          <h2 className="hb-qj-hero-title">Live Table Menu</h2>
                          <p className="hb-qj-hero-sub">Browse coffee, sandwiches &amp; pastries to order</p>
                        </div>
                        <span className="hb-qj-hero-arrow" aria-hidden="true">
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M5 12h14" />
                            <path d="m12 5 7 7-7 7" />
                          </svg>
                        </span>
                      </div>
                    </div>
                  </Link>
                )}

                {/* 4. Tactile Stacked Navigation Cards */}
                <nav className="hb-qj-nav" aria-label="Quick Jump Destinations">
                  <Link to="/" className="hb-qj-card" onClick={() => setDrawerOpen(false)}>
                    <span className="hb-qj-icon-box" aria-hidden="true">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M10 2v2" />
                        <path d="M14 2v2" />
                        <path d="M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1" />
                        <path d="M6 2v2" />
                      </svg>
                    </span>
                    <span className="hb-qj-card-copy">
                      <strong className="hb-qj-card-title" style={{ display: 'block' }}>Brew House Home</strong>
                      <span className="hb-qj-card-sub" style={{ display: 'block' }}>Main café website &amp; specials</span>
                    </span>
                    <span className="hb-qj-arrow-chip" aria-hidden="true">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M5 12h14" />
                        <path d="m12 5 7 7-7 7" />
                      </svg>
                    </span>
                  </Link>

                  <Link to="/visit" className="hb-qj-card" onClick={() => setDrawerOpen(false)}>
                    <span className="hb-qj-icon-box" aria-hidden="true">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0" />
                        <circle cx="12" cy="10" r="3" />
                      </svg>
                    </span>
                    <span className="hb-qj-card-copy">
                      <strong className="hb-qj-card-title" style={{ display: 'block' }}>Visit Gulberg III</strong>
                      <span className="hb-qj-card-sub" style={{ display: 'block' }}>Opening hours, map &amp; phone</span>
                    </span>
                    <span className="hb-qj-arrow-chip" aria-hidden="true">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M5 12h14" />
                        <path d="m12 5 7 7-7 7" />
                      </svg>
                    </span>
                  </Link>

                  {statusHref && (
                    <Link to={statusHref} className="hb-qj-card" onClick={() => setDrawerOpen(false)}>
                      <span className="hb-qj-icon-box" aria-hidden="true">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <circle cx="12" cy="12" r="10" />
                          <polyline points="12 6 12 12 16 14" />
                        </svg>
                      </span>
                      <span className="hb-qj-card-copy">
                        <strong className="hb-qj-card-title" style={{ display: 'block' }}>Track Live Order</strong>
                        <span className="hb-qj-card-sub" style={{ display: 'block' }}>See kitchen &amp; barista status in real time</span>
                      </span>
                      <span className="hb-qj-arrow-chip" aria-hidden="true">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M5 12h14" />
                          <path d="m12 5 7 7-7 7" />
                        </svg>
                      </span>
                    </Link>
                  )}
                </nav>

                {/* 5. Editorial House Signatures Gallery (Matches real catalog items & filters menu on tap!) */}
                <section className="hb-qj-sig" aria-label="House Signatures">
                  <div className="hb-qj-sig-head">
                    <span className="hb-qj-sig-kicker">House Signatures</span>
                    <span className="hb-qj-sig-meta">Freshly Brewed</span>
                  </div>

                  <div className="hb-qj-sig-grid">
                    {[
                      { name: 'Iced Latte', src: '/images/card-iced-latte.jpg' },
                      { name: 'Flat White', src: '/images/card-flat-white.jpg' },
                      { name: 'Chicken Club Sandwich', label: 'Club Sandwich', src: 'https://images.unsplash.com/photo-1528735602780-2552fd46c7af?auto=format&fit=crop&w=900&q=80' },
                    ].map((sig) =>
                      onTab ? (
                        <a
                          key={sig.name}
                          href="#nfc-menu-start"
                          className="hb-qj-sig-card"
                          onClick={(e) => {
                            e.preventDefault();
                            setDrawerOpen(false);
                            onTab('menu');
                            onSelectSignature?.(sig.name);
                            window.setTimeout(() => {
                              document.getElementById('nfc-menu-start')?.scrollIntoView({ behavior: 'smooth' });
                            }, 80);
                          }}
                        >
                          <img src={sig.src} alt={sig.name} loading="lazy" />
                          <span className="hb-qj-sig-grad" aria-hidden="true" />
                          <span className="hb-qj-sig-label">{sig.label || sig.name}</span>
                        </a>
                      ) : (
                        <Link
                          key={sig.name}
                          to={`${homeHref}${homeHref.includes('?') ? '&' : '?'}q=${encodeURIComponent(sig.name)}`}
                          className="hb-qj-sig-card"
                          onClick={() => setDrawerOpen(false)}
                        >
                          <img src={sig.src} alt={sig.name} loading="lazy" />
                          <span className="hb-qj-sig-grad" aria-hidden="true" />
                          <span className="hb-qj-sig-label">{sig.label || sig.name}</span>
                        </Link>
                      )
                    )}
                  </div>
                </section>
              </div>

              {/* 6. Quiet Footer */}
              <div className="hb-qj-foot">
                <span>Open 8:00 AM – 11:30 PM</span>
                <span>Gulberg III · Lahore</span>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>,
      document.body)}
    </>
  );
}

function resolveCategory(item, categories) {
  const raw = item.category || item.categoryName || item.categoryId || '';
  if (typeof raw === 'object') return categoryName(raw);
  const match = categories.find((category) => idOf(category) === String(raw));
  return categoryName(match) || String(raw);
}

function optionSource(item, keys) {
  for (const key of keys) {
    const value = item?.[key] ?? item?.options?.[key];
    if (Array.isArray(value)) return value;
    for (const nestedKey of ['choices', 'values', 'items', 'options']) {
      if (Array.isArray(value?.[nestedKey])) return value[nestedKey];
    }
  }
  return null;
}

function optionList(item, keys, defaults = []) {
  const raw = optionSource(item, keys);
  if (raw === null) return defaults;
  return raw.map((option) => typeof option === 'string' ? { label: option, value: option, price: 0 } : {
    label: option.label ?? option.name ?? option.value ?? '',
    value: option.value ?? option.name ?? option.label ?? '',
    price: Number(option.price ?? option.priceDelta ?? 0),
  });
}

function optionEnabled(item, arrayKeys, flagKeys) {
  const values = optionSource(item, arrayKeys);
  const flagsEnabled = flagKeys.some((key) => item?.[key] === true || item?.options?.[key] === true);
  const configured = arrayKeys.some((key) => {
    const value = item?.[key] ?? item?.options?.[key];
    return value === true || (value && typeof value === 'object' && (value.enabled === true || value.available === true || value.allowed === true));
  });
  return Boolean(values?.length || flagsEnabled || configured);
}

function MenuItemModal({ item, onClose, onAdd }) {
  const basePrice = Number(item.price || item.basePrice || 0);
  const sizes = optionList(item, ['sizes', 'sizeOptions']);
  const milkKeys = ['milks', 'milkTypes', 'milkOptions'];
  const syrupKeys = ['syrups', 'syrupOptions'];
  const addOnKeys = ['addOns', 'addons', 'addOnOptions'];
  const hasMilkOptions = optionEnabled(item, milkKeys, ['hasMilkOptions', 'milkEnabled', 'allowMilkOptions', 'milk']);
  const hasSyrupOptions = optionEnabled(item, syrupKeys, ['hasSyrups', 'syrupEnabled', 'allowSyrups', 'syrup']);
  const hasAddOnOptions = optionEnabled(item, addOnKeys, ['hasAddOns', 'addOnsEnabled', 'allowAddOns', 'addOn']);
  const defaultMilks = [{ label: 'Dairy', value: 'dairy', price: 0 }, { label: 'Oat', value: 'oat', price: 100 }, { label: 'Almond', value: 'almond', price: 100 }];
  const defaultSyrups = [{ label: 'No syrup', value: '', price: 0 }, { label: 'Vanilla', value: 'vanilla', price: 80 }, { label: 'Caramel', value: 'caramel', price: 80 }, { label: 'Hazelnut', value: 'hazelnut', price: 80 }];
  const defaultAddOns = [{ label: 'No add-on', value: '', price: 0 }, { label: 'Extra cheese', value: 'extra cheese', price: 120 }, { label: 'Whipped cream', value: 'whipped cream', price: 100 }];
  const milks = optionList(item, milkKeys, hasMilkOptions ? defaultMilks : []);
  const syrups = optionList(item, syrupKeys, hasSyrupOptions ? defaultSyrups : []);
  const addOns = optionList(item, addOnKeys, hasAddOnOptions ? defaultAddOns : []);
  const extraShotConfig = item.extraShot ?? item.extraShotAvailable ?? item.extraShotEnabled ?? item.options?.extraShot ?? item.options?.extraShotAvailable ?? item.options?.extraShotEnabled ?? item.options?.allowExtraShot;
  const hasExtraShot = extraShotConfig === true || (extraShotConfig && typeof extraShotConfig === 'object' && extraShotConfig.available !== false && extraShotConfig.enabled !== false) || item.extraShotPrice != null || item.options?.extraShotPrice != null;
  const [size, setSize] = useState(sizes[0]?.value || '');
  const [milk, setMilk] = useState(milks[0]?.value || '');
  const [extraShot, setExtraShot] = useState(false);
  const [syrup, setSyrup] = useState(syrups[0]?.value || '');
  const [addOn, setAddOn] = useState(addOns[0]?.value || '');
  const [itemNote, setItemNote] = useState('');
  const [quantity, setQuantity] = useState(1);
  const selectedPrice = (list, value) => Number(list.find((option) => String(option.value) === String(value))?.price || 0);
  const shotPrice = Number(item.extraShotPrice ?? item.options?.extraShotPrice ?? (typeof extraShotConfig === 'object' ? extraShotConfig.price : undefined) ?? 100);
  const unitPrice = basePrice + selectedPrice(sizes, size) + (hasMilkOptions ? selectedPrice(milks, milk) : 0) + (hasSyrupOptions ? selectedPrice(syrups, syrup) : 0) + (hasAddOnOptions ? selectedPrice(addOns, addOn) : 0) + (hasExtraShot && extraShot ? shotPrice : 0);
  const optionData = { size, milk: hasMilkOptions ? milk : '', extraShot: hasExtraShot && extraShot, syrup: hasSyrupOptions ? syrup : '', addOn: hasAddOnOptions ? addOn : '', itemNote };
  const lineKey = buildCartLineKey(idOf(item), optionData);
  const renderOptionPills = (label, list, value, setter) => (
    <div className="hb-opt-group" role="group" aria-label={label}>
      <span className="hb-opt-label">{label}</span>
      <div className="hb-opt-chips">
        {list.map((option) => {
          const isSelected = String(option.value) === String(value);
          return (
            <button
              key={`${label}-${option.value}`}
              type="button"
              aria-pressed={isSelected}
              className={`hb-opt-chip ${isSelected ? 'is-selected' : ''}`}
              onClick={() => setter(option.value)}
            >
              <span>{option.label}</span>
              {Number(option.price) > 0 && (
                <small className="hb-opt-delta">+{money(option.price)}</small>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );

  return <Modal title={item.name} onClose={onClose}>
    <div className="item-modal-content hb-item-modal-v2">
      {resolveMenuPhoto(item) && (
        <div className="hb-modal-photo-frame">
          <img className="modal-item-image" src={resolveMenuPhoto(item)} alt={item.name || ''} />
          <span className="hb-modal-price-tag">{money(basePrice)}</span>
        </div>
      )}
      <p className="hb-modal-desc">{item.description || 'Made fresh to order with our favourite ingredients.'}</p>

      <div className="hb-opt-stack">
        {sizes.length > 0 && renderOptionPills('Size', sizes, size, setSize)}
        {hasMilkOptions && renderOptionPills('Milk', milks, milk, setMilk)}
        {hasSyrupOptions && renderOptionPills('Syrup', syrups, syrup, setSyrup)}
        {hasAddOnOptions && renderOptionPills('Add-on', addOns, addOn, setAddOn)}
      </div>

      {hasExtraShot && (
        <button
          type="button"
          role="checkbox"
          aria-checked={extraShot}
          className={`hb-extra-shot-card ${extraShot ? 'is-active' : ''}`}
          onClick={() => setExtraShot((v) => !v)}
        >
          <span className="hb-extra-shot-left">
            <span className="hb-extra-shot-check" aria-hidden="true">{extraShot ? '✓' : ''}</span>
            <span>
              <strong>Add an extra espresso shot</strong>
              <small>Richer body &amp; deeper crema</small>
            </span>
          </span>
          <span className="hb-extra-shot-price">+{money(shotPrice)}</span>
        </button>
      )}

      <div className="hb-modal-note-wrap">
        <TextAreaField label="Barista note (optional)" placeholder="e.g. less ice, extra hot, almond milk" maxLength={180} value={itemNote} onChange={(event) => setItemNote(event.target.value)} />
      </div>

      <div className="modal-add-row hb-modal-sticky-bar">
        <div className="quantity-stepper">
          <button type="button" aria-label="Decrease quantity" onClick={() => setQuantity(Math.max(1, quantity - 1))}>−</button>
          <span>{quantity}</span>
          <button type="button" aria-label="Increase quantity" onClick={() => setQuantity(quantity + 1)}>+</button>
        </div>
        <Button onClick={() => onAdd({ lineKey, id: idOf(item), name: item.name, quantity, unitPrice, options: optionData })}>
          Add to Basket · {money(unitPrice * quantity)}
        </Button>
      </div>
    </div>
  </Modal>;
}

function generateCheckoutIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `idem-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function TablePickerGrid({ selectedTable, onSelect, compact = false }) {
  const indoorTables = TABLE_LAYOUT.filter((t) => t.zone === 'indoor');
  const patioTables = TABLE_LAYOUT.filter((t) => t.zone !== 'indoor');

  const renderGroup = (title, list) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#7a5243' }}>
        {title}
      </div>
      <div style={{
        display: 'grid',
        gridTemplateColumns: compact ? 'repeat(auto-fill, minmax(104px, 1fr))' : 'repeat(auto-fill, minmax(126px, 1fr))',
        gap: 8,
      }}>
        {list.map((t) => {
          const isSelected = Number(selectedTable) === t.tableNumber;
          return (
            <button
              key={t.tableNumber}
              type="button"
              onClick={() => onSelect(t.tableNumber)}
              aria-pressed={isSelected}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-start',
                gap: 2,
                padding: compact ? '9px 10px' : '11px 12px',
                borderRadius: 14,
                border: isSelected ? '2px solid #A7182B' : '1.5px solid rgba(59, 33, 23, 0.16)',
                background: isSelected ? '#A7182B' : '#FFFDF9',
                color: isSelected ? '#FBF4E8' : '#3B2117',
                cursor: 'pointer',
                textAlign: 'left',
                transition: 'transform 120ms ease, background 120ms ease, border-color 120ms ease',
                boxShadow: isSelected ? '0 4px 12px rgba(167, 24, 43, 0.22)' : '0 1px 3px rgba(59, 33, 23, 0.06)',
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', fontWeight: 800, fontSize: compact ? 13.5 : 14.5 }}>
                <span>Table {String(t.tableNumber).padStart(2, '0')}</span>
                {isSelected && <span aria-hidden="true">✓</span>}
              </span>
              <span style={{ fontSize: 11, opacity: isSelected ? 0.9 : 0.72, fontWeight: 600 }}>
                {t.label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {renderGroup('Indoor · Tables 1–8', indoorTables)}
      {renderGroup('Patio & Garden · Tables 9–12', patioTables)}
    </div>
  );
}

function TablePickerModal({ selectedTable, onSelect, onClose, promptHint = '' }) {
  return (
    <Modal title="Choose Your Table (1–12)" onClose={onClose}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <p className="muted" style={{ margin: 0 }}>
          {promptHint || 'Tap the table number printed on your table stand so our baristas bring your order straight to your seat.'}
        </p>
        <TablePickerGrid selectedTable={selectedTable} onSelect={onSelect} />
      </div>
    </Modal>
  );
}

function Basket({ tableNumber, nfcKey = '', settings, menuItems = [], onAddQuick, onChangeTable, onClose }) {
  const { lines, setQuantity, clear } = useCart();
  const savedGuest = useMemo(() => readGuestProfile(), []);
  const [name, setName] = useState(savedGuest.name || '');
  const [phone, setPhone] = useState(savedGuest.phone || '');
  const [email, setEmail] = useState(savedGuest.email || '');
  const [rememberMe, setRememberMe] = useState(true);
  const [orderNote, setOrderNote] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('counter');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const idempotencyKeyRef = useRef(generateCheckoutIdempotencyKey());
  const cartSig = lines.map((l) => `${l.lineKey}:${l.quantity}`).join('|');

  useEffect(() => {
    idempotencyKeyRef.current = generateCheckoutIdempotencyKey();
  }, [cartSig]);

  const cashTaxPct = Number(settings?.cashTaxPercentage ?? 16);
  const cardTaxPct = Number(settings?.taxPercentage ?? 5);
  const activeTaxRate = paymentMethod === 'counter' ? cashTaxPct : cardTaxPct;
  const subtotal = lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
  const tax = Math.round(subtotal * activeTaxRate / 100);
  const total = subtotal + tax;

  // Smart "Pairs Well With" upsell suggestions
  const upsells = useMemo(() => {
    const inBasket = new Set(lines.map(l => String(l.name || '').toLowerCase()));
    const targets = [/butter croissant/i, /chocolate fudge brownie/i, /almond croissant/i, /chicken club sandwich/i, /new york cheesecake/i];
    const picks = [];
    for (const pattern of targets) {
      const match = menuItems.find(m => m.available !== false && pattern.test(m.name || '') && !inBasket.has(String(m.name || '').toLowerCase()));
      if (match) picks.push(match);
      if (picks.length === 2) break;
    }
    return picks;
  }, [lines, menuItems]);

  async function submitOrder(event) {
    event.preventDefault();
    if (submitting) return;
    if (lines.length === 0) {
      setError('Your basket is empty. Add an item before placing your order.');
      return;
    }
    const cleanTable = Number(tableNumber);
    if (!Number.isInteger(cleanTable) || cleanTable < 1 || cleanTable > 12) {
      setError('Please select a valid table number (1–12) before placing your order.');
      return;
    }
    const cleanName = name.trim();
    const cleanPhone = phone.trim();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanName) {
      setError('Please enter your name.');
      return;
    }
    if (cleanPhone.replace(/\D/g, '').length < 7) {
      setError('Please enter a valid phone number (at least 7 digits).');
      return;
    }
    if (cleanEmail && !CUSTOMER_EMAIL_RE.test(cleanEmail)) {
      setError('Please enter a valid email address (or leave the email field blank).');
      return;
    }
    setError('');
    setSubmitting(true);
    const attemptKey = idempotencyKeyRef.current;
    const verifiedKey = nfcKey || rememberedTableKey(cleanTable);
    if (rememberMe) saveGuestProfile(cleanName, cleanPhone, cleanEmail);
    try {
      // Customer table & NFC key validated server-side; idempotencyKey prevents double-tap duplicate orders/KOTs
      const result = await api('/api/orders', { method: 'POST', body: {
        tableNumber: cleanTable,
        nfcKey: verifiedKey,
        idempotencyKey: attemptKey,
        customerName: cleanName, phone: cleanPhone, email: cleanEmail || undefined, paymentMethod,
        orderNote: orderNote.trim(),
        items: lines.map((line) => ({ id: line.id, quantity: line.quantity, size: line.options.size, milk: line.options.milk, extraShot: line.options.extraShot, syrup: line.options.syrup, addOn: line.options.addOn, itemNote: line.options.itemNote })),
      } });
      const orderId = result?.id || result?._id;
      if (!orderId) throw new Error('The order was accepted but no order ID was returned. Please ask a staff member for help.');
      const resolvedOrderNum = result.orderNumber || `BH-${Math.floor(1000 + Math.random() * 9000)}`;
      recordNfcOrderToPos({
        id: orderId,
        idempotencyKey: attemptKey,
        nfcKey: verifiedKey,
        orderNumber: resolvedOrderNum,
        accessToken: result.accessToken || '',
        tableNumber: cleanTable,
        customerName: cleanName,
        phone: cleanPhone,
        email: cleanEmail,
        paymentMethod,
        orderNote: orderNote.trim(),
        status: 'PENDING',
        subtotal,
        tax,
        total,
        items: lines,
        createdAt: result.createdAt || new Date().toISOString(),
      });
      const emailPayload = cleanEmail ? {
        to: cleanEmail,
        customerName: cleanName,
        orderId,
        orderNumber: resolvedOrderNum,
        tableNumber: cleanTable,
        items: lines,
        subtotal,
        tax,
        total,
        paymentMethod,
      } : null;
      const emailResult = emailPayload ? await triggerOrderConfirmationEmail(emailPayload) : null;
      idempotencyKeyRef.current = generateCheckoutIdempotencyKey();
      clear();
      const token = result.accessToken || '';
      saveLastOrder({ id: orderId, token, orderNumber: resolvedOrderNum, tableNumber: cleanTable });
      navigate(`/order/${encodeURIComponent(orderId)}${token ? `?token=${encodeURIComponent(token)}` : ''}`, { state: { orderNumber: resolvedOrderNum, total, customerEmail: cleanEmail, emailResult } });
    } catch (submitError) {
      if (submitError?.status && submitError.status >= 400 && submitError.status < 500) {
        setError(submitError.message || 'Could not place your order.');
        return;
      }
      const localId = `local-${Date.now().toString(36)}`;
      const localToken = Math.random().toString(36).slice(2, 10);
      const orderNumber = `BH-${Math.floor(1000 + Math.random() * 9000)}`;
      recordNfcOrderToPos({
        id: localId, idempotencyKey: attemptKey, nfcKey: verifiedKey,
        orderNumber, accessToken: localToken, tableNumber: cleanTable,
        customerName: cleanName, phone: cleanPhone, email: cleanEmail, paymentMethod, orderNote: orderNote.trim(),
        status: 'PENDING', subtotal, tax, total, items: lines, createdAt: new Date().toISOString(),
      });
      const emailResult = cleanEmail ? await triggerOrderConfirmationEmail({
        to: cleanEmail,
        customerName: cleanName,
        orderId: localId,
        orderNumber,
        tableNumber: cleanTable,
        items: lines,
        subtotal,
        tax,
        total,
        paymentMethod,
      }) : null;
      idempotencyKeyRef.current = generateCheckoutIdempotencyKey();
      clear();
      saveLastOrder({ id: localId, token: localToken, orderNumber, tableNumber: cleanTable });
      navigate(`/order/${encodeURIComponent(localId)}?token=${encodeURIComponent(localToken)}`, { state: { orderNumber, total, customerEmail: cleanEmail, emailResult } });
    } finally { setSubmitting(false); }
  }

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const drawerNode = <div className="drawer-backdrop hb-portal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
    <aside className="basket-drawer hb-portal-drawer" aria-label="Your basket">
      <div className="drawer-heading">
        <div>
          <span className="eyebrow">Dine-In · Table {String(tableNumber || '').padStart(2, '0')}</span>
          <h2>Your basket</h2>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close basket">×</button>
        </div>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {lines.length === 0 ? (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 18, padding: '24px 0' }}>
          <EmptyState title="Your basket is empty" icon="🛍️">Add something lovely from the menu.</EmptyState>
          <DoodleButton shape="ticket" tone="cherry" onClick={onClose}>
            ← Back to Menu
          </DoodleButton>
        </div>
      ) : <>
        <div className="basket-lines">{lines.map((line) => <article className="basket-line" key={line.lineKey}><div><strong>{line.name}</strong><small>{[line.options.size, line.options.milk, line.options.extraShot && 'extra shot', line.options.syrup && line.options.syrup !== 'None' && line.options.syrup, line.options.addOn && line.options.addOn !== 'None' && line.options.addOn].filter(Boolean).join(' · ')}</small><b>{money(line.unitPrice * line.quantity)}</b></div><div className="quantity-stepper"><button aria-label={`Remove one ${line.name}`} onClick={() => setQuantity(line.lineKey, line.quantity - 1)}>−</button><span>{line.quantity}</span><button aria-label={`Add one ${line.name}`} onClick={() => setQuantity(line.lineKey, line.quantity + 1)}>+</button></div></article>)}</div>
        {upsells.length > 0 && onAddQuick && (
          <div className="upsell-strip">
            <span className="eyebrow">Pairs well with your coffee</span>
            <div className="upsell-list">
              {upsells.map(u => (
                <button key={idOf(u)} type="button" className="upsell-chip" onClick={() => onAddQuick(u)}>
                  <span>+ {u.name}</span><b>{money(u.price)}</b>
                </button>
              ))}
            </div>
          </div>
        )}
        <form className="checkout-form" onSubmit={submitOrder}>
          <div className="totals"><div><span>Subtotal</span><b>{money(subtotal)}</b></div><div><span>GST ({activeTaxRate}% {paymentMethod === 'counter' ? 'Cash' : 'Card/Digital'})</span><b>{money(tax)}</b></div><div className="grand-total"><span>Total</span><b>{money(total)}</b></div></div>
          <div className="form-grid"><Field label="Your name" autoComplete="name" required maxLength={80} value={name} onChange={(event) => { setName(event.target.value); if (error) setError(''); }} /><Field label="Phone (for stamps & receipt)" type="tel" autoComplete="tel" required pattern="[0-9+\- ]{7,20}" title="Enter a valid phone number" value={phone} onChange={(event) => { setPhone(event.target.value); if (error) setError(''); }} /></div>
          <Field
            label="Email (optional — order confirmation & Google review link)"
            type="email"
            autoComplete="email"
            maxLength={120}
            placeholder="you@example.com"
            value={email}
            onChange={(event) => { setEmail(event.target.value); if (error) setError(''); }}
          />
          <label className="check-row" style={{ marginBottom: 8 }}><input id="basket-remember-me" name="rememberGuest" type="checkbox" checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)} /> Remember my details for 2-tap checkout next time</label>
          <TextAreaField label="Order note" placeholder="Anything else we should know?" maxLength={300} value={orderNote} onChange={(event) => setOrderNote(event.target.value)} />
          <fieldset className="payment-options">
            <legend>Payment (Pakistan PRA GST)</legend>
            <label><input type="radio" name="payment" value="counter" checked={paymentMethod === 'counter'} onChange={() => setPaymentMethod('counter')} /> Pay Cash at Counter ({cashTaxPct}% GST)</label>
            <label><input type="radio" name="payment" value="card" checked={paymentMethod === 'card'} onChange={() => setPaymentMethod('card')} /> Card at Table / Counter ({cardTaxPct}% GST)</label>
            <label><input type="radio" name="payment" value="raast" checked={paymentMethod === 'raast'} onChange={() => setPaymentMethod('raast')} /> Raast / JazzCash / EasyPaisa QR ({cardTaxPct}% GST)</label>
          </fieldset>
          {paymentMethod === 'raast' && (
            <div className="raast-box">
              <QRCodeSVG value={`RAAST:${settings?.raastAccount || '0300-4128901'}:PKR:${total}:T${tableNumber}`} size={92} includeMargin />
              <div>
                <strong>{settings?.raastName || 'Brew House Cafe'}</strong>
                <small>Raast / JazzCash / EasyPaisa: <b style={{ whiteSpace: 'nowrap' }}>{settings?.raastAccount || '0300-4128901'}</b></small>
                <small>Pay <b>{money(total)}</b> and show confirmation to our cashier.</small>
              </div>
            </div>
          )}
          <div className="basket-actions-row"><Button type="button" variant="light" disabled={submitting} onClick={clear}>Clear</Button><Button type="submit" disabled={submitting}>{submitting ? 'Sending order…' : `Send Order to Kitchen · ${money(total)}`}</Button></div>
        </form>
      </>}
    </aside>
  </div>;

  return typeof document !== 'undefined' ? createPortal(drawerNode, document.body) : drawerNode;
}

async function loadPublicSettings() {
  for (const path of ['/api/settings/public', '/api/public/settings', '/api/settings']) {
    try {
      const data = await api(path);
      const settings = data?.settings || data;
      if (settings && typeof settings === 'object') return settings;
    } catch { /* try the next public settings alias */ }
  }
  return { taxPercentage: 5, cashTaxPercentage: 16, wifiName: 'BrewHouse_Guest_5G', wifiPassword: 'FreshBeans2026', googlePlaceId: 'ChIJN1t_tDeuEmsRUsoyG83frY4', raastAccount: '0300-4128901', raastName: 'Brew House Cafe Lahore' };
}

function MenuPage() {
  const { tableNumber: routeTableNumber } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const urlKey = (searchParams.get('k') || '').trim();
  const queryTable = (searchParams.get('table') || '').trim();
  const urlViaParam = (searchParams.get('via') || searchParams.get('src') || '').trim().toLowerCase();
  const viaQr = urlViaParam ? ['qr', 'qrcode', 'scan'].includes(urlViaParam) : rememberedViaQr();
  const initialSearchQ = (searchParams.get('q') || '').trim();

  const isDirectTableRoute = Boolean(routeTableNumber);
  const [selectedTable, setSelectedTable] = useState(() => {
    if (routeTableNumber) return routeTableNumber;
    const qNum = Number(queryTable);
    if (/^\d{1,2}$/.test(queryTable) && qNum >= 1 && qNum <= 12) return String(qNum);
    return rememberedTable('');
  });
  const [tablePickerOpen, setTablePickerOpen] = useState(false);
  const [pickerHint, setPickerHint] = useState('');
  const pendingActionRef = useRef(null);

  useEffect(() => {
    if (routeTableNumber) {
      setSelectedTable(routeTableNumber);
    } else if (/^\d{1,2}$/.test(queryTable) && Number(queryTable) >= 1 && Number(queryTable) <= 12) {
      setSelectedTable(String(Number(queryTable)));
    }
  }, [routeTableNumber, queryTable]);

  const tableNumber = isDirectTableRoute ? routeTableNumber : selectedTable;
  const activeKey = urlKey || (tableNumber ? rememberedTableKey(tableNumber) : '');
  const allowUnified = !urlKey;
  const { lines, add, setQuantity } = useCart();
  const validFormat = isDirectTableRoute
    ? (/^\d{1,4}$/.test(routeTableNumber || '') && Number(routeTableNumber) > 0)
    : true;
  const effectiveMenuTable = tableNumber || '5';
  const initialMenu = useMemo(
    () => (validFormat
      ? buildFallbackMenu(effectiveMenuTable, activeKey, { allowUnified })
      : { categories: [], items: [], table: null, tableValid: false, tableReason: 'not_found' }),
    [validFormat, effectiveMenuTable, activeKey, allowUnified],
  );
  const [menu, setMenu] = useState(initialMenu);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [activeTab, setActiveTab] = useState('menu'); // 'menu' | 'reserve'
  const [heroQty, setHeroQty] = useState(1);
  const [posterOffset, setPosterOffset] = useState(0);
  const [activePosterKey, setActivePosterKey] = useState('espresso');
  const [cartBounce, setCartBounce] = useState(false);
  const [parallax, setParallax] = useState({ x: 0, y: 0 });
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [visibleLimit, setVisibleLimit] = useState(25);
  const [query, setQuery] = useState(initialSearchQ);

  function handleSelectTable(nextNum) {
    const cleanNum = String(Number(nextNum));
    setSelectedTable(cleanNum);
    setTablePickerOpen(false);
    setPickerHint('');
    // Check key ownership BEFORE overwriting brew-house-table so stale keys from another table are cleared
    const matchedKey = rememberedTableKey(cleanNum);
    persistRememberedTable(cleanNum, matchedKey);
    if (isDirectTableRoute) {
      navigate(`/table?table=${encodeURIComponent(cleanNum)}`, { replace: true });
    } else {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.set('table', cleanNum);
      nextParams.delete('k');
      setSearchParams(nextParams, { replace: true });
    }
    setMessage(`Table ${cleanNum.padStart(2, '0')} selected — ready to order!`);
    const pending = pendingActionRef.current;
    pendingActionRef.current = null;
    if (pending === 'basket') {
      setBasketOpen(true);
    } else if (pending === 'tab') {
      setTabOpen(true);
    } else if (pending === 'waiter' || pending === 'bill') {
      serviceRequest(pending, cleanNum);
    }
  }

  function requireTableOrRun(_actionName, runner) {
    const num = Number(tableNumber);
    if (!Number.isInteger(num) || num < 1 || num > 12) {
      setMessage('Tap the NFC card on your table to link your seat and place an order.');
      return;
    }
    runner();
  }

  useEffect(() => {
    try {
      if (urlViaParam) {
        sessionStorage.setItem('brew-house-via', ['qr', 'qrcode', 'scan'].includes(urlViaParam) ? 'qr' : 'nfc');
      }
    } catch { /* ignore */ }
  }, [urlViaParam]);

  useEffect(() => {
    if (initialSearchQ) setQuery(initialSearchQ);
  }, [initialSearchQ]);

  useEffect(() => {
    if (validFormat && menu.tableValid !== false) {
      document.title = tableNumber
        ? `Table ${String(tableNumber).padStart(2, '0')} Menu — ${SITE_CONFIG.fullName}`
        : `Order at Table — ${SITE_CONFIG.fullName}`;
    } else {
      document.title = `Table Not Found — ${SITE_CONFIG.fullName}`;
    }
  }, [tableNumber, validFormat, menu.tableValid]);
  const [selectedItem, setSelectedItem] = useState(null);
  const [basketOpen, setBasketOpen] = useState(false);
  const [wifiOpen, setWifiOpen] = useState(false);
  const [wifiDrawerOpen, setWifiDrawerOpen] = useState(false);
  const [wifiPassCopied, setWifiPassCopied] = useState(false);
  const [tabOpen, setTabOpen] = useState(false);
  const [message, setMessage] = useState('');
  const catStripRef = useRef(null);
  const liveStatus = getLiveOpenStatus();
  const [settings, setSettings] = useState({
    taxPercentage: 5,
    cashTaxPercentage: 16,
    wifiName: 'BrewHouse_Guest_5G',
    wifiPassword: 'FreshBeans2026',
  });
  const [serviceBusy, setServiceBusy] = useState(false);
  const guestProfile = useMemo(() => readGuestProfile(), [basketOpen]);
  const loadMenu = () => {
    const keyParam = urlKey ? `&k=${encodeURIComponent(urlKey)}` : (activeKey ? `&k=${encodeURIComponent(activeKey)}` : '&unified=1');
    return api(`/api/menu?table=${encodeURIComponent(effectiveMenuTable)}${keyParam}`)
      .then((data) => {
        if (data?.tableValid === false) {
          setMenu({ categories: [], items: [], table: null, tableValid: false, tableReason: data?.tableReason || 'invalid_key' });
          setLoadError('');
          return;
        }
        if (Array.isArray(data?.items) && data.items.length > 0) {
          persistRememberedTable(tableNumber, activeKey);
          setMenu({ categories: data.categories || [], items: data.items, table: data.table || null, tableValid: data.tableValid, tableReason: null, etaMinutes: data.etaMinutes || 5, activeQueueCount: data.activeQueueCount || 0 });
          setLoadError('');
        } else {
          const fallback = buildFallbackMenu(effectiveMenuTable, activeKey, { allowUnified });
          if (fallback.tableValid && tableNumber) {
            persistRememberedTable(tableNumber, activeKey);
          }
          setMenu(fallback);
          setLoadError('');
        }
      })
      .catch(() => {
        const fallback = buildFallbackMenu(effectiveMenuTable, activeKey, { allowUnified });
        if (fallback.tableValid && tableNumber) {
          persistRememberedTable(tableNumber, activeKey);
        }
        setMenu(fallback);
        setLoadError('');
      });
  };
  useEffect(() => {
    if (!validFormat) { setLoading(false); return undefined; }
    let active = true;
    setMenu(initialMenu);
    loadMenu().finally(() => { if (active) setLoading(false); });
    loadPublicSettings().then((s) => { if (active) setSettings(s); }).catch(() => {});
    let socket;
    try {
      socket = getSocket();
      const onMenuUpdate = () => loadMenu();
      socket.on('menu:updated', onMenuUpdate);
      return () => { active = false; socket.off('menu:updated', onMenuUpdate); };
    } catch { return () => { active = false; }; }
  }, [effectiveMenuTable, urlKey]);

  const SIGNATURE_NAMES = useMemo(() => new Set([
    'espresso', 'americano', 'latte', 'flat white', 'cappuccino',
    'iced latte', 'iced spanish latte', 'iced caramel coffee',
    'pistachio latte', 'salted caramel latte', 'irish coffee', 'vienna coffee',
    'karak chai', 'chicken club sandwich', 'chicken pesto panini', 'butter croissant', 'chocolate fudge brownie',
  ]), []);
  const categories = useMemo(() => {
    const itemCategorySet = new Set(
      menu.items.map((item) => resolveCategory(item, menu.categories).toLowerCase()).filter(Boolean)
    );
    const availableNames = menu.categories
      .map(categoryName)
      .filter((name) => Boolean(name) && (itemCategorySet.size === 0 || itemCategorySet.has(name.toLowerCase())));
    const ordered = ['Hot Coffee', 'Iced Coffee', 'Specialty Coffee', 'Tea & Chai', 'Sandwiches & Toast', 'Bakery & Pastries', ...CATEGORY_NAMES];
    const prioritized = [];
    const seen = new Set();
    for (const target of ordered) {
      const match = availableNames.find((a) => a.toLowerCase() === target.toLowerCase());
      if (match && !seen.has(match.toLowerCase())) {
        seen.add(match.toLowerCase());
        prioritized.push(match);
      }
    }
    const remaining = availableNames.filter((name) => {
      const key = name.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    return ['All', 'Signature', ...prioritized, ...remaining];
  }, [menu.categories, menu.items]);
  const filteredItems = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    return menu.items.filter((item) => {
      if (trimmed) {
        return `${item.name || ''} ${item.description || ''} ${resolveCategory(item, menu.categories)}`.toLowerCase().includes(trimmed);
      }
      if (selectedCategory === 'All') return true;
      if (selectedCategory === 'Signature') {
        return SIGNATURE_NAMES.has(String(item.name || '').trim().toLowerCase()) || item.featured === true;
      }
      const category = resolveCategory(item, menu.categories);
      return category.toLowerCase() === selectedCategory.toLowerCase();
    });
  }, [menu.items, menu.categories, selectedCategory, query, SIGNATURE_NAMES]);
  const visibleItems = useMemo(() => {
    if (query.trim() || selectedCategory !== 'All') return filteredItems;
    return filteredItems.slice(0, visibleLimit);
  }, [filteredItems, query, selectedCategory, visibleLimit]);
  const hasMoreItems = !query.trim() && selectedCategory === 'All' && filteredItems.length > visibleLimit;
  const basketCount = lines.reduce((sum, line) => sum + line.quantity, 0);
  const heroRamenItem = useMemo(
    () => menu.items.find((item) => /^latte$/i.test(item.name || ''))
      || menu.items.find((item) => /espresso/i.test(item.name || ''))
      || menu.items[0],
    [menu.items],
  );
  const featuredPosters = useMemo(() => {
    const specs = [
      { key: 'espresso', caption: 'espresso', match: /^espresso$/i },
      { key: 'latte', caption: 'latte', match: /^latte$/i },
      { key: 'croissant', caption: 'croissant', match: /croissant/i },
      { key: 'cold-brew', caption: 'cold brew', match: /cold brew|iced latte/i },
    ];
    return specs.map((spec) => ({
      ...spec,
      item: menu.items.find((it) => spec.match.test(it.name || '')) || null,
    }));
  }, [menu.items]);
  const rotatedPosters = useMemo(() => {
    const len = featuredPosters.length;
    if (!len) return [];
    const shift = ((posterOffset % len) + len) % len;
    return [...featuredPosters.slice(shift), ...featuredPosters.slice(0, shift)];
  }, [featuredPosters, posterOffset]);

  function triggerCartBounce() {
    setCartBounce(false);
    window.requestAnimationFrame(() => {
      setCartBounce(true);
      window.setTimeout(() => setCartBounce(false), 620);
    });
  }

  function handleHeroMouseMove(event) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
    const y = ((event.clientY - rect.top) / rect.height - 0.5) * 2;
    setParallax({ x: Number(x.toFixed(3)), y: Number(y.toFixed(3)) });
  }

  function addHeroRamen() {
    if (!heroRamenItem) return;
    const stdOpts = { size: '', milk: '', extraShot: false, syrup: '', addOn: '', itemNote: '' };
    add({
      lineKey: buildCartLineKey(idOf(heroRamenItem), stdOpts),
      id: idOf(heroRamenItem),
      name: heroRamenItem.name,
      quantity: heroQty,
      unitPrice: Number(heroRamenItem.price || heroRamenItem.basePrice || 1250),
      options: stdOpts,
    });
    triggerCartBounce();
    setMessage(`Added ${heroQty} × ${heroRamenItem.name} to your cart.`);
    setHeroQty(1);
  }

  function cyclePoster(delta) {
    setPosterOffset((n) => {
      const next = n + delta;
      const len = featuredPosters.length || 1;
      const idx = ((next % len) + len) % len;
      if (featuredPosters[idx]) setActivePosterKey(featuredPosters[idx].key);
      return next;
    });
  }

  async function serviceRequest(requestType, explicitTable = null) {
    const targetTable = Number(explicitTable || tableNumber);
    if (!Number.isInteger(targetTable) || targetTable < 1 || targetTable > 12) {
      setMessage('Tap the NFC card on your table first so our staff know where to come.');
      return;
    }
    setServiceBusy(true); setMessage('');
    const savedGuest = readGuestProfile();
    recordNfcServiceRequest({
      tableNumber: targetTable,
      nfcKey: explicitTable ? '' : (activeKey || ''),
      requestType,
      guestName: savedGuest?.name || '',
    });
    try {
      // Server resolves the table strictly from req.session.verifiedTable
      await api('/api/service-requests', { method: 'POST', body: { requestType } });
    }
    catch { /* local preview mode fallback */ }
    finally {
      const padded = String(targetTable).padStart(2, '0');
      const currentTotal = lines.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0);
      setMessage(
        requestType === 'bill'
          ? `Table ${padded} bill requested${currentTotal > 0 ? ` · Current basket: ${money(currentTotal)}` : '.'}`
          : `Staff notified — heading to Table ${padded} shortly.`
      );
      setServiceBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="hb-root">
        <main className="hb-nfc-page hb-menu-grid-bg" style={{ minHeight: '100vh' }}>
          <CustomerHeader tableNumber={tableNumber} tableKey={activeKey} />
          <div className="hb-container" style={{ padding: '72px 20px', display: 'grid', placeItems: 'center' }}>
            <Loading label="Opening your Brew House table menu…" />
          </div>
        </main>
      </div>
    );
  }
  if (!validFormat || menu.tableValid === false) {
    const isDisabled = menu.tableReason === 'disabled';
    const isInvalidKey = menu.tableReason === 'invalid_key';
    return (
      <div className="hb-root hb-qr-root hb-invalid-shell">
        <CustomerHeader />
        <main className="customer-shell hb-invalid-main">
          <section className="sketch-card invalid-table">
            <span className="big-doodle" aria-hidden="true"><CoffeeCupDoodle style={{ width: 92, height: 92 }} /></span>
            <span className="eyebrow">{isDisabled ? 'Table currently unavailable' : isInvalidKey ? 'Table key mismatch' : 'Table link not recognised'}</span>
            <h1>{isDisabled ? `Table #${tableNumber} is disabled` : isInvalidKey ? 'Please tap your table’s NFC card' : 'We couldn’t find that table'}</h1>
            <p>{isDisabled
              ? `Table #${tableNumber} has been temporarily disabled by our staff. Please ask a team member for help.`
              : isInvalidKey
                ? `The link for Table #${tableNumber} has an invalid or expired NFC key. Tap the NFC card on your table stand again to open your live menu.`
                : `The link /t/${tableNumber || ''} is not linked to an active table at Brew House. Tap the NFC card on your table stand to start ordering.`}</p>
            <div className="hero-actions hb-invalid-actions">
              <Link className="button button-primary" to="/menu">Browse Full Menu</Link>
              <Link className="button button-light" to="/visit">Visit &amp; Hours</Link>
            </div>
          </section>
        </main>
      </div>
    );
  }

  const lastOrder = readLastOrder();
  const wifiSsid = settings?.wifiName || 'BrewHouse_Guest_5G';
  const wifiPass = settings?.wifiPassword || 'FreshBeans2026';

  function copyWifiPassword() {
    navigator.clipboard?.writeText(wifiPass).catch(() => {});
    setWifiPassCopied(true);
    window.setTimeout(() => setWifiPassCopied(false), 2200);
  }

  function addFromBarista(item, smartOptions = null) {
    const itemId = idOf(item) || item.name;
    const base = Number(item.price || item.basePrice || 0);
    const opts = {
      size: smartOptions?.size && smartOptions.size !== 'Regular' ? smartOptions.size : '',
      milk: smartOptions?.milk && smartOptions.milk !== 'Regular' ? smartOptions.milk : '',
      extraShot: Boolean(smartOptions?.extraShot),
      syrup: smartOptions?.syrup && smartOptions.syrup !== 'None' ? smartOptions.syrup : '',
      addOn: '',
      itemNote: smartOptions?.itemNote || '',
    };
    const sizeDelta = opts.size === 'Large' ? 150 : 0;
    const milkDelta = opts.milk === 'Oat' || opts.milk === 'Almond' ? 100 : opts.milk === 'Soy' ? 80 : 0;
    const syrupDelta = opts.syrup ? 80 : 0;
    const shotDelta = opts.extraShot && item.extraShotPrice ? Number(item.extraShotPrice) : (opts.extraShot ? 150 : 0);
    const unitPrice = base + sizeDelta + milkDelta + syrupDelta + shotDelta;
    const lineKey = buildCartLineKey(itemId, opts);
    add({
      lineKey,
      id: itemId,
      name: item.name,
      quantity: 1,
      unitPrice,
      options: opts,
    });
    triggerCartBounce();
    setMessage(`Hasan added ${item.name} to your basket.`);
  }

  function quickAddOne(item) {
    const itemId = idOf(item) || item.name;
    const stdOpts = { size: '', milk: '', extraShot: false, syrup: '', addOn: '', itemNote: '' };
    const quickKey = buildCartLineKey(itemId, stdOpts);
    add({
      lineKey: quickKey,
      id: itemId,
      name: item.name,
      quantity: 1,
      unitPrice: Number(item.price || item.basePrice || 0),
      options: stdOpts,
    });
    triggerCartBounce();
    setMessage(`${item.name} added to your basket.`);
  }

  function changeCardQty(item, delta) {
    const itemId = idOf(item) || item.name;
    const stdKey = buildCartLineKey(itemId, {});
    const stdMatch = lines.find((l) => l.lineKey === stdKey);
    if (delta > 0) {
      if (stdMatch) {
        setQuantity(stdMatch.lineKey, stdMatch.quantity + delta);
        triggerCartBounce();
      } else {
        quickAddOne(item);
      }
      return;
    }
    if (stdMatch) {
      setQuantity(stdMatch.lineKey, stdMatch.quantity + delta);
      return;
    }
    const customizedMatches = lines.filter((l) => String(l.id) === String(itemId));
    if (customizedMatches.length > 0) {
      setBasketOpen(true);
    }
  }

  function handleTabSwitch(nextTab) {
    if (nextTab === activeTab) return;
    setActiveTab(nextTab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  const hasSelectedTable = Boolean(tableNumber) && Number(tableNumber) >= 1 && Number(tableNumber) <= 12;
  const paddedTable = hasSelectedTable ? String(tableNumber).padStart(2, '0') : '';
  const activeTableMeta = hasSelectedTable
    ? TABLE_LAYOUT.find((t) => t.tableNumber === Number(tableNumber)) || null
    : null;
  const basketTotal = lines.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0);

  return <div className="hb-root hb-qr-root"><main className="hb-nfc-page hb-qr-shell">
    <CustomerHeader
      tableNumber={hasSelectedTable ? tableNumber : ''}
      tableKey={activeKey}
      viaQr={viaQr}
      basketCount={basketCount}
      cartBounce={cartBounce}
      activeTab={activeTab}
      onTab={handleTabSwitch}
      onBasket={() => requireTableOrRun('basket', () => setBasketOpen(true))}
      onSelectSignature={(sigName) => setQuery(sigName)}
      onCloseOverlays={() => { setBasketOpen(false); setSelectedItem(null); setWifiOpen(false); setTabOpen(false); setTablePickerOpen(false); }}
    />

    <AnimatePresence mode="wait" initial={false}>
      {activeTab === 'menu' && (
        <motion.div
          key="nfc-tab-menu"
          className="hb-qr-main"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        >
          {/* 1. Simplified Top Greeting Card (Cherry Grid Theme) + Unified Table Picker Pill */}
          <section className="hb-qr-greeting" aria-label="Table greeting">
            <div className="hb-qr-greeting-meta">
              <span className="hb-qr-wait">
                <span className="hb-qr-wait-dot" aria-hidden="true" />
                ~{menu.etaMinutes || 5} min bar wait
              </span>
              <span className="hb-qr-hours">
                {liveStatus.label}
              </span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <h1 className="hb-qr-greeting-title" style={{ margin: 0 }}>
                {hasSelectedTable ? `Brewed fresh for Table ${paddedTable}` : 'Tap your table’s NFC card to order'}
              </h1>
              {hasSelectedTable && (
                <span className="hb-nfc-table-chip" aria-label={`Verified NFC Table ${paddedTable}`}>
                  <svg className="hb-nfc-table-chip-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M6 8.32a7.43 7.43 0 0 1 0 7.36" />
                    <path d="M10 5.8a12.4 12.4 0 0 1 0 12.4" />
                    <path d="M14.2 3.2a17.6 17.6 0 0 1 0 17.6" />
                  </svg>
                  <strong className="hb-nfc-table-chip-num">Table {paddedTable}</strong>
                  {activeTableMeta && (
                    <span className="hb-nfc-table-chip-meta">{activeTableMeta.seats}-top</span>
                  )}
                  <span className="hb-nfc-table-chip-dot" aria-hidden="true" />
                </span>
              )}
            </div>
            <p className="hb-qr-greeting-sub">
              {hasSelectedTable
                ? 'Tap any item below to send it straight to our baristas.'
                : 'Hold your phone near the NFC card on your table stand to link your table and place an order.'}
            </p>
          </section>

          {/* 1b. Editorial NFC Card Notice when guest opens /table without tapping an NFC card */}
          {!hasSelectedTable && (
            <section
              className="hb-nfc-prompt-card"
              aria-label="Tap table NFC card to order"
            >
              <div className="hb-nfc-prompt-lead">
                <span className="hb-nfc-prompt-icon" aria-hidden="true">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M6 8.32a7.43 7.43 0 0 1 0 7.36" />
                    <path d="M9.46 6.21a11.76 11.76 0 0 1 0 11.58" />
                    <path d="M12.91 4.1a15.91 15.91 0 0 1 .01 15.8" />
                    <path d="M16.37 2a20.16 20.16 0 0 1 0 20" />
                  </svg>
                </span>
                <div className="hb-nfc-prompt-copy">
                  <strong className="hb-nfc-prompt-title">Tap your table’s NFC card to order</strong>
                  <span className="hb-nfc-prompt-sub">
                    Browse the full menu below — hold your phone near your table stand whenever you’re ready.
                  </span>
                </div>
              </div>
              <Link className="hb-nfc-prompt-cta" to="/visit">
                Visit &amp; Hours →
              </Link>
            </section>
          )}

          {/* 2. Organized 4-Action Top Bar */}
          <section aria-label="Table Services" className="hb-qr-actions">
            <button
              type="button"
              className="hb-qr-action-tile is-hasan"
              onClick={() => window.dispatchEvent(new Event('brew-house:open-barista'))}
            >
              <span className="hb-qr-action-icon is-hasan" aria-hidden="true">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
                  <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                  <line x1="12" x2="12" y1="19" y2="22" />
                </svg>
              </span>
              <span className="hb-qr-action-label">Ask Hasan</span>
            </button>

            <button
              id="wifi-toggle-btn"
              type="button"
              className={`hb-qr-action-tile ${wifiDrawerOpen ? 'is-active' : ''}`}
              aria-expanded={wifiDrawerOpen}
              onClick={() => setWifiDrawerOpen((o) => !o)}
            >
              <span className="hb-qr-action-icon" aria-hidden="true">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 20h.01" />
                  <path d="M2 8.82a15 15 0 0 1 20 0" />
                  <path d="M5 12.859a10 10 0 0 1 14 0" />
                  <path d="M8.5 16.429a5 5 0 0 1 7 0" />
                </svg>
              </span>
              <span className="hb-qr-action-label">Free Wi-Fi</span>
            </button>

            <button
              id="call-waiter-btn"
              type="button"
              className="hb-qr-action-tile"
              disabled={serviceBusy}
              onClick={() => serviceRequest('waiter')}
            >
              <span className="hb-qr-action-icon" aria-hidden="true">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                  <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
                </svg>
              </span>
              <span className="hb-qr-action-label">Call Staff</span>
            </button>

            <button
              id="request-bill-btn"
              type="button"
              className="hb-qr-action-tile"
              disabled={serviceBusy}
              onClick={() => serviceRequest('bill')}
            >
              <span className="hb-qr-action-icon" aria-hidden="true">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z" />
                  <path d="M8 7h8" />
                  <path d="M8 11h8" />
                  <path d="M8 15h5" />
                </svg>
              </span>
              <span className="hb-qr-action-label">Table Bill</span>
            </button>
          </section>

          {/* 3. Collapsible Wi-Fi Drawer (Hidden by Default) */}
          {wifiDrawerOpen && (
            <section id="wifi-panel" className="hb-qr-wifi-panel" aria-label="Free Cafe Wi-Fi credentials">
              <div className="hb-qr-wifi-info">
                <span className="hb-qr-wifi-ssid">{wifiSsid}</span>
                <span className="hb-qr-wifi-pass">Pass: {wifiPass}</span>
              </div>
              <div className="hb-qr-wifi-btns">
                <button
                  id="copy-wifi-btn"
                  type="button"
                  className="hb-qr-wifi-copy"
                  onClick={copyWifiPassword}
                >
                  {wifiPassCopied ? 'Copied!' : 'Copy'}
                </button>
                <button
                  type="button"
                  className="hb-qr-wifi-qr"
                  onClick={() => setWifiOpen(true)}
                >
                  QR
                </button>
              </div>
            </section>
          )}

          {/* 4. Inline Action Feedback Banner (Pistachio Toast) */}
          {message && (
            <div id="action-toast" className="hb-qr-toast" role="status" aria-live="polite">
              <span id="action-toast-text">{message}</span>
              <div className="hb-qr-toast-actions">
                {message.toLowerCase().includes('bill') && (
                  <button
                    type="button"
                    className="hb-qr-toast-tab-btn"
                    onClick={() => setTabOpen(true)}
                  >
                    View Tab
                  </button>
                )}
                <button
                  id="toast-close-btn"
                  type="button"
                  aria-label="Dismiss"
                  className="hb-qr-toast-close"
                  onClick={() => setMessage('')}
                >
                  ×
                </button>
              </div>
            </div>
          )}

          {loadError && <Notice tone="error">Menu connection issue: {loadError}</Notice>}

          {/* Active Synced Order Strip (compact when an order is live) */}
          {lastOrder && (
            <div className="hb-qr-live-order">
              <div className="hb-qr-live-order-copy">
                <span className="hb-qr-live-kicker">Live Order Synced</span>
                <strong>Order {lastOrder.orderNumber ? `#${lastOrder.orderNumber}` : 'Active'} · Table {String(lastOrder.tableNumber || tableNumber).padStart(2, '0')}</strong>
              </div>
              <Link
                className="hb-qr-live-track"
                to={`/order/${encodeURIComponent(lastOrder.id)}${lastOrder.token ? `?token=${encodeURIComponent(lastOrder.token)}` : ''}`}
              >
                Track →
              </Link>
            </div>
          )}

          {/* 4b. Time-of-Day Barista Picks Strip (auto-adapts to Morning / Afternoon / Evening) */}
          {!query.trim() && (() => {
            const hour = new Date().getHours();
            const slot = hour < 12
              ? { title: 'Morning Rituals', sub: 'Fresh pulls & warm bakes for the morning rush', names: ['Flat White', 'Espresso', 'Butter Croissant'] }
              : hour < 17
                ? { title: 'Afternoon Cool-Down', sub: 'Chilled espresso favourites for warm Lahore afternoons', names: ['Iced Latte', 'Pistachio Latte', 'Salted Caramel Latte'] }
                : { title: 'Evening Favourites', sub: 'Rich pours & warm bakes after sunset', names: ['Vienna Coffee', 'Irish Coffee', 'Chocolate Fudge Brownie'] };
            const picked = slot.names
              .map((n) => (menu.items || []).find((it) => it.name.toLowerCase() === n.toLowerCase()))
              .filter((it) => it && it.available !== false && it.isAvailable !== false && it.inStock !== false);
            if (!picked.length) return null;
            return (
              <section className="hb-tod-picks" aria-label={slot.title}>
                <div className="hb-tod-picks-head">
                  <div>
                    <h2 className="hb-tod-picks-title">{slot.title}</h2>
                    <p className="hb-tod-picks-sub">{slot.sub}</p>
                  </div>
                  <span className="hb-tod-badge">Popular now</span>
                </div>
                <div className="hb-tod-grid">
                  {picked.map((pick) => {
                    const pId = idOf(pick) || pick.name;
                    const pCat = resolveCategory(pick, menu.categories);
                    return (
                      <article key={pId} className="hb-tod-card">
                        <button
                          type="button"
                          className="hb-tod-thumb"
                          aria-label={`Customise ${pick.name}`}
                          onClick={() => setSelectedItem(pick)}
                        >
                          <MenuCardImage item={pick} catLabel={pCat} />
                        </button>
                        <div className="hb-tod-body">
                          <strong className="hb-tod-name">{pick.name}</strong>
                          <span className="hb-tod-price">{money(pick.price)}</span>
                        </div>
                        <button
                          type="button"
                          className="hb-tod-add"
                          aria-label={`Add ${pick.name} to basket`}
                          onClick={() => {
                            const stdOpts = { size: '', milk: '', extraShot: false, syrup: '', addOn: '', itemNote: '' };
                            add({ lineKey: buildCartLineKey(pId, stdOpts), id: pId, name: pick.name, quantity: 1, unitPrice: Number(pick.price || 0), options: stdOpts });
                            triggerCartBounce();
                            setMessage(`Added ${pick.name} to your basket.`);
                          }}
                        >
                          + Add
                        </button>
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })()}

          {/* 5. Minimalist Search & Category Filter */}
          <section id="nfc-menu-start" aria-label="Menu Filters" className="hb-qr-filters">
            <div className="hb-qr-menu-head">
              <h2 className="hb-qr-menu-title">Menu</h2>
              <span className="hb-qr-pay-note">Raast · Card · Cash</span>
            </div>

            <label className="hb-qr-search-wrap">
              <span className="sr-only">Search menu items</span>
              <span className="hb-qr-search-icon" aria-hidden="true">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="11" cy="11" r="7.5" />
                  <path d="m20 20-3.8-3.8" />
                </svg>
              </span>
              <input
                id="menu-search"
                type="search"
                className="hb-qr-search-input"
                placeholder="Search coffee, tea, pastries..."
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              {query && (
                <button
                  type="button"
                  className="hb-qr-search-clear"
                  aria-label="Clear search"
                  onClick={() => setQuery('')}
                >
                  ×
                </button>
              )}
            </label>

            <div id="category-tabs" className="hb-qr-cat-tabs" ref={catStripRef} role="tablist" aria-label="Menu categories">
              {categories.map((category) => {
                const label = category === 'Signature' ? 'Signature' : category === 'All' ? 'All' : category;
                const active = !query.trim() && selectedCategory === category;
                return (
                  <button
                    key={category}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`hb-qr-cat-tab ${active ? 'is-active' : ''}`}
                    onClick={(e) => {
                      setQuery('');
                      setSelectedCategory(category);
                      setVisibleLimit(18);
                      e.currentTarget.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' });
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </section>

          {/* 6. Minimalist Unified Menu List Container */}
          {visibleItems.length === 0 ? (
            <div className="hb-qr-empty">
              <EmptyState title={loadError ? 'Menu is taking a little break' : 'Nothing matched your search'}>
                {loadError ? 'Please refresh in a moment, or ask our team for help.' : 'Try another category or clear your search.'}
              </EmptyState>
            </div>
          ) : (
            <>
              <section id="menu-list" className="hb-qr-menu-list" aria-label="Menu items">
                {visibleItems.map((item) => {
                  const itemId = idOf(item) || item.name;
                  const available = item.available !== false && item.isAvailable !== false && item.inStock !== false && (item.stockCount === null || item.stockCount === undefined || item.stockCount > 0);
                  const catLabel = resolveCategory(item, menu.categories);
                  const itemCartQty = lines
                    .filter((l) => String(l.id) === String(itemId))
                    .reduce((sum, l) => sum + Number(l.quantity || 0), 0);

                  return (
                    <article
                      key={itemId}
                      className={`hb-qr-item ${!available ? 'is-soldout' : ''}`}
                    >
                      <button
                        type="button"
                        className="hb-qr-item-thumb"
                        disabled={!available}
                        aria-label={`Customise ${item.name}`}
                        onClick={() => available && setSelectedItem(item)}
                      >
                        <MenuCardImage item={item} catLabel={catLabel} />
                      </button>

                      <div className="hb-qr-item-body">
                        <button
                          type="button"
                          className="hb-qr-item-title-btn"
                          disabled={!available}
                          onClick={() => available && setSelectedItem(item)}
                        >
                          <h3 className="hb-qr-item-title">{item.name}</h3>
                        </button>
                        <p className="hb-qr-item-desc">
                          {item.description || 'Crafted fresh to order at our espresso bar.'}
                        </p>
                        <div className="hb-qr-item-price-row">
                          <span className="hb-qr-item-price">{money(item.price || item.basePrice)}</span>
                          {available && (
                            <button
                              type="button"
                              className="hb-qr-customise-btn"
                              onClick={() => setSelectedItem(item)}
                            >
                              Customise
                            </button>
                          )}
                        </div>
                      </div>

                      {!available ? (
                        <span className="hb-qr-soldout-tag">Sold out</span>
                      ) : itemCartQty > 0 ? (
                        <div className="hb-qr-qty-pill" role="group" aria-label={`${item.name} quantity`}>
                          <button
                            type="button"
                            className="hb-qr-qty-step"
                            aria-label={`Remove one ${item.name}`}
                            onClick={() => changeCardQty(item, -1)}
                          >
                            −
                          </button>
                          <span className="hb-qr-qty-val">✓ {itemCartQty}</span>
                          <button
                            type="button"
                            className="hb-qr-qty-step"
                            aria-label={`Add one more ${item.name}`}
                            onClick={() => changeCardQty(item, 1)}
                          >
                            +
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="hb-qr-add-btn"
                          aria-label={`Add ${item.name} to basket`}
                          onClick={() => quickAddOne(item)}
                        >
                          + Add
                        </button>
                      )}
                    </article>
                  );
                })}
              </section>

              {hasMoreItems && (
                <div className="hb-qr-load-more">
                  <button
                    type="button"
                    className="hb-qr-load-more-btn"
                    onClick={() => setVisibleLimit((n) => n + 18)}
                  >
                    Show more items ({filteredItems.length - visibleLimit} remaining)
                  </button>
                </div>
              )}
            </>
          )}
        </motion.div>
      )}

    </AnimatePresence>

    {/* 7. Sticky Bottom Order Bar */}
    <div className="hb-qr-bottom-bar-wrap">
        <div className="hb-qr-bottom-bar-inner">
          <button
            id="send-order-btn"
            type="button"
            className="hb-qr-send-btn"
            onClick={() => {
              if (basketCount === 0) {
                setMessage('Add an item from the menu to send to the bar.');
              } else {
                requireTableOrRun('basket', () => setBasketOpen(true));
              }
            }}
          >
            <span className="hb-qr-send-left">
              <span id="bar-count" className="hb-qr-send-count">{basketCount}</span>
              <span className="hb-qr-send-label">Send Order to Barista</span>
            </span>
            <span id="bar-total" className="hb-qr-send-total">{money(basketTotal)}</span>
          </button>
        </div>
      </div>

    <AnimatePresence>
      {selectedItem && <MenuItemModal key="item-modal" item={selectedItem} onClose={() => setSelectedItem(null)} onAdd={(line) => { add(line); triggerCartBounce(); setSelectedItem(null); setMessage(`${line.name} added to your basket.`); }} />}
      {basketOpen && <Basket key="basket-modal" tableNumber={tableNumber} nfcKey={activeKey} settings={settings} menuItems={menu.items} onAddQuick={(u) => { const stdOpts = { size: '', milk: '', extraShot: false, syrup: '', addOn: '', itemNote: '' }; add({ lineKey: buildCartLineKey(idOf(u), stdOpts), id: idOf(u), name: u.name, quantity: 1, unitPrice: Number(u.price || 0), options: stdOpts }); triggerCartBounce(); setMessage(`Added ${u.name} to your basket.`); }} onClose={() => setBasketOpen(false)} />}
      {wifiOpen && <WifiModal key="wifi-modal" settings={settings} onClose={() => setWifiOpen(false)} />}
      {tabOpen && <TableTabModal key="tab-modal" tableNumber={tableNumber} nfcKey={activeKey} onClose={() => setTabOpen(false)} />}
    </AnimatePresence>

    <Suspense fallback={null}>
      <BaristaVoiceAgent
        items={menu.items}
        hasBasketBar={activeTab !== 'reserve'}
        hidden={Boolean(selectedItem || basketOpen || wifiOpen || tabOpen || tablePickerOpen)}
        basketCount={basketCount}
        basketTotal={basketTotal}
        wifiSsid={wifiSsid}
        wifiPass={wifiPass}
        onQuickAdd={addFromBarista}
        onCustomise={(item) => setSelectedItem(item)}
        onOpenBasket={() => requireTableOrRun('basket', () => setBasketOpen(true))}
        onOpenWifi={() => { setWifiDrawerOpen(true); setWifiOpen(true); }}
        onCallWaiter={() => serviceRequest('waiter')}
        onRequestBill={() => serviceRequest('bill')}
      />
    </Suspense>
  </main></div>;
}

function StatusPage() {
  const { orderId } = useParams();
  const tableNumber = rememberedTable();
  const [params] = useSearchParams();
  const location = useLocation();
  const token = params.get('token') || '';
  const [order, setOrder] = useState(null);
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const guestProfile = useMemo(() => readGuestProfile(), []);
  const viaQr = useMemo(() => rememberedViaQr(), []);
  const [emailInfo, setEmailInfo] = useState(() => {
    if (location.state?.emailResult) return location.state.emailResult;
    try {
      const saved = sessionStorage.getItem(`brew-house-email-receipt:${orderId}`);
      return saved ? JSON.parse(saved) : null;
    } catch { return null; }
  });
  const [emailInput, setEmailInput] = useState(() => location.state?.customerEmail || guestProfile.email || '');
  const [sendingEmail, setSendingEmail] = useState(false);
  const [emailError, setEmailError] = useState('');
  const [showEmailPreview, setShowEmailPreview] = useState(false);
  useEffect(() => {
    document.title = `Order Tracker — ${SITE_CONFIG.fullName}`;
    loadPublicSettings().then(setSettings);
  }, []);
  const refresh = async () => {
    const posState = getPosState();
    const cloudMatch = (posState.orders || []).find((o) => String(o.id) === String(orderId));
    const localMatch = readLocalOrder(orderId);
    const liveBackend = hasLiveSocketBackend();

    if (cloudMatch) {
      const tableReceiptAt = posState.receipts?.[cloudMatch.tableNumber]?.sentAt || null;
      setOrder({
        ...(localMatch || {}),
        ...cloudMatch,
        receiptSentAt: cloudMatch.receiptSentAt || tableReceiptAt,
        status: cloudMatch.stage === 'confirmed' ? 'Received' : stageToCustomerStatus(cloudMatch.orderStatus || cloudMatch.status || cloudMatch.stage),
      });
      setError('');
      setLoading(false);
      if (!liveBackend || !token) return;
    } else if (localMatch) {
      setOrder({
        ...localMatch,
        status: localMatch.stage === 'confirmed' ? 'Received' : stageToCustomerStatus(localMatch.orderStatus || localMatch.status || localMatch.stage),
      });
      setError('');
      setLoading(false);
      if (!liveBackend || !token) return;
    }

    if (!token) {
      if (!cloudMatch && !localMatch) {
        setError('This status link is missing its access token. Use the link from your order confirmation.');
        setLoading(false);
      }
      return;
    }
    try {
      const data = await api(`/api/orders/${encodeURIComponent(orderId)}/status?token=${encodeURIComponent(token)}`);
      const apiOrder = data?.order || data;
      if (apiOrder) {
        setOrder((prev) => ({
          ...(prev || {}),
          ...apiOrder,
          status: apiOrder.stage === 'confirmed' ? 'Received' : stageToCustomerStatus(apiOrder.orderStatus || apiOrder.status || apiOrder.stage),
          paid: apiOrder.paymentStatus === 'paid' || Boolean(apiOrder.paid),
          receiptSentAt: apiOrder.receiptSentAt || prev?.receiptSentAt || null,
        }));
      }
      setError('');
    } catch (requestError) {
      if (!cloudMatch && !localMatch) {
        setError(requestError.message || 'Could not load order status.');
      }
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    let active = true;
    refresh();
    const pollPublicOrder = () => {
      fetchPublicOrderStatus(orderId).then((publicOrder) => {
        if (!active || !publicOrder) return;
        const normalizedStatus = publicOrder.stage === 'confirmed'
          ? 'Received'
          : stageToCustomerStatus(publicOrder.orderStatus || publicOrder.status || publicOrder.stage);
        setOrder((prev) => ({
          ...(prev || {}),
          ...publicOrder,
          status: normalizedStatus,
        }));
        setError('');
        setLoading(false);
      }).catch(() => {});
    };
    pollPublicOrder();
    const publicTimer = window.setInterval(() => {
      if (!document.hidden) pollPublicOrder();
    }, 3500);
    const timer = window.setInterval(refresh, 20000);
    const unsubPos = subscribePos(() => { if (active) refresh(); });
    let socket;
    try {
      socket = getSocket();
      socket.emit('join_order', { orderId, accessToken: token, token });
      if (tableNumber) socket.emit('join_table', { tableNumber: Number(tableNumber) });
      const update = (payload) => { if (!payload?.id && !payload?._id && !payload?.orderId || String(payload.id || payload._id || payload.orderId) === String(orderId)) refresh(); };
      socket.on('order_updated', update);
      return () => { active = false; window.clearInterval(publicTimer); unsubPos(); window.clearInterval(timer); socket.off('order_updated', update); socket.emit('leave_order', { orderId, accessToken: token, token }); };
    } catch { return () => { active = false; window.clearInterval(publicTimer); unsubPos(); window.clearInterval(timer); }; }
  }, [orderId, token, tableNumber]);
  const rawState = order?.status || order?.orderStatus || order?.stage || 'Received';
  const state = order?.stage === 'confirmed' ? 'Received' : stageToCustomerStatus(rawState);
  const normalizedState = statusLabel(state);
  const activeIndex = CUSTOMER_STATUSES.findIndex((status) => status.toLowerCase() === normalizedState.toLowerCase());
  const cancelled = String(state).toLowerCase() === 'cancelled';
  const currentStageIndex = activeIndex < 0 ? 0 : activeIndex;
  if (loading && !order) return <div className="hb-root"><main className="hb-nfc-page"><CustomerHeader tableNumber={tableNumber} viaQr={viaQr} /><div className="hb-band hb-band-vanilla hb-section"><div className="hb-container"><Loading label="Checking your order…" /></div></div></main></div>;
  return (
    <div className="hb-root">
      <main className="hb-nfc-page">
        <CustomerHeader tableNumber={tableNumber} viaQr={viaQr} />
        <section className="hb-band hb-band-cherry hb-hero hb-menu-hero hb-sub-hero">
          <div className="hb-container hb-menu-hero-inner">
            <HeroEntrance role="st1" className="hb-menu-float-tl">
              <PhotoMedallion src="/images/card-flat-white.jpg" alt="" shape="flower" size={110} />
            </HeroEntrance>
            <HeroEntrance role="st2" className="hb-menu-float-tr">
              <StickerBadge shape="burst" tone="pistachio" size="md">
                <span>Live</span>
                <span>{normalizedState}</span>
              </StickerBadge>
            </HeroEntrance>
            <HeroEntrance role="h1">
              <h1 className="hb-h1">{cancelled ? 'Order cancelled' : `Your order is ${statusLabel(state).toLowerCase()}`}</h1>
            </HeroEntrance>
            <HeroEntrance role="sub">
              <p className="hb-lead hb-hero-lead">
                {cancelled ? 'Please contact our team if you need help.' : 'Live synced with our baristas — this page updates automatically as your drinks are poured.'}
              </p>
            </HeroEntrance>
            <HeroEntrance role="btns">
              <div className="hb-hero-actions">
                <DoodleButton shape="ticket" tone="vanilla" to={tableHref(tableNumber)}>
                  {tableNumber ? `Back to Table #${tableNumber} Menu →` : 'Back to Table Menu →'}
                </DoodleButton>
              </div>
            </HeroEntrance>
          </div>
        </section>

        <SectionEdge variant="scallop" topColor="#B83A2E" bottomColor="#FBF4E8" />

        <section className="hb-band hb-band-vanilla hb-section">
          <div className="hb-container" style={{ maxWidth: 820 }}>
            <Reveal variant="card">
              <section className="status-card hb-card" style={{ margin: '0 auto' }}>
                <span className="hb-label">{location.state?.orderNumber ? `Order ${location.state.orderNumber}` : 'Live order tracker'}</span>
                <span className="status-illustration" aria-hidden="true">
                  {cancelled ? <CoffeeBeanDoodle style={{ width: 52, height: 52 }} /> : normalizedState === 'Ready' || normalizedState === 'Served' ? <SparkleDoodle style={{ width: 54, height: 54 }} /> : <CoffeeCupDoodle style={{ width: 56, height: 56 }} />}
                </span>
                <div className="hb-status-live-pill">
                  <span className={`hb-status-live-dot ${cancelled ? 'is-cancelled' : ''}`} aria-hidden="true" />
                  <span>{cancelled ? 'Order cancelled' : 'Live sync active · Updates automatically'}</span>
                </div>
                {!cancelled && (
                  <div className="hb-status-progress-track" aria-hidden="true">
                    <motion.div
                      className="hb-status-progress-fill"
                      initial={false}
                      animate={{
                        width: `${Math.round((currentStageIndex / Math.max(1, CUSTOMER_STATUSES.length - 1)) * 100)}%`,
                      }}
                      transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
                    />
                  </div>
                )}
                <div className={`status-steps ${cancelled ? 'is-cancelled' : ''}`}>
                  {CUSTOMER_STATUSES.map((status, index) => {
                    const isDone = !cancelled && index < currentStageIndex;
                    const isCurrent = !cancelled && index === currentStageIndex;
                    return (
                      <motion.div
                        key={status}
                        className={`step-box ${isDone ? 'done' : ''} ${isCurrent ? 'current' : ''}`}
                        initial={{ opacity: 0, y: 18, scale: 0.92 }}
                        animate={{ opacity: 1, y: 0, scale: isCurrent ? 1.03 : 1 }}
                        transition={{ type: 'spring', duration: 0.55, bounce: 0.3, delay: 0.08 + index * 0.08 }}
                      >
                        <span className="step-dot">{isDone ? '✓' : index + 1}</span>
                        <span>{status}</span>
                      </motion.div>
                    );
                  })}
                </div>
                {order?.orderNumber && (
                  <div className="order-reference">
                    Order ID <strong>{order.orderNumber}</strong>
                  </div>
                )}
                {(order?.tableNumber || tableNumber) && (
                  <div className="order-reference">
                    Table Tab <strong>Table #{order?.tableNumber || tableNumber}{order?.tableSessionId ? ` · ${order.tableSessionId.slice(-6).toUpperCase()}` : ''}</strong>
                  </div>
                )}

                {Array.isArray(order?.items) && order.items.length > 0 && (
                  <div style={{ margin: '14px 0', padding: '14px 16px', borderRadius: 14, background: '#FFFDF9', border: '1.5px solid rgba(59,33,23,0.18)', textAlign: 'left' }}>
                    <span className="hb-label" style={{ display: 'block', marginBottom: 8 }}>Order Items</span>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {order.items.map((item, idx) => {
                        const qty = Number(item.quantity) || 1;
                        const unitPrice = Number(item.unitPrice ?? item.price ?? 0);
                        const lineTotal = Number(item.lineTotal) || unitPrice * qty;
                        const opts = item.options || item;
                        const mod = item.modifier && item.modifier !== 'Standard'
                          ? item.modifier
                          : [opts.size, opts.milk && opts.milk !== 'Regular' && `${opts.milk} milk`, opts.extraShot && '+1 shot', opts.syrup && opts.syrup !== 'None' && opts.syrup, opts.addOn && opts.addOn !== 'None' && opts.addOn, opts.itemNote].filter(Boolean).join(' · ');
                        return (
                          <div key={`${item.name}-${idx}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10, paddingBottom: 6, borderBottom: idx < order.items.length - 1 ? '1px dashed rgba(59,33,23,0.15)' : 'none' }}>
                            <div>
                              <strong>{qty}× {item.name}</strong>
                              {mod && <div style={{ fontSize: 12, color: '#6E5245', marginTop: 2 }}>{mod}</div>}
                            </div>
                            <strong style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{money(lineTotal)}</strong>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {(() => {
                  const itemsSub = Number(order?.subtotal) || (order?.items || []).reduce((s, i) => s + (Number(i.unitPrice ?? i.price) || 0) * (Number(i.quantity) || 1), 0);
                  const discountPct = Number(order?.discountPct || 0);
                  const discountAmt = Number(order?.discountAmount || (discountPct > 0 ? Math.round((itemsSub * discountPct) / 100) : 0));
                  const taxableSub = Math.max(0, itemsSub - discountAmt);
                  const payLow = String(order?.paymentMethod || '').toLowerCase();
                  const isCash = !payLow || payLow.includes('cash') || payLow === 'counter';
                  const gstPct = order?.gstRate ?? (isCash ? 16 : 5);
                  const estTax = order?.gstAmount != null && order?.paid ? order.gstAmount : Math.round((taxableSub * gstPct) / 100);
                  const estTotal = order?.paid ? (Number(order?.grandTotal ?? order?.total) || taxableSub + estTax) : (taxableSub + estTax);
                  return (
                    <>
                      {itemsSub > 0 && (
                        <div className="order-reference">
                          <span>Subtotal</span>{' '}
                          <strong>{money(itemsSub)}</strong>
                        </div>
                      )}
                      {discountAmt > 0 && (
                        <div className="order-reference">
                          <span>VIP Discount{discountPct > 0 ? ` (${discountPct}%)` : ''}</span>{' '}
                          <strong>−{money(discountAmt)}</strong>
                        </div>
                      )}
                      {itemsSub > 0 && (
                        <div className="order-reference">
                          <span>{order?.paid ? `PRA GST (${gstPct}% ${order.paymentMethod || 'POS'})` : `Est. PRA GST (${gstPct}% ${isCash ? 'Cash' : 'Card/QR'})`}</span>{' '}
                          <strong>{money(estTax)}</strong>
                        </div>
                      )}
                      {estTotal > 0 && (
                        <div className="order-reference">
                          <span>{order?.paid ? 'Paid Total' : 'Estimated Total'}</span>{' '}
                          <strong>{money(estTotal)}</strong>
                        </div>
                      )}
                    </>
                  );
                })()}

                <div style={{ margin: '18px 0 12px', display: 'flex', justifyContent: 'center' }}>
                  <DoodleButton shape="ticket" tone="pistachio" to={tableHref(order?.tableNumber || tableNumber)}>
                    + Add More Items to Table Tab
                  </DoodleButton>
                </div>
                {order?.paid && (
                  <Notice tone="success">
                    Paid &amp; settled via {order.paymentMethod || 'POS'} — thank you for visiting Brew House!
                  </Notice>
                )}
                {!order?.paid && order?.receiptSentAt && (
                  <Notice tone="success">
                    Digital receipt received from cashier for Table #{order.tableNumber || tableNumber}.
                  </Notice>
                )}
                {error && <Notice tone="error">{error}</Notice>}

                {/* Email Confirmation Notification Status + On-Demand Email Receipt Sender */}
                {!cancelled && (
                  <div
                    style={{
                      margin: '16px 0',
                      padding: '14px 16px',
                      borderRadius: 16,
                      background: '#FFFDF8',
                      border: '1.5px solid rgba(59, 33, 23, 0.22)',
                      textAlign: 'left',
                    }}
                  >
                    {emailInfo?.ok ? (
                      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                        <div>
                          <strong style={{ display: 'block', fontSize: 13.5, color: '#166534' }}>
                            {emailInfo.delivered
                              ? `✓ Order confirmation emailed to ${emailInfo.to}`
                              : `✓ Confirmation email ready for ${emailInfo.to}`}
                          </strong>
                          <small style={{ color: '#5C4033', fontSize: 12 }}>
                            Includes your itemized receipt, live tracker link, and Google Maps review invite.
                          </small>
                        </div>
                        {emailInfo.previewHtml && (
                          <button
                            type="button"
                            className="hb-bistro-note-chip"
                            onClick={() => setShowEmailPreview(true)}
                          >
                            Preview Email
                          </button>
                        )}
                      </div>
                    ) : (
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          const clean = emailInput.trim().toLowerCase();
                          if (!CUSTOMER_EMAIL_RE.test(clean)) {
                            setEmailError('Please enter a valid email address.');
                            return;
                          }
                          setEmailError('');
                          setSendingEmail(true);
                          saveGuestProfile(guestProfile.name || order?.customerName || '', guestProfile.phone || order?.phone || '', clean);
                          const itemsSub = Number(order?.subtotal) || (order?.items || []).reduce((s, i) => s + (Number(i.unitPrice ?? i.price) || 0) * (Number(i.quantity) || 1), 0);
                          const payLow = String(order?.paymentMethod || '').toLowerCase();
                          const gstPct = !payLow || payLow.includes('cash') || payLow === 'counter' ? 16 : 5;
                          const estTax = Number(order?.tax) || Math.round((itemsSub * gstPct) / 100);
                          const estTotal = Number(order?.grandTotal ?? order?.total) || (itemsSub + estTax);
                          const res = await triggerOrderConfirmationEmail({
                            to: clean,
                            customerName: order?.customerName || order?.guestName || guestProfile.name || 'Guest',
                            orderId,
                            orderNumber: order?.orderNumber || location.state?.orderNumber || 'BH-ORDER',
                            tableNumber: order?.tableNumber || tableNumber,
                            items: order?.items || [],
                            subtotal: itemsSub,
                            tax: estTax,
                            total: estTotal,
                            paymentMethod: order?.paymentMethod || 'counter',
                          });
                          setSendingEmail(false);
                          if (res?.ok) setEmailInfo(res);
                          else setEmailError('Could not send confirmation email right now.');
                        }}
                        style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
                      >
                        <strong style={{ fontSize: 13.5, color: '#3B2117' }}>Want this order confirmation in your inbox?</strong>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                          <input
                            type="email"
                            value={emailInput}
                            onChange={(e) => { setEmailInput(e.target.value); setEmailError(''); }}
                            placeholder="Enter your email address…"
                            aria-label="Email address for order confirmation"
                            className="hb-bistro-input"
                            style={{ flex: '1 1 200px', minWidth: 0 }}
                          />
                          <button
                            type="submit"
                            disabled={sendingEmail}
                            className="hb-bistro-submit-btn"
                            style={{ padding: '10px 16px', fontSize: 13 }}
                          >
                            {sendingEmail ? 'Sending…' : 'Send Confirmation Email'}
                          </button>
                        </div>
                        {emailError && <small style={{ color: '#B83A2E', fontWeight: 700 }}>{emailError}</small>}
                      </form>
                    )}
                  </div>
                )}

                {/* Always-Accessible Google Maps Review Card on Order Confirmation */}
                {!cancelled && (
                  <div
                    className="review-cta-block"
                    style={{
                      margin: '16px 0',
                      padding: '16px 18px',
                      borderRadius: 16,
                      background: '#FEF6E4',
                      border: '1.5px solid #D99B16',
                      textAlign: 'center',
                    }}
                  >
                    <div style={{ fontSize: 17, letterSpacing: 2, color: '#D99B16', marginBottom: 4 }} aria-hidden="true">★★★★★</div>
                    <strong style={{ display: 'block', fontSize: 15, color: '#3B2117', marginBottom: 4 }}>
                      Loving Brew House Cafe?
                    </strong>
                    <p style={{ margin: '0 0 12px', fontSize: 13, color: '#5C4033' }}>
                      Help fellow coffee lovers find us in Gulberg III — tap below to leave a quick Google Maps review!
                    </p>
                    <DoodleButton
                      shape="ticket"
                      tone="cherry"
                      href={SITE_CONFIG.googleReviewUrl}
                    >
                      ★ Leave a Google Maps Review →
                    </DoodleButton>
                  </div>
                )}

                {showEmailPreview && emailInfo?.previewHtml && (
                  <Modal open title={`Order Confirmation Email (${emailInfo.to})`} onClose={() => setShowEmailPreview(false)}>
                    <iframe
                      title="Order confirmation email preview"
                      srcDoc={emailInfo.previewHtml}
                      style={{ width: '100%', height: 500, border: '1px solid #E2D5C5', borderRadius: 12, background: '#FBF4E8' }}
                    />
                  </Modal>
                )}

                {!cancelled && <PrivateFeedbackBox orderNumber={order?.orderNumber || ''} defaultName={guestProfile.name} defaultPhone={guestProfile.phone} />}
              </section>
            </Reveal>
          </div>
        </section>

        <SectionEdge variant="scallop" topColor="#FBF4E8" bottomColor="#3B2117" />
        <footer className="hb-footer">
          <div className="hb-container">
            <Reveal variant="text">
              <div className="hb-footer-wordmark" style={{ marginTop: 0 }} aria-hidden="true">{SITE_CONFIG.brand}</div>
            </Reveal>
            <div className="hb-footer-bottom">
              <span>© {new Date().getFullYear()} {SITE_CONFIG.fullName} · Live Order Tracker</span>
              <Link to={tableHref(tableNumber)}>Back to menu →</Link>
            </div>
          </div>
        </footer>
      </main>
    </div>
  );
}

const BISTRO_ZONES = [
  { id: 'Any Spot', apiArea: '', label: 'Any Spot', desc: 'Best available table', avail: '12 tables open' },
  { id: 'Indoor', apiArea: 'indoor', label: 'Indoor', desc: 'Velvet booths & espresso bar', avail: '4 booths open' },
  { id: 'Window', apiArea: 'window', label: 'Window', desc: 'Sunlit corner overlooking street', avail: '4 seats open' },
  { id: 'Patio', apiArea: 'outdoor', label: 'Patio', desc: 'Breezy courtyard patio', avail: '4 tables open' },
];

const BISTRO_LEDGER_ZONES = [
  { id: 'Indoor', title: 'Cozy Indoor', meta: '4 velvet booths →' },
  { id: 'Window', title: 'Sunlit Window', meta: '4 counter seats →' },
  { id: 'Patio', title: 'Breezy Outdoor', meta: '4 courtyard tables →' },
];

const BISTRO_FLOORPLAN_TABLES = [
  { code: 'T1 · Window', label: 'T1 · Window Bar', zone: 'Window', meta: '2 seats · Street', number: 1 },
  { code: 'T2 · Window', label: 'T2 · Window Corner', zone: 'Window', meta: '2 seats · Light', number: 2 },
  { code: 'T3 · Window', label: 'T3 · Sunlit Nook', zone: 'Window', meta: '4 seats · Glass', number: 3 },
  { code: 'T4 · Window', label: 'T4 · Corner Alcove', zone: 'Window', meta: '4 seats · View', number: 4 },
  { code: 'T5 · Indoor', label: 'T5 · Velvet Booth', zone: 'Indoor', meta: '4 seats · Booth', number: 5 },
  { code: 'T6 · Indoor', label: 'T6 · Espresso Bar', zone: 'Indoor', meta: '4 seats · Quiet', number: 6 },
  { code: 'T7 · Patio', label: 'T7 · Courtyard', zone: 'Patio', meta: '4 seats · Breezy', number: 7 },
  { code: 'T8 · Patio', label: 'T8 · Garden Bench', zone: 'Patio', meta: '6 seats · Group', number: 8 },
  { code: 'T9 · Patio', label: 'T9 · Olive Tree', zone: 'Patio', meta: '6 seats · Shaded', number: 9 },
  { code: 'T10 · Patio', label: 'T10 · Terrace Long', zone: 'Patio', meta: '8 seats · Group', number: 10 },
  { code: 'T11 · Indoor', label: 'T11 · Roastery Lounge', zone: 'Indoor', meta: '6 seats · Sofa', number: 11 },
  { code: 'T12 · Indoor', label: 'T12 · Community Table', zone: 'Indoor', meta: '8 seats · Group', number: 12 },
];

function parseSlotMinutes(slotLabel) {
  const m = String(slotLabel || '').trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
  if (!m) return null;
  let hh = Number(m[1]);
  const mm = Number(m[2]);
  const mer = (m[3] || '').toUpperCase();
  if (mer === 'PM' && hh < 12) hh += 12;
  if (mer === 'AM' && hh === 12) hh = 0;
  return hh * 60 + mm;
}

function to24HourTime(slotLabel) {
  const mins = parseSlotMinutes(slotLabel);
  if (mins === null) return String(slotLabel || '').trim();
  const hh = Math.floor(mins / 60);
  const mm = mins % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function isPastSlotForDate(slotLabel, selectedDate, todayStr) {
  if (selectedDate !== todayStr) return false;
  const mins = parseSlotMinutes(slotLabel);
  if (mins === null) return false;
  const now = new Date();
  const nowMins = now.getHours() * 60 + now.getMinutes() + 15;
  return mins <= nowMins;
}

const BISTRO_DEFAULT_TIMES = [
  '10:00 AM',
  '12:00 PM',
  '02:00 PM',
  '04:00 PM',
  '06:00 PM',
  '07:30 PM',
  '09:00 PM',
  '10:30 PM',
];

const BISTRO_PEAK_TIMES = new Set(['10:00 AM', '07:30 PM', '19:30', '10:00', '20:00']);

const BISTRO_NOTE_CHIPS = [
  { label: '+ Highchair', value: 'Highchair' },
  { label: '+ Oat milk', value: 'Oat milk' },
  { label: '+ Birthday', value: 'Birthday candle' },
];

const RESERVATIONS_STORAGE_KEY = 'brew-house-reservations-v1';

function readAllSavedReservations() {
  try {
    const raw = JSON.parse(localStorage.getItem(RESERVATIONS_STORAGE_KEY) || '{}');
    if (!raw || typeof raw !== 'object') return [];
    return Object.values(raw)
      .filter((r) => r && r.code)
      .map((r) => ({
        ...r,
        status: r.status || 'confirmed',
        tableCode: r.tableCode || normalizeReservationTableCode(r.preferredTable || r.table) || '',
      }))
      .sort((a, b) => new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime());
  } catch {
    return [];
  }
}

function readSavedReservation(code) {
  if (!code) return null;
  try {
    const map = JSON.parse(localStorage.getItem(RESERVATIONS_STORAGE_KEY) || '{}');
    return map[code] || null;
  } catch {
    return null;
  }
}

function saveReservationLocally(booking) {
  if (!booking?.code) return;
  try {
    const map = JSON.parse(localStorage.getItem(RESERVATIONS_STORAGE_KEY) || '{}');
    map[booking.code] = {
      ...booking,
      status: booking.status || 'confirmed',
      updatedAt: booking.updatedAt || new Date().toISOString(),
    };
    localStorage.setItem(RESERVATIONS_STORAGE_KEY, JSON.stringify(map));
  } catch { /* ignore */ }
}

function ReservationPage({ embedded = false }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const urlCode = searchParams.get('code') || '';
  const today = localDateString();

  useEffect(() => {
    if (!embedded) {
      document.title = `Reserve a Table — ${SITE_CONFIG.fullName}`;
    }
  }, [embedded]);

  const savedBooking = useMemo(() => readSavedReservation(urlCode), [urlCode]);

  const initialSlots = useMemo(
    () => BISTRO_DEFAULT_TIMES.filter((s) => !isPastSlotForDate(s, savedBooking?.date || today, today)),
    [savedBooking?.date, today],
  );
  const tomorrowStr = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return localDateString(d);
  }, []);

  const [date, setDate] = useState(() => (
    savedBooking?.date || (initialSlots.length > 0 ? today : tomorrowStr)
  ));
  const [guests, setGuests] = useState(() => {
    const m = String(savedBooking?.guests || '').match(/\d+/);
    return m ? m[0] : '2';
  });
  const [zone, setZone] = useState(savedBooking?.zone || 'Any Spot');
  const [preferredTable, setPreferredTable] = useState(savedBooking?.preferredTable || '');
  const savedGuest = useMemo(() => readGuestProfile(), []);
  const [name, setName] = useState(savedBooking?.guestName || savedGuest.name || '');
  const [phone, setPhone] = useState(savedBooking?.phone || savedGuest.phone || '');
  const [note, setNote] = useState(savedBooking?.note || '');
  const [slots, setSlots] = useState(() => (initialSlots.length > 0 ? initialSlots : BISTRO_DEFAULT_TIMES));
  const [time, setTime] = useState(() => (
    savedBooking?.time || (initialSlots.length > 0 ? initialSlots[0] : BISTRO_DEFAULT_TIMES[0])
  ));
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [error, setError] = useState('');
  const [statusNotice, setStatusNotice] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [editingCode, setEditingCode] = useState('');
  const [myBookings, setMyBookings] = useState(() => readAllSavedReservations());
  const [cloudBookings, setCloudBookings] = useState([]);
  const [bookingSearch, setBookingSearch] = useState('');
  const [bookingFilter, setBookingFilter] = useState('all'); // 'all' | 'confirmed' | 'cancelled'
  const [confirmed, setConfirmed] = useState(() => (
    savedBooking && savedBooking.status !== 'cancelled'
      ? savedBooking
      : (urlCode ? { code: urlCode, summary: 'Your table is held with zero deposit. Show this code at the counter.' } : null)
  ));

  const activeZoneObj = BISTRO_ZONES.find((z) => z.id === zone) || BISTRO_ZONES[0];
  const visibleFloorplanTables = useMemo(
    () => (zone === 'Any Spot' ? BISTRO_FLOORPLAN_TABLES : BISTRO_FLOORPLAN_TABLES.filter((t) => t.zone === zone)),
    [zone],
  );

  // Merge cloud bookings + local bookings (deduplicated by code, local cancellations take immediate precedence)
  const mergedActiveReservations = useMemo(() => {
    const byCode = new Map();
    cloudBookings.forEach((r) => {
      if (r?.code) byCode.set(String(r.code).toUpperCase(), r);
    });
    myBookings.forEach((r) => {
      if (r?.code) byCode.set(String(r.code).toUpperCase(), r);
    });
    return Array.from(byCode.values()).filter((r) => String(r.status || 'confirmed').toLowerCase() !== 'cancelled');
  }, [cloudBookings, myBookings]);

  // Tables already booked for the currently selected date + time (excluding the booking currently being edited)
  const bookedTableCodesAtSlot = useMemo(() => {
    const set = new Set();
    const skip = editingCode.trim().toUpperCase();
    mergedActiveReservations.forEach((r) => {
      if (skip && String(r.code || '').toUpperCase() === skip) return;
      if (String(r.date || '') === String(date || '') && String(r.time || '').toLowerCase() === String(time || '').toLowerCase()) {
        const code = normalizeReservationTableCode(r.tableCode || r.preferredTable || r.table);
        if (code) set.add(code);
      }
    });
    return set;
  }, [mergedActiveReservations, date, time, editingCode]);

  // Time slots where all 12 tables are booked on the selected date
  const fullSlotsOnDate = useMemo(() => {
    const counts = new Map();
    const skip = editingCode.trim().toUpperCase();
    mergedActiveReservations.forEach((r) => {
      if (skip && String(r.code || '').toUpperCase() === skip) return;
      if (String(r.date || '') !== String(date || '')) return;
      const tKey = String(r.time || '').trim();
      const tbl = normalizeReservationTableCode(r.tableCode || r.preferredTable || r.table);
      if (!tKey || !tbl) return;
      if (!counts.has(tKey)) counts.set(tKey, new Set());
      counts.get(tKey).add(tbl);
    });
    const full = new Set();
    counts.forEach((tablesSet, tKey) => {
      if (tablesSet.size >= BISTRO_FLOORPLAN_TABLES.length) full.add(tKey);
    });
    return full;
  }, [mergedActiveReservations, date, editingCode]);

  // Fetch live cloud reservation occupancy from /api/pos-sync?scope=reservations&date=...
  useEffect(() => {
    if (!date) return undefined;
    let active = true;
    setLoadingSlots(true);
    const validSlots = BISTRO_DEFAULT_TIMES.filter((s) => !isPastSlotForDate(s, date, today));
    setSlots(validSlots);
    setTime((prev) => (validSlots.includes(prev) ? prev : (validSlots[0] || '')));

    fetch(`/api/pos-sync?scope=reservations&date=${encodeURIComponent(date)}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active) return;
        if (Array.isArray(data?.reservations)) {
          setCloudBookings(data.reservations);
        }
      })
      .catch(() => { /* offline localStorage fallback continues cleanly */ })
      .finally(() => {
        if (active) setLoadingSlots(false);
      });

    return () => { active = false; };
  }, [date, today]);

  // If the user switches date/time to a slot where their previously selected table is already booked, clear it with a hint
  useEffect(() => {
    const curTableCode = normalizeReservationTableCode(preferredTable);
    if (curTableCode && bookedTableCodesAtSlot.has(curTableCode)) {
      setPreferredTable('');
      setError(`${curTableCode} is already booked at ${time} on ${date}. Please choose another available table.`);
    }
  }, [bookedTableCodesAtSlot, preferredTable, time, date]);

  function handleSelectZone(nextZone) {
    setZone(nextZone);
    if (nextZone !== 'Any Spot' && preferredTable) {
      const match = BISTRO_FLOORPLAN_TABLES.find((t) => t.label === preferredTable);
      if (match && match.zone !== nextZone) {
        setPreferredTable('');
      }
    }
  }

  function handleFloorplanClick(tableObj) {
    const tCode = `T${tableObj.number}`;
    if (bookedTableCodesAtSlot.has(tCode)) {
      setError(`${tCode} (${tableObj.label}) is already booked for ${time} on ${date}. Please pick an open table.`);
      return;
    }
    setError('');
    if (preferredTable === tableObj.label) {
      setPreferredTable('');
    } else {
      setPreferredTable(tableObj.label);
      if (zone !== 'Any Spot' && zone !== tableObj.zone) {
        setZone(tableObj.zone);
      }
    }
  }

  function appendQuickNote(chipValue) {
    setNote((prev) => {
      const cleaned = prev.trim();
      if (!cleaned) return chipValue;
      if (cleaned.toLowerCase().includes(chipValue.toLowerCase())) return cleaned;
      return `${cleaned}, ${chipValue}`;
    });
  }

  async function submit(event) {
    event.preventDefault();
    if (submitting) return;
    const cleanName = name.trim();
    const cleanPhone = phone.trim();
    if (!date || date < today) {
      setError('Please pick today or a future date.');
      return;
    }
    if (!time) {
      setError('Please pick an available time slot.');
      return;
    }
    if (cleanName.length < 2) {
      setError('Please enter your name (at least 2 characters).');
      return;
    }
    if (cleanPhone.replace(/\D/g, '').length < 7) {
      setError('Please enter a valid phone number (at least 7 digits).');
      return;
    }

    // Strict client-side double-booking conflict check (against both cloud & localStorage bookings)
    const requestedTableCode = normalizeReservationTableCode(preferredTable);
    const localConflict = findReservationConflict(mergedActiveReservations, {
      date,
      time,
      tableCode: requestedTableCode,
      excludeCode: editingCode,
    });
    if (localConflict.conflict) {
      setError(localConflict.message);
      return;
    }

    setError('');
    setStatusNotice('');
    setSubmitting(true);

    const isUpdate = Boolean(editingCode);
    const assignedTableCode = localConflict.assignedTable || requestedTableCode || 'T1';
    const matchedTableObj = BISTRO_FLOORPLAN_TABLES.find((t) => `T${t.number}` === assignedTableCode);
    const resolvedTableLabel = preferredTable.trim() || matchedTableObj?.label || assignedTableCode;
    const guestCountNum = Number(guests) || 2;
    const guestCountLabel = guestCountNum === 1 ? '1 guest' : `${guestCountNum} guests`;
    const bookingCode = isUpdate ? editingCode : `BH-${Math.floor(1000 + Math.random() * 9000)}`;

    saveGuestProfile(cleanName, cleanPhone);

    let finalBooking = null;
    try {
      const syncRes = await fetch('/api/pos-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: isUpdate ? 'update_reservation' : 'create_reservation',
          payload: {
            code: bookingCode,
            guestName: cleanName,
            phone: cleanPhone,
            date,
            time,
            guestsCount: guestCountNum,
            guests: guestCountLabel,
            zone,
            tableCode: assignedTableCode,
            preferredTable: resolvedTableLabel,
            note: note.trim(),
          },
        }),
      });
      const syncData = await syncRes.json().catch(() => ({}));
      if (syncRes.status === 409) {
        setError(syncData?.error || 'That table and time slot was just booked by another guest. Please select another slot.');
        // Refresh live occupancy immediately
        fetch(`/api/pos-sync?scope=reservations&date=${encodeURIComponent(date)}`, { cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => { if (Array.isArray(d?.reservations)) setCloudBookings(d.reservations); })
          .catch(() => {});
        return;
      }
      if (!syncRes.ok && syncRes.status >= 400 && syncRes.status < 500) {
        setError(syncData?.error || 'Please check your booking details and try again.');
        return;
      }
      if (syncData?.reservation) {
        finalBooking = syncData.reservation;
      }
    } catch {
      // Offline / local dev fallback: still persist locally in localStorage
    } finally {
      setSubmitting(false);
    }

    const finalCode = finalBooking?.code || bookingCode;
    const finalTableCode = finalBooking?.tableCode || assignedTableCode;
    const finalTableLabel = finalBooking?.preferredTable || resolvedTableLabel;
    const nowIso = new Date().toISOString();
    const summaryText = `Table ${finalTableCode} held for ${cleanName} (${guestCountLabel}, ${zone} · ${finalTableLabel} at ${time} on ${date}). Zero deposit — show this code at the counter.`;

    const bookingRecord = {
      code: finalCode,
      summary: summaryText,
      guestName: cleanName,
      phone: cleanPhone,
      date,
      time,
      guestsCount: guestCountNum,
      guests: guestCountLabel,
      zone,
      tableCode: finalTableCode,
      preferredTable: finalTableLabel,
      table: finalTableLabel,
      note: note.trim(),
      status: 'confirmed',
      depositAmount: 0,
      createdAt: finalBooking?.createdAt || nowIso,
      updatedAt: nowIso,
    };

    saveReservationLocally(bookingRecord);
    setMyBookings(readAllSavedReservations());
    setCloudBookings((prev) => {
      const next = prev.filter((r) => String(r.code).toUpperCase() !== finalCode.toUpperCase());
      return [bookingRecord, ...next];
    });
    setEditingCode('');
    setConfirmed(bookingRecord);
    setStatusNotice(isUpdate ? `Reservation ${finalCode} updated successfully.` : `Reservation ${finalCode} confirmed and saved.`);
    if (!embedded) {
      setSearchParams({ code: finalCode }, { replace: true });
    }
  }

  function startEditBooking(booking) {
    if (!booking) return;
    setEditingCode(booking.code);
    setConfirmed(null);
    setError('');
    setStatusNotice('');
    if (booking.date && booking.date >= today) setDate(booking.date);
    const gm = String(booking.guestsCount || booking.guests || '2').match(/\d+/);
    if (gm) setGuests(gm[0]);
    setZone(booking.zone || 'Any Spot');
    setPreferredTable(booking.preferredTable || booking.table || '');
    setName(booking.guestName || '');
    setPhone(booking.phone || '');
    setNote(booking.note || '');
    if (booking.time) setTime(booking.time);
    if (!embedded && urlCode) {
      setSearchParams({}, { replace: true });
    }
    document.getElementById('reserve')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function modifyBooking() {
    if (confirmed?.code) {
      startEditBooking(confirmed);
      return;
    }
    setConfirmed(null);
    setEditingCode('');
    if (!embedded && urlCode) {
      setSearchParams({}, { replace: true });
    }
  }

  async function cancelBooking(booking) {
    if (!booking?.code) return;
    const cancelledRecord = {
      ...booking,
      status: 'cancelled',
      cancelledAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    saveReservationLocally(cancelledRecord);
    setMyBookings(readAllSavedReservations());
    setCloudBookings((prev) => prev.filter((r) => String(r.code).toUpperCase() !== String(booking.code).toUpperCase()));
    if (confirmed?.code === booking.code) {
      setConfirmed(null);
      if (!embedded && urlCode) setSearchParams({}, { replace: true });
    }
    if (editingCode === booking.code) {
      setEditingCode('');
    }
    setStatusNotice(`Booking ${booking.code} cancelled — ${booking.tableCode || 'slot'} is now open again.`);

    try {
      await fetch('/api/pos-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'cancel_reservation',
          payload: { code: booking.code },
        }),
      });
    } catch { /* local cancellation already persisted */ }
  }

  function viewBookingPass(booking) {
    if (!booking) return;
    setEditingCode('');
    setError('');
    setConfirmed(booking);
    if (!embedded) {
      setSearchParams({ code: booking.code }, { replace: true });
    }
    document.getElementById('reserve')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  const filteredMyBookings = useMemo(() => {
    const q = bookingSearch.trim().toLowerCase();
    return myBookings.filter((b) => {
      const st = String(b.status || 'confirmed').toLowerCase();
      if (bookingFilter !== 'all' && st !== bookingFilter) return false;
      if (!q) return true;
      const hay = `${b.code} ${b.guestName} ${b.phone} ${b.zone} ${b.tableCode} ${b.preferredTable} ${b.date} ${b.time} ${b.note || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [myBookings, bookingSearch, bookingFilter]);

  const activeBookingsCount = useMemo(
    () => myBookings.filter((b) => String(b.status || 'confirmed').toLowerCase() !== 'cancelled').length,
    [myBookings],
  );
  const estPartySpend = (Number(guests) || 2) * 1200;

  const guestSummaryLabel = Number(guests) === 1 ? '1 guest' : Number(guests) >= 6 ? `${guests}+ guests` : `${guests} guests`;
  const whatsappHref = confirmed?.code
    ? (() => {
        const parts = [
          confirmed.guests,
          confirmed.zone,
          confirmed.time && confirmed.date ? `${confirmed.time} on ${confirmed.date}` : (confirmed.time || confirmed.date),
        ].filter(Boolean);
        const detailSuffix = parts.length ? ` (${parts.join(' · ')})` : '';
        return `https://wa.me/?text=${encodeURIComponent(`My Brew House Cafe table reservation code is ${confirmed.code}${detailSuffix}. See you at Brew House!`)}`;
      })()
    : '';

  const bistroSpread = (
    <section id="reserve" className="hb-bistro-band" aria-label="Reserve a seat at Brew House">
      <div className="hb-bistro-container">
        <div className="hb-bistro-spread">
          {/* Left Dark Espresso Bistro Card */}
          <aside className="hb-bistro-aside">
            <div>
              <div className="hb-bistro-photo-wrap">
                <img
                  src="/images/hero-table.jpg"
                  alt="Sunlit wooden table with freshly poured specialty coffee inside Brew House Cafe"
                  className="hb-bistro-photo"
                />
                <span className="hb-bistro-photo-badge">Zero Deposit</span>
              </div>

              <div className="hb-bistro-aside-body">
                <div className="hb-bistro-aside-top">
                  <span className="hb-bistro-eyebrow-mono">Book Ahead</span>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M17 8h1a4 4 0 1 1 0 8h-1" />
                    <path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z" />
                    <line x1="6" y1="2" x2="6" y2="4" />
                    <line x1="10" y1="2" x2="10" y2="4" />
                    <line x1="14" y1="2" x2="14" y2="4" />
                  </svg>
                </div>

                <h1 className="hb-bistro-title">
                  Reserve a seat, <span>your table awaits</span>
                </h1>

                <p className="hb-bistro-copy">
                  Choose a seating zone and open time slot. Your reservation locks in immediately with an instant WhatsApp pass.
                </p>

                {/* Interactive Typographic Zone Ledger (Syncs with Form) */}
                <div className="hb-bistro-zone-ledger">
                  {BISTRO_LEDGER_ZONES.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={`hb-bistro-zone-row ${zone === item.id ? 'is-active' : ''}`}
                      onClick={() => handleSelectZone(item.id)}
                    >
                      <strong>{item.title}</strong>
                      <span>{item.meta}</span>
                    </button>
                  ))}
                </div>

                {/* Bistro Table Pass Perks */}
                <div className="hb-bistro-perks">
                  <div>
                    <p className="hb-bistro-perk-label">Pass Delivery</p>
                    <p className="hb-bistro-perk-val">Instant WhatsApp QR</p>
                  </div>
                  <div>
                    <p className="hb-bistro-perk-label">Hold Window</p>
                    <p className="hb-bistro-perk-val">15-minute grace period</p>
                  </div>
                </div>
              </div>
            </div>

            {/* Live Selected Zone Footer Strip */}
            <div className="hb-bistro-aside-foot">
              <div>
                <p className="hb-bistro-foot-badge">{activeZoneObj.id.toUpperCase()}</p>
                <p className="hb-bistro-foot-title">{activeZoneObj.desc}</p>
              </div>
              <span className="hb-bistro-foot-avail">{activeZoneObj.avail}</span>
            </div>
          </aside>

          {/* Right Ivory Bistro Docket Reservation Card */}
          <section className="hb-bistro-docket" aria-label="Table reservation docket">
            <div>
              <div className="hb-bistro-docket-head">
                <div>
                  <p className="hb-bistro-docket-num">Docket No. 042 · Table Reservation</p>
                  <h2 className="hb-bistro-docket-title">Plan your visit</h2>
                </div>
                <span className="hb-bistro-confirm-pill">Instant Confirm</span>
              </div>

              {error && <Notice tone="error" onClose={() => setError('')}>{error}</Notice>}
              {statusNotice && !error && <Notice tone="success" onClose={() => setStatusNotice('')}>{statusNotice}</Notice>}

              {editingCode && !confirmed && (
                <div className="hb-bistro-edit-banner" role="status">
                  <span>Editing booking <strong>{editingCode}</strong> — update slot or table below.</span>
                  <button
                    type="button"
                    className="hb-bistro-note-chip"
                    onClick={() => { setEditingCode(''); setError(''); }}
                  >
                    Cancel edit
                  </button>
                </div>
              )}

              <AnimatePresence mode="wait" initial={false}>
                {confirmed ? (
                  <motion.div
                    key="bistro-confirmed"
                    className="hb-bistro-confirm-box"
                    initial={{ opacity: 0, y: 12, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ type: 'spring', stiffness: 360, damping: 28 }}
                  >
                    <div className="hb-bistro-confirm-top">
                      <div>
                        <span className="hb-bistro-confirm-eyebrow">Instant Booking Code</span>
                        <h3 className="hb-bistro-confirm-code">{confirmed.code}</h3>
                      </div>
                      <span className="hb-bistro-confirmed-badge">Confirmed</span>
                    </div>
                    <p className="hb-bistro-confirm-text">{confirmed.summary}</p>
                    {confirmed.date && (
                      <div className="hb-bistro-confirm-pass">
                        <div className="hb-bistro-confirm-qr">
                          <QRCodeSVG
                            value={`BREWHOUSE-RES:${confirmed.code}:${confirmed.date}:${confirmed.time}:${confirmed.guests}`}
                            size={86}
                            level="M"
                            includeMargin
                          />
                        </div>
                        <div className="hb-bistro-confirm-meta">
                          <div>
                            <span className="hb-bistro-field-hint" style={{ textTransform: 'uppercase' }}>Date &amp; Time</span>
                            <div style={{ fontWeight: 700, marginTop: 2 }}>{confirmed.date} · {confirmed.time}</div>
                          </div>
                          <div>
                            <span className="hb-bistro-field-hint" style={{ textTransform: 'uppercase' }}>Party &amp; Spot</span>
                            <div style={{ fontWeight: 700, marginTop: 2 }}>{confirmed.guests} · {confirmed.zone} ({confirmed.table})</div>
                          </div>
                          {confirmed.note && (
                            <div>
                              <span className="hb-bistro-field-hint" style={{ textTransform: 'uppercase' }}>Bar Notes</span>
                              <div style={{ fontWeight: 600, marginTop: 2 }}>{confirmed.note}</div>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                    <div className="hb-bistro-confirm-actions">
                      <a
                        href={whatsappHref}
                        target="_blank"
                        rel="noreferrer"
                        className="hb-bistro-wa-btn"
                      >
                        Save Pass to WhatsApp
                      </a>
                      <button
                        type="button"
                        className="hb-bistro-edit-link"
                        onClick={modifyBooking}
                      >
                        Modify reservation
                      </button>
                      <button
                        type="button"
                        className="hb-bistro-edit-link is-danger"
                        onClick={() => cancelBooking(confirmed)}
                      >
                        Cancel booking
                      </button>
                    </div>
                  </motion.div>
                ) : (
                  <motion.form
                    key="bistro-form"
                    className="hb-bistro-form"
                    onSubmit={submit}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.18 }}
                  >
                    {/* Date & Guests */}
                    <div className="hb-bistro-row-2">
                      <label className="hb-bistro-field" htmlFor="res-date">
                        <span className="hb-bistro-field-label">Date</span>
                        <input
                          id="res-date"
                          name="date"
                          type="date"
                          min={today}
                          required
                          value={date}
                          onChange={(e) => setDate(e.target.value)}
                          className="hb-bistro-input is-mono"
                        />
                      </label>

                      <label className="hb-bistro-field" htmlFor="res-guests">
                        <span className="hb-bistro-field-label">Guests</span>
                        <select
                          id="res-guests"
                          name="guests"
                          value={guests}
                          onChange={(e) => setGuests(e.target.value)}
                          className="hb-bistro-select"
                        >
                          <option value="1">1 guest</option>
                          <option value="2">2 guests</option>
                          <option value="3">3 guests</option>
                          <option value="4">4 guests</option>
                          <option value="5">5 guests</option>
                          <option value="6">6+ guests (large table)</option>
                          <option value="8">8 guests (group)</option>
                        </select>
                      </label>
                    </div>

                    {/* Text-Only Seating Zone Selector */}
                    <div className="hb-bistro-field">
                      <span className="hb-bistro-field-label">Seating zone</span>
                      <div className="hb-bistro-vibe-grid" role="group" aria-label="Seating zone">
                        {BISTRO_ZONES.map((z) => (
                          <button
                            key={z.id}
                            type="button"
                            className={`hb-bistro-vibe-pill ${zone === z.id ? 'is-active' : ''}`}
                            aria-pressed={zone === z.id}
                            onClick={() => handleSelectZone(z.id)}
                          >
                            {z.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Interactive Mini Café Floorplan Picker */}
                    <div className="hb-bistro-field">
                      <div className="hb-bistro-field-head">
                        <span className="hb-bistro-field-label">Pick a table (live availability)</span>
                        <span className="hb-bistro-field-hint">
                          {bookedTableCodesAtSlot.size > 0
                            ? `${BISTRO_FLOORPLAN_TABLES.length - bookedTableCodesAtSlot.size}/${BISTRO_FLOORPLAN_TABLES.length} open at ${time}`
                            : 'Tap a spot to reserve'}
                        </span>
                      </div>
                      <div className="hb-bistro-floorplan" role="group" aria-label="Café floorplan spots">
                        {visibleFloorplanTables.map((t) => {
                          const tCode = `T${t.number}`;
                          const isBooked = bookedTableCodesAtSlot.has(tCode);
                          const selected = !isBooked && preferredTable === t.label;
                          return (
                            <button
                              key={t.code}
                              type="button"
                              disabled={isBooked}
                              className={`hb-bistro-table-node ${selected ? 'is-selected' : ''} ${isBooked ? 'is-booked' : ''}`}
                              aria-pressed={selected}
                              onClick={() => handleFloorplanClick(t)}
                            >
                              <span className="hb-bistro-table-code">{t.code}</span>
                              <span className="hb-bistro-table-meta">{isBooked ? 'Booked · Taken' : t.meta}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Available Times */}
                    <div className="hb-bistro-field">
                      <div className="hb-bistro-field-head">
                        <span className="hb-bistro-field-label">Available times</span>
                        <span className="hb-bistro-field-hint">
                          {loadingSlots ? (
                            'Checking slots…'
                          ) : (
                            <>
                              <span className="hb-bistro-peak-dot" aria-hidden="true" />
                              Peak hour
                            </>
                          )}
                        </span>
                      </div>
                      <div className="hb-bistro-time-grid" role="group" aria-label="Available reservation times">
                        {slots.length === 0 ? (
                          <div className="hb-bistro-no-slots">
                            <span>All slots for today have passed.</span>
                            <button type="button" className="hb-bistro-note-chip" onClick={() => setDate(tomorrowStr)}>
                              Switch to tomorrow →
                            </button>
                          </div>
                        ) : slots.map((slotVal) => {
                          const isPeak = BISTRO_PEAK_TIMES.has(slotVal);
                          const isFull = fullSlotsOnDate.has(slotVal);
                          const isActive = !isFull && time === slotVal;
                          return (
                            <button
                              key={slotVal}
                              type="button"
                              disabled={isFull}
                              className={`hb-bistro-time-pill ${isActive ? 'is-active' : ''} ${isFull ? 'is-full' : ''}`}
                              aria-pressed={isActive}
                              onClick={() => { setTime(slotVal); if (error) setError(''); }}
                            >
                              {isPeak && !isFull && <span className="hb-bistro-peak-dot" aria-hidden="true" />}
                              <span>{isFull ? `${slotVal} · Full` : slotVal}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Guest Details */}
                    <div className="hb-bistro-row-2">
                      <label className="hb-bistro-field" htmlFor="res-name">
                        <span className="hb-bistro-field-label">Your name</span>
                        <input
                          id="res-name"
                          name="name"
                          type="text"
                          required
                          maxLength={80}
                          autoComplete="name"
                          placeholder="Ali Raza"
                          value={name}
                          onChange={(e) => { setName(e.target.value); if (error) setError(''); }}
                          className="hb-bistro-input"
                        />
                      </label>

                      <label className="hb-bistro-field" htmlFor="res-phone">
                        <span className="hb-bistro-field-label">Phone number</span>
                        <input
                          id="res-phone"
                          name="phone"
                          type="tel"
                          required
                          inputMode="tel"
                          autoComplete="tel"
                          pattern="[0-9+\- ]{7,20}"
                          title="Enter a valid phone number"
                          placeholder="+92 300 1234567"
                          value={phone}
                          onChange={(e) => { setPhone(e.target.value); if (error) setError(''); }}
                          className="hb-bistro-input is-mono"
                        />
                      </label>
                    </div>

                    {/* Preferred Table & Notes + Quick Chips */}
                    <div className="hb-bistro-row-2">
                      <label className="hb-bistro-field" htmlFor="preferred-table">
                        <span className="hb-bistro-field-label">Preferred table (optional)</span>
                        <input
                          id="preferred-table"
                          name="preferredTable"
                          type="text"
                          placeholder="e.g. T1 · Window Bar"
                          value={preferredTable}
                          onChange={(e) => setPreferredTable(e.target.value)}
                          className="hb-bistro-input"
                        />
                      </label>

                      <div className="hb-bistro-field">
                        <label className="hb-bistro-field" htmlFor="bar-notes">
                          <span className="hb-bistro-field-label">Notes for the bar</span>
                          <input
                            id="bar-notes"
                            name="notes"
                            type="text"
                            maxLength={300}
                            placeholder="Highchair, oat milk, birthday…"
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                            className="hb-bistro-input"
                          />
                        </label>
                        <div className="hb-bistro-note-chips">
                          {BISTRO_NOTE_CHIPS.map((chip) => (
                            <button
                              key={chip.value}
                              type="button"
                              className="hb-bistro-note-chip"
                              onClick={() => appendQuickNote(chip.value)}
                            >
                              {chip.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Submit Row + Charge / Hold Summary */}
                    <div className="hb-bistro-submit-row">
                      <div className="hb-bistro-summary-stack">
                        <p className="hb-bistro-summary">
                          {guestSummaryLabel} · {zone} · {preferredTable || 'Auto-assign open table'} · {time || 'Select time'}
                        </p>
                        <p className="hb-bistro-charge-summary">
                          Booking Fee: <strong>Rs 0</strong> (Zero Deposit) · Est. Café Spend: <strong>{money(estPartySpend)}</strong> (+5% Card/Raast GST)
                        </p>
                      </div>
                      <button
                        type="submit"
                        disabled={!time || submitting}
                        className="hb-bistro-submit-btn"
                      >
                        <span>{submitting ? 'Saving table…' : (editingCode ? 'Update reservation' : 'Confirm reservation')}</span>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <line x1="5" y1="12" x2="19" y2="12" />
                          <polyline points="12 5 19 12 12 19" />
                        </svg>
                      </button>
                    </div>
                  </motion.form>
                )}
              </AnimatePresence>
            </div>
          </section>
        </div>

        {/* My Bookings Management Panel — View, Search, Filter, Update & Cancel (Persisted in localStorage + Cloud) */}
        <section className="hb-bistro-bookings-panel" aria-label="Manage your saved table bookings">
          <div className="hb-bistro-bookings-head">
            <div>
              <span className="hb-bistro-docket-num">Saved Records · Persisted Locally &amp; Cloud Synced</span>
              <h2 className="hb-bistro-docket-title">
                Your Bookings <span className="hb-bistro-count-pill">{activeBookingsCount} active</span>
              </h2>
            </div>

            <div className="hb-bistro-bookings-controls">
              <label className="hb-bistro-bookings-search" htmlFor="res-booking-search">
                <input
                  id="res-booking-search"
                  type="search"
                  value={bookingSearch}
                  onChange={(e) => setBookingSearch(e.target.value)}
                  placeholder="Search code, name, table, date…"
                  className="hb-bistro-input"
                />
              </label>
              <div className="hb-bistro-filter-pills" role="group" aria-label="Filter bookings by status">
                {[
                  { id: 'all', label: `All (${myBookings.length})` },
                  { id: 'confirmed', label: `Confirmed (${activeBookingsCount})` },
                  { id: 'cancelled', label: `Cancelled (${myBookings.length - activeBookingsCount})` },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    className={`hb-bistro-note-chip ${bookingFilter === tab.id ? 'is-active' : ''}`}
                    aria-pressed={bookingFilter === tab.id}
                    onClick={() => setBookingFilter(tab.id)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {filteredMyBookings.length === 0 ? (
            <div className="hb-bistro-bookings-empty">
              {myBookings.length === 0
                ? 'No table bookings saved on this device yet. Confirm a reservation above to see your live booking pass, edit slots, or cancel anytime.'
                : 'No bookings match your search or status filter.'}
            </div>
          ) : (
            <div className="hb-bistro-bookings-grid">
              {filteredMyBookings.map((item) => {
                const isCancelled = String(item.status || 'confirmed').toLowerCase() === 'cancelled';
                return (
                  <article
                    key={item.code}
                    className={`hb-bistro-booking-card ${isCancelled ? 'is-cancelled' : ''}`}
                  >
                    <div className="hb-bistro-booking-card-top">
                      <div>
                        <span className="hb-bistro-booking-code">{item.code}</span>
                        <h3 className="hb-bistro-booking-guest">{item.guestName || 'Guest'}</h3>
                      </div>
                      <span className={`hb-bistro-booking-status ${isCancelled ? 'is-cancelled' : 'is-confirmed'}`}>
                        {isCancelled ? 'Cancelled' : 'Confirmed'}
                      </span>
                    </div>

                    <div className="hb-bistro-booking-meta">
                      <span><strong>Date:</strong> {item.date} · {item.time}</span>
                      <span><strong>Party:</strong> {item.guests}</span>
                      <span><strong>Spot:</strong> {item.zone} ({item.tableCode || item.table || 'Auto'})</span>
                      {item.note && <span><strong>Notes:</strong> {item.note}</span>}
                    </div>

                    <div className="hb-bistro-booking-actions">
                      {!isCancelled && (
                        <>
                          <button
                            type="button"
                            className="hb-bistro-note-chip"
                            onClick={() => viewBookingPass(item)}
                          >
                            View Pass
                          </button>
                          <button
                            type="button"
                            className="hb-bistro-note-chip"
                            onClick={() => startEditBooking(item)}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="hb-bistro-note-chip is-danger"
                            onClick={() => cancelBooking(item)}
                          >
                            Cancel
                          </button>
                        </>
                      )}
                      {isCancelled && (
                        <button
                          type="button"
                          className="hb-bistro-note-chip"
                          onClick={() => startEditBooking(item)}
                        >
                          Re-book slot
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </section>
  );

  if (embedded) return bistroSpread;

  return (
    <div className="hb-root">
      <main className="hb-nfc-page hb-reserve-page">
        <CustomerHeader tableNumber="" activeTab="reserve" />
        {bistroSpread}
        <footer className="hb-bistro-footer" aria-label="Brew House footer">
          <div className="hb-bistro-footer-inner">
            <p>{SITE_CONFIG.brand} · {SITE_CONFIG.street}</p>
            <p>Open Daily 8:00am – 11:30pm</p>
          </div>
        </footer>
      </main>
    </div>
  );
}

export default function CustomerApp() {
  const location = useLocation();
  if (location.pathname.startsWith('/reserve')) return <ReservationPage />;
  if (location.pathname.startsWith('/order/')) return <StatusPage />;
  return <MenuPage />;
}
