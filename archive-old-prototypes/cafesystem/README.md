# Brew House Cafe System (`cafesystem`)

Three-piece cafe ordering & desktop management system built for a coffee shop in Pakistan:

```
customer phone (NFC or QR)  ==>  customer_app (mobile website)     ==>  backend (Express, MongoDB, MySQL, Socket.IO)
cafe laptop (Windows)       ==>  manager_app (Electron .exe app)   ==>  backend (the same one)
```

## Why Two Databases? (Viva Summary)
- **MongoDB (Mongoose)** stores the **menu catalog** (13 categories, 104 items, varying options like sizes/milks/syrups/add-ons, plus a text search index) and **cafe settings** (WiFi, Google Place ID, opening hours, offers banner) because document schemas naturally fit flexible item structures.
- **MySQL (`mysql2` prepared statements)** stores **users, tables (`nfc_key`), live `table_sessions`, orders, order_items, payments, customers, reservations, feedback, and closed time blocks**, because operational and financial data need **strict foreign keys**, **ACID transactions** (order + items save atomically), **`JOIN` / `GROUP BY` reports**, a **stored function** (`fn_calculate_order_total_with_tax`), and a **stored procedure** (`sp_daily_sales_summary`).

## Stage 1 Setup & Run
1. Fill `backend/.env` with your MongoDB URI (MongoDB Atlas or local) and MySQL connection (`MYSQL_URL` or `MYSQL_HOST/USER/PASSWORD`).
2. Run one-command setup from `cafesystem/`:
   ```powershell
   npm run setup
   ```
3. Start backend + customer_app + manager_app:
   ```powershell
   npm run dev
   ```
4. Test Stage 1 URLs:
   - Backend health: `http://localhost:5000/health`
   - Public cafe info (MongoDB): `http://localhost:5000/api/public/cafe-info`
   - Public menu preview (MongoDB): `http://localhost:5000/api/public/menu-preview`
   - Live Queue Board (jQuery): `http://localhost:5000/queue`
   - Customer website: `http://localhost:5173/t/5?k=a8f3c2`
   - Manager dashboard: `http://localhost:5174` (or `npm run dev:electron --prefix manager_app` for the desktop window)

## Default Seeded Staff Accounts (Password: `CafeDemo2026!`)
- **Owner:** `owner@brewhouse.local`
- **Manager:** `manager@brewhouse.local`
- **Cashier:** `cashier@brewhouse.local`
- **Kitchen:** `kitchen@brewhouse.local`
