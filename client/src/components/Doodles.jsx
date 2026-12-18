import React, { useId } from 'react';

export function CoffeeCupDoodle({ className = '', style }) {
  return (
    <svg
      className={className}
      style={style}
      viewBox="0 0 100 100"
      fill="none"
      stroke="#33201a"
      strokeWidth="2.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path fill="#fffdf8" d="M18 42h52q2 44-26 45Q16 86 18 42Z" />
      <path d="M70 50c24-4 22 30-5 25M12 93q34 5 68-1M32 32q-10-10 0-22M48 32q-10-12 0-26M62 32q-10-10 0-20M32 58q4-5 8 0M50 58q4-5 8 0M36 70q9 10 18 0" />
      <path stroke="#b83a26" d="M24 68h5M62 68h5" />
    </svg>
  );
}

export function SparkleDoodle({ className = '', style }) {
  return (
    <svg
      className={className}
      style={style}
      viewBox="0 0 100 100"
      fill="none"
      stroke="#33201a"
      strokeWidth="2.8"
      aria-hidden="true"
    >
      <path fill="#f7c95c" d="M50 8Q56 40 92 50Q57 57 50 92Q43 58 8 50Q42 43 50 8Z" />
    </svg>
  );
}

export function CoffeeBeanDoodle({ className = '', style }) {
  return (
    <svg
      className={className}
      style={style}
      viewBox="0 0 100 100"
      fill="none"
      stroke="#33201a"
      strokeWidth="2.8"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <g transform="rotate(32 50 50)">
        <ellipse cx="50" cy="50" rx="26" ry="38" fill="#a5683c" />
        <path d="M52 14C30 40 72 60 48 86" />
      </g>
    </svg>
  );
}

export function CroissantDoodle({ className = '', style }) {
  return (
    <svg
      className={className}
      style={style}
      viewBox="0 0 100 100"
      fill="none"
      stroke="#33201a"
      strokeWidth="2.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path fill="#e9a54a" d="M8 66C10 36 30 24 50 24s40 12 42 42q-14 4-22-10q-20 12-40 0q-8 14-22 10Z" />
      <path d="M30 56q-2-18 8-28M70 56q2-18-8-28M44 62q-8-18 0-37M56 62q8-18 0-37" />
    </svg>
  );
}

export function SquiggleDoodle({ className = '' }) {
  return (
    <svg
      className={className}
      viewBox="0 0 270 28"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.8"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M4 18q12-18 24 0t24 0t24 0t24 0t24 0t24 0t24 0t24 0t24 0t24 0t24 0" />
    </svg>
  );
}

export function SearchIcon({ className = '' }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      width="17"
      height="17"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-4-4" />
    </svg>
  );
}

export function WaiterIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 16h16" />
      <path d="M6 16a6 6 0 0 1 12 0" />
      <path d="M12 7V5" />
      <path d="M3 19h18" />
    </svg>
  );
}

export function BillIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3z" />
      <path d="M9 8h6M9 12h6M9 16h4" />
    </svg>
  );
}

export function NfcIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M6 8.5a6.5 6.5 0 0 1 0 7" />
      <path d="M10 6.5a10 10 0 0 1 0 11" />
      <path d="M14 4.5a13.5 13.5 0 0 1 0 15" />
      <circle cx="18.5" cy="12" r="1.5" fill="currentColor" />
    </svg>
  );
}

