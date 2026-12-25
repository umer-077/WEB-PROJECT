import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  CATERING_PACKAGES,
  GALLERY_TABS,
  HOLIDAY_HOURS,
  MENU_CATEGORIES,
  OPENING_HOURS,
  SITE_CONFIG,
  getActiveNfcMenuHref,
  getLiveOpenStatus,
} from './data.js';
import { HoneybunLayout } from './Layout.jsx';
import { DoodleButton, PhotoMedallion, SectionEdge, StickerBadge } from './Shapes.jsx';
import { HeroEntrance, Reveal, SpringCard } from './Motion.jsx';
import { EnquiryForm } from './EnquiryForm.jsx';

/* =========================================================================
   5. MENU PAGE — /menu
   ========================================================================= */
export function HoneybunMenuPage() {
  const [menuQuery, setMenuQuery] = useState('');
  const cleanQ = menuQuery.trim().toLowerCase();
  const filteredCategories = cleanQ
    ? MENU_CATEGORIES.map((cat) => ({
      ...cat,
      items: cat.items.filter((item) => (
        `${item.name} ${item.description} ${(item.dietary || []).join(' ')} ${cat.title}`
          .toLowerCase()
          .includes(cleanQ)
      )),
    })).filter((cat) => cat.items.length > 0)
    : MENU_CATEGORIES;
  const totalMatches = filteredCategories.reduce((sum, c) => sum + c.items.length, 0);

  return (
    <HoneybunLayout
      title="Menu — What’s brewing today"
      description="Freshly roasted espresso, iced lattes, specialty coffee, and warm bakery bites at Brew House Cafe in Gulberg III, Lahore."
      showBirthdayPromo
      footerTopColor="#FBF4E8"
    >
      <section className="hb-band hb-band-cherry hb-hero hb-menu-hero">
        <div className="hb-container hb-menu-hero-inner">
          {/* Staggered bouncy scalloped photo medallions & freshness burst */}
          <HeroEntrance role="st1" className="hb-menu-float-tl">
            <PhotoMedallion src="/images/card-iced-latte.jpg" alt="" shape="flower" size={118} />
          </HeroEntrance>
          <HeroEntrance role="st2" className="hb-menu-float-tr">
            <StickerBadge shape="burst" tone="pistachio" size="md">
              <span>Fresh</span>
              <span>from</span>
              <span>8:00</span>
            </StickerBadge>
          </HeroEntrance>
          <HeroEntrance role="st3" className="hb-menu-float-br">
            <PhotoMedallion src="/images/card-house-latte.jpg" alt="" shape="seal" size={118} />
          </HeroEntrance>

          <HeroEntrance role="h1">
            <h1 className="hb-h1">What’s brewing<br />today</h1>
          </HeroEntrance>
          <HeroEntrance role="sub">
            <p className="hb-lead hb-hero-lead">
              Pulled fresh every morning from 8am. Prices in PKR — click any item to order live at your NFC or QR table.
            </p>
          </HeroEntrance>
          <HeroEntrance role="btns">
            <nav className="hb-jump-pills" aria-label="Menu categories">
              {MENU_CATEGORIES.map((cat) => (
                <DoodleButton key={cat.id} shape="cloud" tone="vanilla" compact href={`#cat-${cat.id}`} className="hb-cat-cloud-btn">
                  {cat.title}
                </DoodleButton>
              ))}
            </nav>
          </HeroEntrance>
        </div>
      </section>

      <SectionEdge variant="scallop" topColor="#B83A2E" bottomColor="#FBF4E8" />

      <div className="hb-band hb-band-vanilla hb-menu-grid-bg hb-section">
        <div className="hb-container hb-menu-sections">
          <div className="hb-menu-search-bar">
            <label className="hb-menu-search-field" htmlFor="hb-public-menu-search">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
              <input
                id="hb-public-menu-search"
                type="search"
                value={menuQuery}
                onChange={(e) => setMenuQuery(e.target.value)}
                placeholder="Search espresso, iced latte, sandwich, croissants…"
                className="hb-menu-search-input"
              />
              {menuQuery && (
                <button
                  type="button"
                  className="hb-menu-search-clear"
                  aria-label="Clear menu search"
                  onClick={() => setMenuQuery('')}
                >
                  ×
                </button>
              )}
            </label>
            {cleanQ && (
              <span className="hb-menu-search-count">
                {totalMatches} {totalMatches === 1 ? 'item' : 'items'}
              </span>
            )}
          </div>

          {filteredCategories.length === 0 ? (
            <div className="hb-card hb-menu-empty-card">
              <h2 className="hb-h3">Nothing matched &ldquo;{menuQuery}&rdquo;</h2>
              <p className="hb-muted">Try searching for latte, espresso, sandwich, chai, or croissant.</p>
              <DoodleButton shape="ticket" tone="cherry" compact onClick={() => setMenuQuery('')}>
                Clear search
              </DoodleButton>
            </div>
          ) : filteredCategories.map((cat, idx) => (
            <section id={`cat-${cat.id}`} className={`hb-menu-group ${idx > 0 ? 'has-dotted-divider' : ''}`} key={cat.id}>
              <Reveal variant="text" className="hb-menu-group-head-clean">
                <h2 className="hb-h2">{cat.title}</h2>
                <p className="hb-lead hb-muted">{cat.subtitle}</p>
              </Reveal>
              <div className="hb-menu-two-col">
                {cat.items.map((item, itemIdx) => (
                  <Reveal variant="card" delay={0.05 + (itemIdx % 6) * 0.08} key={`${cat.id}-${item.name}`}>
                    <SpringCard lift={-5}>
                      <Link className="hb-card hb-menu-row-card" to={getActiveNfcMenuHref(item.name)}>
                        <div className="hb-menu-row-thumb">
                          <img
                            src={item.image || '/images/card-house-latte.jpg'}
                            alt={`${item.name} at Brew House Cafe`}
                            loading="lazy"
                          />
                        </div>
                        <div className="hb-menu-row-body">
                          <div className="hb-menu-card-top">
                            <h3 className="hb-h4">{item.name}</h3>
                            <span className="hb-price-pill-cherry">{item.price}</span>
                          </div>
                          <p>{item.description}</p>
                          {item.tasting && (
                            <div className="hb-tasting-strip" aria-label={`Tasting notes: ${item.tasting.notes}, roast intensity ${item.tasting.strength} of 5`}>
                              <span className="hb-tasting-notes">{item.tasting.notes}</span>
                              <span className="hb-roast-dots" aria-hidden="true">
                                {[1, 2, 3, 4, 5].map((lvl) => (
                                  <span key={lvl} className={`hb-roast-dot ${lvl <= item.tasting.strength ? 'is-filled' : ''}`} />
                                ))}
                              </span>
                            </div>
                          )}
                          <div className="hb-menu-card-meta">
                            {item.dietary?.map((tag) => (
                              <span className="hb-pill-sage-clean" key={tag}>{tag}</span>
                            ))}
                            <span className="hb-allergen-note">Contains: {item.allergens}</span>
                          </div>
                        </div>
                      </Link>
                    </SpringCard>
                  </Reveal>
                ))}
              </div>
            </section>
          ))}

          {/* Bold Cherry Allergies & Dietary Needs Card */}
          <Reveal variant="text">
            <section className="hb-allergy-cherry-card" aria-label="Allergies and dietary needs">
              <div className="hb-allergy-cherry-copy">
                <h2 className="hb-h2">Allergies and dietary needs</h2>
                <p>
                  Every bake and drink lists its allergens, but our kitchen handles <strong>nuts, sesame, milk, egg, soya, and wheat</strong>,
                  so we can’t promise anything is free from them. Tell us before you order and we’ll talk you through it.
                </p>
                <div className="hb-allergen-actions">
                  <DoodleButton shape="ticket" tone="vanilla" to="/legal#allergens">
                    Read our allergen policy →
                  </DoodleButton>
                </div>
              </div>
              <Reveal variant="sticker" delay={0.35}>
                <StickerBadge shape="rosette" tone="pistachio" size="lg">
                  <span>Not sure?</span>
                  <span>Just ask</span>
                  <span>us first</span>
                </StickerBadge>
              </Reveal>
            </section>
          </Reveal>
        </div>
      </div>
    </HoneybunLayout>
  );
}

