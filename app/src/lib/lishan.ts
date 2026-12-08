// Parser for LISHAN-ordlister. Samme regler som scraper/scrape.py (se dens docstring for formatet).
export type Row = {
  translit: string;
  dansk: string;
  flertal: string;
  arabisk: string;
  arabisk_pausal: string; // Text 4 på skriftsprogssider
  markering: string;
  ordklasse: string;
  ekstra: string;
  skriftsprog: boolean;
  lyd: Record<string, string>; // suffiks (0/1/3/4) -> filnavn
};
export type Lesson = {
  id: string; kursus: string; kapitel: number; url: string; rows: Row[];
  raw?: string; // sidens tekst: rækkerne læses igen ved opstart, så parser-rettelser slår igennem uden ny hentning
  missingAudio?: string[]; // lydfiler serveren ikke har
};

const ARABIC = /[\u0600-\u06FF]/;
const SOUND = /\/sound\/ara\/(ara\d+_(\d))\.mp3$/;
const LINK = /^(?:https?:\/\/lishan\.fak\.dk)?\/?f\/(\d+)\/(\d+)_(\d{1,2})\/?$/;

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s: string) =>
  s.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (m, hex, dec, name) =>
    hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(+dec) : ENT[name] ?? m);
const clean = (s = '') => decode(s.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();

const LATIN = 'A-Za-zÀ-ɏḀ-ỿʼʿɛ'; // inkl. ā ḍ ṣ ʼ ʿ ɛ
const GLUE = [new RegExp(`([\\u0600-\\u06FF])(?=[${LATIN}(])`, 'g'), new RegExp(`([${LATIN})])(?=[\\u0600-\\u06FF])`, 'g')];
const PUNCT = /^[-/،,.…]+$/;
const MARKERS = /\([^)]*\)|\+\s*pron\.?\s*suf\.?/g;

/** Tekst -> arabisk skrift og resten. 'دَوْرٌdōr' -> ['دَوْرٌ', 'dōr']; 'صَحْرَاءُ (f)' -> ['صَحْرَاءُ', '(f)']. */
export function splitText(s: string): [string, string] {
  for (const g of GLUE) s = s.replace(g, '$1 ');
  const toks = s.split(/\s+/).filter(Boolean), ar: string[] = [], rest: string[] = [];
  toks.forEach((t, i) => {
    // bindestreg og "..." mellem arabiske ord hører til skriften (أَبْيَضُ - بَيْضاءُ)
    if (ARABIC.test(t) || (PUNCT.test(t) && ar.length && toks.slice(i + 1).some((x) => ARABIC.test(x)))) ar.push(t);
    else rest.push(t);
  });
  return [ar.join(' '), rest.join(' ')];
}

/** Én celle. Står der et ARA-felt, er dets indhold skriften og resten translitteration. */
function splitCell(raw: string): [string, string] {
  const span = /<span class="ARA">([\s\S]*?)<\/span>/.exec(raw);
  if (!span) return splitText(clean(raw));
  const [ar, rest] = splitText(clean(span[1]));
  return [ar, `${rest} ${clean(raw.replace(span[0], ' '))}`.trim()];
}

export function parseLink(link: string) {
  const m = LINK.exec(link.trim());
  if (!m) throw new Error(`Ikke et LISHAN-lektionslink: ${link}`);
  const [, kursus, ch, nn] = m;
  const n = nn.padEnd(2, '0'); // ét ciffer læses som decimal: 1_1 = 1.10
  return { kursus, kapitel: +ch, id: `${+ch}.${n}`, url: `https://lishan.fak.dk/f/${kursus}/${+ch}_${n}` };
}

export function parseLesson(text: string): Row[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (!lines[0]?.startsWith('Text 1')) return [];
  const rows: Row[] = [];
  for (const line of lines.slice(1)) {
    const c = [...line.split('\t'), ...Array(14).fill('')].slice(0, 14);
    const [t1, t2, t3, t4] = c.slice(0, 4).map(clean);
    if (!(t1 || t4) || !t2) continue;
    const [ar1, rest1] = splitCell(c[0]);
    const msa = !!ar1; // skriftsprogsrække: skriften står i Text 1, evt. med translitteration efter
    const [arabisk, rest] = msa ? [ar1, rest1] : splitCell(c[3]);
    const markering = (rest.match(MARKERS) ?? []).join(' ');
    const lyd: Record<string, string> = {};
    for (const u of c.slice(4, 8)) {
      const m = SOUND.exec(u.trim());
      if (m) lyd[m[2]] = m[1] + '.mp3';
    }
    rows.push({
      translit: msa ? rest.replace(MARKERS, '').replace(/\s+/g, ' ').trim() : t1, dansk: t2, flertal: t3, arabisk,
      arabisk_pausal: msa ? t4 : '', // Text 4: pausalform eller verbalsubstantiv
      markering, ordklasse: clean(c[8]), ekstra: clean(c[9]), skriftsprog: msa, lyd,
    });
  }
  return rows;
}
