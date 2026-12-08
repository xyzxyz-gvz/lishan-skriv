// Alt gemmes i appens datamappe: lessons.json (hentede lektioner), progress.json (fremskridt), audio/.
// Import rører aldrig progress.json.
import { BaseDirectory, exists, mkdir, readFile, readTextFile, rename, writeFile, writeTextFile } from '@tauri-apps/plugin-fs';
import { fetch } from '@tauri-apps/plugin-http';
import { parseLesson, parseLink, type Lesson, type Row } from './lishan';
import { emptyProgress, migrate, reviveCard, type Progress } from './srs';

const dir = { baseDir: BaseDirectory.AppData };

async function readJson<T>(name: string): Promise<T | undefined> {
  if (!(await exists(name, dir))) return undefined;
  return JSON.parse(await readTextFile(name, dir)); // en ødelagt fil kaster en fejl i stedet for at blive overskrevet
}

async function writeJson(name: string, data: unknown) {
  await mkdir('', { ...dir, recursive: true });
  await writeTextFile(name + '.tmp', JSON.stringify(data), dir);
  await rename(name + '.tmp', name, { oldPathBaseDir: BaseDirectory.AppData, newPathBaseDir: BaseDirectory.AppData });
}

export async function loadLessons() {
  const lessons = (await readJson<{ lessons: Lesson[] }>('lessons.json'))?.lessons ?? [];
  for (const l of lessons) if (l.raw) l.rows = withoutMissing(parseLesson(l.raw), l.missingAudio ?? []);
  return lessons;
}
const withoutMissing = (rows: Row[], missing: string[]) => {
  for (const r of rows) r.lyd = Object.fromEntries(Object.entries(r.lyd).filter(([, n]) => !missing.includes(n)));
  return rows;
};
export const saveLessons = (lessons: Lesson[]) => writeJson('lessons.json', { lessons });

export async function loadProgress(): Promise<Progress> {
  const p = migrate((await readJson<Progress>('progress.json')) ?? emptyProgress());
  for (const k in p.cards) p.cards[k] = reviveCard(p.cards[k]);
  return p;
}
export const saveProgress = (p: Progress) => writeJson('progress.json', p);

let last = 0;
async function politeFetch(url: string) {
  await new Promise((r) => setTimeout(r, Math.max(0, last + 1050 - Date.now()))); // højst 1 forespørgsel/sek.
  last = Date.now();
  return fetch(url);
}

/** Henter én lektion og lægger den til (eller erstatter samme lektion). Lyd hentes bagefter med fetchAudio. */
export async function importLesson(link: string, lessons: Lesson[]): Promise<Lesson[]> {
  const info = parseLink(link);
  const res = await politeFetch(info.url);
  const raw = res.ok ? await res.text() : '';
  const rows = parseLesson(raw);
  if (!rows.length) throw new Error(`${info.url} findes ikke eller er ikke en ordliste`);
  const lesson: Lesson = { ...info, rows, raw };
  const next = [...lessons.filter((l) => l.url !== lesson.url), lesson]
    .sort((a, b) => a.kapitel - b.kapitel || a.id.localeCompare(b.id, undefined, { numeric: true }));
  await saveLessons(next);
  return next;
}

/** Henter lektionens lydfiler, der ikke allerede ligger lokalt. Fjerner dem, serveren ikke har. */
export async function fetchAudio(lesson: Lesson, onStep: (done: number, total: number) => void) {
  await mkdir('audio', { ...dir, recursive: true });
  const names = [...new Set(lesson.rows.flatMap((r) => Object.values(r.lyd)))];
  const missing = new Set<string>();
  for (const [i, name] of names.entries()) {
    onStep(i, names.length);
    if (await exists(`audio/${name}`, dir)) continue;
    const res = await politeFetch(`https://lishan.fak.dk/sound/ara/${name}`);
    if (res.ok) await writeFile(`audio/${name}`, new Uint8Array(await res.arrayBuffer()), dir);
    else if (res.status === 404) missing.add(name);
    else throw new Error(`Lyd kunne ikke hentes (${res.status})`);
  }
  lesson.missingAudio = [...missing];
  withoutMissing(lesson.rows, lesson.missingAudio);
  onStep(names.length, names.length);
}

const urls = new Map<string, string>();
export async function audioUrl(name: string) {
  if (!urls.has(name)) urls.set(name, URL.createObjectURL(new Blob([await readFile(`audio/${name}`, dir)], { type: 'audio/mpeg' })));
  return urls.get(name)!;
}

// Sikkerhedskopi: én JSON-fil med fremskridt og lektioner (uden lyd; den hentes igen efter import).
type Backup = { format: 'lishan-skriv'; version: 1; exported: string; progress: Progress; lessons: Lesson[] };

export async function exportTo(path: string, progress: Progress, lessons: Lesson[]) {
  const data: Backup = { format: 'lishan-skriv', version: 1, exported: new Date().toISOString(), progress, lessons };
  await writeTextFile(path, JSON.stringify(data));
}

/** Læser en sikkerhedskopi. Den nuværende progress.json gemmes først som progress.backup-<tid>.json. */
export async function importFrom(path: string): Promise<{ progress: Progress; lessons: Lesson[] }> {
  const data = JSON.parse(await readTextFile(path)) as Backup;
  if (data?.format !== 'lishan-skriv' || data.version !== 1 || typeof data.progress?.cards !== 'object' || !Array.isArray(data.lessons))
    throw new Error('Filen er ikke en sikkerhedskopi fra Lishan Skriv.');
  if (await exists('progress.json', dir)) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    await writeTextFile(`progress.backup-${stamp}.json`, await readTextFile('progress.json', dir), dir);
  }
  const progress = migrate(data.progress);
  for (const k in progress.cards) progress.cards[k] = reviveCard(progress.cards[k]);
  await saveLessons(data.lessons);
  await saveProgress(progress);
  return { progress, lessons: await loadLessons() };
}
