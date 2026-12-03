# Shopify sync (step 1 of 2): design and plan

Approved by the owner on 3 December 2026: two steps. Step 1 (this plan) connects the new Lemon Umai Shopify shop. Shopify orders come into the app, and the app pushes its stock count to Shopify. Step 2, later, pushes stock to Etsy (FR-07/08); Etsy stays read-only for now and is not touched here.

## Why

The owner wants one source of truth for stock and sales across Etsy, Shopify, the Texas store and Instagram. Shopify only counts its own sales, so it would oversell tins already sold elsewhere unless the app sets its count.

## Goals

- Each paid Shopify order becomes `sales` rows with channel `shopify`, plus `stock_moves`, the same way `importReceipt` handles an Etsy order. A cancelled order removes them, as `cancelReceipt` does.
- After any stock change on any channel, the app sets Shopify's `available` quantity for each SKU to the app's stock.
- Shopify Payments fees are counted as fees for the Shopify channel.
- Telegram messages, the Activity page, the dashboard channel card and the daily sync all include Shopify.

## Non-goals

- Refunds (stay in backlog FR-25, same as Etsy).
- Etsy stock push (step 2).
- Shopify subscription and app costs. The owner can track those later.
- Buyer-paid shipping and tax. Count item prices only, like Etsy.

## Anti-goals

- Never write to production data from tests. DB tests use the Neon `test` branch.
- A Shopify or Telegram failure must never block or roll back an Etsy import or a hand-entered sale.
- Never print secrets.

## Shopify API facts (checked on shopify.dev, 3 Dec 2026)

- **Admin GraphQL API version `2026-10`.** Endpoint `https://{shop}/admin/api/2026-10/graphql.json`, header `X-Shopify-Access-Token`.
- **App:** created by the owner in the Shopify Dev Dashboard. It is a non-public app created after 1 Dec 2026, so it **must use expiring offline tokens**.
- **OAuth authorization code grant:**
  - Authorize: `https://{shop}/admin/oauth/authorize?client_id&scope&redirect_uri&state`, with comma-separated scopes.
  - Callback: check `state`, then check `hmac`. The hmac is HMAC-SHA256, hex, keyed with the client secret, over the query params sorted by key and joined as `k=v&…` with `hmac` removed. Then check `shop` against `^[a-zA-Z0-9][a-zA-Z0-9\-]*\.myshopify\.com$`, and it must equal `SHOPIFY_SHOP`.
  - Exchange: `POST https://{shop}/admin/oauth/access_token`, form-encoded, with `client_id, client_secret, code, expiring=1`. The response has `access_token, expires_in (~3600), refresh_token, refresh_token_expires_in (~90 days), scope`.
  - Refresh: same URL, with `grant_type=refresh_token, refresh_token, client_id, client_secret`. Each refresh **rotates** the refresh token. A 401 `invalid_request` means the owner must reconnect. Use the same compare-and-set rule as `lib/etsy/client.ts` `getAccessToken`. The daily cron keeps the 90-day refresh token alive.
- **Scopes:** `read_orders,read_products,read_inventory,write_inventory,read_locations`.
- **Webhooks:**
  - Topics `ORDERS_PAID` and `ORDERS_CANCELLED`. Subscribe after connect with `webhookSubscriptionCreate(topic:, webhookSubscription:{uri})`. First list the existing ones, so a reconnect doesn't make duplicates.
  - Verify `X-Shopify-Hmac-Sha256`: base64 HMAC-SHA256 of the raw body, keyed with the client secret, compared in constant time.
  - Dedupe on `X-Shopify-Webhook-Id` (reuse the `webhook_events` table, prefixing ids with `shopify:`).
  - Answer within 5 s. Shopify retries 8 times over 4 hours.
