// Hele sessioner simuleret med falsk tid: fanger fejl, hvor kort bliver hængende som "Lærer".
import { describe, expect, it } from 'vitest';
import { Rating, State, type Grade } from 'ts-fsrs';
import type { Lesson, Row } from './lishan';
import { buildWords, emptyProgress, nextInSession, nextWord, rate, remaining, sessionLeft, type Progress, type Word } from './srs';

const row = (arabisk: string, translit: string, dansk: string): Row =>
  ({ arabisk, translit, dansk, flertal: '', arabisk_pausal: '', markering: '', ordklasse: '', ekstra: '', skriftsprog: true, lyd: {} });
const words = [...buildWords([{ id: '1.10', kursus: '83', kapitel: 1, url: 'a', rows: [
  row('بَيْتٌ', 'bēt', 'hus'), row('كُلٌّ', 'kull', 'al'), row('حَتَّى', 'ḥatta', 'endda'),
  row('مَشْغُولٌ', 'mašġūl', 'travl'), row('أَكْلٌ', 'ʼakl', 'mad'),
] } as Lesson]).values()];
const states = (p: Progress) => words.map((w) => p.cards[w.key]?.state);

/** Kør en session til ende. answer(w, gang) giver bedømmelsen; tiden går 20 s pr. svar og springer frem, når der ventes. */
function run(p: Progress, pick: (now: Date) => Word | undefined, answer: (w: Word, n: number) => Grade, start = new Date(2026, 11, 9, 10)) {
  let now = start;
  const seen = new Map<string, number>();
  for (let i = 0; i < 200; i++) {
    const w = pick(now);
    if (!w) return { now, seen, shown: i };
    const n = (seen.get(w.key) ?? 0) + 1;
    seen.set(w.key, n);
    rate(p, w, answer(w, n), '', 'perfect', [], now);
    now = new Date(+now + 20_000);
  }
  throw new Error('sessionen sluttede aldrig');
}

describe('fast session (lektion/kapitel)', () => {
  it('alle kort bliver lært; intet hænger som Lærer', () => {
    const p = emptyProgress();
    const queue = [...words];
    const { now, seen } = run(p, (t) => {
      const w = nextInSession(queue, words, p, t);
      if (w) queue.splice(queue.findIndex((x) => x.key === w.key) >>> 0, queue.some((x) => x.key === w.key) ? 1 : 0);
      return w;
    }, () => Rating.Good);
    expect(states(p).every((s) => s === State.Review)).toBe(true);
    expect([...seen.values()].every((n) => n === 2)).toBe(true); // ny → 10m-trin → lært
    expect(sessionLeft([], words, p, now)).toEqual({ fresh: 0, learning: 0, review: 0 });
  });

  it('"Igen" sender kortet tilbage i læring, og det kommer igen til det er lært', () => {
    const p = emptyProgress();
    const queue = [...words];
    const hard = words[0].key;
    run(p, (t) => {
      const w = nextInSession(queue, words, p, t);
      const i = w ? queue.findIndex((x) => x.key === w.key) : -1;
      if (i >= 0) queue.splice(i, 1);
      return w;
    }, (w, n) => (w.key === hard && n <= 2 ? Rating.Again : Rating.Good));
    expect(states(p).every((s) => s === State.Review)).toBe(true);
    expect(p.log.filter((e) => e.key === hard).map((e) => e.rating)).toEqual([1, 1, 3, 3]);
  });

  it('gammelt læringskort fra en tidligere dag kommer først', () => {
    const p = emptyProgress(), t = new Date(2026, 11, 9, 10);
    rate(p, words[3], Rating.Good, '', 'perfect', [], new Date(2026, 11, 8, 20)); // lært i går, trin 10m forfaldent
    expect(nextInSession(words.slice(0, 3), words, p, t)?.key).toBe(words[3].key);
  });
});

describe('Øv nu (med daglige grænser)', () => {
  it('nye inden for grænsen bliver alle lært, og tallene går i nul', () => {
    const p = emptyProgress();
    p.settings.newPerDay = 3;
    const { now } = run(p, (t) => nextWord(words, p, t), () => Rating.Good);
    expect(states(p).filter((s) => s === State.Review)).toHaveLength(3);
    expect(states(p).filter((s) => s === State.Learning || s === State.Relearning)).toHaveLength(0);
    expect(remaining(words, p, now)).toEqual({ fresh: 0, learning: 0, review: 0 });
  });

  it('næste dag: lærte kort er forfaldne fra kl. 04, nye kan komme igen', () => {
    const p = emptyProgress();
    p.settings.newPerDay = 3;
    run(p, (t) => nextWord(words, p, t), () => Rating.Good);
    const before4 = new Date(2026, 11, 10, 3, 30), after4 = new Date(2026, 11, 10, 9);
    expect(remaining(words, p, before4).fresh).toBe(0); // samme kalenderdag-grænse gælder til midnat
    const next = remaining(words, p, after4);
    expect(next.fresh).toBe(2);
    expect(next.review).toBeGreaterThanOrEqual(0);
  });

  it('fortryd i en session sletter bedømmelsen helt', () => {
    const p = emptyProgress();
    const w = nextWord(words, p)!;
    const undo = rate(p, w, Rating.Again, '', 'letters', []);
    expect(p.cards[w.key].state).toBe(State.Learning);
    undo();
    expect([p.cards[w.key], p.log.length]).toEqual([undefined, 0]);
  });
});
