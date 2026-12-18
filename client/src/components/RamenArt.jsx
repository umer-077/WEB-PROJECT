import React from 'react';

const POSTER_MAP = {
  espresso: '/images/coffee-template/espresso.png',
  latte: '/images/coffee-template/latte.png',
  croissant: '/images/coffee-template/croissant.png',
  'cold-brew': '/images/coffee-template/cold-brew.png',
};

export function HeroRamenArtwork({ parallax = { x: 0, y: 0 } }) {
  const px = parallax.x || 0;
  const py = parallax.y || 0;

  return (
    <div className="rt-layered-stage coffee-stage" role="img" aria-label="Animated terracotta latte art mug with floating coffee beans, cinnamon sticks, and swaying espresso spoons">
      {/* Rising soft steam wisps above the latte mug */}
      <svg className="rt-steam-layer coffee-steam" viewBox="0 0 260 120" fill="none" aria-hidden="true">
        <path className="rt-steam-wisp w1" d="M74 110 C 60 82, 86 60, 70 30 C 60 12, 72 4, 76 2" stroke="#d8b994" strokeWidth="5" strokeLinecap="round" />
        <path className="rt-steam-wisp w2" d="M134 114 C 150 82, 120 56, 138 26 C 146 10, 134 4, 130 2" stroke="#d8b994" strokeWidth="6" strokeLinecap="round" />
        <path className="rt-steam-wisp w3" d="M194 108 C 182 80, 206 58, 190 30 C 182 14, 194 6, 198 2" stroke="#d8b994" strokeWidth="4.5" strokeLinecap="round" />
      </svg>

      {/* Main Terracotta Latte Art Mug (bouncy drop-in on load) */}
      <img className="rt-layer cf-layer-mug" src="/images/coffee-template/layer-mug.png" alt="" />

      {/* Hand-drawn curved arrow pointing toward floating beans */}
      <img className="rt-layer cf-layer-arrow" src="/images/coffee-template/layer-arrow.png" alt="" />

      {/* Crossed Espresso Spoons (gentle sway + parallax) */}
      <div className="rt-layer cf-layer-spoons" style={{ transform: `translate3d(${px * 9}px, ${py * 6}px, 0)` }}>
        <img className="rt-chopsticks-sway" src="/images/coffee-template/layer-spoons.png" alt="" />
      </div>

      {/* Independent Floating Coffee Beans & Cinnamon Sticks + Cursor Parallax */}
      <div className="rt-layer cf-layer-cinnamon-l" style={{ transform: `translate3d(${px * -16}px, ${py * -12}px, 0)` }}>
        <img className="rt-float-d" src="/images/coffee-template/layer-cinnamon-l.png" alt="" />
      </div>

      <div className="rt-layer cf-layer-beans" style={{ transform: `translate3d(${px * 18}px, ${py * 14}px, 0)` }}>
        <img className="rt-float-b" src="/images/coffee-template/layer-beans.png" alt="" />
      </div>

      <div className="rt-layer cf-layer-cinnamon-r" style={{ transform: `translate3d(${px * -14}px, ${py * 16}px, 0)` }}>
        <img className="rt-float-a" src="/images/coffee-template/layer-cinnamon-r.png" alt="" />
      </div>

      {/* Decorative 4x4 X-grid with subtle depth parallax */}
      <div className="rt-layer cf-layer-xgrid" style={{ transform: `translate3d(${px * -10}px, ${py * -10}px, 0)` }}>
        <img src="/images/coffee-template/layer-xgrid.png" alt="" />
      </div>
    </div>
  );
}

export function FeaturedPosterArt({ variant }) {
  const src = POSTER_MAP[variant] || POSTER_MAP.espresso;
  return <img className="rt-poster-img" src={src} alt="" aria-hidden="true" />;
}

export function BrushWaveDivider() {
  return (
    <img
      className="rt-brush-wave"
      src="/images/coffee-template/coffee-wave.png"
      alt=""
      aria-hidden="true"
    />
  );
}

export function BrushUnderlineSvg() {
  return (
    <svg className="rt-nav-brush-svg" viewBox="0 0 110 14" fill="none" aria-hidden="true">
      <path
        className="rt-nav-brush-path"
        d="M4 7.5 C 26 4.5, 58 10.5, 86 6.2 C 95 4.8, 102 6.8, 106 7"
        stroke="#412517"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <path
        className="rt-nav-brush-path secondary"
        d="M14 10.8 C 38 9.2, 68 12.2, 96 9.5"
        stroke="#412517"
        strokeWidth="1.6"
        strokeLinecap="round"
        opacity="0.65"
      />
    </svg>
  );
}

export function RedBrushCartIcon() {
  return (
    <span className="rt-painted-cart" aria-hidden="true">
      {/* Textured hand-painted circular terracotta brush ring that slowly breathes/rotates */}
      <svg className="rt-painted-ring" viewBox="0 0 64 64" fill="none">
        <circle cx="32" cy="32" r="24" fill="#c85a2d" />
        <path
          d="M11 26 C 14 11, 31 5, 46 11 C 57 16, 61 31, 55 44 C 49 56, 33 61, 19 55 C 9 50, 5 38, 9 25"
          stroke="#c85a2d"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeDasharray="16 5 28 4 12 6"
          opacity="0.58"
        />
        <path
          d="M16 14 C 28 6, 46 8, 54 20 C 60 30, 58 46, 46 54"
          stroke="#e07443"
          strokeWidth="2.2"
          strokeLinecap="round"
          opacity="0.45"
        />
      </svg>
      {/* Crisp white shopping cart icon that tilts forward on hover */}
      <svg className="rt-cart-glyph" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="9" cy="20" r="1.4" fill="#ffffff" />
        <circle cx="18" cy="20" r="1.4" fill="#ffffff" />
        <path d="M2.5 3.5h3l2.2 10.6a1.8 1.8 0 0 0 1.8 1.4h8.2a1.8 1.8 0 0 0 1.7-1.3L21 7.5H6.2" />
      </svg>
    </span>
  );
}

export function InstagramIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function FacebookIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M14 9h3V6h-3c-2.2 0-4 1.8-4 4v2H8v3h2v6h3v-6h3l1-3h-4v-2c0-.6.4-1 1-1z" />
    </svg>
  );
}

export function TwitterIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M21 6.6c-.7.3-1.4.5-2.2.6.8-.5 1.4-1.2 1.7-2.1-.7.4-1.6.8-2.4.9a3.8 3.8 0 0 0-6.5 3.5A10.8 10.8 0 0 1 3.7 5.5a3.8 3.8 0 0 0 1.2 5.1c-.6 0-1.2-.2-1.7-.5v.1c0 1.8 1.3 3.4 3.1 3.7-.3.1-.7.1-1 .1-.2 0-.5 0-.7-.1.5 1.5 1.9 2.6 3.6 2.6A7.6 7.6 0 0 1 3 18.1a10.8 10.8 0 0 0 5.8 1.7c7 0 10.8-5.8 10.8-10.8v-.5c.7-.5 1.4-1.2 1.9-1.9z" />
    </svg>
  );
}
