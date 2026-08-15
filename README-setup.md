# Pablo Cafe & Restaurant — Production Build (Firebase: pablo-eab47)

This is the Firebase-backed rewrite of the prototype, built directly on top of
its existing design system (same colors, type, layout, cart, reservation UI,
admin visual language). Nothing was redesigned — the data layer underneath it
was replaced with a real backend.

## ⚠️ Read this first — what I could and could not test

I built and wired this against your Firebase project config, but **the
environment I write code in has no network access**, so I could not actually
sign in to `pablo-eab47`, write a document, or watch a listener fire. What I
verified instead, and what still needs a real pass from you:

**What I verified (static checks, no live Firebase):**
- Every JS file parses with no syntax errors.
- Every `import { x } from "./y.js"` matches a real `export` in `y.js` — I
  wrote a script that checks this across all 11 modules and it now finds zero
  mismatches (it caught and I fixed one real bug this way: `orders.js` was
  importing `doc` from the wrong file).
- Every inline `onclick`/`onchange`/`onsubmit` handler, including the ones
  generated dynamically inside template strings (e.g. admin table rows),
  resolves to an actual `window.*` function definition — checked the same way.
- The Firestore Security Rules file parses as valid rules syntax by inspection
  (I don't have a way to run the Firestore emulator here to simulate requests
  against it).

**What I did NOT and could not verify — you must test these yourself:**
- That `pablo-eab47`'s Firestore/Auth are actually enabled and reachable.
- That the given admin UID (`lDSCAYX3SXcpwm1sgN6jSzg24aG3`) has a matching
  Firebase Authentication account with a working password, and that you've
  created its `admin_users` role document (bootstrap step below).
- That a real checkout writes a real `orders` document, that the kitchen
  dashboard receives it live, that reservation cancel actually respects the
  security rule, etc. — this is exactly the checklist in section 8, please
  run it against your live project before calling this launch-ready.

I'm telling you this plainly because you explicitly asked not to be told
"done" just because the UI renders — it does, but a live Firebase pass is the
only way to confirm the backend actually behaves as designed.

---

## 1. Project files & folder structure

```
pablo-cafe/
├── index.html          customer website
├── admin.html           owner/admin dashboard (all management panels)
├── kitchen.html          kitchen order queue (tablet-friendly)
├── waiter.html           floor/waiter dashboard (tables, dine-in, reservations)
├── firebase.json          Firebase Hosting + Firestore config
├── .firebaserc            points the Firebase CLI at pablo-eab47
├── firestore.rules        Firestore Security Rules (deploy this!)
├── css/
│   ├── styles.css          shared site design system (tokens, nav, hero, menu, cart…)
│   └── admin.css           admin/kitchen/waiter dashboard styles (loads after styles.css)
└── js/
    ├── firebase.js         Firebase app/Firestore/Auth init — the ONLY file with the config
    ├── db.js                thin Firestore helper layer (get/set/listen/transaction)
    ├── auth.js              Firebase Auth sign-in + staff role lookup
    ├── menu.js               categories/menu_items/modifiers, search, item modal
    ├── cart.js                cart state, order type, discount, totals
    ├── orders.js              checkout → Firestore orders, atomic order numbers
    ├── reservations.js         reservation create/cancel
    ├── loyalty.js              points ledger + reward lookups
    ├── receipt.js              shared receipt renderer + QR codes (used by checkout & admin)
    ├── app.js                  customer site bootstrap (nav, settings, offers, table param…)
    ├── admin.js                 full admin dashboard (all 16 panels)
    ├── kitchen.js                kitchen queue logic
    └── waiter.js                 waiter dashboard logic
```

This intentionally does **not** split CSS into more files or JS into more
granular modules than this — the brief said "don't create unnecessary
complexity," and one CSS file per surface (site vs. dashboards) plus one JS
module per concern is the natural cut for a project this size.

All pages load Firebase via ES modules (`<script type="module">`), which
means **they must be served over http(s), not opened via `file://`** — see
Deployment below.

---

## 2. Firebase project setup

