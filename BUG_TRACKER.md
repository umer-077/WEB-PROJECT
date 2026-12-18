# Website Testing & Bug Tracker

## Agent Roles
- **Agent 1 (QA & Bug Hunter):** Runs the dev server, tests every page/API/flow, and logs discovered bugs below.
- **Agent 2 (Code Fixer):** Reads [OPEN] bugs below, fixes them in the codebase, and marks them [FIXED].

## QA Verification Summary (Final)
- **Verified Fixed (`[VERIFIED]`):** 25 (`BUG-001`–`BUG-025`)
- **Open (`[OPEN]`):** 0

## Active Bugs List

### [VERIFIED] BUG-001: Critical Auth Bypass — Any Arbitrary Email & Password Grants Owner Access on `/ops-terminal`
- **Severity:** Critical (Security)
- **Location:**
  - `client/src/Staff.jsx` (lines 337–392)
  - `client/src/lib/demoCrmStore.js` (lines 440–445)
  - `client/src/lib/api.js` (lines 29–43, 81–86)
- **What is broken / Reproduction:**
  1. Open `/ops-terminal` in standalone/Vercel mode (where `VITE_API_URL` is unset, or when `:4000` is offline).
  2. Enter any email NOT in `STAFF_ACCOUNTS` (e.g., `attacker@example.com`) and any random password (e.g., `123`).
  3. `StaffSignIn.handleSubmit` (`Staff.jsx:337-363`) falls through to `api('/api/auth/login', ...)`, which `api.js:41-42` (or `api.js:84`) routes to `handleDemoCrmApi()`.
  4. `demoCrmStore.js:440-445` performs **zero password verification**, does **not** return `demoFallback: true`, and synthesizes `{ id: 'u-owner', name: 'attacker', email: 'attacker@example.com', role: 'owner' }`.
  5. `Staff.jsx:368` checks `if (userObj && userObj.email && !res?.demoFallback)`, which passes, granting full **Owner** terminal access (including Cash Flow, CRM, and Shift Reset).
- **Expected behavior:** Unknown emails or invalid passwords must always be rejected with `401 Unauthorized` / `"Invalid staff email or password. Access denied."` and never fall back to synthesizing an `owner` session.
- **Resolution:** Rejected client-side `/api/auth/login` fallback with `401` in `demoCrmStore.js`, excluded `/api/auth/*` from demo fallback in `api.js`, and enforced strict `res.user` + allowed-role validation in `Staff.jsx`.

---

### [VERIFIED] BUG-002: Critical Order & Pricing Corruption — 10 Menu Items Morph Into Wrong Dishes and Wrong Prices in POS, KOT & Tracker
- **Severity:** Critical (Data Integrity / Billing)
- **Location:**
  - `client/src/lib/defaultMenu.js` (lines 27–73, 191)
  - `client/lib/menuCatalog.js` (lines 36–109, 127, 158–200)
  - `client/lib/posReducer.js` (lines 333–340)
- **What is broken / Reproduction:**
  Both `defaultMenu.js` (drives Customer NFC menu & Staff Quick-Punch) and `menuCatalog.js` (drives authoritative POS pricing in `posReducer.js`) generate index-based IDs (`item-${cat.slug}-${idx}`) from **different item lists/orderings**. `lookupMenuItem()` (`menuCatalog.js:158-163`) checks `BY_ID` before `BY_NAME`, so `computeAuthoritativeLine()` overwrites both the dish name and price on 10 out of 40 items.
  Verified via runtime check (`computeAuthoritativeLine` on `buildFallbackMenu(5, 't5r8e1').items`):
  - `item-hot-coffee-2`: **Latte (Rs 620)** → **Lungo (Rs 500)**
  - `item-hot-coffee-3`: **Flat White (Rs 600)** → **Double Espresso (Rs 500)**
  - `item-hot-coffee-4`: **Cappuccino (Rs 590)** → **Cortado (Rs 550)**
  - `item-specialty-coffee-0`: **Pistachio Latte (Rs 720)** → **Irish Coffee (Rs 690)**
  - `item-specialty-coffee-1`: **Salted Caramel Latte (Rs 690)** → **Vienna Coffee (Rs 720)**
  - `item-specialty-coffee-2`: **Irish Coffee (Rs 690)** → **Pistachio Latte (Rs 720)**
  - `item-specialty-coffee-3`: **Vienna Coffee (Rs 720)** → **Salted Caramel Latte (Rs 690)**
  - `item-ramen-and-asian-1`: **Spicy Miso Ramen (Rs 1,180)** → **Steamed Dim Sum Basket (Rs 850)**
  - `item-ramen-and-asian-2`: **Steamed Dim Sum Basket (Rs 850)** → **Wok-Tossed Fried Rice (Rs 920)**
  - `item-ramen-and-asian-3`: **Crispy Pan-Seared Dumplings (Rs 780)** → **Tokyo Sushi Rolls (Rs 1,350)** (+Rs 570 overcharge!)
- **Expected behavior:** `defaultMenu.js` and `menuCatalog.js` must share a single canonical catalog (with stable slug-based IDs per item, not array-index IDs) so every item ordered matches its exact name, price, and option deltas across NFC Menu, Staff POS, KOT, Guest Check, and Order Tracker.
- **Resolution:** Unified `client/lib/menuCatalog.js` as the single canonical catalog with stable slug-based IDs (`item-${slug}-${slugify(name)}`) imported by `defaultMenu.js`; verified 40/40 items match exact name and price in `computeAuthoritativeLine()`.

---

### [VERIFIED] BUG-003: Unauthenticated `/api/pos-sync` Exposes Customer PII/Financials, Allows Arbitrary Shift Wipes, and Has Blob Overwrite Race Condition
- **Severity:** Critical (Security & Data Loss)
- **Location:**
  - `client/api/pos-sync.js` (lines 73–125)
  - `client/vite.config.js` (lines 78–114)
  - `client/src/Staff.jsx` (lines 2762–2779)
