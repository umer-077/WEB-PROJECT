import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { AnimatePresence, motion, useIsPresent } from 'framer-motion';
import { SITE_CONFIG, getLiveOpenStatus } from './data.js';
import { DoodleButton, PhotoMedallion, SectionEdge } from './Shapes.jsx';
import { Reveal } from './Motion.jsx';

function readNfcReturnTarget() {
  try {
    const savedTable = sessionStorage.getItem('brew-house-table') || '';
    const savedKey = sessionStorage.getItem('brew-house-table-key') || '';
    const basketRaw = JSON.parse(sessionStorage.getItem('brew-house-basket') || '[]');
    const basketCount = Array.isArray(basketRaw)
      ? basketRaw.reduce((sum, line) => sum + Number(line?.quantity || 0), 0)
      : 0;
    const num = Number(savedTable);
    if (/^\d{1,2}$/.test(savedTable) && num >= 1 && num <= 12) {
      return {
        fromNfc: true,
        href: savedKey ? `/t/${num}?k=${encodeURIComponent(savedKey)}` : `/table?table=${num}`,
        basketCount,
      };
    }
    return { fromNfc: false, href: SITE_CONFIG.nfcDemoHref, basketCount };
  } catch {
    return { fromNfc: false, href: SITE_CONFIG.nfcDemoHref, basketCount: 0 };
  }
}

