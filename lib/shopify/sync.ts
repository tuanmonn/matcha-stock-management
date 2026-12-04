import { randomUUID } from 'node:crypto';
import { after } from 'next/server';
import { sql } from '@/lib/db';
import { clearExpiries, deleteSale } from '@/lib/data';
import { notifySafely, notifySale } from '@/lib/telegram';
import { gql, getAccessToken, shopifyConfigured } from '@/lib/shopify/client';
import { orderToSales, feesOf, tail, type ShopifyOrder, type ShopifyIssue } from '@/lib/shopify/map';

const DAY = 86_400_000;

async function settings() {
  const [s] = await sql`select shopify_status, shopify_connected_at from settings where id = 1`;
  return s as { shopify_status: string | null; shopify_connected_at: string | null };
}
const active = async () => shopifyConfigured() && (await settings()).shopify_status === 'connected';

const ORDER = `id processedAt cancelledAt currencyCode displayFinancialStatus
  lineItems(first: 50) { nodes { id title sku quantity originalUnitPriceSet { shopMoney { amount currencyCode } } discountAllocations { allocatedAmountSet { shopMoney { amount currencyCode } } } } }
  transactions { kind status fees { id type amount { amount currencyCode } } }`;

export async function fetchOrder(gid: string, f: typeof fetch = fetch): Promise<ShopifyOrder> {
  const r = await gql<{ order: ShopifyOrder | null }>(`query($id: ID!) { order(id: $id) { ${ORDER} } }`, { id: gid }, f);
  if (!r.order) throw new Error(`Shopify order ${gid} not found`);
  return r.order;
}

const upsertIssue = (i: ShopifyIssue) =>
  sql`insert into sync_issues (kind, ref, detail) values (${i.kind}, ${i.ref}, ${i.detail}) on conflict (kind, ref) do nothing`;

// A canceled order never left the shelf, so its sales are removed and the units go back to stock.
export async function cancelOrder(order: ShopifyOrder, f: typeof fetch = fetch): Promise<number> {
  const id = tail(order.id);
  const rows = await sql`select id, qty from sales where shopify_order_id = ${id}`;
  for (const r of rows) await deleteSale(r.id);
  if (rows.length) await notifySafely(`↩️ Shopify order ${id} canceled. ${rows.reduce((n, r) => n + r.qty, 0)} items returned to stock.`, f);
  return rows.length;
}

export async function importOrder(order: ShopifyOrder, f: typeof fetch = fetch): Promise<number> {
  if (order.cancelledAt) { await cancelOrder(order, f); return 0; }
  const s = await settings();
  const products = (await sql`select id, sku from products`) as { id: string; sku: string }[];
  const connectedAt = new Date(s.shopify_connected_at!);
  const { sales, issues } = orderToSales(order, new Map(products.map((p) => [p.sku, p.id])), connectedAt);
  const fees = feesOf(order, connectedAt);
  const res = await sql.transaction([
    ...sales.flatMap((x) => [
      sql`insert into sales (id, channel, sold_at, product_id, qty, unit_price, currency, shopify_order_id, shopify_line_id, discount)
        values (${x.id}, 'shopify', ${x.sold_at}, ${x.product_id}, ${x.qty}, ${x.unit_price}, 'USD', ${x.shopify_order_id}, ${x.shopify_line_id}, ${x.discount})
        on conflict (id) do nothing returning id`,
      sql`insert into stock_moves (product_id, qty_delta, kind, ref, at) values (${x.product_id}, ${-x.qty}, 'sale', ${x.id}, ${x.sold_at}) on conflict (kind, ref) do nothing`,
    ]),
    clearExpiries(),
    ...issues.map(upsertIssue),
    sql`update sync_issues set resolved_at = now() where kind = 'unknown_listing' and resolved_at is null and ref = any(${sales.map((x) => x.shopify_line_id)}::text[])`,
    // Fees can arrive after the sale, so they are stored on every read; fee_id keeps each once.
    ...fees.map((x) => sql`insert into shopify_fees (fee_id, order_id, at, amount, currency) values (${x.fee_id}, ${x.order_id}, ${x.at}, ${x.amount}, ${x.currency}) on conflict (fee_id) do nothing`),
  ]);
  // Each sale contributes two statements (sale insert, stock move); count the sale inserts that returned a row.
  const added = sales.filter((_, i) => res[i * 2].length > 0);
  if (added.length) await notifySale('Shopify', added, f);
  return added.length;
}