- **What is broken / Reproduction:**
  1. `GET /api/pos-sync` requires zero authentication and dumps the entire POS state (guest names, phone numbers, active/settled orders, cashflow ledger, stock balances). `StaffApp` (`Staff.jsx:2762-2779`) also starts polling `/api/pos-sync` even when `!user` on the sign-in screen.
  2. `POST /api/pos-sync` only validates `nfcKey` for `action === 'nfc_order'`. Every privileged staff action (`clear_shift`, `settle_table`, `punch_order`, `approve_order`, `cancel_order`, `adjust_stock`, `add_stock_item`, `undo_stock_log`, `apply_vip_discount`, `send_comp`) executes with zero authentication.
  3. Verified live against local preview server: `POST http://127.0.0.1:4173/api/pos-sync` with body `{"action":"clear_shift","payload":{}}` returned `200 OK` and wiped all shift data (`revision: 2`).
  4. In `client/api/pos-sync.js:114-116`, concurrent `POST` requests both `readCloudState()` and `put(..., { allowOverwrite: true })` without optimistic locking/ETag checks or atomic storage, so simultaneous orders silently overwrite each other.
  5. In `client/src/lib/posStore.js:152-165`, if `/api/pos-sync` returns HTTP 403/500, the optimistic local mutation is never rolled back and no error is surfaced.
- **Expected behavior:** Staff POS reads/mutations on `/api/pos-sync` must require a verified server-side staff session/token with role checks (and `StaffApp` must not poll before sign-in); customer-only reads should be scoped to non-PII status/table endpoints; concurrent writes must use optimistic concurrency control or an atomic database/KV store.
- **Resolution:** Enforced signed staff auth + role RBAC on `/api/pos-sync` (shared by `vite.config.js`), added non-PII scoped public endpoints (`order`/`table`/`queue`), serialized & ETag-guarded Blob writes with retries, gated `StaffApp` polling on `user`, and added optimistic rollback + error surfacing in `posStore.js`.

---

### [VERIFIED] BUG-004: Hardcoded Plaintext Staff Passwords in Client Bundle, Seed Password Mismatch & Missing Server Logout
- **Severity:** Critical (Security / Auth)
- **Location:**
  - `client/src/Staff.jsx` (lines 39–64, 337–360, 2797–2801)
  - `server/seed.js` (lines 12–18)
- **What is broken / Reproduction:**
  1. Plaintext credentials for all three staff roles (`<redacted-owner-pw>`, `<redacted-manager-pw>`, `<redacted-cashier-pw>`) were previously embedded directly in `client/src/Staff.jsx` (shipped in the public JS bundle) and validated client-side into `sessionStorage`.
  2. `server/seed.js:12` previously seeded MySQL staff accounts with a mismatched demo password instead of those role passwords. When the Express backend was running, entering the seed password was rejected locally at `Staff.jsx:339`, while entering the client password failed `POST /api/auth/login` with `401` which `Staff.jsx:347` silently swallowed via `.catch(() => {})` — leaving the user "signed in" client-side without a valid server session cookie.
  3. `handleSignOut()` (`Staff.jsx:2797-2801`) only clears `sessionStorage` and never calls `POST /api/auth/logout`, leaving the Express session cookie valid on the server.
- **Expected behavior:** Staff authentication must be verified server-side (via `/api/auth/login` or a signed serverless auth endpoint), never ship plaintext passwords in client code, align seeded credentials, and call `POST /api/auth/logout` on sign-out.
- **Resolution:** Removed hardcoded plaintext passwords from `Staff.jsx`, added server-side signed session auth (`client/lib/staffAuth.js` + `client/api/auth/{login,logout,me}.js` + Vite dev middleware), wired `POST /api/auth/logout` on sign-out, and aligned `server/seed.js` role passwords.

---

### [VERIFIED] BUG-005: `POST /api/orders` Fails With HTTP 400 on Every Customer Order Against Express Backend
- **Severity:** Critical (Checkout Blocker)
- **Location:**
  - `client/src/Customer.jsx` (lines 602–609, 636–639)
  - `server/src/routes/orders.js` (lines 27–34)
- **What is broken / Reproduction:**
  1. Connect the frontend to the Express server (`server/`), open `/t/5?k=t5r8e1`, add an item, and submit the basket.
  2. `Customer.jsx:602-609` sends `nfcKey` and `idempotencyKey` in the JSON payload.
  3. `server/src/routes/orders.js:27-34` defines `customerOrderSchema = z.object({...}).strict()` without `nfcKey` or `idempotencyKey`.
  4. Zod rejects the request with `400 Invalid request body` (unrecognized keys). `Customer.jsx:636` sees `400 <= status < 500`, displays `"Invalid request body"`, and aborts checkout completely.
- **Expected behavior:** `server/src/routes/orders.js` should accept optional `nfcKey` and `idempotencyKey` fields (and ideally enforce idempotency on `idempotencyKey`) so customer checkout succeeds cleanly against the Express backend.
- **Resolution:** Added optional `nfcKey` and `idempotencyKey` fields to `customerOrderSchema` in `server/src/routes/orders.js` and enforced TTL-backed idempotency deduplication on `POST /api/orders`.

---

### [VERIFIED] BUG-006: `client/vercel.json` Rewrites `/draco/*`, `/robots.txt`, and `/sitemap.xml` to `/index.html` (Breaks 3D Barista Draco Decoding on Vercel)
- **Severity:** High / Critical (Production Breakage)
- **Location:**
  - `client/vercel.json` (lines 5–10)
  - `client/src/components/Barista3DCanvas.jsx` (lines 7, 639–642)
- **What is broken / Reproduction:**
  1. Verified from `client/public/models/barista.glb` header: `extensionsRequired: ["KHR_draco_mesh_compression"]`.
  2. `Barista3DCanvas.jsx:640` configures `dracoLoader.setDecoderPath('/draco/')`, which fetches `/draco/draco_wasm_wrapper.js` and `/draco/draco_decoder.wasm`.
  3. `client/vercel.json:7` has `"source": "/((?!api/|assets/|images/|models/|audio/|queue\\.html|favicon\\.ico).*)"` → `"/index.html"`. Because `draco/`, `robots.txt`, and `sitemap.xml` are missing from the negative lookahead, Vercel rewrites those URLs to `/index.html`, causing Draco decoding to fail and forcing the 3D Barista into its 5-second watchdog fallback.
