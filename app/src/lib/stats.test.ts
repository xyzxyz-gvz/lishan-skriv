import { describe, expect, it } from 'vitest';
import { confusions, forecast, retention, streaks, yearSummary, yearWeeks } from './stats';
import type { LogEntry } from './srs';
import type { Card } from 'ts-fsrs';

const days = (...ks: string[]) => new Map(ks.map((k) => [k, { n: 10, ms: 0 }]));

describe('stats', () => {
  it('streaks', () => {
    const d = days('2026-11-01', '2026-11-02', '2026-11-03', '2026-12-07', '2026-12-08');
    expect(streaks(d, new Date(2026, 11, 8))).toEqual({ longest: 3, current: 2 });
    expect(streaks(d, new Date(2026, 11, 9)).current).toBe(2); // intet i dag endnu: tæller fra i går
    expect(streaks(d, new Date(2026, 11, 10)).current).toBe(0);
  });
  it('år starter på mandagen før 1. januar og dækker alle dage', () => {
    const w = yearWeeks(2026); // 1/1-2026 er en torsdag
    expect(w[0].slice(0, 3)).toEqual([null, null, null]);
    expect(w.flat().filter(Boolean)).toHaveLength(365);
  });
  it('gennemsnit og andel dage', () => {
    expect(yearSummary(days('2026-01-01', '2026-01-02'), 2026, new Date(2026, 0, 4))).toEqual({ dailyAverage: 10, daysLearnedPct: 50 });
  });
  it('fastholdelse, prognose og forvekslinger', () => {
    const now = new Date(2026, 11, 8, 12);
    const e = (rating: number, wasNew: boolean, conf: [string, string][] = []) =>
      ({ at: now.toISOString(), rating, wasNew, confusions: conf }) as unknown as LogEntry;
    expect(retention([e(1, false), e(3, false), e(3, false), e(3, false), e(1, true)], 30, now)).toEqual({ n: 4, pct: 75 });
    const due = (d: number) => ({ due: new Date(2026, 11, 8 + d, 9) }) as Card;
    expect(forecast([due(-3), due(0), due(1), due(9)], 7, now).map((x) => x.n)).toEqual([2, 1, 0, 0, 0, 0, 0]);
    expect(confusions([e(1, false, [['س', 'ص']]), e(1, false, [['س', 'ص'], ['ذ', 'ز']])])).toEqual([['س', 'ص', 2], ['ذ', 'ز', 1]]);
  });
});
