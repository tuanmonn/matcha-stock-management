import { daysIn, shift } from './periods';

export const LEAD_DAYS = 25; // shortcut: one order's deposit-to-arrival time, make it a setting when orders vary
const WINDOW_DAYS = 90;
const MIN_DAYS = 14; // one early sale on a new tea can't set the pace

export type StockDay = { day: string; delta: number; sale: boolean };
export type Reorder = { perWeek: number | null; runsOut: string | null; orderBy: string | null }; // orderBy === today means "now"

export function reorder(moves: StockDay[], stock: number, today: string): Reorder {
  const from = shift(today, 1 - WINDOW_DAYS);
  const past = moves.filter(m => m.day <= today);
  let level = past.filter(m => m.day < from).reduce((n, m) => n + m.delta, 0);
  let sold = 0, inStock = 0;
  for (const day of daysIn({ from, to: today })) {
    const dayMoves = past.filter(m => m.day === day);
    if (level > 0 || dayMoves.some(m => m.sale || m.delta > 0)) inStock++;
    for (const m of dayMoves) { level += m.delta; if (m.sale) sold -= m.delta; }
  }
  const days = Math.max(inStock, MIN_DAYS);
  const perWeek = sold > 0 ? (sold * 7) / days : null;
  if (stock <= 0) return { perWeek, runsOut: today, orderBy: today };
  if (sold <= 0) return { perWeek: null, runsOut: null, orderBy: null };
  const runsOut = shift(today, Math.floor((stock * days) / sold));
  const orderBy = shift(runsOut, -LEAD_DAYS);
  return { perWeek, runsOut, orderBy: orderBy < today ? today : orderBy };
}
