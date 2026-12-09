// Kortbygning og planlægning (FSRS via ts-fsrs). Rene funktioner, så de kan testes uden Tauri.
import { createEmptyCard, fsrs, generatorParameters, State, type Card, type Grade, type ReviewLog } from 'ts-fsrs';
import type { Marks, Verdict } from './arabic';
import type { Lesson } from './lishan';

export type Prompt = 'dansk' | 'translit' | 'begge' | 'lyd';
/** Det, der kan sættes pr. lektion. Globale værdier bruges, når lektionen ikke har sin egen. */
export type LessonSettings = { prompt: Prompt; marks: Marks; autoAudio: boolean };
export type Settings = LessonSettings & {
  showHarakat: boolean; // vis vokaltegn i facit
  arabicSize: number; // px
  audio: '0' | '3'; // standardlyd: 0 = skriftsprogsform, 3 = dialektform
  newPerDay: number; // 0 = ubegrænset
  reviewsPerDay: number; // 0 = ubegrænset
  retention: number;
  ambiguous: 'hint' | 'accept'; // flere ord med samme danske betydning: vis translit, eller godtag alle
  noArabic: 'info' | 'skip'; // ord uden arabisk skrift: vis i kortlisten, eller skjul helt
  leechThreshold: number; // antal "Igen", før et kort er en leech
};
export type LogEntry = {
  key: string; at: string; rating: Grade; typed: string; verdict: Verdict;
  confusions: [string, string][]; // [facit-bogstav, skrevet bogstav]
  wasNew: boolean; review: ReviewLog;
  ms?: number; // tid på kortet (højst 60 s)
  hints?: number;
};
export type EditableField = 'arabisk' | 'translit' | 'dansk' | 'ordklasse' | 'ekstra';
export type Edits = Record<string, Partial<Record<EditableField, string>>>; // nøgle = ordets oprindelige nøgle
export type Progress = {
  version: 1; settings: Settings; lessonSettings: Record<string, Partial<LessonSettings>>;
  enabled: string[]; cards: Record<string, Card>; log: LogEntry[]; edits: Edits;
  collapsed: number[]; // sammenfoldede kapitler
};

export const emptyProgress = (): Progress => ({
  version: 1,
  settings: {
    prompt: 'begge', marks: 'basic', autoAudio: true, showHarakat: true, arabicSize: 56, audio: '0',
    newPerDay: 20, reviewsPerDay: 200, retention: 0.9, ambiguous: 'hint', noArabic: 'info',
    leechThreshold: 8,
  },
  lessonSettings: {}, enabled: [], cards: {}, log: [], edits: {}, collapsed: [],
});

/** Fylder manglende felter ud i en ældre progress-fil. Ændrer intet, der allerede er sat. */
export function migrate(p: Progress & { settings: { harakat?: boolean } }): Progress {
  const old = p.settings.harakat, hadMarks = 'marks' in p.settings;
  p.settings = { ...emptyProgress().settings, ...p.settings };
  if (!hadMarks && old !== undefined) p.settings.marks = old ? 'all' : 'basic';
  delete (p.settings as { harakat?: boolean }).harakat;
  p.lessonSettings ??= {};
  p.edits ??= {};
  p.collapsed ??= [];
  return p;
}

/** Indstillinger for et ord: den første aktive lektion med egne værdier, ellers de globale. */
export function effective(p: Progress, w: Word): LessonSettings {
  const own = w.lessons.filter((u) => p.enabled.includes(u)).map((u) => p.lessonSettings[u] ?? {});
  return { ...p.settings, ...Object.assign({}, ...own.reverse()) };
}

const meanings = (dansk: string) => dansk.split(/;\s*/).map((d) => d.trim().toLowerCase()).filter(Boolean);
/** Andre ord i puljen, der deler en dansk betydning med w. */
export function sameMeaning(pool: Word[], w: Word): Word[] {
  const mine = new Set(meanings(w.dansk));
  return pool.filter((o) => o.key !== w.key && meanings(o.dansk).some((m) => mine.has(m)));
}

export type Word = {
  key: string; arabisk: string; translit: string; dansk: string; ordklasse: string; ekstra: string;
  lyd: Record<string, string>; lessons: string[];
};

/** queue: ekstra- eller leech-session med faste kort. Alle bedømmelser gemmes. */
export type Session = { title: string; queue?: Word[] };

export const wordKey = (r: { arabisk: string; translit: string }) => `${r.arabisk}|${r.translit}`;

/** Ét kort pr. ord (arabisk + translit), også når ordet står i flere lektioner. Brugerens rettelser lægges ovenpå;
 *  kortets nøgle forbliver den oprindelige, så fremskridt følger med. Som standard kun ord med arabisk skrift. */
