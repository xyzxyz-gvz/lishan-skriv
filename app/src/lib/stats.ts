// Tal til årsoversigten (heatmap), streaks og dagens tid.
import type { Card } from 'ts-fsrs';
import { isDue, type LogEntry } from './srs';

const pad = (n: number) => String(n).padStart(2, '0');
export const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; // lokal dato
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

export function perDay(log: LogEntry[]) {
  const m = new Map<string, { n: number; ms: number }>();
  for (const e of log) {
    const k = dayKey(new Date(e.at)), v = m.get(k) ?? { n: 0, ms: 0 };
    v.n++;
    v.ms += e.ms ?? 0;
    m.set(k, v);
  }
  return m;
}

export function streaks(days: Map<string, unknown>, today = new Date()) {
  const sorted = [...days.keys()].sort();
  let longest = 0, run = 0, prev = '';
  for (const k of sorted) {
    const [y, mo, d] = k.split('-').map(Number);
    run = prev && dayKey(addDays(new Date(y, mo - 1, d), -1)) === prev ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = k;
  }
  // nuværende streak tæller fra i dag, eller fra i går hvis der ikke er øvet endnu i dag
  let current = 0, d = days.has(dayKey(today)) ? today : addDays(today, -1);
  while (days.has(dayKey(d))) { current++; d = addDays(d, -1); }
  return { longest, current };
}

/** Uger (mandag–søndag) der dækker året. Dage uden for året er null. */
export function yearWeeks(year: number): (Date | null)[][] {
  const first = new Date(year, 0, 1);
  let d = addDays(first, -((first.getDay() + 6) % 7));
  const weeks: (Date | null)[][] = [];
  for (const last = new Date(year, 11, 31); d <= last; d = addDays(d, 7))
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(d, i)).map((x) => (x.getFullYear() === year ? x : null)));
  return weeks;
}

export function yearSummary(days: Map<string, { n: number; ms: number }>, year: number, today = new Date()) {
  const inYear = [...days].filter(([k]) => k.startsWith(`${year}-`));
  const total = inYear.reduce((s, [, v]) => s + v.n, 0);
  const end = year === today.getFullYear() ? today : new Date(year, 11, 31);
  const elapsed = Math.max(1, Math.round((+end - +new Date(year, 0, 1)) / 86_400_000) + 1);
  return {
    dailyAverage: inYear.length ? Math.round(total / inYear.length) : 0,
    daysLearnedPct: Math.round((inYear.length / elapsed) * 100),
  };
}

/** Andel gennemgange (ikke nye kort) de seneste `days` dage, der ikke blev "Igen". */
export function retention(log: LogEntry[], days = 30, now = new Date()) {
  const from = +addDays(now, -days);
  const r = log.filter((e) => !e.wasNew && +new Date(e.at) >= from);
  return { n: r.length, pct: r.length ? Math.round((r.filter((e) => e.rating > 1).length / r.length) * 100) : 0 };
}

/** Forfaldne kort pr. dag (Ankis dage: start kl. 04). Alt der er forfaldent nu, tæller i dag. */
export function dueByDay(cards: Card[], now = new Date()) {
  const m = new Map<string, number>();
  for (const c of cards) {
    const k = isDue(c, now) ? dayKey(now) : dayKey(new Date(+c.due - 4 * 3_600_000));
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
}

/** Forfaldne kort de næste `days` dage, samlet i spande af `bucket` dage. Første spand rummer også det forfaldne. */
export function forecast(cards: Card[], days = 7, now = new Date(), bucket = 1) {
  const m = dueByDay(cards, now);
  return Array.from({ length: Math.ceil(days / bucket) }, (_, i) => {
    const start = addDays(now, i * bucket);
    let n = 0;
    for (let j = 0; j < bucket && i * bucket + j < days; j++) n += m.get(dayKey(addDays(start, j))) ?? 0;
    return { day: start, n };
  });
}

/** Hyppigste bogstavforvekslinger: [facit, skrevet, antal]. */
export function confusions(log: LogEntry[], top = 8) {
  const m = new Map<string, number>();
  for (const e of log) for (const [a, b] of e.confusions ?? []) m.set(`${a}|${b}`, (m.get(`${a}|${b}`) ?? 0) + 1);
  return [...m].sort((x, y) => y[1] - x[1]).slice(0, top).map(([k, n]) => [...k.split('|'), n] as [string, string, number]);
}
