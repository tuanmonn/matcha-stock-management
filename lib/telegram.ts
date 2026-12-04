import { sql } from '@/lib/db';
import { formatUsd } from '@/lib/money';

const api = (method: string) => `https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/${method}`;

async function post(method: string, body: object, f: typeof fetch) {
  const r = await f(api(method), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000) }); // a slow Telegram must not hold up the Etsy webhook
  if (!r.ok) throw new Error(`Telegram ${method} failed (${r.status})`);
  return r;
}

/** Silent no-op until the bot token and chat id both exist. */
export async function sendTelegram(text: string, f: typeof fetch = fetch): Promise<void> {
  if (!process.env.TELEGRAM_BOT_TOKEN) return;
  const [s] = await sql`select telegram_chat_id from settings where id = 1`;
  if (!s?.telegram_chat_id) return;
  await post('sendMessage', { chat_id: s.telegram_chat_id, text }, f);
}

/** A Telegram failure must never break or roll back an import. */
export async function notifySafely(text: string, f: typeof fetch = fetch): Promise<void> {
  try { await sendTelegram(text, f); } catch { console.error('Telegram failed'); }
}

/** One Telegram message for new sales; the shop name is Etsy or Shopify. */
export async function notifySale(shop: string, added: { product_id: string; qty: number; unit_price: number; discount: number }[], f: typeof fetch) {
  const ids = [...new Set(added.map((x) => x.product_id))];
  const rows = (await sql`select p.id, p.name, coalesce(sum(m.qty_delta), 0)::int as stock
    from products p left join stock_moves m on m.product_id = p.id where p.id = any(${ids}::uuid[]) group by p.id`) as { id: string; name: string; stock: number }[];
  const by = new Map(rows.map((r) => [r.id, r]));
  const discount = added.reduce((n, x) => n + x.discount, 0);
  const total = added.reduce((n, x) => n + x.qty * x.unit_price, 0) - discount;
  await notifySafely([
    `🛒 New ${shop} sale`,
    ...added.map((x) => `${x.qty} × ${by.get(x.product_id)!.name} at ${formatUsd(x.unit_price)}`),
    ...(discount ? [`Discount −${formatUsd(discount)}`] : []),
    `Total ${formatUsd(total)}`,
    `Stock left: ${rows.map((r) => `${r.name} ${r.stock}`).join(', ')}`,
  ].join('\n'), f);
}

/** Saves the chat of the newest message sent to the bot, then sends a confirmation. */
export async function linkTelegram(f: typeof fetch = fetch): Promise<string> {
  if (!process.env.TELEGRAM_BOT_TOKEN) return 'Add TELEGRAM_BOT_TOKEN first.';
  const r = await post('getUpdates', {}, f);
  const updates = ((await r.json()) as { result: { message?: { chat: { id: number } } }[] }).result.filter((u) => u.message);
  const chat = updates.at(-1)?.message?.chat.id;
  if (chat === undefined) return 'Send your bot any message in Telegram, then press again.';
  await sql`update settings set telegram_chat_id = ${String(chat)} where id = 1`;
  await sendTelegram("✅ Matcha app connected. You'll get a message for each Etsy sale.", f);
  return 'Linked. A test message was sent.';
}
