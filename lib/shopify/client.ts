import { createHmac, timingSafeEqual } from 'node:crypto';
import { sql } from '@/lib/db';

const API_VERSION = '2026-10';
const SCOPES = 'read_orders,read_products,read_inventory,write_inventory,read_locations';
const SHOP_RE = /^[a-zA-Z0-9][a-zA-Z0-9-]*\.myshopify\.com$/;

export class ShopifyError extends Error {
  constructor(public status: number, what: string) { super(`Shopify ${status} on ${what}`); this.name = 'ShopifyError'; }
}
export class ShopifyAuthError extends Error { constructor(m = 'Shopify needs to be reconnected') { super(m); this.name = 'ShopifyAuthError'; } }

/** Everything Shopify is a silent no-op until all four env vars exist. */
export const shopifyConfigured = () =>
  !!(process.env.SHOPIFY_SHOP && process.env.SHOPIFY_CLIENT_ID && process.env.SHOPIFY_CLIENT_SECRET && process.env.SHOPIFY_REDIRECT_URI);

export function authorizeUrl(state: string) {
  const q = new URLSearchParams({ client_id: process.env.SHOPIFY_CLIENT_ID!, scope: SCOPES, redirect_uri: process.env.SHOPIFY_REDIRECT_URI!, state });
  return `https://${process.env.SHOPIFY_SHOP}/admin/oauth/authorize?${q}`;
}

const same = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);

/** The callback query is signed by Shopify (hex HMAC over the sorted params without hmac), and must come from our own shop. */
export function verifyCallback(q: URLSearchParams, secret = process.env.SHOPIFY_CLIENT_SECRET): boolean {
  const hmac = q.get('hmac'); const shop = q.get('shop');
  if (!secret || !hmac || !shop || !SHOP_RE.test(shop) || shop !== process.env.SHOPIFY_SHOP) return false;
  const msg = [...q.entries()].filter(([k]) => k !== 'hmac').sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join('&');
  return same(Buffer.from(hmac), Buffer.from(createHmac('sha256', secret).update(msg).digest('hex')));
}

/** Webhook bodies are signed with a base64 HMAC of the raw body. */
export function verifyWebhook(rawBody: string, header: string | null, secret = process.env.SHOPIFY_CLIENT_SECRET): boolean {
  if (!secret || !header) return false;
  return same(Buffer.from(header), Buffer.from(createHmac('sha256', secret).update(rawBody).digest('base64')));
}

export type Tokens = { access_token: string; refresh_token: string; expires_in: number };

const tokenPost = (params: Record<string, string>, f: typeof fetch) =>
  f(`https://${process.env.SHOPIFY_SHOP}/admin/oauth/access_token`, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(10_000),
    body: new URLSearchParams({ client_id: process.env.SHOPIFY_CLIENT_ID!, client_secret: process.env.SHOPIFY_CLIENT_SECRET!, ...params }),
  });

export async function exchangeCode(code: string, f: typeof fetch = fetch): Promise<Tokens> {
  const r = await tokenPost({ code, expiring: '1' }, f);
  if (!r.ok) throw new ShopifyError(r.status, 'token');
  return r.json();
}

export async function getAccessToken(now: Date, f: typeof fetch = fetch): Promise<string> {
  const [s] = await sql`select shopify_access_token, shopify_refresh_token, shopify_expires_at from settings where id = 1`;
  if (!s?.shopify_refresh_token) throw new ShopifyAuthError();
  if (s.shopify_access_token && new Date(s.shopify_expires_at).getTime() - now.getTime() >= 60_000) return s.shopify_access_token;

  const r = await tokenPost({ grant_type: 'refresh_token', refresh_token: s.shopify_refresh_token }, f);
  if (r.status === 401 || (r.status === 400 && (await r.clone().json().catch(() => null))?.error === 'invalid_grant')) {
    // Only if our token is still the stored one; otherwise a concurrent refresh rotated it and the connection is fine.
    const marked = await sql`update settings set shopify_status = 'reconnect' where id = 1 and shopify_refresh_token = ${s.shopify_refresh_token} returning id`;
    if (marked.length) throw new ShopifyAuthError();
    return (await sql`select shopify_access_token from settings where id = 1`)[0].shopify_access_token;
  }
  if (!r.ok) throw new ShopifyError(r.status, 'token');
  const t: Tokens = await r.json();
  const expires = new Date(now.getTime() + t.expires_in * 1000).toISOString();
  // Compare-and-set on the old refresh token: refresh tokens are single-use, so only one process may save.
  const won = await sql`update settings set shopify_access_token = ${t.access_token}, shopify_refresh_token = ${t.refresh_token}, shopify_expires_at = ${expires}, shopify_status = 'connected'
    where id = 1 and shopify_refresh_token = ${s.shopify_refresh_token} returning id`;
  if (won.length) return t.access_token;
  const [cur] = await sql`select shopify_access_token from settings where id = 1`;
  return cur.shopify_access_token;
}

type GqlBody<T> = { data?: T; errors?: { message: string; extensions?: { code?: string } }[] };

export async function gql<T>(query: string, variables: Record<string, unknown> = {}, f: typeof fetch = fetch): Promise<T> {
  const go = async () => f(`https://${process.env.SHOPIFY_SHOP}/admin/api/${API_VERSION}/graphql.json`, {
    method: 'POST', signal: AbortSignal.timeout(10_000),
    headers: { 'content-type': 'application/json', 'x-shopify-access-token': await getAccessToken(new Date(), f) },
    body: JSON.stringify({ query, variables }),
  });
  const throttled = (r: Response, b: GqlBody<T> | null) => r.status === 429 || !!b?.errors?.some((e) => e.extensions?.code === 'THROTTLED');
  let r = await go();
  let body = (await r.json().catch(() => null)) as GqlBody<T> | null;
  if (throttled(r, body)) {
    await new Promise((res) => setTimeout(res, Math.min(Number(r.headers.get('retry-after')) || 1, 10) * 1000));
    r = await go();
    body = (await r.json().catch(() => null)) as GqlBody<T> | null;
  }
  if (!r.ok) throw new ShopifyError(r.status, 'graphql');
  if (body?.errors?.length || !body?.data) throw new ShopifyError(r.status, `graphql: ${body?.errors?.[0]?.message ?? 'no data'}`);
  return body.data;
}

/** Marks Shopify connected. The cut-off restarts on first connect and after a loss, and is kept when already connected. */
export async function markConnected() {
  await sql`update settings set shopify_connected_at = case when shopify_status = 'connected' then shopify_connected_at else now() end, shopify_status = 'connected' where id = 1`;
}
