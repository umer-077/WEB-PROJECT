import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  GALLERY_TABS,
  MARQUEE_ITEMS,
  OPENING_HOURS,
  PHOTOS,
  SITE_CONFIG,
  getLiveOpenStatus,
} from './data.js';
import { HoneybunLayout } from './Layout.jsx';
import { DoodleButton, PhotoMedallion, SectionEdge, StickerBadge } from './Shapes.jsx';
import { HeroEntrance, Reveal, ScrollParallaxFrame, SmoothTicker } from './Motion.jsx';

const HERO_SLIDES = [
  { src: '/images/hero-bar.jpg', alt: 'Friends sharing freshly poured specialty lattes and iced coffee at Brew House Cafe' },
  { src: '/images/hero-table.jpg', alt: 'Single-origin hand-poured coffee crafted live at Brew House Gulberg' },
  { src: '/images/hero-latte-pour.jpg', alt: 'Freshly ground house espresso portafilter ready for extraction' },
  { src: '/images/hero-croissants.jpg', alt: 'Artisan loaves and warm morning bakes fresh from the oven' },
];

// Curated 4 signature café photos — pure visual showcase (zero ordering clutter)
const THEME_SHOWCASE = [
  {
    id: 'house-latte',
    name: 'House Latte',
    note: 'Velvety microfoam over double-shot single-origin espresso',
    image: '/images/card-house-latte.jpg',
    sticker: ['House', 'pour'],
  },
  {
    id: 'iced-latte',
    name: 'Iced Latte',
    note: 'Chilled espresso layered over cold milk and crystal ice',
    image: '/images/card-iced-latte.jpg',
    sticker: null,
  },
  {
    id: 'flat-white',
    name: 'Flat White',
    note: 'Rich ristretto balance with silky steamed milk',
    image: '/images/card-flat-white.jpg',
    sticker: ['Roast', 'pick'],
  },
  {
    id: 'vienna-coffee',
    name: 'Vienna Coffee',
    note: 'Bold espresso crowned with lightly whipped vanilla cream',
    image: '/images/card-vienna.jpg',
    sticker: null,
  },
];

