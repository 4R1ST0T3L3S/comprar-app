<div align="center">

<img src="public/icon.svg" alt="Comprar! APP Icon" width="76">

# Comprar! APP

**Real-time shared family grocery list PWA with automatic aisle sorting and full offline support.**

[Español](README.md) · **English**

[![Tests](https://github.com/4R1ST0T3L3S/comprar-app/actions/workflows/ci.yml/badge.svg)](https://github.com/4R1ST0T3L3S/comprar-app/actions/workflows/ci.yml)
[![Zero Dependencies](https://img.shields.io/badge/Dependencies-Zero-1e9e4a)](#architecture--files)
[![PWA Ready](https://img.shields.io/badge/PWA-iOS%20%26%20Android-0050aa)](#mobile-installation)
[![License: MIT](https://img.shields.io/badge/License-MIT-black.svg)](LICENSE)

</div>

<p align="center">
  <img src="docs/media/hero-en.png" alt="Comprar! APP overview in light and dark mode on iPhone" width="100%">
</p>

---

## Features

- **Automatic supermarket aisle sorting:** classifies items across 13 aisles (*Produce*, *Bakery*, *Meat*, *Seafood*, *Deli & Cheese*, *Dairy & Eggs*, *Pantry*, *Breakfast & Sweets*, *Frozen*, *Beverages*, *Cleaning & Home*, *Personal Care*, *Pets*, and *Other*), handling Spanish accents, plurals, and modifiers such as *congelado* (frozen) or *en lata* (canned).
- **Supermarket filter:** assign *Any*, *Mercadona*, *Lidl*, *Consum*, or *Día* and filter from the header menu; items without an assigned store remain visible across all filters.
- **Smart history & suggestions:** remembers previously purchased items (quantity, preferred store, and manual category overrides) sorted by frequency.
- **Duplicate detection:** prompts whether to add to the existing quantity or insert a separate item when an active entry already matches.
- **Animated check-off & 24 h cleanup:** checking an item animates it into the *Bought* section and automatically purges it after 24 hours. Long-pressing opens *Edit* or *Delete* (with *Undo*).
- **True offline-first sync:** stores the latest snapshot locally, queues additions/edits/deletions in a FIFO outbox, and replays them automatically when signal returns with client-generated ID deduplication.
- **Adaptive light & dark theme:** follows system appearance, handles iOS virtual keyboards (`visualViewport`), compact viewports, and Android back navigation.

---

## Screenshots

<p align="center">
  <img src="docs/media/screens-en.png" alt="Main screens of Comprar! APP" width="100%">
</p>

<details>
<summary>View individual screenshots</summary>

| Aisle List (Light) | Add Item | Store Filter | Aisle List (Dark) |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/lista-claro.png" alt="Aisle-grouped shopping list in light mode" width="210"> | <img src="docs/screenshots/anadir.png" alt="Add item bottom sheet with frequent suggestions" width="210"> | <img src="docs/screenshots/filtro.png" alt="Supermarket filter menu" width="210"> | <img src="docs/screenshots/lista-oscuro.png" alt="Shopping list in dark mode" width="210"> |

</details>

---

## Architecture & Files

```mermaid
flowchart LR
    PWA["Mobile PWA<br/>(HTML/CSS/JS + Service Worker)"] -->|RPC by #k= secret + WebSocket| SB["Supabase<br/>(PostgreSQL RLS + Realtime)"]
    PWA <-->|Offline fallback| LS["localStorage<br/>(FIFO Outbox + Cache)"]
    VERCEL["Vercel Static + Cron"] -->|Serves public/| PWA
    VERCEL -->|Daily GET 09:00 UTC| KEEPALIVE["api/keepalive.js"] --> SB
```

- **Vercel** serves static assets from [`public/`](public/) over HTTPS and runs the daily [`api/keepalive.js`](api/keepalive.js) cron job.
- **Supabase** persists lists and broadcasts snapshots over Realtime so every open phone updates instantly.
- [`public/index.html`](public/index.html), [`public/style.css`](public/style.css), [`public/app.js`](public/app.js): zero-dependency UI with draggable bottom sheet, keyboard viewport handling, and Supabase Realtime WebSocket client.
- [`public/categories.js`](public/categories.js): keyword-based automatic categorization engine and aisle ordering.
- [`public/sw.js`](public/sw.js) & [`public/manifest.webmanifest`](public/manifest.webmanifest): network-first Service Worker with a 1.5 s cache fallback timeout for instant opening inside stores.
- [`public/demo.js`](public/demo.js) & [`public/marco.html`](public/marco.html): serverless local demo mode and iPhone preview frame for desktop testing.
- [`supabase/schema.sql`](supabase/schema.sql): defines `items` and `products` tables with RLS enabled (no direct table policies) and exposes only four `security definer` RPCs (`list_get`, `item_add`, `item_edit`, `item_delete`) gated by the list's secret key (`#k=...`) and serialized via `pg_advisory_xact_lock(hashtext(p_key))`.
- [`api/keepalive.js`](api/keepalive.js) & [`vercel.json`](vercel.json): daily cron (`0 9 * * *`) reading an empty list to prevent Supabase free-tier auto-pause after 7 idle days.

---

## Security & Sync Model

- Clients never read or write tables directly; all mutations go through the four RPC functions using the shared list key (`#k=...` in the URL fragment).
- The project URL and publishable/anon key live at the top of [`public/app.js`](public/app.js) and [`api/keepalive.js`](api/keepalive.js); without a list's secret key they grant zero data access.
- Every mutation broadcasts the full snapshot on the `list:<key>` Realtime channel with a microsecond timestamp (`v`) so out-of-order deliveries are safely ignored.
- Supabase Realtime must allow public channels (*Realtime → Settings → Allow public access*, enabled by default) since phones connect without user accounts.

---

## Mobile Installation

- **Android (Chrome / Edge / Brave):** open the full shared link including `#k=...` and choose *Install app*.
- **iPhone (Safari):** standalone PWAs on iOS do not share storage with Safari; open the full `#k=...` link in Safari and tap **Share → Add to Home Screen**.
- Opening an installed app without a list key creates an isolated local list with a warning banner; opening a different link prompts whether to switch lists or stay on the current one.

---

## Local Development

```bash
npm start
```

Serves `public/` at `http://localhost:3000`.

**Serverless Demo Mode:** any `#k=` key starting with `demo-` (20–64 characters, e.g. `http://localhost:3000/#k=demo-lista-de-la-compra-01`) runs completely locally in `localStorage`. Open `marco.html#k=demo-lista-de-la-compra-01` for the desktop iPhone frame view.

---

## Deployment & Database

### Vercel Deployment

```bash
vercel deploy --prod
```

`vercel.json` serves `public/` directly without a build step. Whenever you update files in `public/`, bump `CACHE` in [`public/sw.js`](public/sw.js) so installed mobile clients refresh cleanly in the background.

### Supabase Schema Updates

`supabase/schema.sql` is safe to re-run without losing rows, though `create table if not exists` will not alter existing columns. For live migrations:

1. Back up data: `supabase db dump --data-only > backup.sql`.
2. Apply an idempotent migration block (`alter table ... add column if not exists`, updated constraints, etc.).
3. Run [`supabase/test.sql`](supabase/test.sql) in the Supabase SQL Editor (`ALL PASS`).
4. Deploy database changes before frontend changes to preserve backwards compatibility.

---

## Limits & Tests

- **300 items** max per list (`item_add`).
- **300 recent products** kept in suggestion history per list (`remember`).
- **200 lists** max in the database; inactive lists older than 90 days are pruned automatically when full.

```bash
npm test          # 50 automatic categorization test cases (test/cat-test.js)
npm run icons     # Regenerate icon-180/192/512.png from public/icon.svg
```

- [`supabase/test.sql`](supabase/test.sql): transactional SQL test suite verifying `product_key`, 24 h cleanup, idempotency, partial edits, invalid input rejection, cross-list isolation, and `anon` permissions (`ALL PASS`).

---

## License

Released under the [MIT License](LICENSE).
