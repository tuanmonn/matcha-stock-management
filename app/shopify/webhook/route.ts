import { sql } from '@/lib/db';
import { verifyWebhook } from '@/lib/shopify/client';
import { fetchOrder, importOrder, pushStockAfter } from '@/lib/shopify/sync';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const body = await req.text();
  const hookId = req.headers.get('x-shopify-webhook-id');
  if (!hookId || !verifyWebhook(body, req.headers.get('x-shopify-hmac-sha256'))) return new Response('Unauthorized', { status: 401 });
  const id = `shopify:${hookId}`;
  try {
    const [s] = await sql`select shopify_status from settings where id = 1`;
    if (s?.shopify_status !== 'connected') return new Response('ok');
    if ((await sql`select 1 from webhook_events where webhook_id = ${id}`).length) return new Response('ok');
    const order = JSON.parse(body) as { id?: number | string; admin_graphql_api_id?: string };
    const gid = order.admin_graphql_api_id ?? (order.id ? `gid://shopify/Order/${order.id}` : null);
    if (!gid) throw new Error(`${req.headers.get('x-shopify-topic')} without an order id`);
    // importOrder handles both topics: it records a paid order and removes the sales of a cancelled one.
    await importOrder(await fetchOrder(gid));
    await sql`insert into webhook_events (webhook_id) values (${id}) on conflict do nothing`;
    pushStockAfter();
    return new Response('ok');
  } catch (e) {
    console.error('Shopify webhook failed:', (e as Error).name);
    return new Response('Error', { status: 500 });
  }
}
