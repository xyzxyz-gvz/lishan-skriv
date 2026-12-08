import { describe, expect, it } from 'vitest';
import { Rating } from 'ts-fsrs';
import type { Lesson, Row } from './lishan';
import { buildWords, effective, emptyProgress, migrate, nextWord, rate, remaining, sameMeaning, type Progress } from './srs';

const row = (arabisk: string, translit: string, dansk: string): Row => ({
  arabisk, translit, dansk, flertal: '', arabisk_pausal: '', markering: '', ordklasse: '', ekstra: '', skriftsprog: false, lyd: {},
});
const lesson = (url: string, rows: Row[]): Lesson => ({ id: url, kursus: '83', kapitel: 1, url, rows });

describe('srs', () => {
  const words = buildWords([
    lesson('a', [row('مَنْ', 'mīn', 'hvem'), row('', 'walla', 'eller')]),
    lesson('b', [row('مَنْ', 'mīn', 'hvem?'), row('أَنَا', 'ana', 'jeg')]),
  ]);
  it('ét kort pr. ord på tværs af lektioner; ord uden arabisk udelades', () => {
    expect([...words.keys()]).toEqual(['مَنْ|mīn', 'أَنَا|ana']);
    expect(words.get('مَنْ|mīn')).toMatchObject({ dansk: 'hvem; hvem?', lessons: ['a', 'b'] });
  });
  it('respekterer grænsen for nye kort og kan fortrydes', () => {
    const p = emptyProgress();
    p.settings.newPerDay = 1;
    const list = [...words.values()];
    const w = nextWord(list, p)!;
    const undo = rate(p, w, Rating.Good, 'منْ', 'perfect', []);
    expect(p.log).toHaveLength(1);
    expect(nextWord(list, p)?.key).not.toBe('أَنَا|ana'); // grænsen nået: intet nyt kort
    undo();
    expect([p.log.length, Object.keys(p.cards).length]).toEqual([0, 0]);
  });
  it('tæller nye, lærer og forfaldne; nye holdes inden for grænsen', () => {
    const p = emptyProgress();
    p.settings.newPerDay = 5;
    const list = [...words.values()];
    expect(remaining(list, p)).toEqual({ fresh: 2, learning: 0, review: 0 });
    rate(p, list[0], Rating.Again, '', 'letters', []);
    expect(remaining(list, p)).toEqual({ fresh: 1, learning: 1, review: 0 });
    p.settings.newPerDay = 1; // én ny brugt i dag
    expect(remaining(list, p).fresh).toBe(0);
  });

  it('gammel progress-fil: harakat=true bliver til alle tegn, intet andet ændres', () => {
    const old = { ...emptyProgress(), settings: { harakat: true, newPerDay: 99 } } as unknown as Progress;
    const p = migrate(old);
    expect([p.settings.marks, p.settings.newPerDay, 'harakat' in p.settings]).toEqual(['all', 99, false]);
  });
  it('lektionens egne indstillinger går forud for de globale', () => {
    const p = emptyProgress();
    p.enabled = ['a', 'b'];
    p.lessonSettings = { b: { prompt: 'lyd' } };
    expect(effective(p, words.get('مَنْ|mīn')!).prompt).toBe('lyd');
    expect(effective(p, words.get('مَنْ|mīn')!).marks).toBe('basic');
  });
  it('finder ord med samme danske betydning', () => {
    const pool = [...buildWords([lesson('c', [row('مَنْ', 'mīn', 'hvem'), row('مِين', 'mīn2', 'Hvem; hvilken')])]).values()];
    expect(sameMeaning(pool, pool[0]).map((w) => w.translit)).toEqual(['mīn2']);
  });
  it('rettelser lægges ovenpå og beholder nøglen; et ord uden arabisk kan få skrift', () => {
    const w = buildWords([lesson('a', [row('', 'walla', 'eller'), row('مَنْ', 'mīn', 'hvem')])], {
      '|walla': { arabisk: 'وَلَّا' }, 'مَنْ|mīn': { dansk: 'hvem?' },
    });
    expect(w.get('|walla')?.arabisk).toBe('وَلَّا');
    expect(w.get('مَنْ|mīn')?.dansk).toBe('hvem?');
  });
});
