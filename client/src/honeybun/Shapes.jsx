import React, { useId } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';

const MotionLink = motion.create(Link);

/**
 * Zero-seam SVG band transitions cloned from Honeybun Framer preview:
 * - 'drip': irregular organic icing drips hanging DOWN from topColor onto bottomColor
 * - 'scallop': uniform semicircular scallops hanging DOWN from topColor onto bottomColor
 * - 'scallop-up': uniform semicircular scallops arching UP from bottomColor onto topColor/photo
 * - 'wave': gentle rolling 6-crest sine wave
 */
export function SectionEdge({
  variant = 'scallop',
  topColor = '#B83A2E',
  bottomColor = '#FBF4E8',
  overlay = false,
  phaseOffset = 0,
  className = '',
}) {
  const uid = useId().replace(/:/g, '');
  const style = { background: overlay ? 'transparent' : bottomColor };

  if (variant === 'wave') {
    return (
      <div className={`hb-edge hb-edge-wave ${overlay ? 'is-overlay' : ''} ${className}`.trim()} style={style} aria-hidden="true">
        <svg viewBox="0 0 1440 44" preserveAspectRatio="none" fill="none">
          <path
            d="M0 -2 L1440 -2 L1440 22 C1380 42, 1320 42, 1260 22 C1200 2, 1140 2, 1080 22 C1020 42, 960 42, 900 22 C840 2, 780 2, 720 22 C660 42, 600 42, 540 22 C480 2, 420 2, 360 22 C300 42, 240 42, 180 22 C120 2, 60 2, 0 22 Z"
            fill={topColor}
          />
        </svg>
      </div>
    );
  }

  if (variant === 'drip') {
    return (
      <div className={`hb-edge hb-edge-drip ${overlay ? 'is-overlay' : ''} ${className}`.trim()} style={style} aria-hidden="true">
        <svg viewBox="0 0 1440 42" preserveAspectRatio="none" fill="none">
          <path
            d="M0 -2 L1440 -2 L1440 10 Q1425 26 1408 26 Q1392 26 1384 10 L1358 10 Q1346 34 1326 34 Q1306 34 1296 10 L1264 10 Q1254 24 1238 24 Q1222 24 1214 10 L1182 10 Q1170 36 1148 36 Q1128 36 1118 10 L1086 10 Q1074 26 1056 26 Q1038 26 1028 10 L994 10 Q980 34 960 34 Q940 34 930 10 L894 10 Q882 22 866 22 Q850 22 842 10 L808 10 Q794 36 774 36 Q754 36 744 10 L708 10 Q696 26 678 26 Q660 26 650 10 L614 10 Q600 34 580 34 Q560 34 550 10 L514 10 Q502 24 486 24 Q470 24 462 10 L426 10 Q412 36 392 36 Q372 36 362 10 L328 10 Q316 26 298 26 Q280 26 270 10 L236 10 Q222 34 202 34 Q182 34 172 10 L138 10 Q126 24 110 24 Q94 24 86 10 L52 10 Q38 34 20 34 Q6 34 0 18 Z"
            fill={topColor}
          />
        </svg>
      </div>
    );
  }

  if (variant === 'scallop-up') {
    const patId = `hb-scup-${uid}`;
    return (
      <div className={`hb-edge hb-edge-scallop-up ${overlay ? 'is-overlay-bottom' : ''} ${className}`.trim()} style={{ background: overlay ? 'transparent' : topColor }} aria-hidden="true">
        <svg width="100%" height="24" fill="none">
          <defs>
            <pattern id={patId} x={phaseOffset} y="0" width="46" height="24" patternUnits="userSpaceOnUse">
              <circle cx="23" cy="23" r="23" fill={bottomColor} />
              <rect x="0" y="22" width="46" height="4" fill={bottomColor} />
            </pattern>
          </defs>
          <rect x="0" y="0" width="100%" height="24" fill={`url(#${patId})`} />
        </svg>
      </div>
    );
  }

  // Uniform true-circular semicircular scallops hanging DOWN (never stretches on any viewport)
  const patId = `hb-scdn-${uid}`;
  return (
    <div className={`hb-edge hb-edge-scallop ${overlay ? 'is-overlay' : ''} ${className}`.trim()} style={style} aria-hidden="true">
      <svg width="100%" height="24" fill="none">
        <defs>
          <pattern id={patId} x={phaseOffset} y="0" width="46" height="24" patternUnits="userSpaceOnUse">
            <rect x="0" y="-2" width="46" height="4" fill={topColor} />
            <circle cx="23" cy="1" r="23" fill={topColor} />
          </pattern>
        </defs>
        <rect x="0" y="0" width="100%" height="24" fill={`url(#${patId})`} />
      </svg>
    </div>
  );
}