- **Order payload (REST-style JSON):** `id`, `admin_graphql_api_id`, `processed_at`, `cancelled_at`, `currency`, `financial_status`, and `line_items[]` with `id, sku, quantity, price` (a string in dollars), `discount_allocations[].amount`.
  - Discount per line = the sum of its `discount_allocations` amounts. This covers order-level codes.
  - Prefer re-fetching the order by GraphQL in both the webhook and the catch-up, so there is one shape. That's the Etsy pattern (`fetchReceipt`). Use line items' `sku`, `quantity`, `originalUnitPriceSet.shopMoney`, `discountAllocations { allocatedAmountSet { shopMoney { amount } } }`, and the order's `processedAt`, `cancelledAt`, `currencyCode`, `displayFinancialStatus`.
- **Fees:** `order.transactions { kind status fees { id amount { amount currencyCode } type } }`. Fees exist only for Shopify Payments, and possibly not yet when `orders/paid` fires. The daily catch-up re-reads recent orders, so fees arrive late but arrive. Store each fee once, by fee id.
- **Inventory push:**
  - Lookup: `productVariants(first: 50) { nodes { sku inventoryItem { id } } }` (5 SKUs, no paging needed; add a shortcut comment) and `locations(first: 5) { nodes { id isActive } }`. Use the first active location, which is fine while the shop has one. Note the shortcut.
  - Write: `inventorySetQuantities(input: {name: "available", reason: "correction", referenceDocumentUri: "gid://lemon-umai-inventory/Sync/<iso time>", quantities: [{inventoryItemId, locationId, quantity, changeFromQuantity: null}]}) @idempotent(key: <uuid>)`. As of 2026-04, `changeFromQuantity` is required (null opts out), and so is `@idempotent`.
  - The app is the truth, so it sets absolute numbers for all known SKUs in one call. Negative app stock pushes 0.

## Design

Mirror `lib/etsy/` as `lib/shopify/`, and reuse the Etsy patterns exactly (token compare-and-set, `importReceipt` transaction shape, `notifySafely`, `sync_issues`, `sync_runs`).

- **Schema (`db/schema.sql`, additive, rerunnable):**
  - `sales.channel` adds `shopify`. Also `monthly_history.channel`.
  - `sales.shopify_order_id text`, `sales.shopify_line_id text unique`.
  - `settings.shopify_access_token, shopify_refresh_token, shopify_expires_at, shopify_status ('connected'|'reconnect'), shopify_connected_at, shopify_oauth_state, shopify_oauth_started_at, shopify_location_id`.
  - New table `shopify_fees (fee_id text pk, order_id text, at timestamptz, amount bigint /* cents, positive = cost */, currency text, recorded_at timestamptz default now())`.
- **Env:** `SHOPIFY_SHOP` (e.g. `lemon-umai-dev.myshopify.com`), `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET` and `SHOPIFY_REDIRECT_URI` (`https://lemon-umai-inventory.vercel.app/shopify/callback`). If they're unset, everything Shopify is a silent no-op, and Settings says "not set up".
- **`lib/shopify/client.ts`:** `authorizeUrl`, `verifyCallback`, `exchangeCode`, `getAccessToken` (compare-and-set), `gql<T>(query, vars)` (429 / THROTTLED: one wait and retry, like `etsyGet`), and `markConnected`.
- **`lib/shopify/map.ts` (pure, unit-tested):**
  - `orderToSales(order, bySku, connectedAt)` gives `{sales, issues}`. Use a deterministic sale id from `sha256('shopify-line:'+lineId)`, like `saleIdFor`. Prices are in cents.
  - Skip orders processed before `shopify_connected_at`.
  - An unknown SKU becomes an `unknown_listing` issue with ref = line id.
  - A non-USD order becomes an `etsy_error`-kind issue. Better: add an issue kind `shopify_error` to the check constraint.
  - `feesOf(order)`.
- **`lib/shopify/sync.ts`:**
  - `importOrder` and `cancelOrder`, the same as the Etsy versions, with Telegram "🛒 New Shopify sale" / "↩️ Shopify order … canceled".
  - `fetchOrder(gid)`.
  - `catchUp(now)` covers 7 days: paid orders by `processed_at:>=`, and cancelled ones by `updated_at:>=` with `status:cancelled`.
  - `pushStock()` reads app stock per SKU (sum of `stock_moves` for active products) and sets Shopify. Shopify SKUs not in the app become a `mismatch` issue.
  - `runShopifyDaily(now)`.
