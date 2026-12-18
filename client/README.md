# Brew House frontend

A standalone React + Vite customer ordering and cafe staff app. It uses JavaScript/JSX, React Router, custom CSS, credentialed `fetch` requests, and Socket.IO. It does not require Next.js or Tailwind.

## Run locally

```sh
cd client
npm install
cp .env.example .env
npm run dev
```

Set `VITE_API_URL` in `.env` to the backend origin, without `/api` (for example `http://localhost:4000`). If the API is on another origin, it must allow credentialed CORS requests from the frontend origin. Staff sessions are sent using `credentials: 'include'`.

Use the NFC URL format `/t/12`; the root route redirects to `/t/12`. Configure the deployed static host to rewrite unknown paths to `index.html` so React Router routes work after a page refresh.

## Frontend routes

- `/t/:tableNumber` — customer menu, item options, basket, checkout and waiter/bill requests
- `/reserve` — reservation availability, booking and confirmation
- `/order/:id?token=...` — live order status
- `/staff/login` — staff session login
- `/staff`, `/staff/orders`, `/staff/cashier`, `/staff/menu`, `/staff/tables`, `/staff/reservations`, `/staff/customers`, `/staff/analytics`, `/staff/settings` — role-filtered staff workspace

## API integration assumptions

Customer requests use the contracts from the integration spec:

- `GET /api/menu?table=:number` returns `{ categories, items, table, tableValid }`.
- `POST /api/orders` sends the specified customer, payment, note, table and item fields. The response includes `id`, `orderNumber`, `accessToken` and `total`.
- `GET /api/orders/:id/status?token=:token` returns a status object, or an object containing `order`.
- Reservation availability and creation use the specified POST bodies. Availability returns `{ slots }`; a slot may be a time string or an object with `time` and optional `available`.
- `POST /api/service-requests` sends `{ tableNumber, requestType }`; this client uses `waiter` and `bill` as request type values.

Staff endpoints are called as REST collections (`GET/POST /api/orders`, `/api/menu`, `/api/categories`, `/api/tables`, `/api/reservations`, `/api/customers`, `/api/analytics`, `/api/settings`; `GET /api/service-requests`) with `PATCH` or `DELETE /:id` for record changes. Service requests are acknowledged with `PATCH /api/service-requests/:id` and `{ status: 'acknowledged' }`. Order edits use `PATCH /api/orders/:id` with `{ items, orderNote }`; status changes use `{ status }`. Reservation updates use `PATCH /api/reservations/:id` with `{ status }` or `{ date, time, preferredTable }`. Customer history loads from `GET /api/customers/:id` and expects an `orders`, `history` or `orderHistory` array. Settings are saved with `PUT /api/settings`. Reservation closures are sent to `POST /api/reservations/closures`. These method/path details should be matched by the backend if its staff API differs.

`POST /api/auth/login`, `GET /api/auth/me` and `POST /api/auth/logout` use the provided session routes. Login/me responses may wrap the staff record as `user` or `staff`, or return the record directly. The UI filters staff routes by `owner`, `manager`, `cashier` and `kitchen`; authorization must still be enforced by the backend.

Socket.IO listens for `new_order`, `order_updated` and `service_request`. Public order status emits `join_order` and `leave_order` with `{ orderId, accessToken, token }`; the client also polls status every 20 seconds if room events are unavailable. Table actions use request type values `waiter` and `bill`. The backend should validate room joins against the access token and should never treat frontend role filtering as an authorization boundary.

The menu options editor stores `sizes`, `milks`, `syrups` and `addOns` as JSON arrays on each menu item. The customer option picker accepts these arrays under the item or `item.options`, and only displays milk, syrup, add-on and extra-shot controls when configured. The customer tax display reads `taxPercentage` from `/api/settings/public` (falling back to `/api/public/settings`, then `/api/settings`) and uses 5% if no endpoint returns it. Online payment is a placeholder; selecting it does not run a payment flow.

`client/public/robots.txt` and `client/public/sitemap.xml` are included. Replace `https://your-domain.example` in both with the deployed canonical domain before launch. The settings editor treats `openingHours` as JSON and validates it before `PUT /api/settings`.