- **Expected behavior:** Exclude `draco/|robots\\.txt|sitemap\\.xml` in `client/vercel.json`'s catch-all rewrite negative lookahead so Draco decoder assets and SEO files are served directly.
- **Resolution:** Added `draco/|robots\\.txt|sitemap\\.xml` to the catch-all rewrite negative lookahead in `client/vercel.json`.

---

### [VERIFIED] BUG-007: 10 Dead/Empty Category Tabs Displayed on Live NFC Menu (`/t/:tableNumber`)
- **Severity:** High (UI / UX)
- **Location:**
  - `client/src/Customer.jsx` (lines 851–856)
  - `client/src/lib/constants.js` (lines 1–5)
  - `client/src/lib/defaultMenu.js` (lines 27–131)
- **What is broken / Reproduction:**
  1. Open `/t/5?k=t5r8e1` in standalone mode (using `defaultMenu.js` which has 9 categories like `Tea & Chai`, `Sandwiches & Burgers`, `Breakfast & Sides`, `Bakery & Desserts`, `Coolers & Shakes`).
  2. `Customer.jsx:854` filters `ordered` with `availableNames.some(...) || CATEGORY_NAMES.includes(n)`.
  3. Because of `|| CATEGORY_NAMES.includes(n)`, all 13 legacy `CATEGORY_NAMES` (`Milk based coffee`, `Tea and chai`, `Sandwiches`, `Burgers`, `Wraps and paninis`, `Pasta`, `Breakfast`, `Desserts and bakery`, `Cold drinks and shakes`, `Sides`) are injected into the category tab bar even though zero items belong to them. Clicking any of those 10 dead tabs displays `"Nothing matched your search"`.
- **Expected behavior:** Remove `|| CATEGORY_NAMES.includes(n)` so only categories that actually exist in `menu.categories` (and have items) appear in the tab strip.
- **Resolution:** Removed `|| CATEGORY_NAMES.includes(n)` in `Customer.jsx` and filtered category tabs strictly to active `menu.categories` that contain items in `menu.items`.

---

### [VERIFIED] BUG-008: `PATCH`/`PUT /api/settings` Always Fails With Mongoose CastError (`400 Invalid identifier or value`)
- **Severity:** High (Backend API Failure)
- **Location:**
  - `server/src/routes/settings.js` (line 88)
  - `server/src/models/Setting.js` (line 26)
  - `server/src/routes/auth.js` (line 12)
- **What is broken / Reproduction:**
  1. Authenticate as `owner` or `manager` via `POST /api/auth/login` (MySQL `users.id` is an integer, so `req.session.user.id` is `"1"`).
  2. Send `PATCH /api/settings` or `PUT /api/settings` with any valid body (e.g. `{"cafeName":"Brew House"}`).
  3. `settings.js:88` sets `update.updatedBy = req.session.user.id` (`"1"`), but `Setting.js:26` defines `updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }`.
  4. Mongoose throws `CastError` because `"1"` is not a valid 24-hex ObjectId, returning `400 Invalid identifier or value` on every settings update.
  5. Additionally, `settings.js:31` validates `!(taxRate && taxPercentage)` but omits the equivalent mutual-exclusion check for `cashTaxRate` vs `cashTaxPercentage`.
- **Expected behavior:** Store `updatedBy` as a `String` (or `Number`) matching MySQL `users.id` in `Setting.js`, and validate `cashTaxRate` vs `cashTaxPercentage` consistently.
- **Resolution:** Changed `Setting.updatedBy` to `String` matching MySQL user IDs and added mutual-exclusion validation for `cashTaxRate` vs `cashTaxPercentage` in `server/src/routes/settings.js`.

---

### [VERIFIED] BUG-009: Reservation Form Swallows All Server Errors (Shows Fake "Confirmed" Booking) & 12-Hour vs 24-Hour Time Mismatch
- **Severity:** High (Functional / Data Integrity)
- **Location:**
  - `client/src/Customer.jsx` (lines 1788–1797, 1959–1980, 2010–2013)
  - `server/src/routes/reservations.js` (line 22)
- **What is broken / Reproduction:**
  1. `Customer.jsx:1959-1979` catches EVERY error from `POST /api/reservations` — including `400` (invalid phone, past date, invalid time format) and `409` (`That reservation time is unavailable`, `Preferred table is already reserved`) — and fabricates a fake `BH-XXXX` booking code, displaying `"Confirmed"` to the guest without saving any booking.
  2. `BISTRO_DEFAULT_TIMES` (`Customer.jsx:1788-1797`) uses 12-hour strings (`'10:00 AM'`, `'07:30 PM'`), whereas `server/src/routes/reservations.js:22` validates `time: z.string().regex(/^\d{2}:\d{2}$/)` (24-hour format). Any submission using default fallback slots fails with `400` on the Express server.
  3. On `/reserve?code=BH-1234` when opened on a different device (no `localStorage` entry), `whatsappHref` (`Customer.jsx:2011-2013`) interpolates the current form's default `guests`, `zone`, `time`, `date` instead of `confirmed.*` values.
- **Expected behavior:** Surface 4xx/409 server errors to the user via `setError(...)` instead of faking confirmation; convert selected times to 24-hour `HH:MM` when sending to `/api/reservations`; build `whatsappHref` from `confirmed` fields when available.
- **Resolution:** Added `to24HourTime()` conversion on reservation submission, surfaced server errors via `setError()` instead of fabricating fake confirmation codes, and built `whatsappHref` strictly from `confirmed.*` fields in `Customer.jsx`.

---

### [VERIFIED] BUG-010: Catering/Events Enquiry Form Silently Swallows API Failures & Skips Required Validation
- **Severity:** High (Forms / Error Handling)
- **Location:**
  - `client/src/honeybun/EnquiryForm.jsx` (lines 30–57, 84, 122–137, 153–164)
- **What is broken / Reproduction:**
  1. Open `/catering#quote`. The `<form>` has `noValidate` (line 84), disabling native HTML5 validation.
  2. Clear `headcount` or enter `1` / `999` (outside `min="6" max="200"`), or enter a past date before `minDate`: `handleSubmit` (`lines 34-38`) does not validate `headcount` or `date >= minDate`, allowing invalid submissions.
  3. Lines 43–56 wrap `api('/api/feedback', ...)` in `catch { setStatus('success'); }`, silently ignoring all network/server/validation failures and telling the guest `"Enquiry received"`.
  4. Line 48 sends `phone: form.contact.trim().slice(0, 24)` even though the field accepts email addresses (`"Email or phone (required)"`), which `normalizePhone()` on `server/src/routes/feedback.js:38` strips to an empty string or garbage digits.
