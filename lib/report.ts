import { stockOf, type Snapshot } from './data';
import { MissingRateError, toUsdCents } from './money';
import { allocateFreight } from './freight';
import { replayCost, type CostEvent } from './cost';
import { dayKey, daysIn, inWindow, rangeWindows, type Range, type Window } from './periods';
import { dailySeries, historyLines, monthlySeries, summarize, type CostLine, type DayPoint, type SaleLine } from './profit';
import { warnings, type Warning } from './alerts';
import { reorder, type Reorder } from './reorder';

type Summary = ReturnType<typeof summarize> & { approximate: boolean };

export type Dashboard =
  | { status: 'needs_time_zone' }
  | { status: 'missing_rate'; year: number; stock: StockInfo[]; warnings: Warning[] }
  | {
    status: 'ok'; today: string; windows: { current: Window; previous: Window | null };
    current: Summary; previous: Summary | null; lifetime: (Summary & { since: string }) | null;
    series: { current: DayPoint[]; bucket: 'day' | 'month' };
    stock: (StockInfo & { avgCostCents: number })[]; stockValueCents: number;
    reorder: ({ productId: string; stock: number } & Reorder)[];
    warnings: Warning[]; uncategorizedFeesCents: number;
  };

type StockInfo = { productId: string; stock: number; earliestExpiry: string | null };

const yearOf = (day: string): number => Number(day.slice(0, 4));

export function buildDashboard(s: Snapshot, now: Date, range: Range): Dashboard {
  const tz = s.timeZone;
  if (!tz) return { status: 'needs_time_zone' };
  const today = dayKey(now.toISOString(), tz);
  const since = firstActivity(s, tz);
  const windows = rangeWindows(range, today, since);
  try {
    return build(s, tz, today, windows, since ? { from: since, to: today } : null, range.kind === 'all' || daysIn(windows.current).length > 62 ? 'month' : 'day');
  } catch (e) {
    if (e instanceof MissingRateError) return { status: 'missing_rate', year: e.year, ...stockAndWarnings(s, today) };
    throw e;
  }
}

// Earliest day of any sale, ledger entry, expense or history month, in the store's time zone.
function firstActivity(s: Snapshot, tz: string): string | null {
  const days = [...s.sales.map(x => dayKey(x.sold_at, tz)), ...s.ledger.map(l => dayKey(l.at, tz)), ...s.expenses.map(x => x.spent_on), ...s.shipments.map(x => x.received_on), ...s.history.map(h => `${h.month.slice(0, 7)}-01`)];
  return days.sort()[0] ?? null;
}

// Needs no currency conversion, so expiry and stock warnings still show when an exchange rate is missing.
function stockAndWarnings(s: Snapshot, today: string): { stock: StockInfo[]; warnings: Warning[] } {
  const earliest = (pid: string) => s.expiry.filter(e => e.product_id === pid && !e.cleared_at).map(e => e.expiry_date).sort()[0] ?? null;
  const stock = s.products.map(p => ({ productId: p.id, stock: stockOf(s.moves, p.id), earliestExpiry: earliest(p.id) }));
  const lowAt = new Map(s.products.map(p => [p.id, p.low_stock_at]));
  return { stock, warnings: warnings(stock.map(x => ({ ...x, lowStockAt: lowAt.get(x.productId) ?? 3 })), today) };
}