1. In the [Firebase Console](https://console.firebase.google.com/), open
   **pablo-eab47** (already created per your config).
2. **Build → Firestore Database → Create database** — start in production
   mode (the rules file below replaces the default-deny as soon as you deploy
   it). Pick a region close to Egypt (e.g. `europe-west1` / `eur3`).
3. **Build → Authentication → Get started → Sign-in method → Email/Password
   → Enable.**
4. **Build → Authentication → Users → Add user.** Create the owner's login
   (email + password). After creation, Firebase shows a **User UID** — this
   must be `lDSCAYX3SXcpwm1sgN6jSzg24aG3` (the UID you gave me). If Firebase
   generates a different UID because this is a brand-new user, use *that*
   UID everywhere below instead — Firebase doesn't let you choose a UID by
   hand for an Authentication-created user.
5. **Bootstrap the first admin role document** (this can't be done from the
   app — see the security-rules explanation in section 4): in **Firestore
   Database → Data**, manually create:
   - Collection: `admin_users`
   - Document ID: the admin's UID from step 4
   - Fields: `role` (string) = `admin`, `name` (string) = e.g. `Pablo Owner`,
     `email` (string) = the login email
6. Deploy the security rules (section 4) and, optionally, Hosting (section 7).

---

## 3. Firestore collections & schema

| Collection | Document shape |
|---|---|
| `restaurant_settings` | single doc `main`: `{ name, branch, address, phone, whatsapp, email, openingHours, mapsUrl, googleReviewUrl, logoUrl, currency, tax, deliveryFee, instagramUrl, facebookUrl, loyalty:{enabled,pointsPerOrder}, receipt:{...}, counters via a sibling doc `counters` (see below) }` |
| `restaurant_settings/counters` | `{ lastOrderNumber }` — used in a transaction to hand out sequential order numbers |
| `categories` | `{ name, enabled, order }` |
| `menu_items` | `{ name, nameAr, desc, price, category, image, available, popular, isNew, bestSeller, featured, order, tags:[], modifierIds:[] }` |
| `modifiers` | `{ name, type:'single'\|'multiple', required, options:[{name, price}] }` — reusable groups referenced by `menu_items.modifierIds` |
| `offers` | `{ title, desc, image, enabled, code, discountType:'percentage'\|'fixed'\|null, discountValue, start, end }` |
| `occasions` | `{ title, desc, image }` |
| `customers` | doc id = phone number: `{ name, phone, updatedAt }` |
| `loyalty` | doc id = phone number: `{ phone, points, updatedAt }` — the points ledger |
| `loyalty_rewards` | `{ name, type, desc, pointsRequired, value, usageLimit, expiration, enabled }` |
| `orders` | `{ orderNumber, customer:{name,phone,email}, items:[{itemId,name,qty,unitPrice,modifiers:[{name,price}],notes}], orderType:'delivery'\|'pickup'\|'dine-in', tableNumber, address, subtotal, discount:{code,label,amount}, total, status, createdAt, updatedAt }` |
| `reservations` | `{ name, phone, email, date, time, guests, occasion, notes, status, createdAt, updatedAt }` |
| `reviews` | `{ customerName, rating, text, source, approved }` |
| `tables` | `{ number, enabled }` — the QR link is derived client-side as `…/index.html?table=N`, not stored |
| `landing_page` | single doc `main`: `{ heroTitle, heroSubtitle, backgroundImage }` |
| `tutorial_videos` | two docs, `order` and `reservation`: `{ mode:'video'\|'template', videoUrl, template }` |
| `receipt_settings` | not used as a separate collection — receipt config lives at `restaurant_settings.receipt` to avoid an extra round trip on every order; the collection name is reserved if you'd rather split it out later |
| `admin_users` | doc id = Firebase Auth UID: `{ role:'admin'\|'kitchen'\|'waiter', name, email }` |

Order statuses: `new → accepted → preparing → ready → (out_for_delivery for
delivery orders) → completed`, or `cancelled` at any point.
Reservation statuses: `pending → confirmed → completed`, or `cancelled` /
`no_show`.

**No hard-coded menu.** `index.html` never falls back to a baked-in item
list — if `menu_items` is empty, the menu section shows the site's normal
"no results" empty state, not fake data. The only fallback data anywhere is
the **Seed Starter Data** button on the admin Dashboard panel, which is an
explicit, admin-triggered action that only writes to collections it finds
completely empty — it will never overwrite what you've already entered.

---

## 4. Firestore Security Rules

The full rules are in `firestore.rules` at the project root. Deploy with:

```bash
npm install -g firebase-tools   # once
firebase login
firebase use pablo-eab47
firebase deploy --only firestore:rules
```

Summary of the model:
- **Menu, categories, modifiers, offers, occasions, rewards, reviews, tables,
  landing page, tutorials, restaurant settings** — public read, admin-only
  write.
- **Orders** — anyone can create one and read it back by its exact ID (that's
  how the checkout confirmation screen shows live status), but only signed-in
  staff can *list* the whole collection or change a status.
- **Reservations** — anyone can create one and read/cancel their own by ID
  (cancel is restricted at the rules level to "status was pending, is
  becoming cancelled, nothing else changed"); every other transition needs
  staff.
- **Customers / loyalty ledger** — open write, staff-only read. There's no
  customer account system in this build, so this is trust-based by design —
  see the limitations section.
- **`admin_users`** — a signed-in user can only read *their own* profile
  (needed to check their role after login); only an existing admin can
  create/edit/list staff records. This is why the very first admin record has
  to be created by hand in the console (step 5 above) — the rules have no way
  to let an unauthenticated app bootstrap its own admin.

---

## 5. Authentication setup (already covered above, summarized)

- Email/Password sign-in is enabled in Firebase Auth.
- There is **no passcode anywhere in the frontend code** — I removed the
  prototype's `if(password === "pablo2026")` entirely. `admin.html`,
  `kitchen.html`, and `waiter.html` all gate on `onAuthStateChanged` +
  a role lookup in `admin_users`, enforced again server-side by the rules
  above (client checks are just UX, not security).
- Roles: `admin` (full dashboard), `kitchen` (kitchen queue), `waiter`
  (floor dashboard). A user can hold `admin` and use any of the three pages.
- **Adding more staff accounts**: Firebase's client SDK can't create a new
  sign-in account without switching your active session to that new user, and
  there's no server in this project (Cloud Functions/Admin SDK need the paid
  Blaze plan, which you said to avoid). So: create each staff member's login
  by hand in **Authentication → Add user**, copy the UID it generates, then
  register their role from **Admin Dashboard → Admin Users**. This is called
  out on that screen too.

---

## 6. What's real vs. what's a documented limitation

**Fully real and backend-driven:**
- Menu, categories, modifiers, offers, occasions, tables, reviews, loyalty
  rewards, landing page copy, tutorial video/template choice, restaurant
  settings, receipt design — all Firestore, all live-updating on the customer
  site via `onSnapshot` listeners (no page reload needed).
- Orders and reservations — written straight to Firestore, with atomic
  sequential order numbers via a transaction.
- Firebase Authentication gates all three staff dashboards; roles are
  enforced both client-side (UX) and in Firestore rules (actual security).
- QR table ordering (`?table=N`), kitchen queue with real-time listeners and
  status buttons, waiter table/dine-in/reservation view.
- Receipt Designer with a live preview and print, including two QR codes
  (order reference + Google Review link) rendered via the free
  `api.qrserver.com` image API — no library, no Firebase Storage needed.

**Deliberate simplifications / honest limitations:**
- **No Firebase Storage / file uploads.** Every image (menu photos, logo,
  hero background) is entered as a URL, exactly as your brief specified,
  because this project stays on the free Spark plan.
- **No Apple Pay or any payment processor**, as instructed — checkout hands
  the order to your kitchen/floor via Firestore; you take payment in person
  or however you already do today.
- **No server-created staff accounts** — see section 5. Adding a new admin,
  kitchen, or waiter login is a two-step manual process (Console + dashboard)
  by design, not an oversight.
- **`customers`/`loyalty` writes are open (unauthenticated).** Since
  customers never sign in, there's no way to prove "this browser owns this
  phone number" — the rules let anyone read/write their *own* points ledger
  by phone number, same trust level as the reservation/order creation itself.
  If you want this hardened later, the realistic options are Firebase App
  Check (blocks non-browser traffic, doesn't stop a human from lying about
  their phone number) or adding real customer accounts (a bigger project).
- **QR codes depend on a third-party image API at render time**
  (`api.qrserver.com`). If that service is ever down, the rest of the receipt
  still renders fine — only the QR image would fail to load. Worth knowing if
  you print receipts at high volume; a local QR library is a reasonable
  future upgrade if you want zero external dependency.
- **Search is client-side** over the already-loaded menu cache, not a
  Firestore query — Firestore doesn't do native full-text search. For a
  restaurant-sized menu (dozens, not tens of thousands of items) this is
  faster than a server round-trip anyway, and it's why the "debounce" only
  needs to control re-rendering, not extra reads.

---

## 7. Deployment

### Local testing (required before you can even open the site)
Because the app uses ES module `<script type="module">` tags, opening
`index.html` directly from disk (`file://…`) will fail — browsers block
module imports over `file://`. Serve it locally instead:

```bash
npx serve .
# or
python3 -m http.server 8080
```
Then visit `http://localhost:8080` (or whatever port it prints).

### Firebase Hosting (recommended — keeps everything in one project)
```bash
firebase login
firebase use pablo-eab47
firebase deploy --only hosting,firestore:rules
```
This uses the included `firebase.json` (serves the project root) and
`.firebaserc` (points at `pablo-eab47`). Your live site will be at
`https://pablo-eab47.web.app` (and `.firebaseapp.com`).

### Any other static host (Netlify, Vercel, cPanel, etc.)
Upload the whole folder as-is — no build step. Just make sure the host serves
`.js` files with a JavaScript MIME type (all mainstream static hosts do this
by default).

---

## 8. Testing checklist — please run this against the live project

**Customer — ordering**
- [ ] Landing page loads, hero/CTAs work
- [ ] Order Now opens the cart; Menu search filters as you type (debounced)
- [ ] Category chips filter correctly; empty search shows the empty state
- [ ] Item modal: quantity, modifiers (single & multiple choice), notes all
      affect the "Add to Cart — total" button price correctly
- [ ] Cart: change quantity, remove line, edit note, switch order type
      (delivery/pickup/dine-in)
- [ ] Promo code field applies a matching, active `offers.code` discount
- [ ] Checkout requires name + phone; delivery shows an address field
- [ ] Confirm Order writes a document to `orders` in the Firebase console
      **while you watch** — this is the real proof it's not fake
- [ ] Confirmation screen shows the receipt, a live status pill, and (if a
      Google Review URL is set) the review prompt
- [ ] Loading `index.html?table=3` shows the "Ordering for Table 3" flag,
      forces dine-in, and the resulting order has `tableNumber: 3`

**Customer — reservations**
- [ ] Book a table, submit, get a confirmation code
- [ ] The reservation appears in Firestore `reservations` with `status:
      "pending"`
- [ ] Cancel This Reservation flips it to `cancelled` (test that trying to
      cancel a second time, or cancel an already-confirmed reservation, is
      correctly rejected by the rules — that's the point of the restricted
      `allow update` clause)

**Admin dashboard**
- [ ] `admin.html` blocks access until you sign in
- [ ] Signing in with a UID that has no `admin_users` doc gets rejected with
      the "not authorized" message and is signed back out
- [ ] Add/edit/disable/reorder a category — confirm it updates on the live
      site without a refresh
- [ ] Add/disable/delete a menu item, including attaching a modifier group —
      confirm it updates live
- [ ] An order placed by a customer appears in the Orders panel and the
      Dashboard stat cards within a second or two
- [ ] Changing an order's status updates the customer's open confirmation
      screen live (real-time listener test)
- [ ] Reservations: search, filter by status, confirm/cancel/complete/no-show
- [ ] Offers, Occasions, Rewards, Reviews, Tables — create/edit/disable/delete
- [ ] Tables: generate a QR, copy the link, confirm it opens `index.html`
      with the right `?table=` value
- [ ] Receipt Designer: change a field, Save, Preview, Print Test
- [ ] Landing Page and Tutorial Videos: save changes, confirm they appear on
      the live site
- [ ] Restaurant Settings: change phone/WhatsApp/currency, confirm the
      footer/contact/cart totals reflect it
- [ ] Admin Users: register a second UID with role `kitchen` or `waiter` and
      confirm it can only reach the matching dashboard

**Kitchen dashboard**
- [ ] Only `admin`/`kitchen` roles can sign in
- [ ] A new order appears within the queue in real time, no refresh
- [ ] Accept → Start Preparing → Ready → Complete moves it through statuses
      and off the board once completed
- [ ] Modifiers and notes are visible on each ticket

**Waiter dashboard**
- [ ] Only `admin`/`waiter` roles can sign in
- [ ] Table tiles show Free vs. Occupied correctly based on live dine-in
      orders
- [ ] Active dine-in orders list updates in real time; "Mark Served" works
      once an order is `ready`
- [ ] Today's reservations list confirm/seat/no-show actions update
      Firestore correctly

---

## 9. Things that still need your configuration

- [ ] Confirm the admin UID actually matches the account you create in step
      2.4, and create its `admin_users` bootstrap document (step 2.5)
- [ ] Real Instagram/Facebook URLs (none were provided — the footer icons
      link to `#` until you add them in Restaurant Settings)
- [ ] Real photography — every image is still a placeholder URL; swap them in
      via the admin dashboard's image URL fields once you have real photos
      hosted somewhere (any URL works — Firebase Storage, imgur, your own CMS)
- [ ] A real Google Review URL in Restaurant Settings (for the post-checkout
      prompt, the Reviews section, and the receipt QR)
- [ ] Deploy `firestore.rules` — the project is **not secure** until you do
- [ ] Decide on and configure tax/delivery fee if you charge either
- [ ] Add your real staff accounts (kitchen/waiter logins) per section 5
