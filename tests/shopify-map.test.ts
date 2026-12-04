import { describe, test, expect } from 'vitest';
import { orderToSales, feesOf, saleIdFor, type ShopifyOrder } from '@/lib/shopify/map';

const money = (amount: string, currencyCode = 'USD') => ({ amount, currencyCode });
const order = (o: Partial<ShopifyOrder> = {}, line: Partial<ShopifyOrder['lineItems']['nodes'][number]> = {}): ShopifyOrder => ({
  id: 'gid://shopify/Order/500', processedAt: '2026-12-05T10:00:00Z', cancelledAt: null, currencyCode: 'USD', displayFinancialStatus: 'PAID',
  lineItems: { nodes: [{ id: 'gid://shopify/LineItem/71', title: 'Wako 20g', sku: 'MKWAKO20', quantity: 2, originalUnitPriceSet: { shopMoney: money('14.50') }, discountAllocations: [], ...line }] },
  transactions: [], ...o,
});
const bySku = new Map([['MKWAKO20', 'p1']]);
const connected = new Date('2026-12-01T00:00:00Z');

describe('orderToSales', () => {
  test('maps a line to cents with a deterministic id', () => {
    const { sales, issues } = orderToSales(order(), bySku, connected);
    expect(issues).toEqual([]);
    expect(sales).toEqual([{ id: saleIdFor('71'), product_id: 'p1', sold_at: '2026-12-05T10:00:00.000Z', qty: 2, unit_price: 1450, discount: 0, shopify_order_id: '500', shopify_line_id: '71' }]);
    expect(saleIdFor('71')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  });
  test('sums discount allocations per line', () => {
    const d = (a: string) => ({ allocatedAmountSet: { shopMoney: money(a) } });
    expect(orderToSales(order({}, { discountAllocations: [d('1.00'), d('0.55')] }), bySku, connected).sales[0].discount).toBe(155);
  });
  test('an unknown or missing SKU is an issue, not a sale', () => {
    const r = orderToSales(order({}, { sku: 'NOPE' }), bySku, connected);
    expect(r.sales).toEqual([]);
    expect(r.issues[0]).toMatchObject({ kind: 'unknown_listing', ref: '71' });
    expect(orderToSales(order({}, { sku: null }), bySku, connected).issues[0].detail).toContain('SKU "none"');
  });
  test('orders processed before the cut-off are skipped', () => {
    expect(orderToSales(order({ processedAt: '2026-11-30T23:59:00Z' }), bySku, connected)).toEqual({ sales: [], issues: [] });
  });
  test('a non-USD order is a shopify_error', () => {
    const r = orderToSales(order({ currencyCode: 'EUR' }, { originalUnitPriceSet: { shopMoney: money('14.50', 'EUR') } }), bySku, connected);
    expect(r.sales).toEqual([]);
    expect(r.issues[0]).toMatchObject({ kind: 'shopify_error', ref: 'currency:71' });
  });
  test('cancelled, unpaid and zero-quantity lines give no sales', () => {
    expect(orderToSales(order({ cancelledAt: '2026-12-06T00:00:00Z' }), bySku, connected).sales).toEqual([]);
    expect(orderToSales(order({ displayFinancialStatus: 'PENDING' }), bySku, connected).sales).toEqual([]);
    expect(orderToSales(order({}, { quantity: 0 }), bySku, connected)).toEqual({ sales: [], issues: [] });
  });
});

describe('feesOf', () => {
  const tx = (status: string, fees: { id: string; amount: string; cur?: string }[]) => ({ kind: 'SALE', status, fees: fees.map((f) => ({ id: `gid://shopify/OrderTransactionFee/${f.id}`, type: 'PROCESSING', amount: money(f.amount, f.cur ?? 'USD') })) });
  test('positive cents from successful transactions only, USD only', () => {
    const o = order({ transactions: [tx('SUCCESS', [{ id: '1', amount: '0.74' }, { id: '2', amount: '0.30', cur: 'EUR' }]), tx('FAILURE', [{ id: '3', amount: '9.00' }])] });
    expect(feesOf(o, connected)).toEqual([{ fee_id: '1', order_id: '500', at: '2026-12-05T10:00:00.000Z', amount: 74, currency: 'USD' }]);
  });
  test('none before the cut-off', () => {
    expect(feesOf(order({ processedAt: '2026-11-01T00:00:00Z', transactions: [tx('SUCCESS', [{ id: '1', amount: '1.00' }])] }), connected)).toEqual([]);
  });
});