function build(s: Snapshot, tz: string, today: string, windows: { current: Window; previous: Window | null }, life: Window | null, bucket: 'day' | 'month'): Dashboard {
  const gramsOf = new Map(s.products.map(p => [p.id, p.grams]));
  const shipmentOf = new Map(s.shipments.map(sh => [sh.id, sh]));

  // 1. Landed cost per shipment line: vendor cost plus its weight share of freight, both at the shipment's year.
  const landed = new Map<string, number>();
  for (const sh of s.shipments) {
    const lines = s.lines.filter(l => l.shipment_id === sh.id);
    const shares = allocateFreight(sh.freight_amount, lines.map(l => ({ grams: gramsOf.get(l.product_id) ?? 1, units: l.units })));
    const year = yearOf(sh.received_on);
    lines.forEach((l, i) => landed.set(l.id,
      toUsdCents(l.vendor_amount, l.vendor_currency, year, s.rates) + toUsdCents(shares[i], sh.freight_currency, year, s.rates)));
  }

  // 2. Cost events, replayed per product.
  const events = new Map<string, CostEvent[]>();
  const push = (pid: string, e: CostEvent) => { (events.get(pid) ?? events.set(pid, []).get(pid)!).push(e); };
  for (const l of s.lines) {
    const sh = shipmentOf.get(l.shipment_id);
    if (sh) push(l.product_id, { at: sh.received_on, type: 'receive', units: l.units, landedUsdCents: landed.get(l.id)! });
  }
  for (const m of s.moves) {
    if (m.kind === 'sale') push(m.product_id, { at: m.at, type: 'sale', saleId: m.ref, qty: -m.qty_delta });
    else if (m.kind === 'correction') push(m.product_id, { at: m.at, type: 'adjust', qty: m.qty_delta });
  }
  const cogs: Record<string, number> = {};
  const avg: Record<string, number> = {};
  for (const p of s.products) {
    const r = replayCost(events.get(p.id) ?? []);
    Object.assign(cogs, r.cogs);
    avg[p.id] = r.avgCostCents;
  }

  // Only what falls inside a window is converted, so an unrelated old VND entry can't block the report.
  const inEither = (d: string) => inWindow(d, windows.current) || (windows.previous !== null && inWindow(d, windows.previous)) || (life !== null && inWindow(d, life));

  // 5. Months with past totals use only those rows; their live sales are dropped.
  const historyMonths = new Set(s.history.map(h => h.month.slice(0, 7)));

  // 3. Sale lines.
  const saleLines: SaleLine[] = [];
  for (const sale of s.sales) {
    const day = dayKey(sale.sold_at, tz);
    if (historyMonths.has(day.slice(0, 7)) || !inEither(day)) continue;
    saleLines.push({
      day, channel: sale.channel, productId: sale.product_id, orderId: sale.etsy_receipt_id ?? sale.shopify_order_id ?? sale.id, qty: sale.qty,
      revenue: toUsdCents(sale.qty * sale.unit_price - sale.discount, sale.currency, yearOf(day), s.rates), cogs: cogs[sale.id] ?? 0,
    });
  }

  // 4. Expenses by category, and shipment spend (vendor cost plus freight) on the day it was received.
  const costs: CostLine[] = s.expenses.filter(x => inEither(x.spent_on)).map(x => ({
    day: x.spent_on, amount: toUsdCents(x.amount, x.currency, yearOf(x.spent_on), s.rates), kind: x.category,
  }));
  for (const sh of s.shipments) {
    if (inEither(sh.received_on)) costs.push({ day: sh.received_on, kind: 'stock', amount: s.lines.filter(l => l.shipment_id === sh.id).reduce((n, l) => n + landed.get(l.id)!, 0) });
  }

  // Fees and ads in either window; a refund is a positive amount, so it lowers costs. Uncategorized is only reported.
  const ledgerUsd = (l: Snapshot['ledger'][number], day: string) => -toUsdCents(l.amount, l.currency, yearOf(day), s.rates);
  for (const l of s.ledger) {
    const day = dayKey(l.at, tz);
    if ((l.category === 'fee' || l.category === 'ads') && inEither(day))
      costs.push({ day, amount: ledgerUsd(l, day), kind: l.category, productId: l.product_id ?? undefined, channel: 'etsy' });
  }
  // Shopify Payments fees are shop-level costs of the Shopify channel; amount is already a positive cost.
  for (const f of s.shopifyFees) {
    const day = dayKey(f.at, tz);
    if (inEither(day)) costs.push({ day, amount: toUsdCents(f.amount, f.currency, yearOf(day), s.rates), kind: 'fee', channel: 'shopify' });
  }
  const uncategorizedFeesCents = s.ledger.reduce((n, l) => {
    const day = dayKey(l.at, tz);
    return l.category === 'uncategorized' && inWindow(day, windows.current) ? n + ledgerUsd(l, day) : n;
  }, 0);

  const side = (w: Window): Summary => {
    const lastDay = (m: string) => new Date(Date.UTC(yearOf(m), Number(m.slice(5, 7)), 0)).toISOString().slice(0, 10);
    const touched = [...historyMonths].filter(m => `${m}-01` <= w.to && lastDay(m) >= w.from);
    const rows = s.history.filter(h => touched.includes(h.month.slice(0, 7)));
    const lines = historyLines(rows, avg, s.rates).map(l => ({ ...l, day: w.from }));
    return { ...summarize([...saleLines, ...lines], costs, w), approximate: touched.length > 0 };
  };

  const sw = stockAndWarnings(s, today);
  // History rows sit on their month's first day (or the window start), so monthly bars can place them.
  const histMonthly = (w: Window) => historyLines(s.history.filter(h => w.from.slice(0, 7) <= h.month.slice(0, 7) && h.month.slice(0, 7) <= w.to.slice(0, 7)), avg, s.rates).map(l => ({ ...l, day: l.day < w.from ? w.from : l.day }));
  const series = (w: Window): DayPoint[] => bucket === 'day' ? dailySeries(saleLines, costs, w) : monthlySeries([...saleLines, ...histMonthly(w)], costs, w);

  const stockValueCents = sw.stock.reduce((n, x) => n + Math.max(0, x.stock) * avg[x.productId], 0);

  // A shipment's stock move is stamped at UTC midnight, the previous day in Texas, so it takes the shipment's received day.
  const lineDay = new Map(s.lines.map(l => [l.id, shipmentOf.get(l.shipment_id)?.received_on]));
  const reorders = s.products.filter(p => p.active).map(p => {
    const days = s.moves.filter(m => m.product_id === p.id).map(m => ({ day: (m.kind === 'shipment' && lineDay.get(m.ref)) || dayKey(m.at, tz), delta: m.qty_delta, sale: m.kind === 'sale' }));
    const stock = stockOf(s.moves, p.id);
    return { productId: p.id, stock, ...reorder(days, stock, today) };
  }).sort((a, b) => (a.orderBy === b.orderBy ? 0 : a.orderBy === null ? 1 : b.orderBy === null ? -1 : a.orderBy < b.orderBy ? -1 : 1));

  return {
    status: 'ok', today, windows,
    current: side(windows.current), previous: windows.previous && side(windows.previous),
    lifetime: life && { ...side(life), since: life.from },
    series: { current: series(windows.current), bucket },
    stock: sw.stock.map(x => ({ ...x, avgCostCents: avg[x.productId] })), stockValueCents, reorder: reorders,
    warnings: sw.warnings, uncategorizedFeesCents,
  };
}
