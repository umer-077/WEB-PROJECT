# Brew House Cafe — Project Handoff (`HANDOFF.md`)

**Last Updated:** 2026-12-13  
**Live Production URL:** https://brew-house-cafe-sigma.vercel.app  
**Vercel Project:** `<vercel-team>/brew-house-cafe` (deployed from `client/`)

---

## 1. Project Overview

**Brew House Cafe (MM Alam Road / Gulberg III, Lahore)** is a unified web platform with three distinct surfaces:
1. **Public Café Brand Site (`/` & `/visit`):** Pure editorial café showcase (zero ordering clutter, floating return pill to a guest's active NFC table).
2. **Live NFC / QR Table Ordering Menu (`/t/:tableNumber?k=<key>&via=qr`, `/reserve`, `/order/:orderId`):** Mobile-first dine-in menu with PRA GST calculation (Cash 16% / Card & Raast QR 5%), basket & checkout, waiter/bill calls, live order tracker, Bistro Docket reservation page, and **Hasan** — a 60fps Three.js 3D Voice AI Barista.
3. **Private 3-Role Staff POS & CRM Terminal (`/ops-terminal/*`):** Completely unlinked from customer pages (`noindex,nofollow`, `/staff` returns `404`), password-protected per role (**Owner**, **Manager**, **Cashier**), synced in real time with NFC table orders.

### Tech Stack
- **Frontend (`client/`):** React 19, Vite 6, React Router v7, Framer Motion 15, Three.js (`GLTFLoader` + `RoomEnvironment`), `qrcode.react`, Socket.IO Client, **100% Pure Custom CSS3 (NO Tailwind)**.
- **Serverless Voice/AI (`client/api/`):**
  - `client/api/barista-chat.js` — Conversational AI barista (`GROQ_API_KEY` env var on Vercel) with local fallback in `client/src/lib/baristaBrain.js`.
  - `client/api/tts.js` — Streaming Fish Audio TTS (`FISH_AUDIO_API_KEY` env var on Vercel, voice ID `ecb1bd8a9a1840718d5f5cfb637ba77c`, model `s2.1-pro-free`) with instant pre-generated greeting MP3 (`client/public/audio/greeting.mp3`).
- **Optional Local Backend (`server/`):** Express + Socket.IO + SQL/Mongo server (frontend runs standalone on Vercel via `posStore.js` + `demoCrmStore.js` fallback when `:4000` is offline).

### Folder Structure
```text
d:\zed projects\web project\
├── client/                          # Main Vite React app + Vercel root
│   ├── api/
│   │   ├── barista-chat.js          # Vercel serverless LLM barista chat
│   │   └── tts.js                   # Vercel serverless Fish Audio streaming TTS
│   ├── public/
│   │   ├── audio/greeting.mp3       # Pre-generated Hasan intro greeting
│   │   ├── images/                  # Café & menu photography
│   │   └── models/barista.glb       # Color-graded 3D Hasan GLB (2048px UV, 593 KB)
│   ├── src/
│   │   ├── App.jsx                  # Routes & lazy chunk preloading
│   │   ├── Customer.jsx             # NFC Table Menu, Basket, Reserve, Order Status
│   │   ├── Staff.jsx                # Private /ops-terminal POS & CRM (Owner/Manager/Cashier)
│   │   ├── components/
│   │   │   ├── Barista3DCanvas.jsx  # 3D WebGL stage, Retina DPR, arm/leg/face rig
│   │   │   ├── BaristaVoiceAgent.jsx# Voice chat V3, speech rec, Fish Audio, landing SFX
│   │   │   ├── CartContext.jsx      # Basket state
│   │   │   ├── CustomerExtras.jsx   # Wi-Fi, Table Tab, Feedback, Floating Basket Pill
│   │   │   ├── Doodles.jsx / RamenArt.jsx / UI.jsx
│   │   ├── honeybun/
│   │   │   ├── HomePage.jsx         # Simplified public café theme home
│   │   │   ├── Pages.jsx            # Visit page + 404 page
│   │   │   ├── Layout.jsx           # Public header/footer + portaled NFC return pill
│   │   │   ├── Motion.jsx           # Viewport-anchored circular PageTransition
│   │   │   ├── Shapes.jsx / data.js / EnquiryForm.jsx / IntentHub.jsx
│   │   │   ├── honeybun.css         # Public & NFC customer styles (pure CSS3)
│   │   │   └── staff-theme.css      # Scoped .bhpos-* Bistro POS styles (pure CSS3)
│   │   └── lib/
│   │       ├── posStore.js          # v3 Clean-slate real-time NFC ↔ POS store
│   │       ├── defaultMenu.js       # Full menu catalog, 12 NFC table keys, local order helper
│   │       ├── baristaBrain.js      # Local fallback recommender & intent engine
│   │       ├── api.js / socket.js / constants.js / coffeeImages.js / demoCrmStore.js
│   ├── index.html                   # Fonts (Caprasimo, Crimson Pro, Lato, Spline Sans Mono, etc.)
│   ├── vercel.json                  # SPA rewrites & Vercel config
│   └── package.json
├── server/                          # Express + Socket.IO backend (optional when on Vercel)
├── archive-old-prototypes/          # Legacy HTML/Next.js prototypes (do not edit)
└── HANDOFF.md
```

### How to Run & Deploy Locally (Windows PowerShell 5.1)
```powershell
# Dev server
Set-Location "d:\zed projects\web project\client"
npm run dev

# Production build & local preview (ALWAYS Set-Location into client/ first!)
Set-Location "d:\zed projects\web project\client"
npm run build
npx vite preview --host 127.0.0.1 --port 4173 --strictPort

# Deploy production live to Vercel (from client/)
Set-Location "d:\zed projects\web project\client"
npx --yes vercel deploy --prod --yes
```

---

## 2. Completed Features & Key Files Modified

### Public Site & NFC Customer Menu
- **Clean Public Theme (`client/src/honeybun/HomePage.jsx`, `Layout.jsx`, `Pages.jsx`):** Simplified to `Home` (pure café story + 4 signature photos, no ordering clutter) and `Visit` (days/hours), plus a portaled floating `"Back to Table Menu →"` pill remembering the guest's last NFC table.
- **NFC Table Menu & Bistro Docket Reservations (`client/src/Customer.jsx`, `client/src/honeybun/honeybun.css`):**
  - 12 verified NFC tables (`T-01`..`T-12`, e.g., `/t/5?k=t5r8e1&via=qr`), horizontal snap category chips with right-edge fade, PRA GST checkout, `Call Waiter` & `Request Bill`, live order tracker (`/order/:orderId`), and Bistro Docket reservation layout (`/reserve` & embedded `Reserve` tab).
  - All `Staff POS` links removed from customer header drawer and footer.
- **Viewport-Anchored Page Transitions (`client/src/honeybun/Motion.jsx`, `client/src/App.jsx`):** Circular wipe anchored to `50% 100vh` with scroll snapshot preservation and idle chunk preloading.

### 3D Voice AI Barista ("Hasan") — NFC Menu Only
- **3D WebGL Rig & Sharp Retina Rendering (`client/src/components/Barista3DCanvas.jsx`, `client/public/models/barista.glb`):**
  - Retina supersampling (`Math.min(Math.max(devicePixelRatio, 2), 3)` — full `432×474px` buffer on `144×158px` 3× phones), `antialias: true`, `precision: 'highp'`, full texture anisotropy, sculpted 3-point studio lighting, and zero CSS layer-blur/drop-shadow.
  - Vertex-weighted skeletal articulation: independent neck pivot + 3D blinking eyes/eyebrows/lip-synced mouth, shoulder-pivoted arms (`armWeights`), hip/knee bipedal walk & **Mixamo-style sky-drop** (wide arms & tucked knees → feet-first touchdown → athletic knee-bend crouch → smooth stand-up onto both feet).
- **Voice AI & Mobile Speech Fixes (`client/src/components/BaristaVoiceAgent.jsx`, `client/api/tts.js`, `client/api/barista-chat.js`):**
  - Fish Audio chunked MP3 streaming (~660ms TTFB) in pure English (with natural Salam greeting), `playSoftDropWhoosh()` + `playSoftLandingSfx()` on touchdown, and floating V3 minimalist chat card.
  - Session-guarded `recSessionIdRef`, `rec.abort()` on commit, mobile `continuous: false` + cumulative chunk deduplication, `1.9s` pause commit, and single draft display inside the input bar (eliminated Android Chrome repeated-phrase & ghost-bubble bugs).

### Private 3-Role POS & CRM Terminal (`/ops-terminal/*`)
- **Clean-Slate Real-Time Sync Store (`client/src/lib/posStore.js` — `brew-house-pos-v3`):**
  - Zero dummy orders, zero fake guests, `Rs 0` initial sales; syncs live across tabs via `localStorage` + `BroadcastChannel('brew-house-pos-sync')` + `storage` events.
  - Every NFC order & Cashier punch auto-deducts café stock (`House Espresso Beans`, `Fresh Whole Milk`, `Barista Oat Milk`, `Pastries`, `Ramen`, `Cups & Lids`), updates Hourly Sales Pace, and registers/updates guests in CRM.
- **Isolated Role-Scoped UI (`client/src/Staff.jsx`, `client/src/honeybun/staff-theme.css`):**
  - **Private URL:** `/ops-terminal` (`/staff` returns `404`, passwords never pre-filled, invalid credentials blocked).
  - **Owner** (`owner@brewhouse.local` / password via `STAFF_OWNER_PASSWORD` env var): `Overview`, dedicated `Cash Flow` ledger (Cash in Drawer, Card/QR Pay, Unpaid Tabs, Cashier transaction stream, Manager stock restock spend, Net Shift Cash Flow), `Live Floor`, `Orders`, `Stock`, `CRM`, plus `Reset Shift`.
  - **Manager** (`manager@brewhouse.local` / password via `STAFF_MANAGER_PASSWORD` env var): Strictly `Stock Control` (`+ In`, `− Out`, `New Stock SKU`, Low Stock Alerts, live Incoming/Outgoing & Auto-Deduction history) + read-only `Kitchen Load`.
  - **Cashier** (`cashier@brewhouse.local` / password via `STAFF_CASHIER_PASSWORD` env var): Strictly `Live Floor & Punch` (`+ Punch New Order` modal from real menu catalog, `Cash`/`Card`/`QR Pay` settlement feeding Owner Cash Flow, NFC digital receipts, waiter-call ack) + `Orders & Dispatch` (`📌 Pin`, `✓ OK / Confirm`, `Assign Waiter`, stage advancement).

---

## 3. Current Work in Progress & Open Issues

- **No half-finished edits** — current build is cleanly compiled and live on https://brew-house-cafe-sigma.vercel.app.
- **Known Architectural Limitation (Cross-Device Sync on Vercel):**
  - Right now, `posStore.js` persists in browser `localStorage` + `BroadcastChannel`. That syncs instantaneously across tabs on the **same device**, or across devices when the local Express + Socket.IO `server/` is running.
  - **To sync live between a customer's phone and a manager/cashier laptop on Vercel production**, a cloud database/store (e.g., Supabase Postgres, Neon Postgres, or Upstash Redis via Vercel Marketplace + `/api/pos` routes) needs to be wired behind `posStore.js`.
- **Minor Non-Blocking Notes:**
  - `demoCrmStore.js` still exists as the fallback inside `client/src/lib/api.js` for legacy `/api/*` calls when `server/` is offline; `posStore.js` is now the authoritative POS state.
  - Hardcoded staff credentials live client-side in `STAFF_ACCOUNTS` (`client/src/Staff.jsx`) for standalone Vercel operation; moving auth to a real backend/database session with hashed passwords is recommended before real commercial launch.
  - Audio landing SFX (`playSoftLandingSfx`) on a cold direct page load without prior user gesture is subject to browser autoplay policy (plays immediately when navigating from another route or after first tap).

---

## 4. Exact Next Steps (Priority Order)

1. **Cross-Device Cloud Persistence & Realtime Sync (Highest Priority for Production Café Use):**
   - Connect a shared cloud datastore (e.g., **Supabase** or **Vercel Storage / Upstash Redis + Neon Postgres**) and expose `/api/pos-state` (or Supabase Realtime) so orders placed on a guest's phone at `/t/5` stream live to the Cashier's iPad, Manager's phone, and Owner's laptop on Vercel.
2. **Real Server-Side Staff Auth & Role Management:**
   - Replace client-side `STAFF_ACCOUNTS` in `client/src/Staff.jsx` with server-verified hashed credentials & HTTP-only session cookies, plus an Owner UI to change Cashier/Manager passwords or add shift waiters dynamically.
3. **Thermal Receipt Printing & Daily Shift Export:**
   - Add 80mm thermal receipt print formatting (`window.print()` CSS `@media print`) on Cashier Settlement and CSV/Excel export for Owner's `Cash Flow` ledger & Manager's `Stock In / Out History`.
4. **Menu & Pricing Editor for Owner:**
   - Allow Owner to toggle menu item availability (`86'd` / Sold Out) or update PKR prices directly from `/ops-terminal`, reflected live on `/t/:tableNumber`.
5. **Cleanup Legacy Files (Optional):**
   - Audit and remove unused legacy CSS/components (`client/src/design-system.css`, `client/src/reference-theme.css`, `client/src/lib/demoCrmStore.js`) once cloud API routes are connected.

---

## 5. Design Rules, Constraints & Conventions

- **NO Tailwind CSS anywhere:** All styling MUST be pure custom CSS3.
  - Customer/Public/NFC styles live in `client/src/honeybun/honeybun.css` (`.hb-*`).
  - POS/CRM styles live in `client/src/honeybun/staff-theme.css` and MUST stay strictly scoped under `.bhpos-*` so they never bleed into customer routes.
- **Editorial Bistro Color Palette (POS & CRM):**
  - Crimson `#A62B1F` (deep `#872218`), Espresso `#1E120D` (card `#2A1B14`), Brass `#E0A443`, Sage `#B6D07C`, Linen `#F5ECD8`, Ivory `#FFFDF9`, Muted Ink `#685449`.
  - Graph-paper grid backgrounds (`.bhpos-bistro-grid` & `.bhpos-terracotta-grid`), `2px solid #1E120D` borders, hard offset shadows (`0 4px 0 #1E120D`, `0 6px 0 #A62B1F`), dashed dividers, `rounded-2xl` (16px) cards, pill buttons.
  - Fonts: `Crimson Pro` (display), `Lato` (sans), `Spline Sans Mono` (mono/tabular figures).
- **Currency:** Always **PKR (`Rs ...`)** via `money()` in `client/src/lib/constants.js` (never `$`). PRA GST: `16%` for Cash, `5%` for Card / Raast QR.
- **3D Voice AI ("Hasan") Boundaries:**
  - Renders **ONLY** on `/t/:tableNumber` — NEVER on `/`, `/visit`, `/reserve`, or `/ops-terminal`.
  - Spoken voice stays **pure English** (Fish Audio voice `ecb1bd8a9a1840718d5f5cfb637ba77c`) with natural `"Assalam-o-Alaikum"` greeting (no Urdu TTS pronunciation).
- **Strict POS Isolation:** Never add any link/button to `/ops-terminal` or POS anywhere on customer-facing pages.
- **Security & Secrets:** Never commit or echo API keys (`FISH_AUDIO_API_KEY`, `GROQ_API_KEY`, etc.) in code or chat; manage them strictly via Vercel environment variables.
- **PowerShell 5.1 Environment:** Never chain commands with `&&` or `||` (use `;` and check `$LASTEXITCODE`). Always `Set-Location "d:\zed projects\web project\client"` before `npm run build`, `vite preview`, or `vercel deploy`.
