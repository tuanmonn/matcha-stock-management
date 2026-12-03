import { describe, test, expect, beforeAll, beforeEach } from 'vitest';
import { createHmac } from 'node:crypto';
import { sameDatabase } from './db-guard';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const SECRET = 'shpss_secret';

let c: typeof import('@/lib/shopify/client');
let sql: typeof import('@/lib/db').sql;

beforeAll(async () => {
  if (process.env.TEST_DATABASE_URL) {
    for (const real of [process.env.DATABASE_URL, process.env.DATABASE_URL_UNPOOLED]) {
      if (sameDatabase(real, process.env.TEST_DATABASE_URL)) {
        throw new Error('TEST_DATABASE_URL points at the same database as DATABASE_URL (or DATABASE_URL_UNPOOLED); the shopify tests refuse to run.');
      }
    }
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  } else process.env.DATABASE_URL = 'postgres://u:p@localhost/none';
  process.env.SHOPIFY_SHOP = 'lemon-test.myshopify.com'; process.env.SHOPIFY_CLIENT_ID = 'cid'; process.env.SHOPIFY_CLIENT_SECRET = SECRET;
  process.env.SHOPIFY_REDIRECT_URI = 'https://example.test/shopify/callback';
  c = await import('@/lib/shopify/client');
  sql = (await import('@/lib/db')).sql;
});

