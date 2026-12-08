// Normalisering og bogstav-diff for arabisk stavning.
// Tegnkrav ('marks'):
//   'all'   alle tegn tæller
//   'basic' fatha, damma, kasra, shadda og lille alif ignoreres; tanwīn (ً ٌ ٍ) og sukūn (ْ) tæller
//   'none'  ren skrift: alle vokaltegn ignoreres
// Hamza tæller altid (ء أ إ ؤ ئ آ er bogstaver, ikke tegn), så أ er aldrig det samme som ا.
export type Marks = 'none' | 'basic' | 'all';
const STRIP: Record<Marks, RegExp | null> = {
  all: null,
  basic: /[َُِّٰ]/g,
  none: /[ً-ْٰ]/g,
};
const MARK = /\p{M}/u;

export function normalize(s: string, marks: Marks): string {
  // tatwīl og tegnsætning (... ؟ ! osv.) tæller ikke
  let t = s.normalize('NFC').replace(/[ـ.…؟?!:؛;"'«»()[\]]/g, '').replace(/\s+/g, ' ').trim();
  const strip = STRIP[marks];
  if (strip) t = t.replace(strip, '');
  return t.normalize('NFC'); // NFC ordner også shadda+vokal i fast rækkefølge
}

const seg = new Intl.Segmenter('ar', { granularity: 'grapheme' });
export const graphemes = (s: string) => Array.from(seg.segment(s), (x) => x.segment);
export const base = (g: string) => [...g].filter((c) => !MARK.test(c)).join('');

export type Op =
  | { kind: 'ok'; exp: string; got: string }
  | { kind: 'harakat' | 'wrong'; exp: string; got: string }
  | { kind: 'missing'; exp: string }
  | { kind: 'extra'; got: string };

/** Justerer svaret mod facit pr. grapheme-klynge (bogstav + dets tegn). Facit-rækkefølge. */
export function diff(expected: string, typed: string): Op[] {
  const a = graphemes(expected), b = graphemes(typed);
  const cost = (x: string, y: string) => (x === y ? 0 : base(x) === base(y) ? 0.5 : 1);
  const n = a.length, m = b.length;
  const d = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: m + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= m; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost(a[i - 1], b[j - 1]));
  const ops: Op[] = [];
  let i = n, j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && d[i][j] === d[i - 1][j - 1] + cost(a[i - 1], b[j - 1])) {
      const c = cost(a[i - 1], b[j - 1]);
      ops.push({ kind: c === 0 ? 'ok' : c < 1 ? 'harakat' : 'wrong', exp: a[i - 1], got: b[j - 1] });
      i--; j--;
    } else if (i > 0 && d[i][j] === d[i - 1][j] + 1) {
      ops.push({ kind: 'missing', exp: a[--i] });
    } else {
      ops.push({ kind: 'extra', got: b[--j] });
    }
  }
  return ops.reverse();
}

export type Verdict = 'perfect' | 'harakat' | 'letters';
export const verdict = (ops: Op[]): Verdict =>
  ops.every((o) => o.kind === 'ok') ? 'perfect' : ops.every((o) => o.kind === 'ok' || o.kind === 'harakat') ? 'harakat' : 'letters';

/** Facit kan have varianter ("أَنْهُرٌ، أَنْهَارٌ", "أَبْيَضُ - بَيْضاءُ"). Retter mod den variant, der ligner svaret mest. */
export function check(answer: string, typed: string, marks: Marks) {
  const t = normalize(typed, marks);
  const score = (ops: Op[]) => ops.filter((o) => o.kind !== 'ok').length;
  return answer
    .split(/\s*[،,/]\s*|\s+-\s+/)
    .filter(Boolean)
    .map((v) => diff(normalize(v, marks), t))
    .reduce((best, ops) => (score(ops) < score(best) ? ops : best));
}
