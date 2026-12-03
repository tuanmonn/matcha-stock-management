import { createHash } from 'node:crypto';

type Money = { amount: string; currencyCode: string };
export type ShopifyOrder = {
  id: string; processedAt: string | null; cancelledAt: string | null; currencyCode: string; displayFinancialStatus: string | null;
  lineItems: { nodes: {
    id: string; title?: string; sku: string | null; quantity: number;
    originalUnitPriceSet: { shopMoney: Money };
    discountAllocations: { allocatedAmountSet: { shopMoney: Money } }[];
  }[] };
  transactions: { kind: string; status: string; fees: { id: string; amount: Money; type?: string }[] }[];
};
export type ShopifySaleRow = {
  id: string; product_id: string; sold_at: string; qty: number; unit_price: number; discount: number;
  shopify_order_id: string; shopify_line_id: string;
};
export type ShopifyFeeRow = { fee_id: string; order_id: string; at: string; amount: number; currency: string };
export type ShopifyIssue = { kind: 'unknown_listing' | 'shopify_error'; ref: string; detail: string };

// Only these mean money was taken; a pending or voided order is not a sale yet.
const PAID = ['PAID', 'PARTIALLY_REFUNDED', 'REFUNDED'];

/** The number at the end of a gid, e.g. gid://shopify/Order/123 gives 123. */
export const tail = (gid: string) => gid.slice(gid.lastIndexOf('/') + 1);
export const cents = (amount: string) => Math.round(Number(amount) * 100);

export function saleIdFor(lineId: string): string {
  const h = createHash('sha256').update('shopify-line:' + lineId).digest('hex').slice(0, 32);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const before = (o: ShopifyOrder, connectedAt: Date) => !o.processedAt || new Date(o.processedAt).getTime() < connectedAt.getTime();

export function orderToSales(order: ShopifyOrder, bySku: Map<string, string>, connectedAt: Date) {
  const sales: ShopifySaleRow[] = [];
  const issues: ShopifyIssue[] = [];
  if (order.cancelledAt || !PAID.includes(order.displayFinancialStatus ?? '') || before(order, connectedAt)) return { sales, issues };
  const orderId = tail(order.id);
  for (const l of order.lineItems.nodes) {
    if (l.quantity <= 0) continue; // a removed line stays on the order with quantity 0
    const lineId = tail(l.id);
    const sku = (l.sku ?? '').trim();
    const money = l.originalUnitPriceSet.shopMoney;
    const product_id = bySku.get(sku);
    if (!product_id) {
      issues.push({ kind: 'unknown_listing', ref: lineId, detail: `Shopify order for "${l.title ?? 'an item'}" (SKU "${sku || 'none'}") doesn't match a product. Give the Shopify variant the same SKU as the app.` });
    } else if (money.currencyCode !== 'USD') {
      issues.push({ kind: 'shopify_error', ref: `currency:${lineId}`, detail: `Shopify order ${orderId} is priced in ${money.currencyCode}; only USD is supported.` });
    } else {
      sales.push({
        id: saleIdFor(lineId), product_id, sold_at: new Date(order.processedAt!).toISOString(), qty: l.quantity,
        unit_price: cents(money.amount),
        discount: l.discountAllocations.reduce((n, d) => n + cents(d.allocatedAmountSet.shopMoney.amount), 0),
        shopify_order_id: orderId, shopify_line_id: lineId,
      });
    }
  }
  return { sales, issues };
}

/** Payments fees as positive cents (a cost). Other currencies can't be counted, so they are left out. */
export function feesOf(order: ShopifyOrder, connectedAt: Date): ShopifyFeeRow[] {
  if (before(order, connectedAt)) return [];
  return order.transactions.filter((t) => t.status === 'SUCCESS').flatMap((t) => t.fees)
    .filter((x) => x.amount.currencyCode === 'USD')
    .map((x) => ({ fee_id: tail(x.id), order_id: tail(order.id), at: new Date(order.processedAt!).toISOString(), amount: cents(x.amount.amount), currency: 'USD' }));
}