/* Deep scalloped Ticket SVG path (straight-ish rounded left/right sides, deep wavy top & bottom) */
function buildTicketPath(w, h, bumps) {
  const pad = 4;
  const r = 11;
  const left = pad;
  const right = w - pad;
  const top = pad + 6;
  const bot = h - pad - 6;
  const span = right - left - r * 2;
  const step = span / bumps;

  let d = `M ${left + r} ${top}`;
  for (let i = 0; i < bumps; i++) {
    const x1 = left + r + i * step;
    const xm = x1 + step / 2;
    const x2 = x1 + step;
    d += ` Q ${xm} ${top - 9} ${x2} ${top}`;
  }
  d += ` Q ${right} ${top} ${right} ${top + r}`;
  d += ` L ${right} ${bot - r}`;
  d += ` Q ${right} ${bot} ${right - r} ${bot}`;
  for (let i = bumps - 1; i >= 0; i--) {
    const x1 = left + r + i * step;
    const xm = x1 + step / 2;
    d += ` Q ${xm} ${bot + 9} ${x1} ${bot}`;
  }
  d += ` Q ${left} ${bot} ${left} ${bot - r}`;
  d += ` L ${left} ${top + r}`;
  d += ` Q ${left} ${top} ${left + r} ${top} Z`;
  return d;
}

/* TRUE Puffy All-Around Cloud Pill SVG path (bumpy scalloped lobes on ALL 4 sides including left/right!) */
function buildCloudPath(w, h, bumps = 6) {
  const left = 22;
  const right = w - 22;
  const top = 12;
  const bot = h - 12;
  const midY = h / 2;
  const step = (right - left) / bumps;

  let d = `M ${left} ${top}`;
  for (let i = 0; i < bumps; i++) {
    const x1 = left + i * step;
    const xm = x1 + step / 2;
    const x2 = x1 + step;
    d += ` Q ${xm} ${top - 11} ${x2} ${top}`;
  }
  // Right bumpy cloud lobes (3 lobes curving around the right end)
  d += ` Q ${right + 14} ${top - 2} ${right + 12} ${top + (midY - top) * 0.65}`;
  d += ` Q ${right + 20} ${midY} ${right + 12} ${bot - (bot - midY) * 0.65}`;
  d += ` Q ${right + 14} ${bot + 2} ${right} ${bot}`;

  for (let i = bumps - 1; i >= 0; i--) {
    const x1 = left + i * step;
    const xm = x1 + step / 2;
    d += ` Q ${xm} ${bot + 11} ${x1} ${bot}`;
  }
  // Left bumpy cloud lobes (3 lobes curving around the left end)
  d += ` Q ${left - 14} ${bot + 2} ${left - 12} ${bot - (bot - midY) * 0.65}`;
  d += ` Q ${left - 20} ${midY} ${left - 12} ${top + (midY - top) * 0.65}`;
  d += ` Q ${left - 14} ${top - 2} ${left} ${top} Z`;
  return d;
}

/* Crisp 8-petal circular Flower path (Reviews Prev/Next & Flower Medallions) */
export const FLOWER_8_PATH =
  'M30 4 C35.5 4, 37.5 10.5, 42.5 8.5 C47.5 6.5, 52.5 12.5, 49.5 17.5 C46.5 22.5, 55 24.5, 55 30 C55 35.5, 46.5 37.5, 49.5 42.5 C52.5 47.5, 47.5 53.5, 42.5 51.5 C37.5 49.5, 35.5 56, 30 56 C24.5 56, 22.5 49.5, 17.5 51.5 C12.5 53.5, 7.5 47.5, 10.5 42.5 C13.5 37.5, 5 35.5, 5 30 C5 24.5, 13.5 22.5, 10.5 17.5 C7.5 12.5, 12.5 6.5, 17.5 8.5 C22.5 10.5, 24.5 4, 30 4 Z';

