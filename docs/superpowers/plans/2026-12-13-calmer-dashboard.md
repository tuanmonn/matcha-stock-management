# Calmer Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Lead the dashboard with profit on tea sold, reorder dates and ad cost per order, and fold cash health into a closed section.
**Architecture:** Pure calculations in `lib/`, rendered by the existing server page `app/[key]/page.tsx`. No schema change, no new dependency.
**Tech Stack:** Next.js 16, TypeScript, Vitest.
**Spec:** `docs/superpowers/specs/2026-12-13-calmer-dashboard-design.md`

## Global Constraints
- All money in `lib/` is USD cents. Days are `YYYY-MM-DD` in the store's time zone.
- Plain English copy, exactly as given here. Reuse existing CSS classes (`card`, `kpi`, `tablewrap`, `n`, `muted`, `details.sub`).
- Never touch production data. DB tests use the Neon `test` branch only. Never print `.env.local` values.
- Start Node commands with `export NVM_DIR="$HOME/.nvm" && . "$NVM_DIR/nvm.sh" >/dev/null &&`.
- Do not commit, push or switch branch. The reviewer commits. Leave `.claude/` alone.

## Review Focus
- Sold out for weeks: pace must not fall (Task 2 test).
- Shipment day in Texas: `received_on`, not the UTC move time (Task 2 test).
- Negative stock: "Now", never a date in the past (Task 2 test).
- No sales at all: no division by zero (Task 2 test).
- Ads but no Etsy orders: words, not `$NaN` or `$Infinity` (Task 3, checked on the rendered page).

### Task 1: Profit on tea sold; drop the running total
**Files:** Modify `lib/profit.ts`, `lib/report.ts`, `tests/profit.test.ts`, `tests/report.test.ts`. Delete `lib/ticks.ts`, `tests/ticks.test.ts`, `app/[key]/Chart.tsx`.
**Produces:** `Totals.soldProfit: number` and `DayPoint.soldProfit: number`. `profit` keeps its meaning everywhere.

- [ ] Failing tests in `tests/report.test.ts`:
```ts
test('profit on tea sold ignores unsold shipments but counts shop costs', () => {
  const d = buildDashboard({ ...snap, shipments: [{ ...snap.shipments[0], received_on: '2026-11-03' }], sales: [novSale], moves: [snap.moves[0], mkMove(novSale)], expenses: [exp], ledger: [led('a', 'fee', -300), led('b', 'ads', -200)] }, now, month) as any;
  expect(d.current.shop).toMatchObject({ stock: 12000, profit: 10000 - 12000 - 1000 - 500, soldProfit: 10000 - 2400 - 1000 - 500 });
  expect(d.series.current.reduce((n: number, p: any) => n + p.soldProfit, 0)).toBe(10000 - 2400 - 1000 - 500);
});
```
- [ ] Implement. Remove `runningTotal`, `RunPoint`, `Dashboard.running`, their tests, and imports and locals left unused.

### Task 2: Reorder dates
**Files:** Create `lib/reorder.ts`, `tests/reorder.test.ts`. Modify `lib/report.ts`, `tests/report.test.ts`, and `lib/periods.ts` (export `shift`).
**Produces:**
```ts
export const LEAD_DAYS = 25; // shortcut: one order's deposit-to-arrival time, make it a setting when orders vary
export type StockDay = { day: string; delta: number; sale: boolean };
export type Reorder = { perWeek: number | null; runsOut: string | null; orderBy: string | null }; // orderBy === today means "now"
export function reorder(moves: StockDay[], stock: number, today: string): Reorder;
```
`Dashboard` status `ok` gains `reorder: ({ productId: string; stock: number } & Reorder)[]`, active products only, earliest `orderBy` first, nulls last. `report.ts` builds `StockDay` from `s.moves`: a `shipment` move's day is its shipment's `received_on` (move `ref` = line id), any other move's is `dayKey(at, tz)`.

Stock ≤ 0 gives `runsOut: today, orderBy: today`, with `perWeek` null if nothing sold. An `orderBy` before today becomes today. Moves after today are ignored for pace.