- **Expected behavior:** Validate `headcount` (6–200 when `isCatering`) and `date >= minDate`, display a real error banner when submission fails instead of faking success, and preserve email contacts properly.
- **Resolution:** Added validation for headcount (6–200), date (`>= minDate`), and email/phone format in `EnquiryForm.jsx`, surfaced real API errors instead of faking success, and avoided mangling email addresses into the `phone` field.

---

### [VERIFIED] BUG-011: Cancelling a Table's Only Order Leaves Table Permanently Occupied & Fails to Revert Hourly Sales and Guest CRM Spend
- **Severity:** High (POS State & Accounting)
- **Location:**
  - `client/lib/posReducer.js` (lines 363–395, 456–472, 864–918)
- **What is broken / Reproduction:**
  Verified via runtime diagnostic on `applyPosAction`:
  1. Place an NFC order for Table 5 (2× Espresso, Rs 900). `hourlySales` increases by Rs 900, `guest.visits` becomes `1`, `guest.lifetimeSpend` becomes `900`, and `table5.occupied` becomes `true`.
  2. Cashier clicks **Cancel** while the order is still `PENDING`.
  3. Result: `table5.occupied` remains `true` (`metrics.occupiedCount: 1`), `hourlySales` remains `900`, `guest.visits` remains `1`, and `guest.lifetimeSpend` remains `900`.
- **Expected behavior:** `cancel_order` should decrement `hourlySales` and the guest's `visits`/`lifetimeSpend` for the cancelled order, and reset the table to `occupied: false` (clearing `tableSessionId`/guest metadata) if no other unpaid active orders or alerts remain on that table.
- **Resolution:** Updated `cancel_order` in `client/lib/posReducer.js` to revert the order's `hourlySales` bucket and CRM guest `visits`/`lifetimeSpend`, and clear the table back to unoccupied when no other unpaid active orders or alerts remain.

---

### [VERIFIED] BUG-012: VIP 10% Table Discount Not Applied to Individual Settled Orders (Customer Receipt Mismatch)
- **Severity:** High (Billing / Accounting)
- **Location:**
  - `client/lib/posReducer.js` (lines 941–974)
  - `client/src/Customer.jsx` (lines 1659–1688)
- **What is broken / Reproduction:**
  Verified via runtime diagnostic on `applyPosAction`:
  1. Place a Rs 900 order on Table 3, apply 10% VIP discount in Owner CRM (`apply_vip_discount`), then settle Table 3 via Cash (16% GST).
  2. `settledChecks[0].total` and `ledger.cashCollected` correctly record **Rs 940** (`(900 - 90) * 1.16 = 940`).
  3. However, `posReducer.js:958-968` computes each order's `orderTax = Math.round((order.subtotal * gstRate) / 100)` (`144`) and `order.grandTotal = 1044` without subtracting the 10% discount.
  4. The customer's live order tracker (`/order/:orderId`) displays `"Paid Total: Rs 1,044"` even though they paid Rs 940.
- **Expected behavior:** Apply the table's `discountPct` proportionally (and record `discountPct`/`discountAmount`) on each settled order in `settle_table` so individual order receipts match the settled Guest Check and Cash Flow ledger.
- **Resolution:** Applied `discountPct` / `discountAmount` proportionally to each settled order in `settle_table` (`client/lib/posReducer.js`) and displayed the VIP discount line in `StatusPage` (`client/src/Customer.jsx`), matching Guest Check totals (`Rs 940`).

---

### [VERIFIED] BUG-013: `TableTabModal` Shows Stale Seed Orders Instead of Live `posStore`; `demoCrmStore` Charges 5% GST on Cash (`counter`) & Breaks Loyalty Stamps
- **Severity:** High (Standalone / Vercel Functionality)
- **Location:**
  - `client/src/components/CustomerExtras.jsx` (lines 40–50, 177–187)
  - `client/src/lib/demoCrmStore.js` (lines 66–122, 587–592, 600–633, 738–752)
- **What is broken / Reproduction:**
  1. On `/t/5?k=t5r8e1`, click **Table Bill** → **View Tab**. `TableTabModal` calls `api('/api/orders/table-tab')`, which `demoCrmStore.js:587-592` serves from a separate `localStorage` key (`brew-house-live-crm-v2`) seeded with fake orders (`BH-1003 Zainab Malik Rs 2,134` on Table 5, `BH-1005 Sana & Friends Rs 2,573` on Table 8) instead of reading `posStore` (`brew-house-pos-v5`). Settling Table 5 in `/ops-terminal/pos` never clears `TableTabModal`.
  2. In `demoCrmStore.js:600`, `POST /api/orders` checks `pm === 'cash'` to apply 16% GST, but `Customer.jsx:561` sends `paymentMethod: 'counter'` for Cash — resulting in **5% GST instead of 16%**, and line 603 ignores all size/milk/syrup/extraShot/addOn deltas. Line 630 also marks `'raast'` orders `'paid'` immediately upon order creation without payment verification.
  3. `LoyaltyStampCard` (`CustomerExtras.jsx:183`) calls `GET /api/customers/loyalty?phone=...`, which falls into `demoCrmStore.js:738` (`pathname.startsWith('/api/customers/')`) looking for `id === 'loyalty'`, returning `{ ok: true }` with no stamp data.
- **Expected behavior:** `TableTabModal` and `LoyaltyStampCard` should read from the authoritative `posStore` when running standalone (and pass `tableNumber` cleanly); `demoCrmStore.js` should treat `'counter'` as 16% Cash GST, keep Raast orders unpaid until verified, and handle `/api/customers/loyalty`.
- **Resolution:** Wired `TableTabModal` to live `posStore` / scoped cloud table tab with realtime subscriptions, updated `demoCrmStore.js` to apply 16% Cash GST for `'counter'`, compute authoritative option deltas, keep `'raast'` unpaid until settled, and added `/api/customers/loyalty` backed by `posStore.guests`.

---

