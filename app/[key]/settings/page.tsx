import { requireKey } from '@/lib/access';
import { sql } from '@/lib/db';
import { loadSnapshot } from '@/lib/data';
import { US_ZONES } from '@/lib/forms';
import { listActiveListings } from '@/lib/etsy/sync';
import { shopifyConfigured } from '@/lib/shopify/client';
import type { Product } from '@/lib/types';
import { connectEtsyAction, connectShopifyAction, linkTelegramAction, saveProductAction, setRateAction, setTimeZoneAction, syncNowAction } from '../actions';
import { ActionForm } from '../ui';

export const dynamic = 'force-dynamic';

type Listing = { listing_id: number; title: string };

function ProductFields({ p, listings }: { p?: Product; listings: Listing[] | null }) {
  return (
    <div className="lines pfields">
      <div className="row"><label>SKU<input name="sku" defaultValue={p?.sku} required /></label></div>
      <div className="row"><label>Name<input name="name" defaultValue={p?.name} required /></label></div>
      <div className="row"><label>Grams<input name="grams" inputMode="numeric" defaultValue={p?.grams} required /></label></div>
      <div className="row"><label>Packaging
        <select name="packaging" defaultValue={p?.packaging ?? 'bag'}><option value="bag">Bag</option><option value="can">Can</option></select></label></div>
      <div className="row"><label>Store price (USD)<input name="store_price" inputMode="decimal" defaultValue={p ? (p.store_price / 100).toFixed(2) : ''} required /></label></div>
      <div className="row"><label>Low stock at<input name="low_stock_at" inputMode="numeric" defaultValue={p?.low_stock_at ?? 3} /></label></div>
      <div className="row"><label>Etsy listing{listings ? '' : ' id (optional)'}{listings ? (
        <select name="etsy_listing_id" defaultValue={p?.etsy_listing_id ?? ''}>
          <option value="">Not on Etsy</option>
          {p?.etsy_listing_id && !listings.some(l => String(l.listing_id) === p.etsy_listing_id) && <option value={p.etsy_listing_id}>{p.etsy_listing_id}</option>}
          {listings.map(l => <option key={l.listing_id} value={String(l.listing_id)}>{l.title} ({l.listing_id})</option>)}
        </select>
      ) : <input name="etsy_listing_id" defaultValue={p?.etsy_listing_id ?? ''} />}</label>
        <p className="muted">Optional. Etsy orders are matched by SKU; this is only used when an Etsy option has no SKU.</p></div>
      <div className="row"><label>Details (optional)<input name="details" defaultValue={p?.details} /></label></div>
    </div>
  );
}

export default async function SettingsPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  requireKey(key);
  const s = await loadSnapshot();
  const listings: Listing[] | null = s.etsy.status === 'connected' ? await listActiveListings().catch(() => null) : null;
  const [{ telegram_chat_id }] = await sql`select telegram_chat_id from settings where id = 1`;
  const years = Object.keys(s.rates).map(Number).sort();
  return (
    <>
      <h1>Settings</h1>

      <section className="panel">
      <h2>Time zone</h2>
      <p className="muted">Days and months in reports follow this.{!s.timeZone && ' Not set yet.'}</p>
      <ActionForm action={setTimeZoneAction.bind(null, key)} submit="Save time zone">
        <div className="row"><select name="time_zone" defaultValue={s.timeZone ?? ''} aria-label="Time zone">
          <option value="" disabled>Choose…</option>
          {US_ZONES.map(z => <option key={z} value={z}>{z}</option>)}
        </select></div>
      </ActionForm>
      </section>

      <section className="panel">
      <h2>Exchange rates</h2>
      <p className="muted">VND per USD, one rate for each year.</p>
      <ul>{years.map(y => <li key={y}>{y}: {s.rates[y].toLocaleString('en-US')} VND per USD</li>)}{years.length === 0 && <li>No rates yet.</li>}</ul>
      <ActionForm action={setRateAction.bind(null, key)} submit="Save rate">
        <div className="cols2">
          <div className="row"><label>Year<input name="year" inputMode="numeric" defaultValue={new Date().getFullYear()} /></label></div>
          <div className="row"><label>VND per USD<input name="vnd_per_usd" inputMode="decimal" placeholder="25000" /></label></div>
        </div>
      </ActionForm>
      </section>

      <section className="panel">
      <h2>Etsy</h2>
      <p>{s.etsy.status === 'connected' ? 'Connected, read only.' : s.etsy.status === 'reconnect' ? 'Etsy access ended. Reconnect.' : 'Not connected'}</p>
      <p className="muted">The app reads sales, fees and quantities. It never changes your Etsy listings.</p>
      <form action={connectEtsyAction.bind(null, key)}>
        <button type="submit" className={s.etsy.status === 'connected' ? undefined : 'primary'}>{s.etsy.status === 'connected' ? 'Reconnect Etsy' : s.etsy.status === 'reconnect' ? 'Reconnect' : 'Connect Etsy'}</button>
      </form>
      {(s.etsy.status === 'connected' || s.shopify.status === 'connected') && <ActionForm action={syncNowAction.bind(null, key)} submit="Sync now"><></></ActionForm>}
      </section>

      <section className="panel">
      <h2>Shopify</h2>
      <p>{!shopifyConfigured() ? 'Not set up' : s.shopify.status === 'connected' ? 'Connected.' : s.shopify.status === 'reconnect' ? 'Shopify access ended. Reconnect.' : 'Not connected'}</p>
      <p className="muted">The app reads Shopify orders and sets each SKU's stock count in Shopify to the app's number. Sync now runs it too.</p>
      {shopifyConfigured() && <form action={connectShopifyAction.bind(null, key)}>
        <button type="submit" className={s.shopify.status === 'connected' ? undefined : 'primary'}>{s.shopify.status === 'connected' ? 'Reconnect Shopify' : s.shopify.status === 'reconnect' ? 'Reconnect' : 'Connect Shopify'}</button>
      </form>}
      </section>

      <section className="panel">
      <h2>Telegram</h2>
      <p>{telegram_chat_id ? 'Linked' : 'Not linked'}</p>
      <p className="muted">Create a bot with @BotFather, add its token to the app, send the bot any message, then press the button.</p>
      <ActionForm action={linkTelegramAction.bind(null, key)} submit="Link Telegram and send test"><></></ActionForm>
      </section>

      <section className="panel">
      <h2>Products</h2>
      {s.products.map(p => (
        <details key={p.id} className="sub">
          <summary style={{ minHeight: 48, display: 'flex', alignItems: 'center' }}>{p.sku} · {p.name}</summary>
          <ActionForm action={saveProductAction.bind(null, key, p.id)} submit="Save product"><ProductFields p={p} listings={listings} /></ActionForm>
        </details>
      ))}
      <details className="sub" open={s.products.length === 0}>
        <summary style={{ minHeight: 48, display: 'flex', alignItems: 'center' }}>Add product</summary>
        <ActionForm action={saveProductAction.bind(null, key, '')} submit="Add product"><ProductFields listings={listings} /></ActionForm>
      </details>
      </section>

      <section className="panel">
      <h2>Export</h2>
      <a className="link" href={`/${key}/export`}>Download all data (JSON)</a>
      </section>

    </>
  );
}