describe('shopify client (pure)', () => {
  const sign = (params: Record<string, string>) => {
    const msg = Object.keys(params).sort().map((k) => `${k}=${params[k]}`).join('&');
    return new URLSearchParams({ ...params, hmac: createHmac('sha256', SECRET).update(msg).digest('hex') });
  };
  const base = { code: 'abc', host: 'bGVtb24', shop: 'lemon-test.myshopify.com', state: 'st', timestamp: '1700000000' };

  test('verifyCallback accepts a correctly signed query', () => expect(c.verifyCallback(sign(base))).toBe(true));
  test('verifyCallback rejects a tampered param, a missing hmac and a wrong signature', () => {
    const q = sign(base); q.set('code', 'evil');
    expect(c.verifyCallback(q)).toBe(false);
    expect(c.verifyCallback(new URLSearchParams(base))).toBe(false);
    const w = sign(base); w.set('hmac', 'a'.repeat(64));
    expect(c.verifyCallback(w)).toBe(false);
  });
  test('verifyCallback rejects another shop even when signed, and a bad shop name', () => {
    expect(c.verifyCallback(sign({ ...base, shop: 'other.myshopify.com' }))).toBe(false);
    expect(c.verifyCallback(sign({ ...base, shop: 'lemon-test.evil.com' }))).toBe(false);
  });

  test('verifyWebhook checks the base64 HMAC of the raw body', () => {
    const body = '{"id":1}';
    const good = createHmac('sha256', SECRET).update(body).digest('base64');
    expect(c.verifyWebhook(body, good)).toBe(true);
    expect(c.verifyWebhook(body + ' ', good)).toBe(false);
    expect(c.verifyWebhook(body, null)).toBe(false);
    expect(c.verifyWebhook(body, 'short')).toBe(false);
  });

  test('authorizeUrl carries the scopes, redirect and state', () => {
    const u = new URL(c.authorizeUrl('st'));
    expect(u.origin + u.pathname).toBe('https://lemon-test.myshopify.com/admin/oauth/authorize');
    expect(u.searchParams.get('scope')).toBe('read_orders,read_products,read_inventory,write_inventory,read_locations');
    expect(u.searchParams.get('client_id')).toBe('cid');
    expect(u.searchParams.get('redirect_uri')).toBe('https://example.test/shopify/callback');
    expect(u.searchParams.get('state')).toBe('st');
  });

  test('exchangeCode asks for an expiring token', async () => {
    let body = ''; let url = '';
    const f = (async (u: string, init: RequestInit) => { url = u; body = String(init.body); return json(200, { access_token: 'a', refresh_token: 'r', expires_in: 3600 }); }) as unknown as typeof fetch;
    await c.exchangeCode('the-code', f);
    expect(url).toBe('https://lemon-test.myshopify.com/admin/oauth/access_token');
    const p = new URLSearchParams(body);
    expect(p.get('code')).toBe('the-code'); expect(p.get('expiring')).toBe('1'); expect(p.get('client_secret')).toBe(SECRET);
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)('shopify client (database)', () => {
  const now = new Date('2026-12-05T12:00:00Z');
  const setTokens = (access: string, refresh: string, expires: Date) =>
    sql`update settings set shopify_access_token = ${access}, shopify_refresh_token = ${refresh}, shopify_expires_at = ${expires.toISOString()}, shopify_status = 'connected' where id = 1`;
  const row = async () => (await sql`select shopify_access_token, shopify_refresh_token, shopify_expires_at, shopify_status from settings where id = 1`)[0];

  beforeEach(async () => {
    await sql`update settings set shopify_access_token = null, shopify_refresh_token = null, shopify_expires_at = null, shopify_connected_at = null, shopify_status = null, shopify_oauth_state = null, shopify_oauth_started_at = null, shopify_location_id = null where id = 1`;
  });

  test('gql sends the token header, the version and the query', async () => {
    await setTokens('shpat_live', 'r1', new Date(Date.now() + 3600_000));
    let seen: { url: string; headers: Headers; body: string } | undefined;
    const f = (async (url: string, init: RequestInit) => { seen = { url, headers: new Headers(init.headers), body: String(init.body) }; return json(200, { data: { ok: 1 } }); }) as unknown as typeof fetch;
    expect(await c.gql('{ shop { name } }', { a: 1 }, f)).toEqual({ ok: 1 });
    expect(seen!.url).toBe('https://lemon-test.myshopify.com/admin/api/2026-10/graphql.json');
    expect(seen!.headers.get('x-shopify-access-token')).toBe('shpat_live');
    expect(JSON.parse(seen!.body)).toEqual({ query: '{ shop { name } }', variables: { a: 1 } });
  });

  test('gql retries once when throttled, then throws', async () => {
    await setTokens('shpat_live', 'r1', new Date(Date.now() + 3600_000));
    let calls = 0;
    const f = (async () => { calls++; return new Response('', { status: 429, headers: { 'retry-after': '0' } }); }) as unknown as typeof fetch;
    await expect(c.gql('{ x }', {}, f)).rejects.toMatchObject({ name: 'ShopifyError', status: 429 });
    expect(calls).toBe(2);
  });

  test('gql throws on GraphQL errors', async () => {
    await setTokens('shpat_live', 'r1', new Date(Date.now() + 3600_000));
    const f = (async () => json(200, { errors: [{ message: 'bad field' }] })) as unknown as typeof fetch;
    await expect(c.gql('{ x }', {}, f)).rejects.toThrow('bad field');
  });

  test('refreshes under 60 seconds left and saves the rotated refresh token', async () => {
    await setTokens('old', 'r-old', new Date(now.getTime() + 30_000));
    let body = '';
    const f = (async (_u: string, init: RequestInit) => { body = String(init.body); return json(200, { access_token: 'new', refresh_token: 'r-new', expires_in: 3600 }); }) as unknown as typeof fetch;
    expect(await c.getAccessToken(now, f)).toBe('new');
    const p = new URLSearchParams(body);
    expect(p.get('grant_type')).toBe('refresh_token'); expect(p.get('refresh_token')).toBe('r-old');
    const r = await row();
    expect(r.shopify_access_token).toBe('new'); expect(r.shopify_refresh_token).toBe('r-new');
    expect(new Date(r.shopify_expires_at).getTime()).toBe(now.getTime() + 3600_000);
  });

  test('returns the stored token while 60 seconds or more are left', async () => {
    await setTokens('keep', 'r1', new Date(now.getTime() + 60_000));
    expect(await c.getAccessToken(now, (async () => { throw new Error('no fetch expected'); }) as unknown as typeof fetch)).toBe('keep');
  });

  test('concurrent refresh reuses the saved token', async () => {
    await setTokens('old', 'r-old', new Date(now.getTime() + 10_000));
    const f = (async () => {
      await setTokens('winner', 'r-winner', new Date(now.getTime() + 3600_000));
      return json(200, { access_token: 'loser', refresh_token: 'r-loser', expires_in: 3600 });
    }) as unknown as typeof fetch;
    expect(await c.getAccessToken(now, f)).toBe('winner');
    expect((await row()).shopify_refresh_token).toBe('r-winner');
  });

  test('a 401 marks reconnect', async () => {
    await setTokens('old', 'r-old', new Date(now.getTime() + 10_000));
    const f = (async () => json(401, { error: 'invalid_request' })) as unknown as typeof fetch;
    await expect(c.getAccessToken(now, f)).rejects.toBeInstanceOf(c.ShopifyAuthError);
    expect((await row()).shopify_status).toBe('reconnect');
  });

  test('a 401 after another process refreshed keeps connected', async () => {
    await setTokens('old', 'r-old', new Date(now.getTime() + 10_000));
    const f = (async () => {
      await setTokens('winner', 'r-winner', new Date(now.getTime() + 3600_000));
      return json(401, { error: 'invalid_request' });
    }) as unknown as typeof fetch;
    expect(await c.getAccessToken(now, f)).toBe('winner');
    expect((await row()).shopify_status).toBe('connected');
  });

  describe('markConnected', () => {
    const state = async () => (await sql`select shopify_status, shopify_connected_at from settings where id = 1`)[0];
    test('first connect gets a fresh cut-off', async () => {
      await c.markConnected();
      const r = await state();
      expect(r.shopify_status).toBe('connected');
      expect(Date.now() - new Date(r.shopify_connected_at).getTime()).toBeLessThan(60_000);
    });
    test('reconnect while connected keeps the date', async () => {
      await sql`update settings set shopify_status = 'connected', shopify_connected_at = '2026-01-01T00:00:00Z' where id = 1`;
      await c.markConnected();
      expect(new Date((await state()).shopify_connected_at).toISOString()).toBe('2026-01-01T00:00:00.000Z');
    });
  });
});