export function buildWords(lessons: Lesson[], edits: Edits = {}, includeNoArabic = false): Map<string, Word> {
  const words = new Map<string, Word>();
  for (const l of lessons)
    for (const r of l.rows) {
      const k = wordKey(r), w = words.get(k);
      if (!w) {
        words.set(k, { key: k, arabisk: r.arabisk, translit: r.translit, dansk: r.dansk, ordklasse: r.ordklasse,
          ekstra: [r.markering, r.ekstra].filter(Boolean).join(' · '), lyd: { ...r.lyd }, lessons: [l.url] });
        continue;
      }
      if (!w.lessons.includes(l.url)) w.lessons.push(l.url);
      for (const d of r.dansk.split(/;\s*/)) if (!w.dansk.split(/;\s*/).includes(d)) w.dansk += '; ' + d;
      w.lyd = { ...r.lyd, ...w.lyd };
    }
  for (const [k, w] of words) {
    Object.assign(w, edits[k]);
    if (!w.arabisk && !includeNoArabic) words.delete(k);
  }
  return words;
}

export const reviveCard = (c: Card): Card => ({ ...c, due: new Date(c.due), last_review: c.last_review ? new Date(c.last_review) : undefined });

/** Dagens bedømmelser, regnet fra kl. 04 som i Anki, så grænserne følger samme døgn som forfaldne kort. */
export function today(p: Progress, now = new Date()) {
  const start = nextDayStart(now);
  start.setDate(start.getDate() - 1); // ikke 24 t: sommertid
  const t = p.log.filter((e) => new Date(e.at) >= start);
  return { newCards: t.filter((e) => e.wasNew).length, reviews: t.filter((e) => !e.wasNew).length };
}

// Som Anki: en ny dag begynder kl. 04, og repetitioner er forfaldne hele den dag de forfalder.
const ROLLOVER_H = 4;
export function nextDayStart(now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), ROLLOVER_H);
  if (d <= now) d.setDate(d.getDate() + 1);
  return d;
}
const isLearning = (c: Card) => c.state === State.Learning || c.state === State.Relearning;
/** Læringskort er forfaldne på minuttet; repetitioner fra dagens start (som i Anki). */
export const isDue = (c: Card, now = new Date()) => (isLearning(c) ? c.due <= now : c.due < nextDayStart(now));

const under = (n: number, limit: number) => limit === 0 || n < limit;
const LEARN_AHEAD_MS = 20 * 60_000;

/** Næste kort: forfaldne læringskort, så gennemgange og nye (inden for dagens grænser), så læringskort lidt før tid. */
export function nextWord(words: Word[], p: Progress, now = new Date()): Word | undefined {
  const t = today(p, now);
  const card = (w: Word) => p.cards[w.key];
  const due = words.filter((w) => card(w) && isDue(card(w), now)).sort((a, b) => +card(a).due - +card(b).due);
  const learning = (w: Word) => card(w).state === State.Learning || card(w).state === State.Relearning;
  return (
    due.find(learning) ??
    (under(t.reviews, p.settings.reviewsPerDay) ? due[0] : undefined) ??
    (under(t.newCards, p.settings.newPerDay) ? words.find((w) => !card(w)) : undefined) ??
    words.filter((w) => card(w) && learning(w) && +card(w).due - +now < LEARN_AHEAD_MS)
      .sort((a, b) => +card(a).due - +card(b).due)[0]
  );
}

/**
 * Fast session (lektion, kapitel, leeches): hvert kort i køen vises én gang, og kort der er i gang med at lære,
 * kommer igen når deres trin forfalder, til de er lært (som i Anki). Ingen daglige grænser.
 */
export function nextInSession(queue: Word[], words: Word[], p: Progress, now = new Date()): Word | undefined {
  const card = (w: Word) => p.cards[w.key];
  const learn = words.filter((w) => card(w) && isLearning(card(w))).sort((a, b) => +card(a).due - +card(b).due);
  return learn.find((w) => card(w).due <= now) ?? queue[0] ?? learn.find((w) => +card(w).due - +now < LEARN_AHEAD_MS);
}

/** Det der er tilbage i en fast session: nye og kendte i køen, og læringskort der kommer igen inden længe. */
export function sessionLeft(queue: Word[], words: Word[], p: Progress, now = new Date()) {
  const card = (w: Word) => p.cards[w.key];
  const learn = (w: Word) => !!card(w) && isLearning(card(w));
  return {
    fresh: queue.filter((w) => !card(w)).length,
    learning: words.filter((w) => learn(w) && +card(w).due - +now < LEARN_AHEAD_MS).length,
    review: queue.filter((w) => card(w) && !learn(w)).length,
  };
}

