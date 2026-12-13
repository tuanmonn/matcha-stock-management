import { test, expect } from 'vitest';
import { reorder } from '@/lib/reorder';

const buy = (day: string, n: number) => ({ day, delta: n, sale: false });
const sell = (day: string, n: number) => ({ day, delta: -n, sale: true });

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
