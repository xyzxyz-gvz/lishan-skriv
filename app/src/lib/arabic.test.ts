import { describe, expect, it } from 'vitest';
import { check, diff, graphemes, normalize, verdict, type Marks } from './arabic';

const v = (answer: string, typed: string, marks: Marks = 'basic') => verdict(check(answer, typed, marks));

describe('normalize', () => {
  it('fjerner tatwīl og ekstra mellemrum', () => {
    expect(normalize('  أَهْـلاً   وَسَهْلاً ', 'all')).toBe('أَهْلاً وَسَهْلاً');
  });
  it('fjerner kun valgfrie harakat, når de ikke kræves', () => {
    expect(normalize('مُهَنْدِسٌ', 'basic')).toBe('مهنْدسٌ'); // sukūn og tanwīn bliver
  });
  it('NFC samler alif + hamza-tegn til أ', () => {
    expect(normalize('أ', 'none')).toBe('أ');
  });
  it('shadda + vokal er ens uanset tasterækkefølge', () => {
    expect(normalize('جَدَّ', 'all')).toBe(normalize('جَدَّ', 'all'));
  });
});

describe('rettelse', () => {
  it('harakat slået fra: vokaler ignoreres', () => {
    expect(v('مُهَنْدِسٌ', 'مهنْدسٌ')).toBe('perfect');
  });
  it('harakat slået til: manglende vokal er en harakat-fejl', () => {
    expect(v('مُهَنْدِسٌ', 'مهنْدسٌ', 'all')).toBe('harakat');
  });
  it('tanwīn tæller altid', () => {
    expect(v('طَالِبٌ', 'طالب')).toBe('harakat');
    expect(v('أَهْلاً', 'أهلا')).toBe('harakat');
  });
  it('sukūn tæller altid', () => {
    expect(v('مَنْ', 'من')).toBe('harakat');
    expect(v('مَنْ', 'منْ')).toBe('perfect');
  });
  it('hamza tæller altid: alif-varianter er ikke ens med ا', () => {
    expect(v('أَنَا', 'انا')).toBe('letters');
    expect(v('إِسْرَائِيلِيٌّ', 'اسْرائيليٌ')).toBe('letters');
    expect(v('آخِر', 'اخر')).toBe('letters');
    expect(v('سُؤَال', 'سوال')).toBe('letters');
  });
  it('shadda + vokal på samme bogstav', () => {
    expect(v('سُكَّرٌ', 'سُكَّرٌ', 'all')).toBe('perfect');
    expect(v('سُكَّرٌ', 'سُكَرٌ', 'all')).toBe('harakat');
    expect(v('سُكَّرٌ', 'سكرٌ')).toBe('perfect');
  });
  it('ren skrift: tanwīn og sukūn ignoreres, hamza tæller stadig', () => {
    expect(v('طَالِبٌ', 'طالب', 'none')).toBe('perfect');
    expect(v('مَنْ', 'من', 'none')).toBe('perfect');
    expect(v('أَنَا', 'انا', 'none')).toBe('letters');
    expect(v('سُؤَال', 'سؤال', 'none')).toBe('perfect');
  });
  it('hankøn - hunkøn: begge former godtages', () => {
    expect(v('أَبْيَضُ - بَيْضاءُ', 'بيضاء', 'none')).toBe('perfect');
    expect(v('أَبْيَضُ - بَيْضاءُ', 'أبيض', 'none')).toBe('perfect');
  });
  it('tegnsætning og ... i facit tæller ikke', () => {
    expect(v('في مُنْتَهَى الـ...', 'في منتهى ال', 'none')).toBe('perfect');
    expect(v('إِزَّيَّك؟', 'إزيك', 'none')).toBe('perfect');
  });
  it('godtager enhver variant', () => {
    expect(v('أَنْهُرٌ،أَنْهَارٌ', 'أنْهارٌ')).toBe('perfect');
  });
});

describe('diff', () => {
  it('arbejder på grapheme-klynger', () => {
    expect(graphemes('سُكَّرٌ')).toHaveLength(3);
  });
  it('markerer forkert, manglende og overskydende bogstav', () => {
    const k = (a: string, b: string) => diff(a, b).map((o) => o.kind);
    expect(k('صبر', 'سبر')).toEqual(['wrong', 'ok', 'ok']);
    expect(k('كتاب', 'كتب')).toEqual(['ok', 'ok', 'missing', 'ok']);
    expect(k('كتب', 'كتاب')).toEqual(['ok', 'ok', 'extra', 'ok']);
  });
});
