# Brew House Cafe — Website, NFC/QR Table Menu, 3D Voice AI Barista & Management POS

**Live Production URL:** https://brew-house-cafe-sigma.vercel.app

## Live Routes
- **Public Cafe Website:** `/` (`/menu`, `/catering`, `/visit`, `/reserve`, `/legal`)
- **NFC / QR Table Ordering Menu + Free 5G Wi-Fi + 3D Voice AI Barista (Bruno):** `/t/5?k=t5r8e1&via=qr`
- **Management POS, Live Floor, Kitchen Board, 80mm Receipts & Daily CRM:** `/staff/login`

## Project Folder Structure
- **`client/`** — Active React + Vite frontend deployed to Vercel:
  - `client/index.html` — React entry shell
  - `client/src/App.jsx` — All routes & lazy-loaded bundles
  - `client/src/honeybun/` — Public Brew House website (`HomePage.jsx`, `Pages.jsx`, `Layout.jsx`, `Motion.jsx`, `Shapes.jsx`, `IntentHub.jsx`, `data.js`, `honeybun.css`, `staff-theme.css`)
  - `client/src/Customer.jsx` — Live NFC / QR Table Menu, Basket & Wi-Fi experience
  - `client/src/components/BaristaVoiceAgent.jsx` — Articulated 3D Voice AI Barista (Bruno) exclusively on NFC menu
  - `client/src/Staff.jsx` — Management POS, Live Floor Inspector, Kitchen KOT Board, 80mm Receipts & CRM
  - `client/src/lib/` — Live API & standalone sync store (`api.js`, `demoCrmStore.js`, `defaultMenu.js`, `coffeeImages.js`)
  - `client/public/images/` — Editorial coffee photography & `barista-rig/` 6-part articulated 3D rig
  - `client/dist/` — Compiled production build output
- **`server/`** — Optional local Express + MongoDB + Socket.io backend
- **`archive-old-prototypes/`** — Older Dec 2–3 prototype HTML/Next files moved safely out of the way


## Prerequisites

Before running the project, make sure you have the following installed:

- **Node.js:** Version 20.9.0 or later
- **npm:** Node Package Manager (included with Node.js)
- **Git:** For cloning and managing the project repository

To verify your installations, run:

```powershell
node -v
npm -v
git --version
```


## Running Locally
Double-click **`Start-Brew-House.bat`** in this folder, or run in PowerShell:
```powershell
npm run dev:client
```
Then open `http://localhost:5173`.

To rebuild the production bundle:
```powershell
npm run build
```