export function HoneybunHomePage() {
  const [heroSlide, setHeroSlide] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);
  const [visitPhotoIdx, setVisitPhotoIdx] = useState(0);
  const status = getLiveOpenStatus();
  const todayIndex = new Date().getDay();

  // Smooth auto-cycling hero slideshow — pauses cleanly on hover/focus or hidden tab
  useEffect(() => {
    if (heroPaused) return undefined;
    const id = window.setInterval(() => {
      if (document.hidden) return;
      setHeroSlide((i) => (i + 1) % HERO_SLIDES.length);
    }, 4200);
    return () => window.clearInterval(id);
  }, [heroPaused]);

  return (
    <HoneybunLayout
      title="Specialty Coffee & Warm Neighbourhood Café"
      description="Small-batch single-origin espresso, chilled lattes, and warm morning bakes on MM Alam Road, Gulberg III, Lahore."
      showBirthdayPromo={false}
      footerTopColor="#FBF4E8"
    >
      {/* A. HERO — Warm Cherry Café Theme Band */}
      <section className="hb-band hb-band-cherry hb-hero">
        <div className="hb-container hb-hero-inner">
          <HeroEntrance role="h1">
            <h1 className="hb-h1">Crafted slow, poured fresh</h1>
          </HeroEntrance>

          <HeroEntrance role="sub">
            <p className="hb-lead hb-hero-lead">
              A warm neighbourhood specialty coffee house on MM Alam Road, Gulberg III — small-batch espresso, sunlit corners, and bakes warm from the morning oven.
            </p>
          </HeroEntrance>

          <HeroEntrance role="btns" className="hb-hero-actions">
            <DoodleButton shape="ticket" tone="vanilla" to="/table">
              Order at Table →
            </DoodleButton>
            <DoodleButton shape="cloud" tone="chocolate" to="/visit">
              Visit &amp; opening hours
            </DoodleButton>
          </HeroEntrance>

          <div
            className="hb-hero-photo-wrap"
            onMouseEnter={() => setHeroPaused(true)}
            onMouseLeave={() => setHeroPaused(false)}
            onFocus={() => setHeroPaused(true)}
            onBlur={() => setHeroPaused(false)}
          >
            <HeroEntrance role="photo">
              <ScrollParallaxFrame>
                <div className="hb-hero-photo-frame">
                  {HERO_SLIDES.map((slide, idx) => (
                    <motion.img
                      key={slide.src}
                      className="hb-hero-photo"
                      src={slide.src}
                      alt={slide.alt}
                      loading={idx === 0 ? 'eager' : 'lazy'}
                      decoding="async"
                      fetchPriority={idx === 0 ? 'high' : 'low'}
                      initial={false}
                      animate={{
                        opacity: heroSlide === idx ? 1 : 0,
                        scale: heroSlide === idx ? 1 : 1.02,
                      }}
                      transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
                      style={{ zIndex: heroSlide === idx ? 2 : 1 }}
                    />
                  ))}
                  <div className="hb-hero-dots" role="tablist" aria-label="Café gallery slides">
                    {HERO_SLIDES.map((slide, idx) => (
                      <button
                        key={slide.src}
                        type="button"
                        role="tab"
                        aria-selected={heroSlide === idx}
                        aria-label={`Show photo ${idx + 1} of ${HERO_SLIDES.length}`}
                        className={`hb-hero-dot ${heroSlide === idx ? 'is-active' : ''}`}
                        onClick={() => setHeroSlide(idx)}
                      />
                    ))}
                  </div>
                </div>
              </ScrollParallaxFrame>
            </HeroEntrance>

            <HeroEntrance role="st1" className="hb-hero-sticker-left">
              <StickerBadge shape="burst" tone="pistachio" size="xl">
                <span>Fresh</span>
                <span>from</span>
                <span>8:00</span>
              </StickerBadge>
            </HeroEntrance>

            <HeroEntrance role="st2" className="hb-hero-sticker-right">
              <StickerBadge shape="cloud" tone="vanilla" size="xl">
                <span className="hb-today-cloud-title">Today</span>
                <span className="hb-today-cloud-sub">
                  <span className={`hb-status-dot ${status.isOpen ? 'open' : 'closed'}`} aria-hidden="true" />
                  <span>{status.label}</span>
                </span>
              </StickerBadge>
            </HeroEntrance>

            {/* Clean mobile-only info strip below hero photo so zero badges cover the photograph */}
            <div className="hb-hero-mobile-meta" aria-label="Brewing hours and live café status">
              <span className="hb-hero-meta-pill is-pistachio">Fresh from 8:00</span>
              <span className="hb-hero-meta-pill is-vanilla">
                <span className={`hb-status-dot ${status.isOpen ? 'open' : 'closed'}`} aria-hidden="true" />
                <span>Today · {status.label}</span>
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Scalloped Chocolate Café Ribbon */}
      <SmoothTicker items={MARQUEE_ITEMS} topColor="#B83A2E" bottomColor="#FBF4E8" />

      {/* B. PURE CAFÉ THEME GALLERY — 4 Signature Coffee Photos Only (Zero Ordering System) */}
      <section className="hb-band hb-band-vanilla hb-section" aria-label="Our signature pours">
        <div className="hb-container">
          <Reveal variant="text" className="hb-section-head">
            <div>
              <h2 className="hb-h2">What defines our bar</h2>
              <p className="hb-lead hb-muted">
                Four house pours that capture the Brew House character — roasted light-to-medium, steamed silky, and served in a calm, welcoming room.
              </p>
            </div>
            <DoodleButton shape="ticket" tone="cherry" compact to="/menu">
              Explore full menu →
            </DoodleButton>
          </Reveal>

          <div className="hb-picks-grid hb-home-showcase-grid">
            {THEME_SHOWCASE.map((item, idx) => (
              <Reveal variant="card" delay={0.05 + idx * 0.08} key={item.id} className="hb-pick-cell">
                <Link to="/menu" className="hb-showcase-link">
                  <motion.article
                    className="hb-card hb-pick-card"
                    whileHover={{ y: -6 }}
                    transition={{ type: 'spring', stiffness: 380, damping: 22 }}
                    style={{ height: '100%' }}
                  >
                    <div className="hb-pick-photo">
                      <img src={item.image} alt={`${item.name} crafted at Brew House Cafe`} loading="lazy" />
                    </div>
                    <div className="hb-pick-footer-bar hb-showcase-card-copy">
                      {item.sticker && (
                        <span className="hb-showcase-mobile-tag">{item.sticker.join(' ')}</span>
                      )}
                      <h3 className="hb-h4">{item.name}</h3>
                      <p className="hb-showcase-card-note">{item.note}</p>
                    </div>
                  </motion.article>
                </Link>
                {item.sticker && (
                  <Reveal variant="sticker" delay={0.28 + idx * 0.06} className="hb-first-card-burst">
                    <StickerBadge shape="burst" tone="pistachio" size="sm">
                      <span>{item.sticker[0]}</span>
                      <span>{item.sticker[1]}</span>
                    </StickerBadge>
                  </Reveal>
                )}
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* C. CAFÉ THEME & STORY — Editorial Espresso Photograph + Warm Philosophy */}
      <SectionEdge variant="wave" topColor="#FBF4E8" bottomColor="#B83A2E" />

      <section className="hb-band hb-band-cherry hb-section" aria-label="About Brew House Cafe">
        <div className="hb-container hb-two-col hb-story-grid">
          <Reveal variant="photo" delay={0} className="hb-compare-card">
            <div className="hb-framed-photo" style={{ borderRadius: 28, overflow: 'hidden', border: '2.5px solid #3B2117', boxShadow: '6px 6px 0 #3B2117' }}>
              <img
                src={PHOTOS.storyNow}
                alt="Freshly brewed specialty coffee and calm wooden interior at Brew House Cafe"
                loading="lazy"
                style={{ display: 'block', width: '100%', aspectRatio: '4 / 5', objectFit: 'cover' }}
              />
            </div>
          </Reveal>

          <div className="hb-story-copy">
            <Reveal variant="text" delay={0.08}>
              <h2 className="hb-h2">Your neighbourhood espresso bar in Gulberg</h2>
            </Reveal>
            <Reveal variant="text" delay={0.16}>
              <p className="hb-lead hb-story-lead">
                Brew House was built for unhurried mornings, late-evening conversations, and clean single-origin cups — warm terracotta walls, sunlit window tables, and fresh espresso aroma from 8am every day.
              </p>
            </Reveal>
            <div className="hb-story-stickers-row">
              <Reveal variant="sticker" delay={0.35}>
                <StickerBadge shape="cloud" tone="vanilla" size="md">
                  <span>Single</span>
                  <span>Origin</span>
                </StickerBadge>
              </Reveal>
              <Reveal variant="sticker" delay={0.47}>
                <StickerBadge shape="burst" tone="pistachio" size="md">
                  <span>Baked</span>
                  <span>Fresh</span>
                  <span>Daily</span>
                </StickerBadge>
              </Reveal>
              <Reveal variant="sticker" delay={0.59}>
                <StickerBadge shape="rosette" tone="vanilla" size="md">
                  <span>Gulberg</span>
                  <span>III</span>
                </StickerBadge>
              </Reveal>
            </div>
          </div>
        </div>
      </section>

      {/* D. FULL-BLEED VISIT & OPENING DAYS — Clear Weekly Schedule */}
      <section className="hb-visit-fullbleed" aria-label="Visit Brew House Cafe and opening days">
        <SectionEdge variant="wave" topColor="#B83A2E" bottomColor="transparent" overlay className="hb-visit-top-wave" />

        <div className="hb-visit-photo-stage">
          {GALLERY_TABS.map((tab, idx) => (
            <motion.img
              key={tab.id}
              className="hb-visit-bg-photo"
              src={tab.image}
              alt={tab.caption}
              initial={false}
              animate={{
                opacity: visitPhotoIdx === idx ? 1 : 0,
                scale: visitPhotoIdx === idx ? 1 : 1.03,
              }}
              transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
              style={{ zIndex: visitPhotoIdx === idx ? 1 : 0 }}
            />
          ))}
        </div>

        <div className="hb-container hb-visit-overlay-inner">
          <Reveal variant="text" delay={0.08} className="hb-card hb-visit-frosted-card">
            <h2 className="hb-h2 hb-visit-heading">Come and<br />find us</h2>
            <p className="hb-visit-address">{SITE_CONFIG.street}</p>
            <hr className="hb-visit-rule" />

            <dl className="hb-hours-grid">
              {OPENING_HOURS.map((row) => (
                <div className="hb-hours-grid-row" key={row.day}>
                  <dt>{row.day}</dt>
                  <dd className="hb-hours-time">{row.display}</dd>
                  <dd className="hb-hours-today">
                    {row.dayIndex === todayIndex && <span className="hb-today-cherry">TODAY</span>}
                  </dd>
                </div>
              ))}
            </dl>

            <div className="hb-visit-actions">
              <DoodleButton shape="ticket" tone="cherry" compact to="/visit">
                Full visit details →
              </DoodleButton>
              <DoodleButton
                shape="cloud"
                tone="vanilla"
                compact
                href="https://www.google.com/maps/search/?api=1&query=MM+Alam+Road+Gulberg+III+Lahore"
              >
                Directions
              </DoodleButton>
              <DoodleButton shape="cloud" tone="vanilla" compact href={SITE_CONFIG.phoneHref}>
                Call us
              </DoodleButton>
            </div>
          </Reveal>

          <div className="hb-visit-right-decor">
            <div className="hb-visit-cluster">
              <Reveal variant="sticker" delay={0.30} className="hb-orbit-medallion m1">
                <PhotoMedallion src="/images/card-house-latte.jpg" alt="Specialty Latte" shape="flower" size={96} />
              </Reveal>
              <Reveal variant="sticker" delay={0.38} className="hb-orbit-burst">
                <StickerBadge shape="burst" tone="pistachio" size="lg">
                  <span>Open</span>
                  <span>7 Days</span>
                </StickerBadge>
              </Reveal>
              <Reveal variant="sticker" delay={0.48} className="hb-orbit-medallion m2">
                <PhotoMedallion src="/images/card-iced-latte.jpg" alt="Iced Latte" shape="flower" size={92} />
              </Reveal>
              <Reveal variant="sticker" delay={0.58} className="hb-orbit-medallion m3">
                <PhotoMedallion src="/images/card-flat-white.jpg" alt="Flat White" shape="seal" size={94} />
              </Reveal>
            </div>

            <div className="hb-visit-thumbs" role="tablist" aria-label="Switch café photos">
              {GALLERY_TABS.map((tab, idx) => (
                <motion.button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={visitPhotoIdx === idx}
                  aria-label={tab.label}
                  className={`hb-visit-thumb ${visitPhotoIdx === idx ? 'is-active' : ''}`}
                  onClick={() => setVisitPhotoIdx(idx)}
                  whileHover={{ y: -3, scale: 1.05 }}
                  whileTap={{ scale: 0.95 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                >
                  <img src={tab.image} alt="" />
                </motion.button>
              ))}
            </div>
          </div>
        </div>

        <SectionEdge variant="scallop-up" topColor="transparent" bottomColor="#FBF4E8" overlay />
      </section>
      <div className="hb-band hb-band-vanilla" style={{ height: 24 }} aria-hidden="true" />
    </HoneybunLayout>
  );
}
