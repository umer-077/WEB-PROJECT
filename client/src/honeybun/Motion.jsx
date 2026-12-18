import React, { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { motion, useIsPresent } from 'framer-motion';
import { MarqueeBurstDot, SectionEdge } from './Shapes.jsx';

function isMobileViewport() {
  return typeof window !== 'undefined' && window.innerWidth <= 809;
}

/**
 * Snappy, fast Framer spring Hero entrance (replays smoothly when scrolling back to top).
 */
export function HeroEntrance({ role = 'h1', className = '', children }) {
  const mobile = isMobileViewport();

  const configs = {
    h1: {
      initial: { opacity: 0, y: mobile ? 14 : 22 },
      target: { opacity: 1, y: 0 },
      transition: { type: 'spring', stiffness: 360, damping: 28, mass: 0.65, delay: 0.02 },
    },
    sub: {
      initial: { opacity: 0, y: mobile ? 12 : 18 },
      target: { opacity: 1, y: 0 },
      transition: { type: 'spring', stiffness: 360, damping: 28, mass: 0.65, delay: 0.07 },
    },
    btns: {
      initial: { opacity: 0, y: mobile ? 10 : 14, scale: 0.94 },
      target: { opacity: 1, y: 0, scale: 1 },
      transition: { type: 'spring', stiffness: 400, damping: 24, mass: 0.6, delay: 0.12 },
    },
    photo: {
      initial: { opacity: 0, y: mobile ? 18 : 30, scale: 0.96 },
      target: { opacity: 1, y: 0, scale: 1 },
      transition: { type: 'spring', stiffness: 300, damping: 28, mass: 0.75, delay: 0.1 },
    },
    st1: {
      initial: { opacity: 0, scale: 0.55 },
      target: { opacity: 1, scale: 1 },
      transition: { type: 'spring', stiffness: 420, damping: 18, mass: 0.55, delay: 0.22 },
    },
    st2: {
      initial: { opacity: 0, scale: 0.55 },
      target: { opacity: 1, scale: 1 },
      transition: { type: 'spring', stiffness: 420, damping: 18, mass: 0.55, delay: 0.3 },
    },
    st3: {
      initial: { opacity: 0, scale: 0.55 },
      target: { opacity: 1, scale: 1 },
      transition: { type: 'spring', stiffness: 420, damping: 18, mass: 0.55, delay: 0.36 },
    },
  };

  const cfg = configs[role] || configs.h1;

  return (
    <motion.div
      className={className}
      initial={cfg.initial}
      whileInView={cfg.target}
      viewport={{ once: false, amount: 0.08 }}
      transition={cfg.transition}
    >
      {children}
    </motion.div>
  );
}

/**
 * Ultra-responsive bidirectional scroll reveal — crisp, fast springs (~0.35s-0.45s)
 * that never feel sluggish on laptop or phone and replay smoothly in both directions.
 */
export function Reveal({
  variant = 'text',
  delay = 0,
  className = '',
  children,
}) {
  const mobile = isMobileViewport();
  const fastDelay = Math.min(delay * 0.45, 0.12);

  const map = {
    text: {
      initial: { opacity: 0, y: mobile ? 16 : 24 },
      whileInView: { opacity: 1, y: 0 },
      transition: { type: 'spring', stiffness: 360, damping: 28, mass: 0.65, delay: fastDelay },
    },
    photo: {
      initial: { opacity: 0, y: mobile ? 18 : 28, scale: 0.96 },
      whileInView: { opacity: 1, y: 0, scale: 1 },
      transition: { type: 'spring', stiffness: 310, damping: 28, mass: 0.7, delay: fastDelay },
    },
    card: {
      initial: { opacity: 0, y: mobile ? 14 : 22, scale: 0.95 },
      whileInView: { opacity: 1, y: 0, scale: 1 },
      transition: { type: 'spring', stiffness: 380, damping: 26, mass: 0.6, delay: fastDelay },
    },
    sticker: {
      initial: { opacity: 0, scale: 0.55 },
      whileInView: { opacity: 1, scale: 1 },
      transition: { type: 'spring', stiffness: 440, damping: 18, mass: 0.55, delay: Math.min(delay * 0.5, 0.18) },
    },
  };

  const cfg = map[variant] || map.text;

  return (
    <motion.div
      className={className}
      initial={cfg.initial}
      whileInView={cfg.whileInView}
      viewport={{ once: false, amount: 0.08 }}
      transition={cfg.transition}
    >
      {children}
    </motion.div>
  );
}

/** Lightweight pass-through wrapper (zero scroll-handler overhead). */
export function ScrollParallaxFrame({ className = '', children }) {
  return <div className={className}>{children}</div>;
}

/**
 * Tactile Framer spring hover-lift wrapper shared by product, menu, catering & info cards.
 */
export function SpringCard({ className = '', lift = -4, children }) {
  return (
    <motion.div
      className={className}
      whileHover={{ y: lift }}
      whileTap={{ y: -1, scale: 0.99 }}
      transition={{ type: 'spring', stiffness: 460, damping: 24 }}
    >
      {children}
    </motion.div>
  );
}

/**
 * Seamlessly looping horizontal product-name ribbon:
 * - Uniform circular Cherry top scallops + Chocolate ribbon + phase-shifted Chocolate bottom scallops
 * - 60px/s linear horizontal glide, smoothly decelerating to 18px/s (30%) on pointer hover
 * - Pauses automatically when scrolled off-screen to save CPU/battery on phones & laptops!
 */
export function SmoothTicker({
  items,
  topColor = '#B83A2E',
  bottomColor = '#FBF4E8',
  showScallops = true,
}) {
  const bandRef = useRef(null);
  const trackRef = useRef(null);
  const groupRef = useRef(null);
  const offsetRef = useRef(0);
  const groupWidthRef = useRef(0);
  const targetSpeedRef = useRef(60);
  const currentSpeedRef = useRef(60);
  const inViewRef = useRef(true);

  useEffect(() => {
    const band = bandRef.current;
    const track = trackRef.current;
    const group = groupRef.current;
    if (!band || !track || !group) return undefined;

    const measure = () => {
      const w = group.getBoundingClientRect().width;
      if (w > 0) groupWidthRef.current = w;
    };
    measure();

    let ro;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure);
      ro.observe(group);
    }
    if (document.fonts?.ready) {
      document.fonts.ready.then(measure).catch(() => {});
    }

    let io;
    if (typeof IntersectionObserver !== 'undefined') {
      io = new IntersectionObserver(
        ([entry]) => { inViewRef.current = Boolean(entry?.isIntersecting); },
        { rootMargin: '120px 0px' },
      );
      io.observe(band);
    }

    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now) => {
      if (document.hidden) {
        rafId = 0;
        return;
      }
      const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;

      if (inViewRef.current) {
        const easeFactor = 1 - Math.exp(-dt * 6);
        currentSpeedRef.current += (targetSpeedRef.current - currentSpeedRef.current) * easeFactor;
        offsetRef.current += currentSpeedRef.current * dt;

        const loopW = groupWidthRef.current || group.getBoundingClientRect().width;
        if (loopW > 0) {
          offsetRef.current = offsetRef.current % loopW;
        }
        track.style.transform = `translate3d(${-offsetRef.current}px, 0, 0)`;
      }
      rafId = window.requestAnimationFrame(tick);
    };

    const onVisibility = () => {
      if (document.hidden) {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else if (!rafId) {
        lastTs = performance.now();
        rafId = window.requestAnimationFrame(tick);
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    if (!document.hidden) {
      rafId = window.requestAnimationFrame(tick);
    }
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', onVisibility);
      ro?.disconnect();
      io?.disconnect();
    };
  }, [items]);

  return (
    <div
      ref={bandRef}
      className="hb-marquee-band"
      onPointerEnter={() => { targetSpeedRef.current = 18; }}
      onPointerLeave={() => { targetSpeedRef.current = 60; }}
      onDragStart={(e) => e.preventDefault()}
    >
      {showScallops && (
        <SectionEdge variant="scallop" topColor={topColor} bottomColor="#3B2117" phaseOffset={0} />
      )}
      <div className="hb-marquee" aria-label="Featured drinks and bakes">
        <div className="hb-marquee-track hb-js-ticker" ref={trackRef}>
          <div className="hb-marquee-group" ref={groupRef}>
            {items.map((item) => (
              <span className="hb-marquee-item" key={`a-${item}`}>
                <span>{item}</span>
                <MarqueeBurstDot />
              </span>
            ))}
          </div>
          <div className="hb-marquee-group" aria-hidden="true">
            {items.map((item) => (
              <span className="hb-marquee-item" key={`b-${item}`}>
                <span>{item}</span>
                <MarqueeBurstDot />
              </span>
            ))}
          </div>
          <div className="hb-marquee-group" aria-hidden="true">
            {items.map((item) => (
              <span className="hb-marquee-item" key={`c-${item}`}>
                <span>{item}</span>
                <MarqueeBurstDot />
              </span>
            ))}
          </div>
        </div>
      </div>
      {showScallops && (
        <SectionEdge variant="scallop" topColor="#3B2117" bottomColor={bottomColor} phaseOffset={23} />
      )}
    </div>
  );
}

