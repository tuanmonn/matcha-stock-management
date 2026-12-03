import { describe, it, test, expect } from 'vitest';
import { parseSale, manualBlocked, parseShipment, parseCorrection, parseExpense, parseHistory, parseProduct, parseRange, parseRate, parseTimeZone, parseTransfer, dropBlankLines } from '@/lib/forms';

const uuid = '123e4567-e89b-42d3-a456-426614174000';
const fd = (o: Record<string, string | string[]>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
  return f;
};

test('valid store sale', () => expect(parseSale(fd({ id: uuid, channel: 'store', product_id: 'p1', qty: '2', price: '12.50' }))).toEqual({ ok: true, value: { id: uuid, channel: 'store', product_id: 'p1', qty: 2, unit_price: 1250, sold_on: null } }));
test('quantity 0 rejected', () => expect(parseSale(fd({ id: uuid, channel: 'store', product_id: 'p1', qty: '0', price: '1' }))).toEqual({ ok: false, error: 'Quantity must be 1 or more.' }));
test('3 decimals rejected', () => expect(parseSale(fd({ id: uuid, channel: 'store', product_id: 'p1', qty: '1', price: '1.234' })).ok).toBe(false));
test('bad sale id rejected', () => expect(parseSale(fd({ id: 'nope', channel: 'store', product_id: 'p1', qty: '1', price: '1' })).ok).toBe(false));
test('sold_on kept when valid', () => expect(parseSale(fd({ id: uuid, channel: 'etsy', product_id: 'p1', qty: '1', price: '0', sold_on: '2026-11-05' }))).toMatchObject({ ok: true, value: { sold_on: '2026-11-05', unit_price: 0 } }));
test('VND with separators', () => expect(parseExpense(fd({ spent_on: '2026-11-06', category: 'gift', amount: '1,250,000', currency: 'VND' }))).toMatchObject({ ok: true, value: { amount: 1250000 } }));
test('VND rejects decimals', () => expect(parseExpense(fd({ spent_on: '2026-11-06', category: 'gift', amount: '10.5', currency: 'VND' })).ok).toBe(false));
test('expense amount must be above 0', () => expect(parseExpense(fd({ spent_on: '2026-11-06', category: 'gift', amount: '0', currency: 'USD' })).ok).toBe(false));
test('correction needs reason', () => expect(parseCorrection(fd({ product_id: 'p1', delta: '-1', reason: ' ' })).ok).toBe(false));
test('correction delta cannot be 0', () => expect(parseCorrection(fd({ product_id: 'p1', delta: '0', reason: 'x' })).ok).toBe(false));
test('correction ok', () => expect(parseCorrection(fd({ product_id: 'p1', delta: '-1', reason: 'damaged' }))).toEqual({ ok: true, value: { product_id: 'p1', delta: -1, reason: 'damaged' } }));
test('shipment needs a line', () => expect(parseShipment(fd({ received_on: '2026-11-06', freight: '100', freight_currency: 'USD' })).ok).toBe(false));
test('shipment parses lines', () => expect(parseShipment(fd({
  received_on: '2026-11-06', freight: '200.00', freight_currency: 'USD',
  'line_product_id[]': ['p1', 'p2'], 'line_units[]': ['10', '5'], 'line_vendor[]': ['100', '1,000,000'],
  'line_vendor_currency[]': ['USD', 'VND'], 'line_expiry[]': ['2027-03-31', '2027-04-30'],
}))).toEqual({ ok: true, value: {
  paid_by: 'my', freight_paid_by: 'my', received_on: '2026-11-06', freight_amount: 20000, freight_currency: 'USD', note: '',
  lines: [
    { product_id: 'p1', units: 10, vendor_amount: 10000, vendor_currency: 'USD', expiry_date: '2027-03-31' },
    { product_id: 'p2', units: 5, vendor_amount: 1000000, vendor_currency: 'VND', expiry_date: '2027-04-30' },
  ] } }));