### [VERIFIED] BUG-014: Express Cashier Settlement Fails to Recalculate PRA GST on Tender Change & Rejects Raast/Online; Order Edit Drops Cash Orders to 5% Tax
- **Severity:** High (Backend Billing)
- **Location:**
  - `server/src/routes/cashier.js` (lines 48–67)
  - `server/src/routes/orders.js` (line 383)
  - `server/src/utils/order.js` (line 18)
- **What is broken / Reproduction:**
  1. `POST /api/cashier/orders/:id/pay` (`cashier.js:48`) restricts `method` to `z.enum(['cash', 'card'])`, rejecting `'online'`/`'raast'` settlements even though `payments.method` enum in `schema.sql:118` includes `'online'`.
  2. When a guest ordered with `card` (5% GST) and pays `cash` (16% GST) at the counter (or vice versa), `cashier.js:59-66` updates `payment_method` and inserts `order.total` into `payments` **without recalculating `tax` and `total`** for the actual payment method.
  3. In `server/src/routes/orders.js:383`, editing an unpaid order calls `calculateOrderItems(req.body.items)` without passing `found.order.payment_method`. `order.js:18` defaults `paymentMethod = 'card'`, silently dropping edited Cash orders from 16% GST to 5% GST.
- **Expected behavior:** Allow `'online'` in cashier settlement, recalculate `tax` and `total` inside the settlement transaction when payment tender changes, and pass `found.order.payment_method` into `calculateOrderItems()` on `PATCH /api/orders/:id`.
- **Resolution:** Added `resolveTaxRateForPayment()` in `server/src/utils/order.js`, allowed `'online'`/`'raast'` and recalculated PRA GST `tax` & `total` on tender settlement in `server/src/routes/cashier.js`, and passed `found.order.payment_method` on `PATCH /api/orders/:id`.

---

### [VERIFIED] BUG-015: `CartContext` Stale State Closure & Inconsistent `lineKey` Formats Causing Duplicate Basket Lines and Wrong Variant Updates
- **Severity:** High (Cart State)
- **Location:**
  - `client/src/components/CartContext.jsx` (lines 12–23)
  - `client/src/Customer.jsx` (lines 527, 1034, 1049, 1062–1071, 1480)
- **What is broken / Reproduction:**
  1. `CartProvider.add` and `setQuantity` (`CartContext.jsx:16-22`) compute the next array from closed-over `lines` instead of functional updates `setLines((prev) => ...)`, so back-to-back synchronous additions drop earlier updates.
  2. Adding the same standard Latte from `+ Add` (`${id}-quick-std`), `Customise` with default options (`${id}-|||||`), `Basket` upsell (`${id}-quick`), and `BaristaVoiceAgent` (`${id}-ai-...`) creates separate duplicate rows in the basket instead of merging quantities.
  3. If a guest adds a customized Latte (e.g. Oat milk + Caramel) and then taps `+` or `−` on the menu card, `changeCardQty()` (`Customer.jsx:1062-1071`) modifies `lines.find((l) => String(l.id) === String(itemId))`, silently altering the customized line instead of adding/removing a standard item.
- **Expected behavior:** Use functional state updaters inside `CartContext`, normalize option-based `lineKey` generation via a single shared helper across all add paths, and target the matching uncustomized line (or open basket/customise) from menu card steppers.
- **Resolution:** Switched `CartContext` to functional state updaters with a shared `buildCartLineKey()` normalizer used across all add paths in `Customer.jsx`, and updated `changeCardQty()` to target the uncustomized standard line (or open the basket when only customized variants exist).

---

### [VERIFIED] BUG-016: Cashier "Digital GC" Notice Never Appears on `/order/:orderId`, and `StatusPage` Public Polling Reverts Settled (`PAID`) Orders Back to Step 1 (`Received`)
- **Severity:** High (Realtime Sync / Regression)
- **Location:**
  - `client/lib/posReducer.js` (lines 1300–1323) — `receiptSentAt` fix verified
  - `client/src/Customer.jsx` (lines 1608–1616, 1633–1637, 1793)
  - `client/api/pos-sync.js` (lines 51–52)
- **What is broken / Reproduction:**
  1. `send_receipt` now correctly stamps `receiptSentAt` (verified).
  2. **REOPENED — Regression in `StatusPage` (`Customer.jsx:1608-1616`):** The newly added `pollPublicOrder` calls `fetchPublicOrderStatus(orderId)` (`/api/pos-sync?scope=order`) and merges `publicOrder` raw into `order` state: `setOrder((prev) => ({ ...(prev || {}), ...publicOrder }))`.
  3. `sanitizeOrderForCustomer` (`client/api/pos-sync.js:51-52`) returns raw internal POS statuses (`status: 'PENDING'` or `'PAID'`). Unlike `refresh()` on line 1567, `pollPublicOrder` does **not** normalize `publicOrder.status` via `stageToCustomerStatus(publicOrder.status || publicOrder.stage)`.
  4. On `Customer.jsx:1633-1637`, `statusLabel('PAID')` returns `'Paid'` and `statusLabel('PENDING')` returns `'Pending'`. Neither exists in `CUSTOMER_STATUSES = ['Received', 'Preparing', 'Ready', 'Served']`, so `activeIndex` evaluates to `-1` and `currentStageIndex` falls back to `0` (`Received`).
  5. Result (verified via diagnostic): the moment a cashier settles a guest's table (`status: 'PAID'`), the customer's live `/order/:orderId` tracker **resets from Step 4 (`Served`) back to Step 1 (`Received`)**, shows `"Your order is paid"` / `"Live Pending"`, and hides the `"★ Review us on Google →"` CTA (which checks `normalizedState === 'Served' || normalizedState === 'Ready'`).
- **Expected behavior:** Normalize `publicOrder.status` using `stageToCustomerStatus(publicOrder.orderStatus || publicOrder.status || publicOrder.stage)` (either in `sanitizeOrderForCustomer` or inside `pollPublicOrder` in `Customer.jsx:1611`) so `PENDING` maps to `'Received'` and `PAID` maps to `'Served'`, keeping the 4-step tracker at Step 4 and preserving the Google Review CTA after settlement.
- **Resolution:** Normalized order statuses via `stageToCustomerStatus(orderStatus || status || stage)` in `pollPublicOrder`, `refresh()`, and `StatusPage` display state in `client/src/Customer.jsx` as well as `sanitizeOrderForCustomer` in `client/api/pos-sync.js`, so `PENDING` maps to `Received` and `PAID` maps to `Served` (keeping Step 4 active and preserving the Google Review CTA).

