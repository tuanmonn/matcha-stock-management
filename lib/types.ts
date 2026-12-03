export type Channel = 'etsy' | 'store' | 'instagram' | 'shopify';
export type Currency = 'USD' | 'VND';
/** year -> VND per USD */
export type Rates = Record<number, number>;

export type Product = {
  id: string; sku: string; name: string; grams: number; packaging: 'can' | 'bag'; details: string;
  store_price: number; etsy_listing_id: string | null; low_stock_at: number; active: boolean;
};
export type Payer = 'my' | 'ngoc';
/** paid_by pays the matcha (vendor cost); freight_paid_by pays the freight. */
export type Shipment = { id: string; paid_by: Payer; freight_paid_by: Payer; received_on: string; freight_amount: number; freight_currency: Currency; note: string };
export type ShipmentLine = {
  id: string; shipment_id: string; product_id: string; units: number;
  vendor_amount: number; vendor_currency: Currency; expiry_date: string;
};
export type Sale = {
  id: string; channel: Channel; sold_at: string; product_id: string; qty: number;
  unit_price: number; discount: number; currency: Currency; etsy_receipt_id: string | null; etsy_transaction_id: string | null;
  shopify_order_id?: string | null; shopify_line_id?: string | null;
};
export type StockMove = {
  id: string; product_id: string; qty_delta: number; kind: 'shipment' | 'sale' | 'correction';
  ref: string; reason: string; at: string;
};
export type Expense = { id: string; paid_by: Payer; spent_on: string; category: 'packaging' | 'gift'; amount: number; currency: Currency; note: string };
export type HistoryRow = {
  id: string; month: string; product_id: string; channel: Channel; units: number;
  revenue: number; currency: Currency; orders: number;
};
export type ExpiryDate = { id: string; product_id: string; expiry_date: string; cleared_at: string | null };
export type LedgerRow = {
  entry_id: string; at: string; category: 'fee' | 'ads' | 'ignore' | 'uncategorized'; amount: number;
  currency: Currency; product_id: string | null; ledger_type: string;
};
export type SyncIssue = { id: string; kind: 'mismatch' | 'unknown_listing' | 'etsy_error' | 'shopify_error'; ref: string; detail: string; created_at: string };
/** A Shopify Payments fee; amount is USD cents, positive = cost. */
export type ShopifyFee = { fee_id: string; at: string; amount: number; currency: Currency };
/** Money Ngoc has already sent to My, in whole Vietnamese dong (what lands in My's account). */
export type Transfer = { id: string; sent_on: string; amount: number; note: string };