async function orders(query: string, f: typeof fetch): Promise<ShopifyOrder[]> {
  const out: ShopifyOrder[] = [];
  let cursor: string | null = null;
  do {
    const r: { orders: { nodes: ShopifyOrder[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } } = await gql(
      `query($q: String!, $after: String) { orders(first: 50, after: $after, query: $q) { nodes { ${ORDER} } pageInfo { hasNextPage endCursor } } }`, { q: query, after: cursor }, f);
    out.push(...r.orders.nodes);
    cursor = r.orders.pageInfo.hasNextPage ? r.orders.pageInfo.endCursor : null;
  } while (cursor);
  return out;
}

export async function catchUp(now: Date, f: typeof fetch = fetch): Promise<number> {
  const from = new Date(Math.max(now.getTime() - 7 * DAY, new Date((await settings()).shopify_connected_at!).getTime() - DAY)).toISOString();
  const all = [
    ...(await orders(`processed_at:>='${from}'`, f)),
    // Backstop for a missed ORDERS_CANCELLED webhook; importOrder removes the sales of a cancelled order.
    ...(await orders(`status:cancelled updated_at:>='${from}'`, f)),
  ];
  let n = 0;
  for (const o of all) n += await importOrder(o, f);
  return n;
}

export async function findLocation(f: typeof fetch = fetch): Promise<string> {
  const [s] = await sql`select shopify_location_id from settings where id = 1`;
  if (s?.shopify_location_id) return s.shopify_location_id;
  // shortcut: uses the first location (the query returns active ones only), fine while the shop has one; upgrade if it gets several.
  const r = await gql<{ locations: { nodes: { id: string }[] } }>('{ locations(first: 1) { nodes { id } } }', {}, f);
  const id = r.locations.nodes[0]?.id;
  if (!id) throw new Error('Shopify has no active location');
  await sql`update settings set shopify_location_id = ${id} where id = 1`;
  return id;
}

/** Sets Shopify's available quantity to the app's stock for every SKU both know. A no-op until Shopify is connected. */
export async function pushStock(f: typeof fetch = fetch): Promise<number> {
  if (!(await active())) return 0;
  const stock = new Map((await sql`select p.sku, coalesce(sum(m.qty_delta), 0)::int as stock from products p left join stock_moves m on m.product_id = p.id where p.active group by p.id`)
    .map((r) => [r.sku as string, Math.max(0, r.stock as number)]));
  // shortcut: reads the first 50 variants, enough for 5 SKUs; add paging if the catalog grows past that.
  const { productVariants } = await gql<{ productVariants: { nodes: { sku: string | null; inventoryItem: { id: string } }[] } }>('{ productVariants(first: 50) { nodes { sku inventoryItem { id } } } }', {}, f);
  const loc = await findLocation(f);
  const quantities = productVariants.nodes.flatMap((v) => (stock.has(v.sku?.trim() ?? '') ? [{ inventoryItemId: v.inventoryItem.id, locationId: loc, quantity: stock.get(v.sku!.trim())!, changeFromQuantity: null }] : []));
  const extra = productVariants.nodes.filter((v) => v.sku?.trim() && !stock.has(v.sku.trim()));
  const found = extra.map((v) => ({ ref: `shopify:${v.sku!.trim()}`, detail: `Shopify variant with SKU "${v.sku!.trim()}" has no product in the app, so its stock isn't set.` }));
  await sql.transaction([
    ...found.map((i) => sql`insert into sync_issues (kind, ref, detail) values ('mismatch', ${i.ref}, ${i.detail}) on conflict (kind, ref) do update set detail = excluded.detail, resolved_at = null`),
    sql`update sync_issues set resolved_at = now() where kind = 'mismatch' and ref like 'shopify:%' and resolved_at is null and ref <> all(${found.map((i) => i.ref)}::text[])`,
  ]);
  if (!quantities.length) return 0;
  // shortcut: absolute numbers, so a Shopify order landing mid-push is corrected by that order's own webhook push.
  const r = await gql<{ inventorySetQuantities: { userErrors: { message: string }[] } }>(
    `mutation($input: InventorySetQuantitiesInput!) { inventorySetQuantities(input: $input) @idempotent(key: "${randomUUID()}") { userErrors { message } } }`,
    { input: { name: 'available', reason: 'correction', referenceDocumentUri: `gid://lemon-umai-inventory/Sync/${new Date().toISOString()}`, quantities } }, f);
  const err = r.inventorySetQuantities.userErrors[0];
  if (err) throw new Error(`Shopify stock push: ${err.message}`);
  return quantities.length;
}

/** Schedules a stock push after the response. It never throws into the caller: a Shopify failure must not break an Etsy import or a page action. */
export function pushStockAfter(f: typeof fetch = fetch) {
  try {
    after(async () => { try { await pushStock(f); } catch (e) { console.error('Shopify stock push failed:', (e as Error).name); } });
  } catch { /* outside a request (tests, scripts): nothing to schedule */ }
}

const HOOKS = ['ORDERS_PAID', 'ORDERS_CANCELLED'];
export const webhookUri = () => new URL('/shopify/webhook', process.env.SHOPIFY_REDIRECT_URI).toString();

/** Subscribes the webhook for each topic, skipping ones already pointing at this address so a reconnect adds no duplicates. */
export async function subscribeWebhooks(uri: string, f: typeof fetch = fetch): Promise<void> {
  const r = await gql<{ webhookSubscriptions: { nodes: { topic: string; uri: string }[] } }>(
    '{ webhookSubscriptions(first: 50) { nodes { topic uri } } }', {}, f);
  for (const topic of HOOKS) {
    if (r.webhookSubscriptions.nodes.some((n) => n.topic === topic && n.uri === uri)) continue;
    const c = await gql<{ webhookSubscriptionCreate: { userErrors: { message: string }[] } }>(
      `mutation($uri: String!) { webhookSubscriptionCreate(topic: ${topic}, webhookSubscription: { uri: $uri, format: JSON }) { userErrors { message } } }`, { uri }, f);
    const err = c.webhookSubscriptionCreate.userErrors[0];
    if (err) throw new Error(`Shopify webhook ${topic}: ${err.message}`);
  }
}

/** Token, catch-up (which also stores late fees), then the stock push. Each step is recorded on its own so one failure doesn't stop the rest. */
export async function runShopifyDaily(now: Date, f: typeof fetch = fetch): Promise<string[]> {
  if (!shopifyConfigured()) return [];
  const status = (await settings()).shopify_status;
  if (status !== 'connected') return status === 'reconnect' ? ['Shopify access ended. Reconnect in Settings'] : [];
  const steps: [string, () => Promise<string>][] = [
    ['token', async () => { await getAccessToken(now, f); return 'ok'; }],
    ['catchUp', async () => `${await catchUp(now, f)} new sales`],
    ['pushStock', async () => `${await pushStock(f)} SKUs set`],
    // Retried daily: order webhooks need Shopify's protected customer data approval, which may come after connect.
    ['webhooks', async () => { await subscribeWebhooks(webhookUri(), f); return 'ok'; }],
  ];
  const lines: string[] = [];
  for (const [name, run] of steps) {
    const ref = `shopify ${name}`;
    try {
      lines.push(`Shopify ${name}: ${await run()}`);
      await sql`update sync_issues set resolved_at = now() where kind = 'shopify_error' and ref = ${ref} and resolved_at is null`;
    } catch (e) {
      const detail = `Shopify ${name}: ${(e as Error).message}. It will retry tomorrow, or press Sync now in Settings.`;
      lines.push(detail);
      await sql`insert into sync_issues (kind, ref, detail) values ('shopify_error', ${ref}, ${detail})
        on conflict (kind, ref) do update set detail = excluded.detail, resolved_at = null`;
    }
  }
  return lines;
}