test('shipment line units must be 1 or more', () => expect(parseShipment(fd({
  received_on: '2026-11-06', freight: '1', freight_currency: 'USD',
  'line_product_id[]': ['p1'], 'line_units[]': ['0'], 'line_vendor[]': ['1'], 'line_vendor_currency[]': ['USD'], 'line_expiry[]': ['2027-03-31'],
})).ok).toBe(false));
test('history month becomes first of month', () => expect(parseHistory(fd({ month: '2026-10', product_id: 'p1', channel: 'etsy', units: '4', revenue: '200', currency: 'USD', orders: '3' }))).toEqual({ ok: true, value: { month: '2026-10-01', product_id: 'p1', channel: 'etsy', units: 4, revenue: 20000, currency: 'USD', orders: 3 } }));
test('history rejects a bad month', () => expect(parseHistory(fd({ month: '2026-13', product_id: 'p1', channel: 'etsy', units: '4', revenue: '200', currency: 'USD', orders: '3' })).ok).toBe(false));
test('product with defaults', () => expect(parseProduct(fd({ sku: 'M30', name: 'Matcha 30g', grams: '30', packaging: 'bag', store_price: '14.00' }))).toEqual({ ok: true, value: { sku: 'M30', name: 'Matcha 30g', grams: 30, packaging: 'bag', store_price: 1400, details: '', etsy_listing_id: null, low_stock_at: 3 } }));
test('product grams must be above 0', () => expect(parseProduct(fd({ sku: 'M30', name: 'x', grams: '0', packaging: 'bag', store_price: '1' })).ok).toBe(false));
test('blank shipment rows are dropped before parsing', () => {
  const r = parseShipment(dropBlankLines(fd({
    received_on: '2026-11-06', freight: '10', freight_currency: 'USD',
    'line_product_id[]': ['p1', 'p2', 'p3'], 'line_units[]': ['', '5', ' '], 'line_vendor[]': ['', '50', ''],
    'line_vendor_currency[]': ['USD', 'USD', 'USD'], 'line_expiry[]': ['', '2027-03-31', ''],
  })));
  expect(r).toMatchObject({ ok: true, value: { lines: [{ product_id: 'p2', units: 5, vendor_amount: 5000 }] } });
});
test('rate parsed', () => expect(parseRate(fd({ year: '2026', vnd_per_usd: '25,400' }))).toEqual({ ok: true, value: { year: 2026, vnd_per_usd: 25400 } }));
test('rate must be above 0', () => expect(parseRate(fd({ year: '2026', vnd_per_usd: '0' })).ok).toBe(false));
test('time zone must be a listed US zone', () => { expect(parseTimeZone(fd({ time_zone: 'America/Chicago' })).ok).toBe(true); expect(parseTimeZone(fd({ time_zone: 'Asia/Ho_Chi_Minh' })).ok).toBe(false); });
test('custom range parsed', () => expect(parseRange({ range: 'custom', from: '2026-10-01', to: '2026-10-15' })).toEqual({ kind: 'custom', from: '2026-10-01', to: '2026-10-15' }));
test('week parsed', () => expect(parseRange({ range: 'week' })).toEqual({ kind: 'week' }));
test('backwards range falls back to month', () => expect(parseRange({ range: 'custom', from: '2026-11-10', to: '2026-11-01' })).toEqual({ kind: 'month' }));
test('range over 366 days falls back to month', () => expect(parseRange({ range: 'custom', from: '2025-01-01', to: '2026-11-01' })).toEqual({ kind: 'month' }));
test('unknown range falls back to month', () => expect(parseRange({ range: 'year' })).toEqual({ kind: 'month' }));

describe('manualBlocked', () => {
  const msg = 'Etsy orders from 2026-11-05 on are added automatically. Only earlier Etsy orders can be entered here.';
  it('allows a sale before the connected day', () => expect(manualBlocked('etsy', 'connected', '2026-11-04', '2026-11-05')).toBeNull());
  it('blocks a sale on the connected day', () => expect(manualBlocked('etsy', 'connected', '2026-11-05', '2026-11-05')).toBe(msg));
  it('blocks a sale after the connected day', () => expect(manualBlocked('etsy', 'connected', '2026-11-06', '2026-11-05')).toBe(msg));
  it('blocks when no date is given', () => expect(manualBlocked('etsy', 'connected', null, '2026-11-05')).toBe(msg));
  it('allows when not connected', () => {
    expect(manualBlocked('etsy', 'reconnect', '2026-11-06', '2026-11-05')).toBeNull();
    expect(manualBlocked('etsy', null, '2026-11-06', null)).toBeNull();
  });
  it('uses the fallback message without a connected day', () =>
    expect(manualBlocked('etsy', 'connected', '2026-11-04', null)).toBe('Etsy is connected, so Etsy orders are added automatically.'));
  it('blocks Shopify once Shopify is connected, with its own name', () => {
    expect(manualBlocked('shopify', 'connected', '2026-11-06', '2026-11-05')).toBe('Shopify orders from 2026-11-05 on are added automatically. Only earlier Shopify orders can be entered here.');
    expect(manualBlocked('shopify', 'connected', '2026-11-04', '2026-11-05')).toBeNull();
    expect(manualBlocked('shopify', null, '2026-11-06', null)).toBeNull();
  });
  it('always allows the store channel', () => expect(manualBlocked('store', 'connected', '2026-11-06', '2026-11-05')).toBeNull());
});
test('all time parsed', () => expect(parseRange({ range: 'all' })).toEqual({ kind: 'all' }));