const PAGE_TRANSITION_VARIANTS = {
  initial: {
    clipPath: 'circle(0vmax at 50% 100vh)',
    opacity: 0.96,
  },
  animate: {
    clipPath: 'circle(155vmax at 50% 100vh)',
    opacity: 1,
    transition: { type: 'spring', duration: 0.68, bounce: 0.1 },
    transitionEnd: { clipPath: 'none' },
  },
  exit: (scrollRef) => ({
    y: -36,
    scale: 0.95,
    opacity: 0.45,
    position: 'fixed',
    top: -(scrollRef?.current || 0),
    left: 0,
    right: 0,
    zIndex: 1,
    pointerEvents: 'none',
    transition: { duration: 0.48, ease: [0.22, 1, 0.36, 1] },
  }),
};

/**
 * Viewport-anchored circular Page Transition (originates right at bottom-center of the
 * visible screen `50% 100vh` instead of 4,000px down at the bottom of a tall document,
 * and preserves outgoing scroll position so switching nav tabs never jumps to top: 0).
 */
export function PageTransition({ children }) {
  const location = useLocation();
  const isStaff = location.pathname.startsWith('/ops-terminal');
  const isPresent = useIsPresent();
  const scrollSnapshotRef = useRef(0);

  useEffect(() => {
    if (!isPresent) return undefined;
    const updateScroll = () => {
      scrollSnapshotRef.current = window.scrollY || 0;
    };
    updateScroll();
    window.addEventListener('scroll', updateScroll, { passive: true });
    return () => window.removeEventListener('scroll', updateScroll);
  }, [isPresent]);

  if (isStaff) {
    return <div className="hb-page-layer">{children}</div>;
  }

  return (
    <motion.div
      className="hb-page-layer"
      variants={PAGE_TRANSITION_VARIANTS}
      custom={scrollSnapshotRef}
      initial="initial"
      animate="animate"
      exit="exit"
      style={{ position: 'relative', zIndex: 2, transformOrigin: '50% 35vh' }}
    >
      {children}
    </motion.div>
  );
}