function FoodSvg({ children }) {
  return (
    <svg
      viewBox="0 0 120 100"
      style={{ width: 112, height: 94 }}
      fill="none"
      stroke="#33201a"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

function DrinkDoodle({ colors = ['#a8601f', '#d9b084', '#e9d2ab'], ice = true, foam = false, whip = false, straw = true }) {
  const uid = useId().replace(/:/g, '');
  const cup = 'M52 78H188L170 282Q168 296 120 296T70 282Z';
  const [a, b, c] = colors;
  return (
    <svg viewBox="36 0 168 310" style={{ width: 92, height: 146 }} aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-g`} x1="0" y1="0" x2="0" y2="1">
          <stop offset=".12" stopColor={a} />
          <stop offset=".5" stopColor={b} />
          <stop offset=".9" stopColor={c} />
        </linearGradient>
        <clipPath id={`${uid}-c`}>
          <path d={cup} />
        </clipPath>
      </defs>
      <ellipse cx="128" cy="296" rx="68" ry="8" fill="#3a1c05" opacity=".2" />
      {straw && <path d="M140 100L174 10" stroke="#33201a" strokeWidth="10" strokeLinecap="round" />}
      <g clipPath={`url(#${uid}-c)`}>
        <rect x="40" y="96" width="160" height="210" fill={`url(#${uid}-g)`} />
        {ice && (
          <>
            <rect x="66" y="108" width="28" height="26" rx="7" transform="rotate(-12 80 121)" fill="#fff" fillOpacity=".24" stroke="#fff" strokeOpacity=".55" strokeWidth="2" />
            <rect x="104" y="114" width="28" height="26" rx="7" transform="rotate(14 118 127)" fill="#fff" fillOpacity=".24" stroke="#fff" strokeOpacity=".55" strokeWidth="2" />
            <rect x="138" y="108" width="26" height="25" rx="7" transform="rotate(-8 151 120)" fill="#fff" fillOpacity=".24" stroke="#fff" strokeOpacity=".55" strokeWidth="2" />
            <rect x="82" y="150" width="28" height="26" rx="7" transform="rotate(11 96 163)" fill="#fff" fillOpacity=".22" stroke="#fff" strokeOpacity=".5" strokeWidth="2" />
            <rect x="122" y="152" width="28" height="26" rx="7" transform="rotate(-15 136 165)" fill="#fff" fillOpacity=".22" stroke="#fff" strokeOpacity=".5" strokeWidth="2" />
          </>
        )}
      </g>
      <path d="M68 102L82 272" stroke="#fff" strokeWidth="6" strokeLinecap="round" opacity=".35" />
      <path d={cup} fill="none" stroke="#33201a" strokeWidth="3.2" />
      {foam && <path d="M55 97Q54 80 78 82Q92 66 113 76Q132 62 150 76Q172 68 176 83Q190 84 185 97Q120 112 55 97Z" fill="#fffdf8" stroke="#33201a" strokeWidth="2.5" />}
      {whip && <path d="M58 88C50 68 74 60 88 64C84 44 108 36 118 46C116 26 142 24 140 44C162 36 174 54 160 66C184 62 192 80 180 90Q120 104 58 88Z" fill="#fffdf8" stroke="#33201a" strokeWidth="2.5" />}
      <rect x="46" y="73" width="148" height="9" rx="4.5" fill="#fffdf8" stroke="#33201a" strokeWidth="2.5" />
    </svg>
  );
}

export function MenuFallbackDoodle({ name = '', category = '' }) {
  const text = `${name} ${category}`.toLowerCase();
  if (/burger/.test(text)) {
    return (
      <FoodSvg>
        <path d="M22 46C22 24 98 24 98 46Z" fill="#e9a54a" />
        <rect x="18" y="46" width="84" height="10" rx="5" fill="#86c790" />
        <rect x="20" y="56" width="80" height="12" rx="5" fill="#7a421c" />
        <path d="M22 68h76v8a10 10 0 0 1-10 10H32a10 10 0 0 1-10-10Z" fill="#e9a54a" />
        <circle cx="44" cy="34" r="2" fill="#fffdf8" />
        <circle cx="62" cy="30" r="2" fill="#fffdf8" />
        <circle cx="78" cy="35" r="2" fill="#fffdf8" />
      </FoodSvg>
    );
  }
  if (/sandwich/.test(text)) {
    return (
      <FoodSvg>
        <path d="M18 68L60 22l44 46Z" fill="#f7c95c" />
        <path d="M26 68l34-36 34 36" fill="#fffdf8" />
        <path d="M20 74h82" stroke="#b83a26" strokeWidth="5" />
        <path d="M24 80h74" stroke="#86c790" strokeWidth="5" />
      </FoodSvg>
    );
  }
  if (/wrap|panini/.test(text)) {
    return (
      <FoodSvg>
        <rect x="26" y="34" width="68" height="34" rx="16" transform="rotate(-14 60 51)" fill="#f3e4cd" />
        <path d="M36 48q22 8 44-4" stroke="#86c790" strokeWidth="4" />
        <path d="M40 58q18 6 38-2" stroke="#b83a26" strokeWidth="4" />
      </FoodSvg>
    );
  }
  if (/pasta|lasagna|spaghetti|fettuccine|penne|macaroni/.test(text)) {
    return (
      <FoodSvg>
        <path d="M20 56h80c-4 22-18 30-40 30S24 78 20 56Z" fill="#fffdf8" />
        <path d="M28 54q14-20 32-12t32 12" fill="#f7c95c" />
        <path d="M40 44q20-12 40 0M44 50q16-10 32 0" stroke="#b83a26" />
      </FoodSvg>
    );
  }
  if (/breakfast|egg|omelette|pancake|toast|paratha|shakshuka|granola/.test(text)) {
    return (
      <FoodSvg>
        <ellipse cx="60" cy="56" rx="42" ry="26" fill="#fffdf8" />
        <circle cx="52" cy="52" r="14" fill="#fffdf8" />
        <circle cx="52" cy="52" r="6" fill="#f7c95c" />
        <rect x="68" y="42" width="22" height="24" rx="4" fill="#e9a54a" />
      </FoodSvg>
    );
  }
  if (/fries|sides|nuggets|rings|mozzarella|garlic|coleslaw|salad/.test(text)) {
    return (
      <FoodSvg>
        <path d="M32 46h56l-8 40H40Z" fill="#b83a26" />
        <path d="M38 46V24h8v22M52 46V18h8v28M66 46V22h8v24M78 46V28h6v18" fill="#f7c95c" />
      </FoodSvg>
    );
  }
  if (/croissant|pastry|bakery|cake|brownie|cookie|muffin|roll|dessert/.test(text)) {
    return <CroissantDoodle style={{ width: 92, height: 92 }} />;
  }
  if (/shake|smoothie|lemonade|margarita|lassi|juice|cold/.test(text)) {
    return <DrinkDoodle colors={['#f6cfc4', '#f7c95c', '#fffdf8']} ice whip straw />;
  }
  if (/chai|tea/.test(text)) {
    return <CoffeeCupDoodle style={{ width: 92, height: 92 }} />;
  }
  if (/iced|latte|macchiato|mocha|coffee|espresso|americano|cappuccino|lungo|vienna/.test(text)) {
    return <DrinkDoodle colors={['#6e3a17', '#bc8c62', '#efdfc8']} ice foam straw />;
  }
  return <CoffeeBeanDoodle style={{ width: 84, height: 84 }} />;
}


export function SyrupBottleIcon() {
  return (
    <svg viewBox="0 0 36 36" width="24" height="24" fill="none" stroke="#2d1a15" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M15 7h6v4l3 4v13a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2V15l3-4V7Z" fill="#f7e6dc" />
      <path d="M14 7h8M18 4v3M12 19h12M12 24h12" />
      <rect x="14.5" y="19" width="7" height="5" fill="#d99a7e" stroke="none" />
    </svg>
  );
}

export function MiniCoffeeCupIcon() {
  return (
    <svg viewBox="0 0 36 36" width="24" height="24" fill="none" stroke="#2d1a15" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 17h15v6a7 7 0 0 1-7 7h-1a7 7 0 0 1-7-7v-6Z" fill="#b77b4c" />
      <path d="M24 19h2.5a3 3 0 0 1 0 6H24" />
      <path d="M13 13c0-1.6 1.4-2.2 1.4-3.6M17.5 13c0-1.6 1.4-2.2 1.4-3.6M21.5 13c0-1.6 1.4-2.2 1.4-3.6" />
    </svg>
  );
}

export function SaleTagIcon() {
  return (
    <svg viewBox="0 0 36 36" width="24" height="24" fill="none" stroke="#2d1a15" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 8h9v9L16 28l-9-9L18 8Z" fill="#fffdf8" />
      <circle cx="23" cy="12" r="1.4" fill="#2d1a15" />
      <text x="11.5" y="21" fontSize="5.8" fontWeight="800" fill="#b64b3c" stroke="none" transform="rotate(-45 16 19)">SALE</text>
    </svg>
  );
}

export function StarburstOffBadge({ className = '', labelTop = '20%', labelBottom = 'OFF' }) {
  return (
    <svg className={className} viewBox="0 0 140 140" fill="none" aria-hidden="true">
      <path
        d="M72 10 L84 26 L104 18 L106 39 L127 42 L119 61 L135 74 L118 86 L124 106 L103 108 L99 128 L80 119 L68 134 L57 118 L37 125 L35 104 L15 100 L23 81 L8 68 L25 56 L19 36 L40 34 L44 14 L62 23 Z"
        fill="#2d1a15"
        transform="translate(4 5)"
      />
      <path
        d="M72 10 L84 26 L104 18 L106 39 L127 42 L119 61 L135 74 L118 86 L124 106 L103 108 L99 128 L80 119 L68 134 L57 118 L37 125 L35 104 L15 100 L23 81 L8 68 L25 56 L19 36 L40 34 L44 14 L62 23 Z"
        fill="#f2c557"
        stroke="#2d1a15"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path d="M68 29 l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="#fffdf8" stroke="#2d1a15" strokeWidth="1.2" />
      <path d="M84 99 l1.5 4 4 1.5-4 1.5-1.5 4-1.5-4-4-1.5 4-1.5z" fill="#fffdf8" stroke="#2d1a15" strokeWidth="1.1" />
      <text x="70" y="68" textAnchor="middle" fontSize="29" fontWeight="900" fill="#2d1a15" fontFamily="Bricolage Grotesque, system-ui, sans-serif">{labelTop}</text>
      <text x="70" y="94" textAnchor="middle" fontSize="24" fontWeight="900" fill="#2d1a15" fontFamily="Bricolage Grotesque, system-ui, sans-serif">{labelBottom}</text>
    </svg>
  );
}

export function CurlyArrowDoodle({ className = '' }) {
  return (
    <svg className={className} viewBox="0 0 130 68" fill="none" stroke="#2d1a15" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 46 C 32 62, 66 56, 72 34 C 76 18, 60 12, 56 26 C 52 38, 76 46, 118 18" />
      <path d="M104 16 L120 17 L115 32" />
    </svg>
  );
}

export function SplashBeansDoodle({ className = '' }) {
  return (
    <svg className={className} viewBox="0 0 92 98" fill="none" stroke="#2d1a15" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 10 l3 8 8 3-8 3-3 8-3-8-8-3 8-3z" fill="#f2c557" />
      <circle cx="32" cy="18" r="2.2" fill="#2d1a15" />
      <g transform="rotate(28 54 34)">
        <ellipse cx="54" cy="34" rx="7" ry="10.5" fill="#b77b52" />
        <path d="M54 24 c-3 5 3 15 0 20" />
      </g>
      <g transform="rotate(-18 36 44)">
        <ellipse cx="36" cy="44" rx="6.5" ry="10" fill="#c78d63" />
        <path d="M36 34 c-3 5 3 14 0 19" />
      </g>
      <g transform="rotate(42 54 62)">
        <ellipse cx="54" cy="62" rx="6.5" ry="9.5" fill="#b77b52" />
        <path d="M54 53 c-2.5 4.5 2.5 13 0 18" />
      </g>
      <path d="M72 64 c6-4 11-3 10 2 c-1 4-6 3-10-2Z" fill="#fffdf8" />
      <path d="M70 76 c7-1 11 2 9 6 c-2 3-7 0-9-6Z" fill="#fffdf8" />
      <path d="M62 85 c5 1 7 5 4 8 c-3 2-6-2-4-8Z" fill="#fffdf8" />
    </svg>
  );
}

export function ScriptUnderlineDoodle({ className = '' }) {
  return (
    <svg className={className} viewBox="0 0 220 18" fill="none" stroke="#b64b3c" strokeWidth="3.2" strokeLinecap="round" aria-hidden="true">
      <path d="M6 12 Q 95 3, 212 10" />
      <path d="M38 15 Q 112 10, 178 14" strokeWidth="1.8" opacity="0.7" />
    </svg>
  );
}