test('transfer parses dong', () => expect(parseTransfer(fd({ sent_on: '2026-11-06', amount: '18,750,000' }))).toEqual({ ok: true, value: { sent_on: '2026-11-06', amount: 18750000, note: '' } }));
test('transfer rejects decimals', () => expect(parseTransfer(fd({ sent_on: '2026-11-06', amount: '10.5' })).ok).toBe(false));
test('transfer amount must be above 0', () => expect(parseTransfer(fd({ sent_on: '2026-11-06', amount: '0' })).ok).toBe(false));
test('paid_by must be My or Ngoc', () => expect(parseExpense(fd({ spent_on: '2026-11-06', category: 'gift', amount: '1', paid_by: 'bob' })).ok).toBe(false));
test('paid_by defaults to my and accepts ngoc', () => {
  expect(parseExpense(fd({ spent_on: '2026-11-06', category: 'gift', amount: '1' }))).toMatchObject({ value: { paid_by: 'my' } });
  expect(parseExpense(fd({ spent_on: '2026-11-06', category: 'gift', amount: '1', paid_by: 'ngoc' }))).toMatchObject({ value: { paid_by: 'ngoc' } });
});
test('freight payer defaults to the matcha payer and can differ', () => {
  const base = { received_on: '2026-11-06', freight: '1', freight_currency: 'USD', 'line_product_id[]': 'p1', 'line_units[]': '1', 'line_vendor[]': '1', 'line_vendor_currency[]': 'USD', 'line_expiry[]': '2027-01-01' };
  expect(parseShipment(fd({ ...base, paid_by: 'ngoc' }))).toMatchObject({ value: { paid_by: 'ngoc', freight_paid_by: 'ngoc' } });
  expect(parseShipment(fd({ ...base, paid_by: 'my', freight_paid_by: 'ngoc' }))).toMatchObject({ value: { paid_by: 'my', freight_paid_by: 'ngoc' } });
});

test('comma as decimal point in USD', () => {
  const price = (v: string) => parseSale(fd({ id: uuid, channel: 'store', product_id: 'p1', qty: '1', price: v }));
  expect(price('12,50')).toMatchObject({ value: { unit_price: 1250 } });
  expect(price('12,5')).toMatchObject({ value: { unit_price: 1250 } });
  expect(price('1,250.50')).toMatchObject({ value: { unit_price: 125050 } });
  expect(price('1,250')).toMatchObject({ value: { unit_price: 125000 } });
  expect(price('12.50')).toMatchObject({ value: { unit_price: 1250 } });
  expect(price('12,5055').ok).toBe(false);
});
test('dots and commas group thousands in VND', () => {
  const vnd = (v: string) => parseExpense(fd({ spent_on: '2026-11-06', category: 'gift', amount: v, currency: 'VND' }));
  expect(vnd('1.250.000')).toMatchObject({ value: { amount: 1250000 } });
  expect(vnd('1,250,000')).toMatchObject({ value: { amount: 1250000 } });
  expect(vnd('10,5').ok).toBe(false);
});
test('rate accepts either separator', () => {
  const rate = (v: string) => parseRate(fd({ year: '2026', vnd_per_usd: v }));
  expect(rate('25.500')).toMatchObject({ value: { vnd_per_usd: 25500 } });
  expect(rate('25,500')).toMatchObject({ value: { vnd_per_usd: 25500 } });
  expect(rate('25500')).toMatchObject({ value: { vnd_per_usd: 25500 } });
});
test('instagram is a valid channel', () => expect(parseSale(fd({ id: uuid, channel: 'instagram', product_id: 'p1', qty: '1', price: '5' })).ok).toBe(true));