- **Routes:**
  - `app/shopify/callback/route.ts` follows the Etsy callback shape. It stores tokens, finds the location, subscribes webhooks to `new URL('/shopify/webhook', req.url)`, then marks connected.
  - `app/shopify/webhook/route.ts` follows the Etsy webhook shape. It handles paid and cancelled orders, then pushes stock.
  - Settings gets a Connect Shopify button and status, like Etsy's.
- **Stock push triggers.** Use `after()` from `next/server` so pages and webhooks don't wait.
  - Etsy `importReceipt` / `cancelReceipt`, when rows were added or removed.
  - The Shopify webhook.
  - Every server action in `app/[key]/actions.ts` that changes stock: sales, shipments, corrections, deletes and product saves.
  - The daily run.
  - Settings' Sync now.
  - Wrap every push in a try/catch that logs and never throws into the caller.
  - Add a shortcut comment: the push sets absolute numbers, so a Shopify order landing mid-push is corrected by that order's own webhook push.
- **Daily:** `/etsy/daily` (one cron on Hobby) also runs the Shopify daily (token refresh, catch-up, fees, push). Each part is in its own try/catch so one shop failing doesn't stop the other. It writes into the same `sync_runs.summary`.
- **Money:**
  - `lib/data.ts` loads `shopify_fees`.
  - `lib/report.ts` turns them into `CostLine`s of kind `fee`.
  - Add `channel?: Channel` to `CostLine`. Etsy ledger fees get `etsy`, Shopify fees get `shopify`.
  - `byChannel.etsy` takes Etsy fees only, and `byChannel.shopify` takes Shopify fees. The shop total takes all of them.
  - Check the dashboard `shared` line (`app/[key]/page.tsx:124`) and the channel cards.
- **Channel lists:** `lib/types.ts` `Channel`, `lib/forms.ts` `CHANNELS`, `lib/profit.ts`, `lib/activity.ts` `CHANNEL`, the dashboard cards, and the sales filter `<select>`.
  - Hand entry of Shopify sales is blocked while Shopify is connected, the same rule as `manualEtsyBlocked`. Generalise that one function.
  - The sale form doesn't offer Shopify.
  - The Activity page lists Shopify fees, like Etsy ledger rows.

## Tests (vitest, Neon test branch)

- `tests/shopify-map.test.ts` covers: order to sales (discount, cents, unknown SKU, before cut-off, non-USD), and fees.
- `tests/shopify-client.test.ts` covers: callback hmac (a known vector computed in the test), webhook hmac, and token refresh compare-and-set with a fake fetch, mirroring `etsy-client.test.ts`.
- `tests/shopify-sync.test.ts` covers: import is idempotent, cancel returns stock, and `pushStock` sends the right quantities with a fake fetch. Mirror `etsy-sync.test.ts`.
- `tests/profit.test.ts`: Shopify fees hit only the Shopify channel and the shop.

## Owner steps (theirs)

1. Shopify Dev Dashboard: create the app, set the redirect URL to `https://lemon-umai-inventory.vercel.app/shopify/callback`, and set the scopes above. Install it on `lemon-umai-dev` first.
2. Put `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET` and `SHOPIFY_SHOP` in `.env.local`. Claude moves them to Vercel without printing them.
3. Fix the 5 variant SKUs in Shopify to the app SKUs (`MKAOARASHI40`, `MKISUZU40`, `MKWAKO20`, `MKWAKO40`, `MKWAKATAKE100`), by re-importing the fixed `landing-page/shopify/products.csv` or editing them by hand.
4. Push, then merge, then press Connect Shopify in Settings.
5. **Do not place test orders on the dev store while it's connected to production**, because they would become real sales. Order import is proven by tests. At launch, reconnect to the real store (change `SHOPIFY_SHOP` and press Connect again).
