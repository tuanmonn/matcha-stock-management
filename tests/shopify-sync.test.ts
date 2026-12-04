import { describe, test, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { sameDatabase } from './db-guard';
import type { ShopifyOrder } from '@/lib/shopify/map';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const data = (d: unknown) => json(200, { data: d });
const money = (amount: string) => ({ amount, currencyCode: 'USD' });

describe.skipIf(!process.env.TEST_DATABASE_URL)('shopify sync', () => {
  let s: typeof import('@/lib/shopify/sync');
  let d: typeof import('@/lib/data');
  let sql: typeof import('@/lib/db').sql;
  let p: string;
  const now = new Date('2026-12-05T12:00:00Z');
  const connected = '2026-12-01T00:00:00Z';
  const order = (over: Partial<ShopifyOrder> = {}, fee = '0.74'): ShopifyOrder => ({
    id: 'gid://shopify/Order/500', processedAt: '2026-12-04T10:00:00Z', cancelledAt: null, currencyCode: 'USD', displayFinancialStatus: 'PAID',
    lineItems: { nodes: [{ id: 'gid://shopify/LineItem/71', title: 'Wako 20g', sku: 'M30', quantity: 2, originalUnitPriceSet: { shopMoney: money('14.00') }, discountAllocations: [] }] },
    transactions: [{ kind: 'SALE', status: 'SUCCESS', fees: [{ id: 'gid://shopify/OrderTransactionFee/9', type: 'PROCESSING', amount: money(fee) }] }],
    ...over,
  });

  beforeAll(async () => {
    for (const real of [process.env.DATABASE_URL, process.env.DATABASE_URL_UNPOOLED]) {
      if (sameDatabase(real, process.env.TEST_DATABASE_URL)) {
        throw new Error('TEST_DATABASE_URL points at the same database as DATABASE_URL (or DATABASE_URL_UNPOOLED); the shopify sync tests refuse to run.');
      }
    }
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
    process.env.SHOPIFY_SHOP = 'lemon-test.myshopify.com'; process.env.SHOPIFY_CLIENT_ID = 'cid'; process.env.SHOPIFY_CLIENT_SECRET = 'sec';
    process.env.SHOPIFY_REDIRECT_URI = 'https://example.test/shopify/callback';
    s = await import('@/lib/shopify/sync');
    d = await import('@/lib/data');
    sql = (await import('@/lib/db')).sql;
  });
  afterAll(async () => {
    await sql`update settings set shopify_status = null, shopify_access_token = null, shopify_refresh_token = null, shopify_connected_at = null, shopify_location_id = null where id = 1`;
  });

  beforeEach(async () => {
    await sql`truncate sales, stock_moves, shipment_lines, shipments, expiry_dates, shopify_fees, sync_issues, sync_runs, products cascade`;
    await sql`update settings set etsy_status = null, shopify_connected_at = ${connected}, shopify_status = 'connected', shopify_access_token = 'at', shopify_refresh_token = 'rt', shopify_expires_at = '2030-01-01T00:00:00Z', shopify_location_id = 'gid://shopify/Location/1' where id = 1`;
    p = await d.saveProduct({ sku: 'M30', name: 'Matcha 30g', grams: 30, packaging: 'bag', store_price: 1400, details: '', etsy_listing_id: null, low_stock_at: 3 });
    await d.saveShipment({ paid_by: 'my', freight_paid_by: 'my', received_on: '2026-11-01', freight_amount: 0, freight_currency: 'USD', note: '', lines: [{ product_id: p, units: 10, vendor_amount: 1000, vendor_currency: 'USD', expiry_date: '2027-03-31' }] });
  });

  const stock = async () => Number((await sql`select sum(qty_delta) as n from stock_moves where product_id = ${p}`)[0].n);

  test('importOrder twice records one sale, one stock move and one fee', async () => {
    expect(await s.importOrder(order())).toBe(1);
    expect(await s.importOrder(order())).toBe(0);
    expect(await sql`select 1 from sales where channel = 'shopify'`).toHaveLength(1);
    expect(await sql`select 1 from stock_moves where kind = 'sale'`).toHaveLength(1);
    expect(await stock()).toBe(8);
    expect((await sql`select order_id, amount::int as amount from shopify_fees`)).toEqual([{ order_id: '500', amount: 74 }]);
  });

  test('a fee that arrives on a later read is stored then', async () => {
    await s.importOrder(order({ transactions: [] }));
    expect(await sql`select 1 from shopify_fees`).toHaveLength(0);
    await s.importOrder(order());
    expect(await sql`select 1 from shopify_fees`).toHaveLength(1);
  });

  test('a cancelled order removes its sales, returns stock, and is not imported again', async () => {
    await s.importOrder(order());
    expect(await stock()).toBe(8);
    const cancelled = order({ cancelledAt: '2026-12-04T12:00:00Z' });
    expect(await s.importOrder(cancelled)).toBe(0);
    expect(await stock()).toBe(10);
    expect(await sql`select 1 from sales`).toHaveLength(0);
    expect(await s.importOrder(cancelled)).toBe(0);
    expect(await stock()).toBe(10);
  });

  test('an unknown SKU becomes an issue, resolved once the SKU exists', async () => {
    const o = order({}, '0');
    o.lineItems.nodes[0].sku = 'NEW';
    expect(await s.importOrder(o)).toBe(0);
    expect((await sql`select resolved_at from sync_issues where kind = 'unknown_listing' and ref = '71'`)[0].resolved_at).toBeNull();
    await sql`update products set sku = 'NEW'`;
    expect(await s.importOrder(o)).toBe(1);
    expect((await sql`select resolved_at from sync_issues where kind = 'unknown_listing' and ref = '71'`)[0].resolved_at).not.toBeNull();
  });

  describe('telegram', () => {
    const sent: string[] = [];
    const tg = (status = 200) => (async (url: string, init?: RequestInit) => {
      if (String(url).endsWith('/sendMessage')) sent.push(JSON.parse(String(init?.body)).text);
      return json(status, { ok: status === 200 });
    }) as unknown as typeof fetch;
    beforeEach(async () => { sent.length = 0; process.env.TELEGRAM_BOT_TOKEN = 'test-token'; await sql`update settings set telegram_chat_id = '42' where id = 1`; });
    afterAll(async () => { delete process.env.TELEGRAM_BOT_TOKEN; await sql`update settings set telegram_chat_id = null where id = 1`; });

    test('a new sale sends one message, a repeat sends none', async () => {
      await s.importOrder(order(), tg());
      await s.importOrder(order(), tg());
      expect(sent).toEqual(['🛒 New Shopify sale\n2 × Matcha 30g at $14.00\nTotal $28.00\nStock left: Matcha 30g 8']);
    });
    test('a cancelled order sends one message', async () => {
      await s.importOrder(order(), tg());
      await s.importOrder(order({ cancelledAt: '2026-12-04T12:00:00Z' }), tg());
      expect(sent[1]).toBe('↩️ Shopify order 500 canceled. 2 items returned to stock.');
    });
    test('a failing Telegram call does not break the import', async () => {
      expect(await s.importOrder(order(), tg(500))).toBe(1);
      expect(await sql`select 1 from sales`).toHaveLength(1);
    });
  });

  test('fetchOrder reads one order by id', async () => {
    let body: { variables: { id: string } } | undefined;
    const f = (async (_u: string, init: RequestInit) => { body = JSON.parse(String(init.body)); return data({ order: order() }); }) as unknown as typeof fetch;
    expect((await s.fetchOrder('gid://shopify/Order/500', f)).id).toBe('gid://shopify/Order/500');
    expect(body!.variables.id).toBe('gid://shopify/Order/500');
    await expect(s.fetchOrder('x', (async () => data({ order: null })) as unknown as typeof fetch)).rejects.toThrow('not found');
  });

  test('catchUp reads paid orders and cancelled orders from the window and imports them', async () => {
    const queries: string[] = [];
    const f = (async (_u: string, init: RequestInit) => {
      const v = JSON.parse(String(init.body)).variables as { q: string; after: string | null };
      queries.push(v.q);
      return data({ orders: { nodes: v.q.startsWith('processed_at') ? [order()] : [], pageInfo: { hasNextPage: false, endCursor: null } } });
    }) as unknown as typeof fetch;
    expect(await s.catchUp(now, f)).toBe(1);
    expect(queries).toEqual(["processed_at:>='2026-11-30T00:00:00.000Z'", "status:cancelled updated_at:>='2026-11-30T00:00:00.000Z'"]);
  });

  test('catchUp follows pages', async () => {
    let calls = 0;
    const f = (async () => {
      calls++;
      return data({ orders: { nodes: [], pageInfo: { hasNextPage: calls === 1, endCursor: 'c1' } } });
    }) as unknown as typeof fetch;
    await s.catchUp(now, f);
    expect(calls).toBe(3);
  });

  describe('pushStock', () => {
    const variants = [
      { sku: 'M30', inventoryItem: { id: 'gid://shopify/InventoryItem/1' } },
      { sku: 'STRAY', inventoryItem: { id: 'gid://shopify/InventoryItem/2' } },
    ];
    const shopify = (calls: { query: string; variables: Record<string, unknown> }[], userErrors: { message: string }[] = []) => (async (_u: string, init: RequestInit) => {
      const b = JSON.parse(String(init.body)) as { query: string; variables: Record<string, unknown> };
      calls.push(b);
      return b.query.includes('inventorySetQuantities') ? data({ inventorySetQuantities: { userErrors } }) : data({ productVariants: { nodes: variants } });
    }) as unknown as typeof fetch;

    test('sets the app stock for known SKUs in one absolute call and flags a stray Shopify SKU', async () => {
      const calls: { query: string; variables: Record<string, unknown> }[] = [];
      expect(await s.pushStock(shopify(calls))).toBe(1);
      const m = calls.find((c) => c.query.includes('inventorySetQuantities'))!;
      const input = m.variables.input as { name: string; reason: string; referenceDocumentUri: string; quantities: unknown[] };
      expect(input).toMatchObject({ name: 'available', reason: 'correction' });
      expect(input.referenceDocumentUri).toMatch(/^gid:\/\/lemon-umai-inventory\/Sync\/20/);
      expect(input.quantities).toEqual([{ inventoryItemId: 'gid://shopify/InventoryItem/1', locationId: 'gid://shopify/Location/1', quantity: 10, changeFromQuantity: null }]);
      expect(m.query).toMatch(/@idempotent\(key: "[0-9a-f-]{36}"\)/);
      expect((await sql`select ref, detail, resolved_at from sync_issues where kind = 'mismatch'`)[0]).toMatchObject({ ref: 'shopify:STRAY', resolved_at: null });
    });

    test('negative app stock pushes 0, and a fixed stray SKU resolves', async () => {
      await d.saveCorrection({ product_id: p, delta: -15, reason: 'test' }, now);
      const calls: { query: string; variables: Record<string, unknown> }[] = [];
      await s.pushStock(shopify(calls));
      expect(((calls.at(-1)!.variables.input as { quantities: { quantity: number }[] }).quantities)[0].quantity).toBe(0);
      variants.pop();
      try {
        await s.pushStock(shopify([]));
        expect((await sql`select resolved_at from sync_issues where ref = 'shopify:STRAY'`)[0].resolved_at).not.toBeNull();
      } finally { variants.push({ sku: 'STRAY', inventoryItem: { id: 'gid://shopify/InventoryItem/2' } }); }
    });

    test('looks up and saves the first active location when none is stored', async () => {
      await sql`update settings set shopify_location_id = null where id = 1`;
      const f = (async (_u: string, init: RequestInit) => {
        const b = JSON.parse(String(init.body)) as { query: string };
        if (b.query.includes('locations')) return data({ locations: { nodes: [{ id: 'gid://shopify/Location/8' }] } });
        return b.query.includes('inventorySetQuantities') ? data({ inventorySetQuantities: { userErrors: [] } }) : data({ productVariants: { nodes: variants } });
      }) as unknown as typeof fetch;
      await s.pushStock(f);
      expect((await sql`select shopify_location_id from settings where id = 1`)[0].shopify_location_id).toBe('gid://shopify/Location/8');
    });

    test('Shopify userErrors throw', async () => {
      await expect(s.pushStock(shopify([], [{ message: 'item not stocked' }]))).rejects.toThrow('item not stocked');
    });

    test('does nothing when not connected or not set up', async () => {
      const never = (async () => { throw new Error('no fetch expected'); }) as unknown as typeof fetch;
      await sql`update settings set shopify_status = 'reconnect' where id = 1`;
      expect(await s.pushStock(never)).toBe(0);
      await sql`update settings set shopify_status = 'connected' where id = 1`;
      const shop = process.env.SHOPIFY_SHOP; delete process.env.SHOPIFY_SHOP;
      try { expect(await s.pushStock(never)).toBe(0); } finally { process.env.SHOPIFY_SHOP = shop; }
    });

    test('pushStockAfter never throws, even outside a request', () => {
      expect(() => s.pushStockAfter((async () => { throw new Error('boom'); }) as unknown as typeof fetch)).not.toThrow();
    });
  });

  test('subscribeWebhooks creates only the missing topics', async () => {
    const uri = 'https://example.test/shopify/webhook';
    const created: string[] = [];
    const f = (async (_u: string, init: RequestInit) => {
      const b = JSON.parse(String(init.body)) as { query: string; variables: { uri?: string } };
      // Shopify types WebhookSubscriptionInput.uri as String; a URL! variable is refused (seen live).
      if (b.query.includes('webhookSubscriptionCreate')) { expect(b.query).toContain('$uri: String!'); created.push(/topic: (\w+)/.exec(b.query)![1] + ' ' + b.variables.uri); return data({ webhookSubscriptionCreate: { userErrors: [] } }); }
      return data({ webhookSubscriptions: { nodes: [{ topic: 'ORDERS_PAID', uri }, { topic: 'ORDERS_CANCELLED', uri: 'https://old.test/x' }] } });
    }) as unknown as typeof fetch;
    await s.subscribeWebhooks(uri, f);
    expect(created).toEqual([`ORDERS_CANCELLED ${uri}`]);
  });

  describe('daily', () => {
    const goodShopify = (async (_u: string, init: RequestInit) => {
      const b = JSON.parse(String(init.body)) as { query: string };
      if (b.query.includes('orders(')) return data({ orders: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } } });
      if (b.query.includes('webhookSubscriptionCreate')) return data({ webhookSubscriptionCreate: { userErrors: [] } });
      if (b.query.includes('webhookSubscriptions')) return data({ webhookSubscriptions: { nodes: [] } });
      return b.query.includes('inventorySetQuantities') ? data({ inventorySetQuantities: { userErrors: [] } }) : data({ productVariants: { nodes: [{ sku: 'M30', inventoryItem: { id: 'i1' } }] } });
    }) as unknown as typeof fetch;

    test('runShopifyDaily records a failing step and still runs the rest', async () => {
      const f = (async (_u: string, init: RequestInit) => {
        const b = JSON.parse(String(init.body)) as { query: string };
        return b.query.includes('orders(') ? json(500, {}) : goodShopify(_u, init);
      }) as unknown as typeof fetch;
      const lines = await s.runShopifyDaily(now, f);
      expect(lines).toEqual(['Shopify token: ok', 'Shopify catchUp: Shopify 500 on graphql. It will retry tomorrow, or press Sync now in Settings.', 'Shopify pushStock: 1 SKUs set', 'Shopify webhooks: ok']);
      expect(await sql`select 1 from sync_issues where kind = 'shopify_error' and ref = 'shopify catchUp' and resolved_at is null`).toHaveLength(1);
      await s.runShopifyDaily(now, goodShopify);
      expect(await sql`select 1 from sync_issues where kind = 'shopify_error' and resolved_at is null`).toHaveLength(0);
    });

    test('runShopifyDaily is silent when not set up or never connected', async () => {
      await sql`update settings set shopify_status = null where id = 1`;
      expect(await s.runShopifyDaily(now, goodShopify)).toEqual([]);
    });

    test('runDaily with Etsy off still runs Shopify and saves one run', async () => {
      const e = await import('@/lib/etsy/sync');
      const lines = await e.runDaily(now, goodShopify);
      expect(lines[0]).toBe('Etsy not connected');
      expect(lines).toContain('Shopify token: ok');
      expect((await sql`select summary from sync_runs`)[0].summary).toContain('Shopify pushStock: 1 SKUs set');
    });

    test('a Shopify failure does not stop the Etsy part of the daily run', async () => {
      await sql`update settings set etsy_shop_id = '123', etsy_connected_at = '2026-10-01T00:00:00Z', etsy_status = 'connected', etsy_access_token = 'at', etsy_refresh_token = 'rt', etsy_expires_at = ${new Date(Date.now() + 3600_000).toISOString()} where id = 1`;
      try {
        const e = await import('@/lib/etsy/sync');
        const f = (async (u: string, init: RequestInit) => {
          if (String(u).includes('myshopify.com')) return json(500, {});
          return json(200, { count: 0, results: [] });
        }) as unknown as typeof fetch;
        const lines = await e.runDaily(now, f);
        expect(lines.filter((l) => l.startsWith('Shopify')).every((l) => l.includes('Shopify 500') || l === 'Shopify token: ok')).toBe(true);
        expect(lines.slice(0, 4).map((l) => l.split(':')[0])).toEqual(['token', 'catchUp', 'importLedger', 'checkMismatches']);
        expect(lines[1]).toBe('catchUp: 0 new sales');
      } finally {
        await sql`update settings set etsy_status = null, etsy_access_token = null, etsy_refresh_token = null where id = 1`;
      }
    });
  });
});
