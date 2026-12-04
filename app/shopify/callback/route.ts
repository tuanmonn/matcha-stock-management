import { timingSafeEqual } from 'node:crypto';
import { sql } from '@/lib/db';
import { exchangeCode, markConnected, verifyCallback } from '@/lib/shopify/client';
import { findLocation, subscribeWebhooks, webhookUri } from '@/lib/shopify/sync';

export const dynamic = 'force-dynamic';

const notFound = () => new Response('Not found', { status: 404 });

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const state = q.get('state');
  const code = q.get('code');
  const [s] = await sql`select shopify_oauth_state, shopify_oauth_started_at from settings where id = 1`;
  const stored = s?.shopify_oauth_state as string | null | undefined;
  if (q.has('error') || !state || !code || !stored || !s.shopify_oauth_started_at) return notFound();
  if (state.length !== stored.length || !timingSafeEqual(Buffer.from(state), Buffer.from(stored))) return notFound();
  if (Date.now() - new Date(s.shopify_oauth_started_at).getTime() > 10 * 60_000) return notFound();
  if (!verifyCallback(q)) return notFound();

  try {
    const t = await exchangeCode(code);
    const expires = new Date(Date.now() + t.expires_in * 1000).toISOString();
    // Saved first: gql reads the new access token from settings. State is cleared now so the code is one-time.
    // The location is looked up again, since the shop may have changed. Status stays as it was until everything below worked.
    await sql`update settings set shopify_access_token = ${t.access_token}, shopify_refresh_token = ${t.refresh_token}, shopify_expires_at = ${expires},
      shopify_location_id = null, shopify_oauth_state = null, shopify_oauth_started_at = null where id = 1`;
    await findLocation();
    try { await subscribeWebhooks(webhookUri()); } catch (e) {
      // Not fatal: the daily sync imports orders anyway and retries the webhooks (same ref, so success resolves this).
      const detail = `Shopify webhooks: ${(e as Error).message}. It will retry tomorrow, or press Sync now in Settings.`;
      await sql`insert into sync_issues (kind, ref, detail) values ('shopify_error', 'shopify webhooks', ${detail}) on conflict (kind, ref) do update set detail = excluded.detail, resolved_at = null`;
    }
    await markConnected();
    return Response.redirect(new URL(`/${process.env.APP_KEY}/settings`, req.url), 303);
  } catch (e) {
    console.error('Shopify connect failed:', (e as Error).name);
    return new Response("Couldn't connect to Shopify. Go back to Settings and try again.", { status: 500 });
  }
}
