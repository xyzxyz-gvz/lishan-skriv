import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseLesson, parseLink } from './lishan';

// Samme fixtures som scraper/test_scrape.py, så de to parsere holdes ens.
const fx = (n: string) => readFileSync(new URL(`../../../scraper/fixtures/${n}`, import.meta.url), 'utf8');

describe('lishan', () => {
  it('talesprogsside', () => {
    const rows = parseLesson(fx('ea.txt'));
    expect(rows[0].arabisk).toBe('');
    const muh = rows.find((r) => r.translit === 'muhandis')!;
    expect(muh.arabisk).toBe('مُهَنْدِسٌ');
    expect(muh.lyd).toEqual({ '3': 'ara217_3.mp3', '4': 'ara217_4.mp3', '0': 'ara217_0.mp3' });
  });
  it('skriftsprogsside', () => {
    const s = parseLesson(fx('msa.txt')).find((r) => r.dansk === 'ørken')!;
    expect([s.arabisk, s.markering, s.arabisk_pausal, s.skriftsprog]).toEqual(['صَحْرَاءُ', '(f)', 'صَحْرَاء', true]);
  });
  it('blandet side: skrift fra ARA-feltet, translitteration bagefter', () => {
    const rows = parseLesson(fx('blandet.txt'));
    const by = (d: string) => rows.find((r) => r.dansk.startsWith(d))!;
    expect([by('forårsløg').arabisk, by('forårsløg').translit]).toEqual(['بَصَل اَخْضَر', 'baṣal axḍar']);
    expect([by('at tvinge').arabisk.normalize('NFC'), by('at tvinge').translit]).toEqual(['اِضْطَرَّ إِلَى', 'iḍṭarr']);
    expect([by('kopter').arabisk, by('kopter').translit]).toEqual(['قُبْطِيٌ', 'ʼibṭi']);
    expect([by('grønne').arabisk, by('grønne').translit]).toEqual(['', 'malāna']);
    for (const r of rows) expect(r.arabisk).not.toMatch(/[^\u0600-\u06FF\s]/);
  });
  it('hankøn - hunkøn og ... bliver i skriften', () => {
    const [hvid, top] = parseLesson(fx('former.txt'));
    expect(hvid.arabisk).toBe('أَبْيَضُ - بَيْضاءُ');
    expect(top.arabisk).toBe('في مُنْتَهَى الـ...');
  });
  it('fejlside giver ingen rækker', () => {
    expect(parseLesson('<!DOCTYPE html>')).toEqual([]);
  });
  it('links', () => {
    expect(parseLink('https://lishan.fak.dk/f/83/1_1').id).toBe('1.10');
    expect(parseLink('https://lishan.fak.dk/f/83/1_01').url).toBe('https://lishan.fak.dk/f/83/1_01');
    expect(() => parseLink('https://evil.example/f/83/1_10')).toThrow();
  });
});