/* =========================================================================
   6. CATERING / EVENTS PAGE — /catering
   ========================================================================= */
export function HoneybunCateringPage() {
  return (
    <HoneybunLayout
      title="Events & Office Coffee"
      description="Coffee flasks, iced latte crates, pastry boxes, and reserved group tables in Gulberg III, Lahore."
      showBirthdayPromo={false}
      footerTopColor="#FBF4E8"
    >
      <section className="hb-band hb-band-cherry hb-hero hb-menu-hero hb-sub-hero">
        <div className="hb-container hb-menu-hero-inner">
          <HeroEntrance role="st1" className="hb-menu-float-tl">
            <PhotoMedallion src="/images/card-vienna.jpg" alt="" shape="flower" size={114} />
          </HeroEntrance>
          <HeroEntrance role="st2" className="hb-menu-float-tr">
            <StickerBadge shape="burst" tone="pistachio" size="md">
              <span>6 to 80</span>
              <span>guests</span>
            </StickerBadge>
          </HeroEntrance>
          <HeroEntrance role="st3" className="hb-menu-float-br">
            <PhotoMedallion src="/images/card-iced-latte.jpg" alt="" shape="seal" size={112} />
          </HeroEntrance>

          <HeroEntrance role="h1">
            <h1 className="hb-h1">Coffee for the office,<br />tables for the crew</h1>
          </HeroEntrance>
          <HeroEntrance role="sub">
            <p className="hb-lead hb-hero-lead">
              Insulated coffee flasks, sealed iced latte crates, warm croissants, and reserved NFC tables in Gulberg III.
            </p>
          </HeroEntrance>
          <HeroEntrance role="btns">
            <div className="hb-hero-actions">
              <DoodleButton shape="ticket" tone="vanilla" href="#quote">
                Request a quote →
              </DoodleButton>
              <DoodleButton shape="cloud" tone="chocolate" href={SITE_CONFIG.phoneHref}>
                Call {SITE_CONFIG.phoneDisplay}
              </DoodleButton>
            </div>
            <div className="hb-badge-row hb-catering-badges">
              <span className="hb-pill-pistachio">From 6 to 80 guests</span>
              <span className="hb-pill-vanilla">24 hours’ notice for boxes</span>
              <span className="hb-pill-vanilla">5% PRA GST on Card &amp; Raast</span>
            </div>
          </HeroEntrance>
        </div>
      </section>

      <SectionEdge variant="scallop" topColor="#B83A2E" bottomColor="#FBF4E8" />

      <section className="hb-band hb-band-vanilla hb-section">
        <div className="hb-container">
          <Reveal variant="text" className="hb-section-head">
            <div>
              <h2 className="hb-h2">Made for a crowd</h2>
              <p className="hb-lead hb-muted">Boxed, labelled, and ready to set straight on the table — customizable for any group size.</p>
            </div>
          </Reveal>

          <div className="hb-catering-grid">
            {CATERING_PACKAGES.map((pkg, idx) => (
              <Reveal variant="card" delay={0.05 + idx * 0.09} key={pkg.id}>
                <SpringCard lift={-6}>
                  <article className="hb-card hb-catering-card">
                    <div className="hb-menu-card-top">
                      <span className="hb-pill-pistachio">{pkg.serves}</span>
                      <span className="hb-price-pill-cherry">{pkg.price}</span>
                    </div>
                    <h3 className="hb-h3">{pkg.name}</h3>
                    <p>{pkg.description}</p>
                  </article>
                </SpringCard>
              </Reveal>
            ))}
          </div>

          <Reveal variant="text" className="hb-steps-band">
            <h2 className="hb-h3">How group orders work</h2>
            <ol className="hb-steps-grid">
              {[
                {
                  num: '1',
                  title: 'Share the date and headcount',
                  body: 'Tell us when your gathering is, how many guests you’re hosting, and any milk or dietary notes.',
                },
                {
                  num: '2',
                  title: 'We suggest a coffee & bake spread',
                  body: 'Our baristas reply within one working day with a tailored mix of espresso flasks, iced lattes, and pastries.',
                },
                {
                  num: '3',
                  title: 'Collect boxed or host in-café',
                  body: 'Pick up fresh from MM Alam Road, Gulberg III from 8:00am — or reserve our window NFC tables for your crew.',
                },
              ].map((step, idx) => (
                <li key={step.num}>
                  <Reveal variant="card" delay={0.08 + idx * 0.1}>
                    <span className="hb-step-num">{step.num}</span>
                    <strong>{step.title}</strong>
                    <p>{step.body}</p>
                  </Reveal>
                </li>
              ))}
            </ol>
          </Reveal>
        </div>
      </section>

      <SectionEdge variant="wave" topColor="#FBF4E8" bottomColor="#B83A2E" />

      <section id="quote" className="hb-band hb-band-cherry hb-section">
        <div className="hb-container hb-two-col hb-catering-form-grid">
          <Reveal variant="text" className="hb-story-copy">
            <h2 className="hb-h2">Tell us about your event</h2>
            <p className="hb-lead">
              Office morning, studio launch, or weekend meetup — send over the rough numbers and we’ll put a spread together.
            </p>
            <p className="hb-story-body">
              Prefer a quick chat? Call us on <a className="hb-light-link" href={SITE_CONFIG.phoneHref}>{SITE_CONFIG.phoneDisplay}</a> or email <a className="hb-light-link" href={`mailto:${SITE_CONFIG.email}`}>{SITE_CONFIG.email}</a>.
            </p>
            <div style={{ marginTop: 28 }}>
              <Reveal variant="sticker" delay={0.4}>
                <StickerBadge shape="cloud" tone="vanilla" size="md">
                  <span style={{ color: '#B83A2E' }}>Boxes from</span>
                  <span>Rs 6.5k</span>
                </StickerBadge>
              </Reveal>
            </div>
          </Reveal>
          <Reveal variant="card" delay={0.1}>
            <EnquiryForm mode="catering" />
          </Reveal>
        </div>
      </section>

      <SectionEdge variant="scallop" topColor="#B83A2E" bottomColor="#FBF4E8" />
      <div className="hb-band hb-band-vanilla" style={{ height: 32 }} aria-hidden="true" />
    </HoneybunLayout>
  );
}