---

### [VERIFIED] BUG-017: KOT Auto-Deduction Stock Logs Never Show "KOT Auto" Badge and Incorrectly Allow Manual Undo
- **Severity:** Medium (Inventory Control)
- **Location:**
  - `client/lib/posReducer.js` (lines 267–279)
  - `client/src/Staff.jsx` (lines 2401–2431)
- **What is broken / Reproduction:**
  1. Approve an NFC order or punch a POS order to trigger automatic recipe stock deductions, then open `/ops-terminal/stock`.
  2. `posReducer.js:272` writes automatic deductions with `type: 'out'` and `manual: false`.
  3. `Staff.jsx:2409` checks `log.type === 'auto'` to display the `"KOT Auto"` badge (never true), and `Staff.jsx:2401` computes `canUndo = log.type === 'in' || log.type === 'out'` without checking `log.manual !== false`, rendering an active **Undo** button on automatic kitchen deductions.
- **Expected behavior:** Check `log.manual === false` (or emit `type: 'auto'`) so automatic KOT deductions display the `"KOT Auto"` badge and cannot be casually undone via the manual-entry Undo button.
- **Resolution:** Emitted `type: 'auto'` for KOT deductions and blocked non-manual entries in `undo_stock_log` (`posReducer.js`), and updated `Staff.jsx` to render the `"KOT Auto"` badge and hide Undo when `log.manual === false`.

---

### [VERIFIED] BUG-018: Express Backend Route Validation, Socket CORS, Menu Live-Sync, and Unbounded Reservation Auto-Seating Bugs
- **Severity:** Medium (Backend Reliability)
- **Location:**
  - `server/src/routes/reservations.js` (lines 193–195, 210–215, 230–235, 299–305)
  - `server/src/routes/menu.js` (lines 18, 32, 108, 181–199)
  - `server/src/server.js` (lines 22–25)
  - `server/src/utils/tableSession.js` (lines 67–89)
- **What is broken / Reproduction:**
  1. `reservations.js` `DELETE /closed-blocks/:id`, `DELETE /closures/:id`, and `DELETE /:id` pass `Number(req.params.id)` directly to MySQL without validating `Number.isSafeInteger(id) && id >= 1` (`NaN` causes a 500 SQL error); `GET /closed-blocks` does not validate `req.query.date`.
  2. `menu.js:32` `.refine()` checks `data.category || data.category_name` but omits `data.categoryName` even though `itemFields` defines it; `menu.js:108` calls `mapItemInput(input, true)` on `PATCH`, overwriting custom item options with category defaults if `category` is included in a patch; `menu.js:18` `imageUrlSchema` disallows subdirectories under `/images/` (e.g. `/images/coffee-template/espresso.png`); and none of the menu CRUD routes emit `io.emit('menu:updated')` even though `Customer.jsx:842` subscribes to it.
  3. `server/src/server.js:23` Socket.IO CORS only checks `getAllowedOrigins().has(origin)` and omits `isLocalLanOrigin(origin)` (present in `app.js:44`), blocking WebSocket connections from phones on LAN Wi-Fi in dev.
  4. `server/src/utils/tableSession.js:70-79` `markTableOccupiedByNfcTap` auto-seats any `pending`/`confirmed` reservation for that table on the same date with no time-window check (e.g., a 9:00 AM walk-in tapping Table 5 prematurely marks a 9:00 PM reservation as `seated`).
- **Expected behavior:** Validate integer IDs and query dates on reservation routes; fix `menu.js` schema, PATCH defaults, image path regex, and `menu:updated` socket broadcast; share LAN dev CORS logic with Socket.IO; restrict NFC auto-seating to reservations within a reasonable window (e.g., ±30–45 mins of `reservation_time`).
- **Resolution:** Added integer ID & date query validation in `reservations.js`, fixed `menu.js` `categoryName`/PATCH defaults/nested `/images/` regex and added `menu:updated` broadcasts, shared `isLocalLanOrigin` with Socket.IO in `server.js`, and bounded NFC reservation auto-seating to ±45 minutes in `tableSession.js`.

---

### [VERIFIED] BUG-019: Public `/menu` Prices & Item List Out of Sync With Live NFC Menu + Wrong Food Thumbnails
- **Severity:** Medium (Content / UX)
- **Location:**
  - `client/src/honeybun/data.js` (lines 140–196)
  - `client/src/honeybun/Pages.jsx` (lines 80–86)
  - `client/src/honeybun/Layout.jsx` (line 276)
  - `client/src/Customer.jsx` (line 409)
- **What is broken / Reproduction:**
  1. Public `/menu` (`data.js`) advertises different prices than the live NFC ordering menu (`defaultMenu.js`) on 7 items: Iced Spanish Latte (`Rs 680` vs `Rs 650`), Vanilla Cold Brew (`Rs 640` vs `Rs 620`), Cappuccino (`Rs 600` vs `Rs 590`), Pistachio Latte (`Rs 740` vs `Rs 720`), Butter Croissant (`Rs 420` vs `Rs 380`), Chocolate Fudge Brownie (`Rs 480` vs `Rs 420`), Chicken Club Sandwich (`Rs 890` vs `Rs 790`). It also lists 5 items (`Lungo`, `Single-Origin Pour Over`, `Iced Caramel Macchiato`, `Macchiato`, `Rose Cardamom Latte`) that do not exist in `defaultMenu.js`.
  2. `Chicken Club Sandwich` and `Signature Tonkotsu Ramen` in `data.js:192-193` lack an `image` field, causing `Pages.jsx:83` to display `/images/card-house-latte.jpg` (a latte). Quick-Jump drawers (`Layout.jsx:276`, `Customer.jsx:409`) also display `/images/card-espresso.jpg` for `Signature Tonkotsu Ramen`.
  3. Clicking any item card on `/menu` (`Pages.jsx:80`) always navigates to hardcoded `SITE_CONFIG.nfcDemoHref` (`/t/5?k=t5r8e1`) instead of preserving the guest's active NFC table from `sessionStorage`.