/* Crisp bold SVG arrow icon (replaces thin unicode arrows) */
export function BoldArrowIcon({ direction = 'right' }) {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ transform: direction === 'left' ? 'rotate(180deg)' : undefined, display: 'block' }}
      aria-hidden="true"
    >
      <path d="M4 10h12" />
      <path d="M11 5l5 5-5 5" />
    </svg>
  );
}

/**
 * Exact Framer-cloned SVG DoodleButton (Ticket, Puffy Cloud, 8-petal Flower)
 * Stationary Chocolate offset backing + spring-lifted face + bold arrow nudge.
 */
export function DoodleButton({
  children,
  shape = 'ticket', // 'ticket' | 'cloud' | 'flower'
  tone = 'vanilla', // 'vanilla' | 'chocolate' | 'cherry'
  fullWidth = false,
  compact = false,
  to,
  href,
  onClick,
  type = 'button',
  disabled = false,
  className = '',
  ariaLabel,
}) {
  const fillMap = {
    vanilla: '#FBF4E8',
    chocolate: '#3B2117',
    cherry: '#B83A2E',
  };
  const fill = fillMap[tone] || fillMap.vanilla;
  const stroke = '#3B2117';
  const shadowFill = tone === 'chocolate' ? '#24120C' : '#3B2117';

  const faceVariants = {
    rest: { x: 0, y: 0 },
    hover: disabled ? { x: 0, y: 0 } : { x: -2, y: -3 },
    tap: disabled ? { x: 0, y: 0 } : { x: 4, y: 4 },
  };
  const springCfg = { type: 'spring', stiffness: 460, damping: 22, mass: 0.7 };

  let path;
  let vb;
  let preserve = 'none';
  if (shape === 'flower') {
    vb = '0 0 65 65';
    preserve = 'xMidYMid meet';
    path = FLOWER_8_PATH;
  } else if (shape === 'cloud') {
    const w = compact ? 186 : 244;
    const h = compact ? 58 : 72;
    vb = `0 0 ${w + 6} ${h + 6}`;
    path = buildCloudPath(w, h, compact ? 5 : 6);
  } else {
    const w = fullWidth ? 460 : compact ? 180 : 226;
    const h = fullWidth ? 72 : compact ? 58 : 70;
    vb = `0 0 ${w + 6} ${h + 6}`;
    path = buildTicketPath(w, h, fullWidth ? 13 : compact ? 6 : 7);
  }

  let labelContent = children;
  if (typeof children === 'string' && children.includes('→')) {
    labelContent = (
      <>
        <span>{children.replace('→', '').trim()}</span>
        <motion.span
          className="hb-btn-arrow"
          variants={{ rest: { x: 0 }, hover: { x: 4 }, tap: { x: 2 } }}
          transition={springCfg}
        >
          <BoldArrowIcon direction="right" />
        </motion.span>
      </>
    );
  } else if (typeof children === 'string' && children.trim() === '←') {
    labelContent = <BoldArrowIcon direction="left" />;
  }

  const innerContent = (
    <>
      <svg className="hb-svg-btn-bg hb-svg-btn-shadow" viewBox={vb} preserveAspectRatio={preserve} fill="none" aria-hidden="true">
        <path d={path} transform="translate(4 5)" fill={shadowFill} />
      </svg>
      <motion.span className="hb-svg-btn-face-layer" variants={faceVariants} transition={springCfg}>
        <svg className="hb-svg-btn-bg" viewBox={vb} preserveAspectRatio={preserve} fill="none" aria-hidden="true">
          <path d={path} fill={fill} stroke={stroke} strokeWidth="2.5" strokeLinejoin="round" />
        </svg>
        <span className="hb-svg-btn-label">{labelContent}</span>
      </motion.span>
    </>
  );

  const cls = `hb-svg-btn hb-svg-btn-${shape} hb-svg-tone-${tone} ${fullWidth ? 'is-full' : ''} ${compact ? 'is-compact' : ''} ${className}`.trim();
  const motionProps = {
    initial: 'rest',
    whileHover: disabled ? undefined : 'hover',
    whileTap: disabled ? undefined : 'tap',
  };

  if (to) {
    return (
      <MotionLink className={cls} to={to} onClick={onClick} aria-label={ariaLabel} {...motionProps}>
        {innerContent}
      </MotionLink>
    );
  }
  if (href) {
    return (
      <motion.a
        className={cls}
        href={href}
        onClick={onClick}
        aria-label={ariaLabel}
        target={href.startsWith('http') ? '_blank' : undefined}
        rel={href.startsWith('http') ? 'noreferrer' : undefined}
        {...motionProps}
      >
        {innerContent}
      </motion.a>
    );
  }
  return (
    <motion.button type={type} className={cls} onClick={onClick} disabled={disabled} aria-label={ariaLabel} {...motionProps}>
      {innerContent}
    </motion.button>
  );
}