/* =========================================================================
   7. VISIT PAGE — /visit
   ========================================================================= */
export function HoneybunVisitPage() {
  const [activeTab, setActiveTab] = useState(GALLERY_TABS[0].id);
  const currentGallery = GALLERY_TABS.find((t) => t.id === activeTab) || GALLERY_TABS[0];
  const status = getLiveOpenStatus();
  const todayIndex = new Date().getDay();

  return (
    <HoneybunLayout
      title="Visit — Come and say hello"
      description="Find Brew House Cafe on MM Alam Road, Gulberg III, Lahore. Opening days, hours, Free 5G Wi-Fi, and directions."
      showBirthdayPromo={false}
      footerTopColor="#FBF4E8"
    >
      <section className="hb-band hb-band-cherry hb-hero hb-menu-hero hb-sub-hero">
        <div className="hb-container hb-menu-hero-inner">
          <HeroEntrance role="st1" className="hb-menu-float-tl">
            <PhotoMedallion src="/images/card-flat-white.jpg" alt="" shape="flower" size={114} />
          </HeroEntrance>
          <HeroEntrance role="st2" className="hb-menu-float-tr">
            <StickerBadge shape="burst" tone="pistachio" size="md">
              <span>Free 5G</span>
              <span>Wi-Fi</span>
            </StickerBadge>
          </HeroEntrance>

          <HeroEntrance role="h1">
            <h1 className="hb-h1">Come and say hello</h1>
          </HeroEntrance>
          <HeroEntrance role="sub">
            <p className="hb-lead hb-hero-lead">
              {SITE_CONFIG.street} — follow the aroma of freshly pulled espresso from the corner.
            </p>
          </HeroEntrance>
          <HeroEntrance role="btns">
            <div className="hb-visit-status-pill hb-on-cherry">
              <span className={`hb-status-dot ${status.isOpen ? 'open' : 'closed'}`} aria-hidden="true" />
              <strong>{status.label}</strong>
            </div>
          </HeroEntrance>
        </div>
      </section>

      <SectionEdge variant="scallop" topColor="#B83A2E" bottomColor="#FBF4E8" />

      <section className="hb-band hb-band-vanilla hb-section">
        <div className="hb-container">
          {/* Editorial Lookbook Photo Gallery with Controls & Caption Scrim */}
          <Reveal variant="photo" className="hb-gallery-block hb-gallery-lookbook">
            <div className="hb-gallery-topbar">
              <div className="hb-gallery-tabs" role="tablist" aria-label="Brew House photos">
                {GALLERY_TABS.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === tab.id}
                    className={`hb-gallery-tab ${activeTab === tab.id ? 'active' : ''}`}
                    onClick={() => setActiveTab(tab.id)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <div className="hb-gallery-controls" aria-label="Gallery slide controls">
                <span className="hb-gallery-counter">
                  {String(GALLERY_TABS.findIndex((t) => t.id === activeTab) + 1).padStart(2, '0')} / {String(GALLERY_TABS.length).padStart(2, '0')}
                </span>
                <button
                  type="button"
                  className="hb-gallery-arrow"
                  aria-label="Previous photo"
                  onClick={() => {
                    const idx = GALLERY_TABS.findIndex((t) => t.id === activeTab);
                    const prev = (idx - 1 + GALLERY_TABS.length) % GALLERY_TABS.length;
                    setActiveTab(GALLERY_TABS[prev].id);
                  }}
                >
                  ←
                </button>
                <button
                  type="button"
                  className="hb-gallery-arrow"
                  aria-label="Next photo"
                  onClick={() => {
                    const idx = GALLERY_TABS.findIndex((t) => t.id === activeTab);
                    const next = (idx + 1) % GALLERY_TABS.length;
                    setActiveTab(GALLERY_TABS[next].id);
                  }}
                >
                  →
                </button>
              </div>
            </div>

            <figure className="hb-gallery-figure hb-gallery-lookbook-figure">
              <div className="hb-gallery-stage hb-gallery-lookbook-stage">
                {GALLERY_TABS.map((tab) => (
                  <motion.img
                    key={tab.id}
                    src={tab.image}
                    alt={tab.caption}
                    className="hb-gallery-slide-img"
                    initial={false}
                    animate={{
                      opacity: activeTab === tab.id ? 1 : 0,
                      scale: activeTab === tab.id ? 1 : 1.03,
                    }}
                    transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
                    style={{ zIndex: activeTab === tab.id ? 2 : 1 }}
                  />
                ))}
                <div className="hb-gallery-scrim" aria-hidden="true" />
                <figcaption className="hb-gallery-overlay-caption">
                  <strong>{currentGallery.label}</strong>
                  <span>{currentGallery.caption}</span>
                </figcaption>
              </div>
            </figure>
          </Reveal>

          <div className="hb-visit-info-grid">
            <Reveal variant="card" delay={0.06}>
              <SpringCard lift={-4}>
                <article className="hb-card hb-info-card">
                  <span className="hb-label">Opening hours</span>
                  <h2 className="hb-h3">Regular hours</h2>
                  <dl className="hb-hours-list">
                    {OPENING_HOURS.map((row) => (
                      <div className={`hb-hours-row ${row.dayIndex === todayIndex ? 'is-today' : ''}`} key={row.day}>
                        <dt>
                          {row.day}
                          {row.dayIndex === todayIndex && <span className="hb-today-tag">Today</span>}
                        </dt>
                        <dd>{row.display}</dd>
                      </div>
                    ))}
                  </dl>

                  <h3 className="hb-h4" style={{ marginTop: 24 }}>Holiday hours</h3>
                  <dl className="hb-hours-list hb-holiday-list">
                    {HOLIDAY_HOURS.map((h) => (
                      <div className="hb-hours-row" key={h.label}>
                        <dt>{h.label}</dt>
                        <dd>{h.hours}</dd>
                      </div>
                    ))}
                  </dl>
                </article>
              </SpringCard>
            </Reveal>

            <div className="hb-visit-right-stack">
              <Reveal variant="card" delay={0.15}>
                <SpringCard lift={-4}>
                  <article className="hb-card hb-info-card">
                    <span className="hb-label">Gulberg III, Lahore</span>
                    <h2 className="hb-h3">Getting here &amp; café perks</h2>
                    <ul className="hb-plain-list">
                      <li><strong>Address:</strong> {SITE_CONFIG.street}</li>
                      <li><strong>Seating:</strong> Sunlit window counter, cozy indoor booths, and breezy outdoor patio tables.</li>
                      <li><strong>Free 5G Wi-Fi &amp; Power:</strong> High-speed café Wi-Fi and power outlets available at window and booth seats.</li>
                      <li><strong>Parking:</strong> Dedicated street parking along MM Alam Road right outside the café.</li>
                      <li><strong>Atmosphere:</strong> Quiet daytime espresso bar transitioning into a warm evening lounge daily.</li>
                    </ul>
                    <div style={{ marginTop: 18 }}>
                      <DoodleButton
                        shape="ticket"
                        tone="cherry"
                        href="https://www.google.com/maps/search/?api=1&query=MM+Alam+Road+Gulberg+III+Lahore"
                      >
                        Open in Google Maps →
                      </DoodleButton>
                    </div>
                  </article>
                </SpringCard>
              </Reveal>

              <Reveal variant="card" delay={0.24}>
                <SpringCard lift={-4}>
                  <article className="hb-card hb-info-card">
                    <span className="hb-label">Contact the counter</span>
                    <h2 className="hb-h3">Say hello</h2>
                    <p>Best time to catch us on the phone is after the morning rush, between 10:30am and 2:00pm.</p>
                    <div className="hb-contact-links">
                      <a href={SITE_CONFIG.phoneHref}>Phone: {SITE_CONFIG.phoneDisplay}</a>
                      <a href={`mailto:${SITE_CONFIG.email}`}>Email: {SITE_CONFIG.email}</a>
                      <a href={SITE_CONFIG.instagramUrl} target="_blank" rel="noreferrer">Instagram: {SITE_CONFIG.instagramHandle}</a>
                    </div>
                  </article>
                </SpringCard>
              </Reveal>
            </div>
          </div>
        </div>
      </section>
    </HoneybunLayout>
  );
}

/* =========================================================================
   LEGAL PAGE — /legal
   ========================================================================= */
export function HoneybunLegalPage() {
  return (
    <HoneybunLayout
      title="Legal, Privacy & Allergy Policy"
      description="Privacy notice, terms for table and event enquiries, and allergy policy for Brew House Cafe."
      showBirthdayPromo={false}
      footerTopColor="#FBF4E8"
    >
      <section className="hb-band hb-band-cherry hb-hero hb-sub-hero">
        <div className="hb-container hb-hero-inner">
          <HeroEntrance role="h1">
            <h1 className="hb-h1">The small print</h1>
          </HeroEntrance>
          <HeroEntrance role="sub">
            <p className="hb-lead hb-hero-lead">
              Plain-English privacy, table &amp; event order terms, and allergen guidance for Brew House Cafe in Gulberg III, Lahore.
            </p>
          </HeroEntrance>
        </div>
      </section>

      <SectionEdge variant="scallop" topColor="#B83A2E" bottomColor="#FBF4E8" />

      <section className="hb-band hb-band-vanilla hb-section">
        <div className="hb-container hb-legal-stack">
          <Reveal variant="card" delay={0.05}>
            <article id="privacy" className="hb-card hb-info-card">
              <span className="hb-label">Privacy notice</span>
              <h2 className="hb-h3">How we look after your details</h2>
              <p>
                When you place an NFC/QR table order, reserve a seat, or send an event enquiry, we collect your name, phone number, and order notes solely to prepare your order and keep you updated. We never sell or pass your details to third-party marketers.
              </p>
              <p>
                To ask for a copy of your enquiry details or have them removed, email <a className="hb-inline-link" href={`mailto:${SITE_CONFIG.email}`}>{SITE_CONFIG.email}</a>.
              </p>
            </article>
          </Reveal>

          <Reveal variant="card" delay={0.14}>
            <article id="terms" className="hb-card hb-info-card">
              <span className="hb-label">Terms for orders</span>
              <h2 className="hb-h3">Table orders, reservations &amp; events</h2>
              <p>
                Submitting an event enquiry sends a request to our café team — it does not charge your card online. In-café NFC/QR table orders are confirmed live with our baristas and subject to applicable Punjab Revenue Authority (PRA) GST (5% Card/Raast, 16% Cash).
              </p>
              <p>
                Menu prices shown on this website are in Pakistani Rupees (PKR) and may update with seasonal single-origin roasts.
              </p>
            </article>
          </Reveal>

          <Reveal variant="card" delay={0.23}>
            <article id="allergens" className="hb-card hb-info-card">
              <span className="hb-label">Allergy policy</span>
              <h2 className="hb-h3">Our kitchen &amp; cross-contact</h2>
              <p>
                Brew House Cafe is an open neighbourhood espresso bar and bakehouse that handles <strong>wheat (gluten), milk, eggs, soya, sesame, peanuts, and tree nuts</strong> daily. While we offer oat, almond, and soy milks and label primary ingredients carefully, we cannot guarantee any item is completely free from trace allergens.
              </p>
              <p>
                Please add an allergy note inside your NFC/QR order or speak directly with our baristas before ordering if you have a severe allergy.
              </p>
            </article>
          </Reveal>
        </div>
      </section>
    </HoneybunLayout>
  );
}

/* =========================================================================
   CUSTOM 404 PAGE
   ========================================================================= */
export function HoneybunNotFoundPage() {
  return (
    <HoneybunLayout
      title="Page not found"
      description="That page wandered off — head back to Brew House Cafe."
      showBirthdayPromo={false}
      footerTopColor="#B83A2E"
    >
      <section className="hb-band hb-band-cherry hb-hero hb-notfound">
        <div className="hb-container hb-hero-inner">
          <HeroEntrance role="st1">
            <StickerBadge shape="burst" tone="pistachio" size="md">
              <span>404</span>
              <span>Oops</span>
            </StickerBadge>
          </HeroEntrance>
          <HeroEntrance role="h1">
            <h1 className="hb-h1">Out of beans</h1>
          </HeroEntrance>
          <HeroEntrance role="sub">
            <p className="hb-lead hb-hero-lead">
              We couldn’t find that page — head back home or open a verified NFC &amp; QR table menu.
            </p>
          </HeroEntrance>
          <HeroEntrance role="btns">
            <div className="hb-hero-actions">
              <DoodleButton shape="ticket" tone="vanilla" to="/">
                Back to Brew House →
              </DoodleButton>
              <DoodleButton shape="cloud" tone="chocolate" to={SITE_CONFIG.nfcDemoHref}>
                Order at Table
              </DoodleButton>
            </div>
          </HeroEntrance>
        </div>
      </section>
    </HoneybunLayout>
  );
}