- **Expected behavior:** Derive public `/menu` items/prices from the single canonical menu source, use proper food photography for sandwiches and ramen, and link back to the guest's active NFC table if present.
- **Resolution:** Derived `MENU_CATEGORIES` directly from `CANONICAL_CATALOG` in `data.js` with exact prices and food photography, updated Tonkotsu Ramen thumbnails in `Layout.jsx` and `Customer.jsx`, and preserved active NFC table links via `getActiveNfcMenuHref()` in `Pages.jsx`.

---

### [VERIFIED] BUG-020: Broken Link & AudioContext Leaks (`queue.html` / `Staff.jsx`), Invalid HTML List Nesting, Missing Modal Escape, and SEO Placeholders
- **Severity:** Low–Medium (UI / Accessibility / SEO)
- **Location:**
  - `client/public/queue.html` (lines 213, 280, 354)
  - `client/src/Staff.jsx` (lines 102–122, 153–283)
  - `client/src/honeybun/Pages.jsx` (lines 145, 241–247)
  - `client/src/Customer.jsx` (line 1114)
  - `client/public/robots.txt` (lines 3, 7)
  - `client/public/sitemap.xml` (lines 4, 7, 10)
- **What is broken / Reproduction:**
  1. `queue.html:213` links to `/staff/orders`, which returns **404** (the route is now `/ops-terminal/pos`), and `queue.html:354` polls `/api/orders/queue/public` which does not exist on Vercel production.
  2. `Staff.jsx:106` (`playNewOrderChime`) and `queue.html:280` (`playReadyDing`) construct a new `AudioContext` on every alert without ever calling `ctx.close()`, exhausting the browser's ~6 `AudioContext` limit after a few orders.
  3. `ThermalTicketModal` (`Staff.jsx:153-283`) lacks an `Escape` key handler to close the modal.
  4. `Pages.jsx:241-247` wraps `<li>` inside `<Reveal>` (renders a `<div>`) as direct children of `<ol className="hb-steps-grid">` (invalid HTML). `Pages.jsx:145` passes `title="Events & Office Coffee — Brew House Cafe"`, which `Layout.jsx:45` appends `— Brew House Cafe` to, producing a duplicate title.
  5. `Customer.jsx:1114` hardcodes `'Open until 11:30 PM'` when open instead of `liveStatus.label`, showing the wrong closing time on Fridays and Saturdays (`12:00am`).
  6. `robots.txt` disallows `/staff/` instead of `/ops-terminal/` and points to placeholder `https://your-domain.example/sitemap.xml`; `sitemap.xml` uses `https://your-domain.example/...` and includes `/t/12` without its `?k=` key (renders a key-mismatch error page).
- **Expected behavior:** Update `queue.html` link to `/ops-terminal/pos` (or remove public staff link) and support `/api/pos-sync`; reuse or close `AudioContext` instances; add `Escape` key dismissal to `ThermalTicketModal`; fix `<ol><li>` nesting and page title; render `liveStatus.label` dynamically; update `robots.txt` and `sitemap.xml` with real production URLs and `Disallow: /ops-terminal/`.
- **Resolution:** Updated `queue.html` link to `/ops-terminal/pos` and `/api/pos-sync?scope=queue` polling, reused single `AudioContext` instances in `queue.html` and `Staff.jsx`, added `Escape` dismissal to `ThermalTicketModal`, fixed `<ol><li>` nesting and duplicate title in `Pages.jsx`, rendered `liveStatus.label` dynamically in `Customer.jsx`, and updated `robots.txt` & `sitemap.xml` to real production routes.

---

### [VERIFIED] BUG-021: Barista Voice AI — Shared LRU Cache Ignores Basket/Language Context, Pairing "Added" State Mismatch & Animation Interruption
- **Severity:** Low–Medium (Voice AI UX)
- **Location:**
  - `client/api/barista-chat.js` (lines 816–823)
  - `client/src/components/BaristaVoiceAgent.jsx` (lines 434–460, 845–847, 1093–1096, 1480, 1600–1603)
- **What is broken / Reproduction:**
  1. `barista-chat.js:817` keys `RESPONSE_LRU` solely on `normalizeQueryKey(cleanUserMessage)`, ignoring `tableContext` (basket items/total, Wi-Fi) and `voiceLang`. If Guest A asks `"how much is my basket?"` with 0 items and Guest B asks the same with 3 items, Guest B receives Guest A's cached reply.
  2. `BaristaVoiceAgent.jsx:1600,1603` checks `addedKey === String(msg.pairing.id || msg.pairing.name)`, while `handleAddCard:1414` sets `addedKey` to `String(idOf(resolvedItem) || resolvedItem.name)`. When `msg.pairing.id` is absent or differs from `resolvedItem._id`, the pairing button never switches to `✓ Added`.
  3. `triggerWalkCycle` (`BaristaVoiceAgent.jsx:846`) only checks `listening | thinking | speaking`, allowing the periodic patrol walk to interrupt `falling`, `squat_land`, `recover_smile`, or `celebrating` animations.
  4. `BaristaVoiceAgent.jsx:1095` calls `onQuickAdd?.(toAdd, null)` without passing parsed drink options (`size`/`milk`/`extraShot`), and line 1480 has an outdated `aria-label="Bruno Voice AI Barista chat"` instead of `"Hasan"`.
- **Expected behavior:** Bypass or scope `RESPONSE_LRU` by `voiceLang` (and skip caching stateful basket/context queries); resolve the pairing item ID identically to `handleAddCard`; guard `triggerWalkCycle` against all non-idle states; forward parsed options on `addToCart` and update the dialog `aria-label` to Hasan.
- **Resolution:** Scoped `RESPONSE_LRU` by `voiceLang` and bypassed stateful basket/Wi-Fi queries in `barista-chat.js`; aligned pairing `addedKey` resolution with `resolveCardToMenuItem`, guarded `triggerWalkCycle` strictly on `idle`, forwarded parsed drink options on `addToCart`, and updated `aria-label` to `"Hasan Voice AI Barista chat"` in `BaristaVoiceAgent.jsx`.

---

