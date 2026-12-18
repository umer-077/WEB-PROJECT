# Brew House Cafe API

Node/Express REST API for the cafe application, isolated under this directory. It uses MongoDB/Mongoose, Mongo-backed staff sessions, Socket.IO, Zod validation, bcrypt password hashes, and exact-origin credentialed CORS.

## Setup

Requirements: Node.js 20.9+ and MongoDB 6+.

```sh
cp .env.example .env
# Configure MONGODB_URI, SESSION_SECRET, and CLIENT_ORIGINS
npm install
npm run seed
npm run dev
```

`npm start` runs the production server. Default port: `4000`. From the workspace root, use `npm --prefix server install`, `npm --prefix server run seed`, or `npm --prefix server start`. No files outside `server/` are needed by this backend package.

Generate a unique `SESSION_SECRET` of at least 32 random characters. Production startup rejects the example placeholder. `CLIENT_ORIGINS` is a comma-separated exact allowlist (development defaults to `http://localhost:5173`); credentialed wildcard origins are not accepted. Set `TRUST_PROXY=true` only behind a trusted reverse proxy.

## Demo seed accounts

`npm run seed` creates one account per role. All demo users use `CafeDemo2026!` unless overridden with `SEED_DEMO_PASSWORD`:

| Role | Email |
| --- | --- |
| Owner | `owner@brewhouse.local` |
| Manager | `manager@brewhouse.local` |
| Cashier | `cashier@brewhouse.local` |
| Kitchen | `kitchen@brewhouse.local` |

The seed creates exactly these 13 Pakistan menu categories, with eight realistic items and an Unsplash image per item/category: Hot coffee, Iced coffee, Milk based coffee, Specialty coffee, Tea and chai, Sandwiches, Burgers, Wraps and paninis, Pasta, Breakfast, Desserts and bakery, Cold drinks and shakes, and Sides. Prices are PKR; initial currency is PKR and tax is 5%. It also seeds 12 tables and settings. **Change or remove demo accounts before exposing a deployment.** Production seeding is refused unless `ALLOW_DEMO_SEED=true` is deliberately set for that run.

## API and sessions

Staff login: `POST /api/auth/login` with `{ "email", "password" }`. The API sets an HttpOnly Mongo-backed session cookie; send it with `credentials: "include"`. `GET /api/auth/me` returns the user and `POST /api/auth/logout` destroys the session. Cookies are `SameSite=Lax` in development and `SameSite=None; Secure` in production for allowlisted cross-origin clients.

All errors use `{ "error": "...", "details"?: ... }`. Helmet, request-size limits, request rate limits, exact-origin CORS, rejected Mongo operator/dotted keys, string HTML stripping, and strict Zod/Mongoose validation are enabled.

### Customer routes

| Method | Path | Contract |
| --- | --- | --- |
| GET | `/api/menu?table=12` | `{ categories, items, table, tableValid }`. Owner/manager sessions also see unavailable menu items. |
| POST | `/api/orders` | `{ customerName, phone, tableNumber, paymentMethod, orderNote, items:[{id,quantity,size,milk,extraShot,syrup,addOn,itemNote}] }` -> `{ id, orderNumber, accessToken, total }`. `counter` and `pay_at_counter` alias to `cash`; `online` and `online_placeholder` remain unpaid. All option prices are resolved from the saved menu item. |
| GET | `/api/orders/:id?token=...` or `/api/orders/:id/status?token=...` | Token-protected public order status. |
| POST | `/api/reservations/availability` | `{ date, guests, area? }` -> `{ slots: string[] }`; GET query variant also exists. Reservation dates are cafe-local `Asia/Karachi` calendar dates. |
| POST | `/api/reservations` | `{ name, phone, date, time, guests, area, preferredTable, note }` -> `{ bookingCode }`. |
| POST | `/api/service-requests` | `{ tableNumber, requestType:"waiter"|"bill" }`. |

### Staff routes

Staff routes use `/api/...` and session authentication. Owner/manager manage menu, categories, reservations, settings, analytics, and CRM; cashier handles payment and CRM; kitchen handles the order board/status and service requests.

- Categories: `/api/categories` GET/POST/PATCH/DELETE. Creation accepts omitted `slug` and `available`; responses include the `available` alias.
- Menu CRUD: `/api/menu` GET/POST/PATCH/DELETE; item resource aliases `/api/menu/items`, `/api/menu/items/:id/availability`, and `/api/menu/:id/availability` are also supported. The editor may send `image`/`photo_url`, `base_price`, and a category name; responses include `image`, `photo_url`, `base_price`, `categoryId`, `category_id`, `categoryName`, and `category_name` aliases.
- Tables: `/api/tables` GET/POST/PATCH/DELETE. GET derives `occupied` from active orders and returns table number, area, and seats.
- Orders: `GET /api/orders`; `PATCH /api/orders/:id` accepts either `{status}` or `{items,orderNote}`. Statuses are `received`, `preparing`, `ready`, `served`, and `cancelled`. `/api/orders/:id/status` and `POST /api/orders/:id/cancel` remain supported.
- Cashier: `/api/cashier/orders`, `/api/cashier/orders/:id/pay`, `/api/cashier/orders/:id/refund`.
- Service requests: `/api/service-requests` GET/PATCH.
- Reservations: `/api/reservations` GET/PATCH/DELETE; interval blocks use `/api/reservations/closed-blocks`; whole-day closures accept `{date,note}` at `/api/reservations/closures`.
- CRM: `/api/customers` list/create/update/delete, `GET /api/customers/:id` for customer plus order history, `GET /api/customers/:id/orders`, and CSV aliases `/api/customers/export.csv`, `/api/customers/export`, `/api/customers/csv`. DTOs include `visitCount`, `totalSpend`, `lastVisit`, and `favoriteItems` aliases.
- Analytics: `GET /api/analytics` returns summary, top items, sales by category, busiest hours, sales over time, and customer mix. `/summary`, `/sales`, and `/top-items` are also available. `from` and `to` are inclusive `YYYY-MM-DD` cafe dates and Mongo aggregation date bucketing uses `Asia/Karachi`.
- Settings: public-safe `GET /api/settings`; owner/manager `PATCH|PUT /api/settings`. `taxPercentage` is accepted as percent and mapped to stored `taxRate`; responses include both. `logoUrl`, `reservationRules`, and PKR currency are supported.

### Socket.IO

Socket.IO shares the Express session. Anonymous clients may connect but do not join staff rooms. Authenticated staff join `staff` and `role:<role>`. Guests must emit `join_order` with `{orderId, accessToken}` or `{orderId, token}`; the hash is verified in constant time before joining `order:<id>`. `leave_order` requires the same verification.

Events: staff receive `order:new`, client-compatible `new_order`, and `order:status`; only an authorized `order:<id>` room receives `order_updated`. Staff receive both `service-request:new` and client-compatible `service_request`.

## Operational limitations

Payment recording is not connected to a payment processor and no card data is stored. Reservation availability is checked against active tables/bookings/closures, but concurrent booking requests are not serialized into fixed table allocations. Dates and analytics use the `Asia/Karachi` timezone.