export function HoneybunLayout({
  title,
  description,
  showBirthdayPromo = false,
  footerTopColor = '#FBF4E8',
  children,
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [navScrolled, setNavScrolled] = useState(false);
  const location = useLocation();
  const isPresent = useIsPresent();
  const status = getLiveOpenStatus();
  const nfcReturn = useMemo(() => readNfcReturnTarget(), [location.pathname]);

  useEffect(() => {
    if (title) document.title = `${title} — ${SITE_CONFIG.fullName}`;
    if (description) {
      const meta = document.querySelector('meta[name="description"]');
      if (meta) meta.setAttribute('content', description);
    }
  }, [title, description]);

  useEffect(() => {
    setDrawerOpen(false);
    if (location.hash) {
      const id = location.hash.slice(1);
      window.setTimeout(() => {
        document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
    } else {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, [location.pathname, location.hash]);

  // Keep the Cherry header permanently sticky as the guest scrolls down or up,
  // adding a crisp Chocolate bottom rule once scrolled past the top.
  useEffect(() => {
    const onScroll = () => {
      setNavScrolled((window.scrollY || 0) > 16);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!drawerOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [drawerOpen]);

  return (
    <div className="hb-root">
      <a className="hb-skip-link" href="#main-content">Skip to main content</a>

      <header
        className={`hb-header ${navScrolled && !drawerOpen ? 'is-scrolled-border' : ''}`}
      >
        <div className="hb-header-wide hb-header-inner">
          <nav className="hb-nav-left" aria-label="Primary navigation">
            <NavLink end className={({ isActive }) => `hb-nav-link ${isActive ? 'active' : ''}`} to="/">Home</NavLink>
            <NavLink className={({ isActive }) => `hb-nav-link ${isActive ? 'active' : ''}`} to="/menu">Menu</NavLink>
            <NavLink className={({ isActive }) => `hb-nav-link ${isActive ? 'active' : ''}`} to="/table">Order</NavLink>
            <NavLink className={({ isActive }) => `hb-nav-link ${isActive ? 'active' : ''}`} to="/reserve">Reserve</NavLink>
            <NavLink className={({ isActive }) => `hb-nav-link ${isActive ? 'active' : ''}`} to="/visit">Visit</NavLink>
          </nav>

          <Link className="hb-wordmark hb-brand-lockup" to="/" aria-label="Brew House Cafe home">
            <span className="hb-wordmark-text">{SITE_CONFIG.brand}</span>
          </Link>

          <div className="hb-nav-right">
            <span className="hb-open-status" aria-live="polite">
              <span className={`hb-status-dot ${status.isOpen ? 'open' : 'closed'}`} aria-hidden="true" />
              <span>{status.label}</span>
            </span>
            <Link
              className="hb-mobile-quick-cta hb-mobile-only"
              to={location.pathname === '/visit' ? '/' : '/visit'}
              onClick={() => setDrawerOpen(false)}
            >
              {location.pathname === '/visit' ? 'Home' : 'Visit'}
            </Link>
            <button
              type="button"
              className={`hb-menu-toggle-pill hb-nav-drawer-btn hb-mobile-only ${drawerOpen ? 'is-open' : ''}`}
              aria-expanded={drawerOpen}
              aria-controls="hb-chocolate-overlay"
              aria-label={drawerOpen ? 'Close site navigation' : 'Open site navigation'}
              onClick={() => setDrawerOpen((open) => !open)}
            >
              <span className="hb-hamburger-icon" aria-hidden="true">
                {drawerOpen ? (
                  <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
                    <path d="M4 4l12 12M16 4L4 16" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
                    <path d="M3 5h14M3 10h14M3 15h14" />
                  </svg>
                )}
              </span>
              <span className="hb-nav-drawer-label">{drawerOpen ? 'Close' : 'Explore'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Restyled Mobile Quick-Jump Menu Drawer (Portaled cleanly above all floating elements) */}
      {typeof document !== 'undefined' && createPortal(
      <AnimatePresence>
        {drawerOpen && (
          <motion.div
            id="hb-chocolate-overlay"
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
              <div className="hb-qj-head">
                <Link to="/" className="hb-qj-brand" onClick={() => setDrawerOpen(false)}>
                  <span className="hb-qj-dot" aria-hidden="true" />
                  <span className="hb-qj-brand-name">{SITE_CONFIG.brand}</span>
                </Link>
                <div className="hb-qj-head-actions">
                  <Link to={nfcReturn.href} className="hb-qj-menu-pill" onClick={() => setDrawerOpen(false)}>
                    Menu
                  </Link>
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

              <div className="hb-qj-main">
                <div className="hb-qj-eyebrow-row">
                  <span className="hb-qj-eyebrow-left">Dine-In · Quick Jump</span>
                  <span className="hb-qj-eyebrow-right">Gulberg III</span>
                </div>

                <Link to={nfcReturn.href} className="hb-qj-hero" onClick={() => setDrawerOpen(false)}>
                  <img src="/images/hero-bar.jpg" alt="Brew House Espresso Bar" className="hb-qj-hero-img" />
                  <div className="hb-qj-hero-grad" aria-hidden="true" />
                  <div className="hb-qj-hero-body">
                    <div className="hb-qj-hero-row">
                      <div style={{ minWidth: 0 }}>
                        <span className="hb-qj-hero-kicker">Start Your Order</span>
                        <h2 className="hb-qj-hero-title">Live Table Menu</h2>
                        <p className="hb-qj-hero-sub">Browse coffee, ramen &amp; pastries to order</p>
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

                <nav className="hb-qj-nav" aria-label="Quick Jump Destinations">
                  <Link to="/menu" className="hb-qj-card" onClick={() => setDrawerOpen(false)}>
                    <span className="hb-qj-icon-box" aria-hidden="true">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M10 2v2" />
                        <path d="M14 2v2" />
                        <path d="M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1" />
                        <path d="M6 2v2" />
                      </svg>
                    </span>
                    <span className="hb-qj-card-copy">
                      <strong className="hb-qj-card-title" style={{ display: 'block' }}>Full Café Menu</strong>
                      <span className="hb-qj-card-sub" style={{ display: 'block' }}>Coffee, sandwiches, pastries &amp; PKR prices</span>
                    </span>
                    <span className="hb-qj-arrow-chip" aria-hidden="true">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M5 12h14" />
                        <path d="m12 5 7 7-7 7" />
                      </svg>
                    </span>
                  </Link>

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

                  <Link to="/reserve" className="hb-qj-card" onClick={() => setDrawerOpen(false)}>
                    <span className="hb-qj-icon-box" aria-hidden="true">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                        <line x1="16" y1="2" x2="16" y2="6" />
                        <line x1="8" y1="2" x2="8" y2="6" />
                        <line x1="3" y1="10" x2="21" y2="10" />
                      </svg>
                    </span>
                    <span className="hb-qj-card-copy">
                      <strong className="hb-qj-card-title" style={{ display: 'block' }}>Reserve a Table</strong>
                      <span className="hb-qj-card-sub" style={{ display: 'block' }}>Book a seat, view &amp; manage bookings</span>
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
                </nav>

                <section className="hb-qj-sig" aria-label="House Signatures">
                  <div className="hb-qj-sig-head">
                    <span className="hb-qj-sig-kicker">House Signatures</span>
                    <span className="hb-qj-sig-meta">Freshly Brewed</span>
                  </div>
                  <div className="hb-qj-sig-grid">
                    {[
                      { name: 'Iced Latte', src: '/images/card-iced-latte.jpg' },
                      { name: 'Flat White', src: '/images/card-flat-white.jpg' },
                      { name: 'Vienna Coffee', src: '/images/card-vienna.jpg' },
                    ].map((sig) => (
                      <Link
                        key={sig.name}
                        to={`${nfcReturn.href}${nfcReturn.href.includes('?') ? '&' : '?'}q=${encodeURIComponent(sig.name)}`}
                        className="hb-qj-sig-card"
                        onClick={() => setDrawerOpen(false)}
                      >
                        <img src={sig.src} alt={sig.name} loading="lazy" />
                        <span className="hb-qj-sig-grad" aria-hidden="true" />
                        <span className="hb-qj-sig-label">{sig.label || sig.name}</span>
                      </Link>
                    ))}
                  </div>
                </section>
              </div>

              <div className="hb-qj-foot">
                <span>Open 8:00 AM – 11:30 PM</span>
                <span>Gulberg III · Lahore</span>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>,
      document.body)}

      <main id="main-content">{children}</main>

      <SectionEdge variant="scallop" topColor={footerTopColor} bottomColor="#3B2117" />

      <footer className="hb-footer">
        <div className="hb-container">
          <div className="hb-footer-grid">
            <Reveal variant="text" delay={0.04} className="hb-footer-col">
              <h3>Visit</h3>
              <p>{SITE_CONFIG.street}</p>
              <span className="hb-footer-status">
                <span className={`hb-status-dot ${status.isOpen ? 'open' : 'closed'}`} aria-hidden="true" />
                <span>{status.label}</span>
              </span>
              <Link to="/visit">Opening days &amp; hours</Link>
            </Reveal>
            <Reveal variant="text" delay={0.11} className="hb-footer-col">
              <h3>Explore</h3>
              <Link to="/">Home</Link>
              <Link to="/menu">Full Menu</Link>
              <Link to="/reserve">Reserve a Table</Link>
              <Link to="/catering">Events &amp; Catering</Link>
              <Link to="/visit">Visit Us</Link>
              <Link to="/legal">Privacy &amp; Allergens</Link>
            </Reveal>
            <Reveal variant="text" delay={0.18} className="hb-footer-col">
              <h3>Say hello</h3>
              <a href={SITE_CONFIG.phoneHref}>{SITE_CONFIG.phoneDisplay}</a>
              <a href={`mailto:${SITE_CONFIG.email}`}>{SITE_CONFIG.email}</a>
              <a href={SITE_CONFIG.instagramUrl} target="_blank" rel="noreferrer">Instagram</a>
            </Reveal>
            <Reveal variant="text" delay={0.25} className="hb-footer-col">
              <h3>Hours</h3>
              <p>Mon – Thu: 8:00am – 11:30pm</p>
              <p>Fri – Sat: 8:00am – 12:00am</p>
              <p>Sun: 9:00am – 11:30pm</p>
            </Reveal>
          </div>

          <hr className="hb-footer-dotted-rule" />

          <Reveal variant="text" delay={0.08}>
            <div className="hb-footer-wordmark" aria-hidden="true">{SITE_CONFIG.brand}</div>
          </Reveal>

          <div className="hb-footer-bottom">
            <span>© {new Date().getFullYear()} {SITE_CONFIG.fullName} · {SITE_CONFIG.street}</span>
            <span>Specialty Coffee · Artisan Bakes · Gulberg III, Lahore</span>
          </div>
        </div>
      </footer>

      {/* Floating 1-Tap Return Pill (portaled to body so PageTransition clipPath never traps it) */}
      {!drawerOpen && typeof document !== 'undefined' && createPortal(
        <motion.div
          className="hb-nfc-return-wrap"
          initial={{ opacity: 0, y: 20, scale: 0.9 }}
          animate={isPresent ? { opacity: 1, y: 0, scale: 1 } : { opacity: 0, y: 14, scale: 0.9 }}
          transition={isPresent
            ? { type: 'spring', stiffness: 360, damping: 24, delay: 0.25 }
            : { duration: 0.16, ease: [0.4, 0, 1, 1] }}
          style={isPresent ? undefined : { pointerEvents: 'none' }}
        >
          <Link
            to={nfcReturn.href}
            className="hb-nfc-return-pill"
            aria-label={nfcReturn.fromNfc ? 'Back to your NFC Table Menu to place an order' : 'Open NFC Table Menu to place an order'}
          >
            <span className="hb-nfc-return-icon hb-nfc-return-emblem" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 32 32" fill="none">
                <path d="M12.2 10.2C12.2 8.4 13.8 8.2 13.8 6.4" stroke="#E0A443" strokeWidth="2.1" strokeLinecap="round" />
                <path d="M17.2 9.8C17.2 7.8 18.8 7.5 18.8 5.6" stroke="#E0A443" strokeWidth="2.1" strokeLinecap="round" />
                <path d="M7.5 13.5H21.5V18.8C21.5 22.3 18.7 25 15.2 25H13.8C10.3 25 7.5 22.3 7.5 18.8V13.5Z" fill="#FFFDF9" />
                <path d="M21.5 15.2H23.4C25 15.2 26.2 16.4 26.2 18C26.2 19.6 25 20.8 23.4 20.8H21.2" stroke="#FFFDF9" strokeWidth="2.2" strokeLinecap="round" />
                <path d="M9.6 15.8H19.4" stroke="#B83A2E" strokeWidth="1.8" strokeLinecap="round" />
                <path d="M6.5 27.2H22.5" stroke="#E0A443" strokeWidth="2.2" strokeLinecap="round" />
              </svg>
            </span>
            <span className="hb-nfc-return-label">
              <span className="hb-nfc-label-full">{nfcReturn.fromNfc ? 'Back to Table Menu' : 'Preview Menu'}</span>
              <span className="hb-nfc-label-short">{nfcReturn.fromNfc ? 'Table Menu' : 'Menu'}</span>
            </span>
            {nfcReturn.basketCount > 0 && (
              <span className="hb-nfc-return-badge" aria-label={`${nfcReturn.basketCount} items in basket`}>
                {nfcReturn.basketCount}
              </span>
            )}
            <span className="hb-nfc-return-arrow" aria-hidden="true">→</span>
          </Link>
        </motion.div>,
        document.body,
      )}
    </div>
  );
}