### [VERIFIED] BUG-022: `server/seed.js` Crashes With `ReferenceError: demoPassword is not defined`
- **Severity:** High (Regression / Tooling Breakage)
- **Location:**
  - `server/seed.js` (lines 12, 247)
- **What is broken / Reproduction:**
  1. During the BUG-004 fix, line 12 renamed `demoPassword` to `sharedDemoPassword`.
  2. Line 247 still reads: `if (process.env.NODE_ENV !== 'production') console.info(\`Demo password for all seeded accounts: ${demoPassword}\`);`.
  3. Running `node server/seed.js` in development/staging throws `ReferenceError: demoPassword is not defined` before cleanly closing MongoDB/MySQL connections (causing non-zero exit code `1`).
- **Expected behavior:** Remove the undefined `demoPassword` reference on line 247 (e.g., log `sharedDemoPassword` if set or omit printing plaintext passwords altogether).
- **Resolution:** Replaced the undefined `demoPassword` reference on line 247 of `server/seed.js` with a safe non-plaintext summary check against `sharedDemoPassword`.

---

### [VERIFIED] BUG-023: `GET /api/pos-sync?scope=queue` Leaks Unpaid `SERVED` Orders and Omits `createdAt` (TV Queue Always Shows "Placed Just now")
- **Severity:** Medium (Regression / Public Queue Display)
- **Location:**
  - `client/api/pos-sync.js` (lines 214–225)
  - `client/public/queue.html` (lines 272–276, 309)
- **What is broken / Reproduction:**
  Verified via in-process handler test on `client/api/pos-sync.js`:
  1. Line 217 filters active queue orders with `.filter((o) => !o.paid && o.stage !== 'cancelled' && o.stage !== 'served')`.
  2. However, in `posReducer.js:94-104`, `statusToLegacyStage('SERVED')` returns `'delivered'` (never `'served'`). Therefore, every unpaid `SERVED` dine-in order passes the filter and is returned in `GET /api/pos-sync?scope=queue` (`{"id":"p-ok-1","stage":"delivered","status":"Served",...}`).
  3. Furthermore, lines 218–225 return `updatedAt` but omit `createdAt`. `queue.html:309` passes `order.createdAt` into `minsAgo(order.createdAt)` (`queue.html:273`), which returns `'Just now'` whenever `iso` is falsy — so every ticket on the live TV board permanently displays `"Placed Just now"` regardless of actual wait time.
- **Expected behavior:** Filter `scope=queue` on `o.stage !== 'delivered'` (or `['PENDING', 'PREPARING', 'READY'].includes(normalizeOrderStatus(...))`) and include `createdAt: o.createdAt` in each returned queue ticket.
- **Resolution:** Filtered `scope=queue` in `client/api/pos-sync.js` to exclude `stage === 'delivered'` / non-active orders via `normalizeOrderStatus(...)`, included `createdAt` on each returned queue ticket, and added `isNaN` / `updatedAt` fallback handling in `client/public/queue.html`.

---

### [VERIFIED] BUG-024: Uncaught `URIError` in `parseCookies()` and `SyntaxError` in `/api/auth/login` Cause HTTP 500 Crashes
- **Severity:** Medium (Regression / Server Stability)
- **Location:**
  - `client/lib/staffAuth.js` (line 140)
  - `client/api/auth/login.js` (line 20)
- **What is broken / Reproduction:**
  Verified via in-process handler tests:
  1. `parseCookies()` (`client/lib/staffAuth.js:140`) calls `decodeURIComponent(val)` without `try/catch`. Sending any cookie header containing a malformed `%` sequence (e.g., `Cookie: other=%E0%A4%A; bh_staff_session=abc`) throws an uncaught `URIError: URI malformed`, crashing `GET /api/auth/me` and `GET/POST /api/pos-sync` with HTTP 500.
  2. `client/api/auth/login.js:20` calls `JSON.parse(req.body || '{}')` without `try/catch`. Passing a malformed JSON string body (e.g. `{bad-json`) throws an uncaught `SyntaxError` instead of returning `400 Bad Request`.
- **Expected behavior:** Wrap `decodeURIComponent(val)` in `try/catch` (falling back to raw `val` on decode failure) in `parseCookies()`, and wrap `JSON.parse` in `try/catch` in `client/api/auth/login.js` (and `client/api/pos-sync.js:263`) to return `400 Invalid JSON body`.
- **Resolution:** Wrapped `decodeURIComponent` in `try/catch` (falling back to the raw value) in `client/lib/staffAuth.js`, and wrapped `JSON.parse(req.body || '{}')` in `try/catch` returning HTTP `400` in both `client/api/auth/login.js` and `client/api/pos-sync.js`.

---

### [VERIFIED] BUG-025: Hardcoded Fallback HMAC Signing Secret in `client/lib/staffAuth.js` Allows Token Forgery If Env Var Is Unset
- **Severity:** High (Security / Auth)
- **Location:**
  - `client/lib/staffAuth.js` (lines 6–12)
- **What is broken / Reproduction:**
  1. `getSigningSecret()` falls back to the hardcoded public repository string `'brew-house-server-signing-secret-v1-set-STAFF_AUTH_SECRET-in-prod'` whenever `STAFF_AUTH_SECRET` and `SESSION_SECRET` are unset.
  2. In any Vercel deployment where those env vars were not explicitly configured, any attacker with access to the source code can mint valid HMAC-SHA256 `owner` Bearer tokens offline and gain full access to `/api/pos-sync` (including `clear_shift`, `settle_table`, and full customer PII/financial dumps).
- **Expected behavior:** Require `STAFF_AUTH_SECRET` or `SESSION_SECRET` in production (`NODE_ENV === 'production' || Boolean(process.env.VERCEL)`), failing closed (503/500) rather than signing tokens with a static hardcoded secret; only allow an ephemeral `crypto.randomBytes(32)` fallback in local development.
- **Resolution:** Removed the hardcoded signing secret in `client/lib/staffAuth.js`, requiring `STAFF_AUTH_SECRET` or `SESSION_SECRET` in production (`NODE_ENV === 'production' || Boolean(process.env.VERCEL)`) with HTTP `503` fail-closed handling across `login.js`, `me.js`, and `pos-sync.js`, and using an ephemeral `crypto.randomBytes(32)` secret strictly for local dev.