/* Build 12-point concave starburst (Fresh from 7:30, Our pick, Pets welcome) */
function buildBurstPath(pts = 12, cx = 64, cy = 64, rOut = 58, rIn = 47) {
  let d = '';
  for (let i = 0; i < pts; i++) {
    const a1 = (i * 2 * Math.PI) / pts - Math.PI / 2;
    const am = ((i + 0.5) * 2 * Math.PI) / pts - Math.PI / 2;
    const a2 = ((i + 1) * 2 * Math.PI) / pts - Math.PI / 2;
    const x1 = cx + rOut * Math.cos(a1);
    const y1 = cy + rOut * Math.sin(a1);
    const xm = cx + rIn * Math.cos(am);
    const ym = cy + rIn * Math.sin(am);
    const x2 = cx + rOut * Math.cos(a2);
    const y2 = cy + rOut * Math.sin(a2);
    if (i === 0) d += `M ${x1.toFixed(1)} ${y1.toFixed(1)}`;
    d += ` Q ${xm.toFixed(1)} ${ym.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  }
  return `${d} Z`;
}

/* Build 16-scallop round convex rosette seal (Made for sharing, Just ask at the counter) */
function buildRosettePath(pts = 16, cx = 64, cy = 64, rBase = 51, rBump = 59) {
  let d = '';
  for (let i = 0; i < pts; i++) {
    const a1 = (i * 2 * Math.PI) / pts - Math.PI / 2;
    const am = ((i + 0.5) * 2 * Math.PI) / pts - Math.PI / 2;
    const a2 = ((i + 1) * 2 * Math.PI) / pts - Math.PI / 2;
    const x1 = cx + rBase * Math.cos(a1);
    const y1 = cy + rBase * Math.sin(a1);
    const xm = cx + rBump * Math.cos(am);
    const ym = cy + rBump * Math.sin(am);
    const x2 = cx + rBase * Math.cos(a2);
    const y2 = cy + rBase * Math.sin(a2);
    if (i === 0) d += `M ${x1.toFixed(1)} ${y1.toFixed(1)}`;
    d += ` Q ${xm.toFixed(1)} ${ym.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  }
  return `${d} Z`;
}

const BURST_12_PATH = buildBurstPath(12);
const ROSETTE_16_PATH = buildRosettePath(16);
const CLOUD_STICKER_PATH =
  'M84 12 C98 4, 118 10, 122 24 C138 22, 154 34, 150 50 C162 60, 160 80, 146 88 C150 104, 134 118, 118 112 C110 126, 90 130, 78 118 C64 130, 44 124, 38 110 C22 114, 8 100, 14 84 C2 74, 4 54, 18 46 C14 30, 30 16, 46 22 C54 8, 72 4, 84 12 Z';

/**
 * 3 Distinct Honeybun Sticker Shapes — all text in uniform Caprasimo!
 * - 'burst': 12-point concave starburst
 * - 'cloud': asymmetrical 8–10 lobe puffy cloud
 * - 'rosette': 16-scallop round convex rosette seal
 */
export function StickerBadge({
  children,
  shape = 'burst', // 'burst' | 'cloud' | 'rosette'
  tone = 'pistachio', // 'pistachio' | 'vanilla' | 'cherry'
  size = 'md', // 'sm' | 'md' | 'lg' | 'xl'
  className = '',
}) {
  const fillMap = {
    pistachio: '#B5CF84',
    vanilla: '#FBF4E8',
    cherry: '#B83A2E',
  };
  const fill = fillMap[tone] || fillMap.pistachio;

  const isCloud = shape === 'cloud';
  const path = isCloud ? CLOUD_STICKER_PATH : shape === 'rosette' ? ROSETTE_16_PATH : BURST_12_PATH;
  const vb = isCloud ? '0 0 170 138' : '0 0 134 134';

  return (
    <div className={`hb-sticker hb-sticker-${shape} hb-sticker-size-${size} hb-sticker-${tone} ${className}`.trim()}>
      <svg className="hb-sticker-svg" viewBox={vb} fill="none" aria-hidden="true">
        <path d={path} transform="translate(4 5)" fill="#3B2117" />
        <path d={path} fill={fill} stroke="#3B2117" strokeWidth="2.8" strokeLinejoin="round" />
      </svg>
      <div className="hb-sticker-text">{children}</div>
    </div>
  );
}

/**
 * True Scalloped Flower or 14-Scallop Seal Photo Medallion (SVG clipPath + Chocolate stroke + shadow)
 * Matches Framer's Menu Hero medallions (steps/134) & Visit orbiting pet medallions (steps/92).
 */
export function PhotoMedallion({ src, alt = '', shape = 'flower', size = 104, className = '' }) {
  const uid = useId().replace(/:/g, '');
  const clipId = `hb-med-${uid}`;
  const isSeal = shape === 'seal';
  const vb = isSeal ? '0 0 134 134' : '0 0 65 65';
  const path = isSeal ? ROSETTE_16_PATH : FLOWER_8_PATH;
  const strokeW = isSeal ? 3.2 : 2.3;
  const shadowShift = isSeal ? 'translate(4 5)' : 'translate(2.5 3)';

  return (
    <div className={`hb-photo-medallion ${className}`.trim()} style={{ width: size, height: size }}>
      <svg viewBox={vb} fill="none" width="100%" height="100%" aria-label={alt || undefined} role={alt ? 'img' : undefined}>
        <defs>
          <clipPath id={clipId}>
            <path d={path} />
          </clipPath>
        </defs>
        <path d={path} transform={shadowShift} fill="#3B2117" />
        <image
          href={src}
          x="0"
          y="0"
          width={isSeal ? '134' : '65'}
          height={isSeal ? '134' : '65'}
          preserveAspectRatio="xMidYMid slice"
          clipPath={`url(#${clipId})`}
        />
        <path d={path} fill="none" stroke="#3B2117" strokeWidth={strokeW} strokeLinejoin="round" />
      </svg>
    </div>
  );
}

/** Plump 14-lobe convex Cherry scalloped rosette separator with crisp Vanilla outline */
export function MarqueeBurstDot() {
  const d = buildRosettePath(14, 21, 21, 16.4, 19.2);
  return (
    <svg className="hb-marquee-burst" width="40" height="40" viewBox="0 0 42 42" fill="none" aria-hidden="true">
      <path d={d} fill="#B83A2E" stroke="#FBF4E8" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  );
}

/** 5-petal tiny flower bullet for Review authors — alternating Cherry & Sage Green (steps/85) */
export function ReviewFlowerDot({ alt = false }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path
        d="M12 2.5 C14.5 2.5, 15.5 5.5, 18 5 C20.5 4.5, 22 7.5, 20 9.8 C22 12, 20.5 15.5, 18 15 C18.5 17.5, 16 20, 13.8 18.5 C12.5 21, 9.5 21, 8.2 18.5 C6 20, 3.5 17.5, 4 15 C1.5 15.5, 0 12, 2 9.8 C0 7.5, 1.5 4.5, 4 5 C6.5 5.5, 7.5 2.5, 12 2.5 Z"
        fill={alt ? '#88A852' : '#B83A2E'}
        stroke="#3B2117"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="11.5" r="2.2" fill="#3B2117" />
    </svg>
  );
}