- [ ] Failing tests in `tests/reorder.test.ts`, with `const buy = (day, n) => ({ day, delta: n, sale: false })` and `const sell = (day, n) => ({ day, delta: -n, sale: true })`:
```ts
test('steady sales', () => // 20 in-stock days, 10 sold: 0.5 a day, 30 left = 60 days
  expect(reorder([buy('2026-11-01', 40), sell('2026-11-10', 10)], 30, '2026-11-20')).toEqual({ perWeek: 3.5, runsOut: '2027-01-19', orderBy: '2026-12-25' }));
test('sold-out days do not slow the pace', () => // in stock 1-20 Nov and 20 Dec only: 21 days
  expect(reorder([buy('2026-11-01', 21), sell('2026-11-20', 21), buy('2026-12-20', 10)], 10, '2026-12-20')).toEqual({ perWeek: 7, runsOut: '2026-12-30', orderBy: '2026-12-20' }));
test('a new tea divides by at least 14 days', () =>
  expect(reorder([buy('2026-12-01', 5), sell('2026-12-01', 2)], 3, '2026-12-02').perWeek).toBe(1));
test('no sales', () => expect(reorder([buy('2026-12-01', 5)], 5, '2026-12-10')).toEqual({ perWeek: null, runsOut: null, orderBy: null }));
test('no moves', () => expect(reorder([], 0, '2026-12-10')).toEqual({ perWeek: null, runsOut: '2026-12-10', orderBy: '2026-12-10' }));
test('negative stock is now', () => expect(reorder([buy('2026-12-01', 1), sell('2026-12-02', 2)], -1, '2026-12-10')).toMatchObject({ runsOut: '2026-12-10', orderBy: '2026-12-10' }));
test('sales older than 90 days do not count', () => expect(reorder([buy('2026-01-01', 10), sell('2026-01-02', 5)], 5, '2026-12-10').perWeek).toBeNull());
```
- [ ] Failing test in `tests/report.test.ts`: with `timeZone: 'America/Chicago'`, a shipment `received_on: '2026-11-03'` whose move is at `2026-11-03T00:00:00.000Z`, one later sale, and `now` at least 14 days on, `d.reorder[0].perWeek` equals units × 7 ÷ days from 3 November (not 2 November) through today.
- [ ] Implement.

### Task 3: The page
**Files:** Modify `app/[key]/page.tsx` and the global CSS file (drop `.chart`, `.chartbox`, `.swatch` and any `.hero` rules left unused).

- [ ] Order per the spec. `Todo` sits directly after the This period cards and the "Approximate" note. The two early returns keep `Todo`.
- [ ] First card: title `Profit on tea sold`, value, VND, delta and spark from `soldProfit`.
- [ ] `<h2>Stock and reorder</h2>`, table columns `Product | In stock | Sells per week | Runs out about | Order by`. Pace to 1 decimal. Dates through `dmy`. `orderBy === d.today` shows `Now` in bold. Null shows `—`. Note under it: `A rough guide from the last 90 days of sales, skipping days you were sold out. Assumes a new order takes 25 days to arrive.` (use `LEAD_DAYS`).
- [ ] By product: new column `Profit per tin` after `Profit`.
- [ ] Etsy card only, one `sub` line: `$8.37 on ads per Etsy order` plus ` · $5.31 in 1–13 Nov` when the previous period had both ads and Etsy orders. With ads > 0 and no orders: `$12.00 on ads, no Etsy orders yet`. Ads ≤ 0: no line.
- [ ] `sharedNote` compares with `soldProfit`: `{Products | Etsy + Store + Instagram + Shopify} minus profit on tea sold: $X. That gap is ads, packaging, gifts and any fees not tied to one product or channel.`
- [ ] Last: `<details className="sub"><summary>Business health</summary>…</details>` with no figure in the summary. Inside, `h3`s: `Since you started` (amount, VND and the existing sentence, reworded from "Profit since" to `Cash take-home since`), `Where the money went` (existing table, last row `Take-home (cash)`), then the stock value line. Plain text, not the green hero.

### Task 4: Etsy refund types and docs
**Files:** Modify `lib/etsy/map.ts`, `tests/etsy-map.test.ts`, `docs/OPERATIONS.md`, `REQUIREMENTS.md`, `docs/superpowers/specs/2026-11-06-matcha-stock-profit-app-design.md`.

- [ ] Failing test: `categorize` gives `fee` for `transaction_refund`, `shipping_transaction_refund`, `tax_seller_services_refund`, `renew_sold_auto_refund`, `REFUND_PROCESSING_FEE`; `ads` for `offsite_ads_fee_refund`; `ignore` for `REFUND_GROSS`, `sales_tax_refund`.
- [ ] Implement in the existing lists.
- [ ] `REQUIREMENTS.md`: FR-14 leads with profit on tea sold and keeps cash take-home under Business health; FR-23 becomes "Removed" with the date; add FR-29 (reorder dates) and FR-30 (ad cost per Etsy order); fix the requirement counts; newest-first change-log row dated 13 Dec 2026, made by Owner.
- [ ] Design spec §5, §7, §8: match the new rules and page order, pointing to the new spec. `OPERATIONS.md`: the refund types in the fee-map bullet.

### Final check
- [ ] `npx tsc --noEmit`, full Vitest suite (command in `docs/OPERATIONS.md`), `npm run build`, then `git checkout next-env.d.ts`.