export function counts(words: Word[], p: Progress, now = new Date()) {
  let fresh = 0, due = 0, seen = 0;
  for (const w of words) {
    const c = p.cards[w.key];
    if (!c) fresh++;
    else { seen++; if (isDue(c, now)) due++; }
  }
  return { fresh, due, pct: words.length ? Math.round((seen / words.length) * 100) : 0 };
}

// Ankis standard for FSRS: læringstrin 1m 10m, genlæring 10m, fuzz på lange intervaller.
const scheduler = (p: Progress) => fsrs(generatorParameters({
  request_retention: p.settings.retention, enable_fuzz: true, enable_short_term: true,
  learning_steps: ['1m', '10m'], relearning_steps: ['10m'],
}));

/** Sandsynlighed for at huske kortet nu (FSRS), 0–1. */
export const retrievability = (p: Progress, c: Card, now = new Date()) => scheduler(p).get_retrievability(c, now, false);

/** Hvornår kortet kommer igen for hver knap. Samme `now` som i rate() giver præcis samme resultat (fuzz er seedet af tid og kort). */
export function preview(p: Progress, w: Word, now = new Date()): Record<Grade, Date> {
  const r = scheduler(p).repeat(p.cards[w.key] ?? createEmptyCard(now), now);
  return { 1: r[1].card.due, 2: r[2].card.due, 3: r[3].card.due, 4: r[4].card.due };
}

/** Interval som Anki viser det over knapperne: <1m, 10m, 3t, 4d, 2,5md, 1,2år. */
export function interval(due: Date, now = new Date()) {
  const m = (+due - +now) / 60_000, d = Math.max(1, Math.round(m / 1440));
  const n = (x: number) => x.toLocaleString('da-DK', { maximumFractionDigits: 1 });
  return m < 1 ? '<1m' : m < 59.5 ? `${Math.round(m)}m` : m < 23.5 * 60 ? `${Math.round(m / 60)}t`
    : d < 30 ? `${d}d` : d < 365 ? `${n(d / 30)}md` : `${n(d / 365)}år`;
}

export function rate(p: Progress, w: Word, rating: Grade, typed: string, verdict: Verdict,
  confusions: [string, string][], now = new Date(), extra: { ms?: number; hints?: number } = {}) {
  const prev = p.cards[w.key];
  const { card, log } = scheduler(p).next(prev ?? createEmptyCard(now), now, rating);
  p.cards[w.key] = card;
  p.log.push({ key: w.key, at: now.toISOString(), rating, typed, verdict, confusions, wasNew: !prev, review: log, ...extra });
  return () => { // fortryd
    if (prev) p.cards[w.key] = prev; else delete p.cards[w.key];
    p.log.pop();
  };
}

/** Antal kort, der faktisk vises i dag (forfaldne + nye, inden for dagens grænser). */
export type Kind = 'fresh' | 'learning' | 'review';
export function kind(w: Word, p: Progress): Kind {
  const c = p.cards[w.key];
  return !c ? 'fresh' : c.state === State.Learning || c.state === State.Relearning ? 'learning' : 'review';
}

/** Det der er tilbage i dag, som Anki: nye (inden for grænsen), i gang med at lære, repetitioner. */
export function remaining(words: Word[], p: Progress, now = new Date()) {
  const t = today(p, now);
  const cap = (n: number, limit: number, used: number) => (limit === 0 ? n : Math.max(0, Math.min(n, limit - used)));
  let fresh = 0, learning = 0, review = 0;
  for (const w of words) {
    const c = p.cards[w.key], k = kind(w, p);
    if (k === 'fresh') fresh++;
    else if (k === 'learning' && +c.due - +now < LEARN_AHEAD_MS) learning++;
    else if (k === 'review' && isDue(c, now)) review++;
  }
  return { fresh: cap(fresh, p.settings.newPerDay, t.newCards), learning, review: cap(review, p.settings.reviewsPerDay, t.reviews) };
}

/** Antal "Igen" pr. kort, ud fra loggen. */
export function againCounts(p: Progress) {
  const m = new Map<string, number>();
  for (const e of p.log) if (e.rating === 1) m.set(e.key, (m.get(e.key) ?? 0) + 1);
  return m;
}
export const leeches = (words: Word[], p: Progress) => {
  const a = againCounts(p);
  return words.filter((w) => (a.get(w.key) ?? 0) >= p.settings.leechThreshold);
};
