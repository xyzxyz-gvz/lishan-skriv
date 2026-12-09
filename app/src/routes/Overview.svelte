<script lang="ts">
  import { parseLink, type Lesson } from '$lib/lishan';
  import { ask, open as openFile, save as saveFile } from '@tauri-apps/plugin-dialog';
  import { buildWords, counts, remaining, type LessonSettings, type Progress, type Session, type Word } from '$lib/srs';
  import { exportTo, fetchAudio, importFrom, importLesson, saveLessons } from '$lib/store';
  import Heatmap from './Heatmap.svelte';
  import Insights from './Insights.svelte';
  import { clock } from '$lib/clock.svelte';

  let { lessons = $bindable(), progress = $bindable(), save, onPractice, onShowLeeches }: {
    lessons: Lesson[]; progress: Progress; save: () => void; onPractice: (s: Session) => void; onShowLeeches: () => void;
  } = $props();

  const PROMPTS = { dansk: 'Dansk', translit: 'Translitteration', begge: 'Dansk + translit', lyd: 'Kun lyd (diktat)' };
  const MARKS = { none: 'Ren skrift', basic: 'Tanwīn og sukūn', all: 'Alle harakat' };

  let link = $state('');
  let status = $state('');
  let busy = $state(false);
  let open = $state<string>(); // lektion med åbne indstillinger

  const chapters = $derived(Map.groupBy(lessons, (l) => l.kapitel));
  const allWords = $derived([...buildWords(lessons, progress.edits).values()]);

  /** Ekstra-session: øv disse lektioner nu, i lektionsrækkefølge. */
  function extra(title: string, list: Lesson[]) {
    const queue = [...buildWords(list, progress.edits).values()];
    if (queue.length) onPractice({ title, queue });
  }
  const leechSession = (queue: Word[]) => onPractice({ title: 'Leeches', queue });

  let backupStatus = $state('');
  async function doExport() {
    const path = await saveFile({ defaultPath: `lishan-skriv-${new Date().toISOString().slice(0, 10)}.json`, filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (!path) return;
    try {
      await exportTo(path, $state.snapshot(progress) as Progress, $state.snapshot(lessons) as Lesson[]);
      backupStatus = `Gemt: ${path}`;
    } catch (e) { backupStatus = `Kunne ikke gemme: ${e}`; }
  }
  async function doImport() {
    const path = await openFile({ filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (!path || !(await ask('Dit nuværende fremskridt erstattes af sikkerhedskopien. En kopi af det nuværende gemmes først i appens datamappe.', { title: 'Importér sikkerhedskopi?', kind: 'warning', okLabel: 'Importér', cancelLabel: 'Annullér' }))) return;
    try {
      ({ progress, lessons } = await importFrom(path));
      backupStatus = 'Importeret. Henter manglende lyd …';
      for (const l of lessons) await fetchAudio(l, (d, t) => (backupStatus = `Lektion ${l.id}: lyd ${d} af ${t} …`));
      await saveLessons(lessons);
      backupStatus = 'Sikkerhedskopien er importeret.';
    } catch (e) { backupStatus = `${e instanceof Error ? e.message : e}`; }
  }

  async function add(e: SubmitEvent) {
    e.preventDefault();
    busy = true;
    try {
      for (const one of link.split(/\s+/).filter(Boolean)) {
        status = `Henter ${one} …`;
        lessons = await importLesson(one, lessons);
        const added = lessons.find((l) => l.url === parseLink(one).url)!;
        if (!progress.enabled.includes(added.url)) progress.enabled.push(added.url);
        save();
        await fetchAudio(added, (d, t) => (status = `Lektion ${added.id}: henter lyd ${d} af ${t} …`));
        await saveLessons(lessons);
        status = `Lektion ${added.id} er hentet (${added.rows.length} ord).`;
      }
      link = '';
    } catch (err) {
      status = `${err instanceof Error ? err.message : err}`;
    } finally {
      busy = false;
    }
  }

  function fold(ch: number) {
    progress.collapsed = progress.collapsed.includes(ch) ? progress.collapsed.filter((c) => c !== ch) : [...progress.collapsed, ch];
    save();
  }

  function toggle(urls: string[], on: boolean) {
    progress.enabled = on ? [...new Set([...progress.enabled, ...urls])] : progress.enabled.filter((u) => !urls.includes(u));
    save();
  }

  /** Tom værdi = brug den globale indstilling. */
  function setOwn<K extends keyof LessonSettings>(url: string, key: K, value: string) {
    const own = { ...progress.lessonSettings[url] };
    if (value === '') delete own[key];
    else own[key] = (key === 'autoAudio' ? value === 'true' : value) as LessonSettings[K];
    progress.lessonSettings[url] = own;
    save();
  }
  const own = (url: string, key: keyof LessonSettings) => String(progress.lessonSettings[url]?.[key] ?? '');
</script>

<main class="page">

  <form class="import" onsubmit={add}>
    <div class="row">
      <label for="link" class="sr-only">Hent lektion</label>
      <input id="link" bind:value={link} placeholder="Hent lektion: indsæt link, fx https://lishan.fak.dk/f/83/1_10" disabled={busy} autocomplete="off" />
      <button disabled={busy || !link.trim()}>Hent</button>
    </div>
    <p class="muted" aria-live="polite">{status}</p>
  </form>

  {#if !lessons.length}
    <p class="muted">Ingen lektioner endnu. Kopiér linket til en ordliste fra lishan.fak.dk og indsæt det ovenfor.</p>
  {/if}

  {#snippet nums(list: Lesson[])}
    {@const r = remaining([...buildWords(list, progress.edits).values()], progress, clock.now)}
    <span class="n fresh" class:zero={!r.fresh}>{r.fresh}</span>
    <span class="n learning" class:zero={!r.learning}>{r.learning}</span>
    <span class="n review" class:zero={!r.review}>{r.review}</span>
  {/snippet}

  {#if lessons.length}
    <div class="decks" role="table" aria-label="Lektioner">
      <div class="deck-row deck-head" role="row">
        <span role="columnheader">Lektion</span><span class="n" role="columnheader">Nye</span>
        <span class="n" role="columnheader">Lærer</span><span class="n" role="columnheader">Forfaldne</span><span></span>
      </div>
      {#each chapters as [ch, list] (ch)}
        {@const urls = list.map((l) => l.url)}
        {@const folded = progress.collapsed.includes(ch)}
        <div class="deck-row chapter-row" role="row">
          <span class="deck-name">
            <button class="quiet fold" aria-expanded={!folded} aria-label="{folded ? 'Fold ud' : 'Fold sammen'}: kapitel {ch}"
              onclick={() => fold(ch)}>{folded ? '+' : '−'}</button>
            <input type="checkbox" aria-label="Kapitel {ch} med i Øv nu" checked={urls.every((u) => progress.enabled.includes(u))}
              onchange={(e) => toggle(urls, e.currentTarget.checked)} />
            <button class="deck-link" onclick={() => extra(`Kapitel ${ch}`, list)} title="Øv alle ordene i kapitlet nu"><strong>Kapitel {ch}</strong></button>
          </span>
          {@render nums(list)}
          <span></span>
        </div>
        {#if !folded}
          {#each list as l (l.url)}
            {@const custom = Object.keys(progress.lessonSettings[l.url] ?? {}).length > 0}
            <div class="deck-row lesson-row" role="row">
              <span class="deck-name">
                <input type="checkbox" aria-label="Lektion {l.id} med i Øv nu" checked={progress.enabled.includes(l.url)} onchange={(e) => toggle([l.url], e.currentTarget.checked)} />
                <button class="deck-link" onclick={() => extra(`Lektion ${l.id}`, [l])}
                  title="Øv alle ordene i lektionen nu · {counts([...buildWords([l], progress.edits).values()], progress).pct} % øvet">{l.id}</button>
              </span>
              {@render nums([l])}
              <span class="deck-actions">
                <button class="quiet gear" class:custom aria-expanded={open === l.url} aria-label="Indstillinger for {l.id}"
                  title={custom ? 'Lektionen har egne indstillinger' : 'Indstillinger for lektionen'}
                  onclick={() => (open = open === l.url ? undefined : l.url)}>⚙︎</button>
              </span>
            </div>
            {#if open === l.url}
              <div class="lesson-settings">
                <label>Visning
                  <select value={own(l.url, 'prompt')} onchange={(e) => setOwn(l.url, 'prompt', e.currentTarget.value)}>
                    <option value="">Standard ({PROMPTS[progress.settings.prompt]})</option>
                    {#each Object.entries(PROMPTS) as [v, t] (v)}<option value={v}>{t}</option>{/each}
                  </select>
                </label>
                <label>Tegn der tæller
                  <select value={own(l.url, 'marks')} onchange={(e) => setOwn(l.url, 'marks', e.currentTarget.value)}>
                    <option value="">Standard ({MARKS[progress.settings.marks]})</option>
                    {#each Object.entries(MARKS) as [v, t] (v)}<option value={v}>{t}</option>{/each}
                  </select>
                </label>
                <label>Auto-lyd
                  <select value={own(l.url, 'autoAudio')} onchange={(e) => setOwn(l.url, 'autoAudio', e.currentTarget.value)}>
                    <option value="">Standard ({progress.settings.autoAudio ? 'til' : 'fra'})</option>
                    <option value="true">Til</option><option value="false">Fra</option>
                  </select>
                </label>
              </div>
            {/if}
          {/each}
        {/if}
      {/each}
    </div>
  {/if}

  <section class="stats" aria-labelledby="stats-h">
    <h2 id="stats-h" class="section-h">Statistik</h2>
    <Heatmap {progress} />
  {#if progress.log.length}<Insights {progress} words={allWords} onLeeches={leechSession} {onShowLeeches} />{/if}
  </section>

  <details class="settings">
    <summary>Indstillinger</summary>
    <div class="grid" onchange={save}>
      <h3>Standard for alle lektioner</h3>
      <label>Visning
        <select bind:value={progress.settings.prompt}>
          {#each Object.entries(PROMPTS) as [v, t] (v)}<option value={v}>{t}</option>{/each}
        </select>
      </label>
      <label>Tegn der tæller
        <select bind:value={progress.settings.marks}>
          {#each Object.entries(MARKS) as [v, t] (v)}<option value={v}>{t}</option>{/each}
        </select>
      </label>
      <p class="muted">Hamza (ء أ إ ؤ ئ آ) tæller altid. "Ren skrift" ignorerer alle vokaltegn, også tanwīn og sukūn.</p>
      <label><input type="checkbox" bind:checked={progress.settings.autoAudio} /> Afspil lyd automatisk</label>

      <h3>Visning</h3>
      <label><input type="checkbox" bind:checked={progress.settings.showHarakat} /> Vis harakat i facit</label>
      <label>Skriftstørrelse (px) <input type="number" min="24" max="120" bind:value={progress.settings.arabicSize} /></label>
      <label>Standardlyd
        <select bind:value={progress.settings.audio}>
          <option value="0">Skriftsprogsform (arabisk skrift)</option>
          <option value="3">Dialektform (translitteration)</option>
        </select>
      </label>
      <label>Flere ord med samme danske betydning
        <select bind:value={progress.settings.ambiguous}>
          <option value="hint">Vis translitteration som hint</option>
          <option value="accept">Godtag alle mulige svar</option>
        </select>
      </label>
      <label>Ord uden arabisk skrift
        <select bind:value={progress.settings.noArabic}>
          <option value="info">Vis i kortlisten (med lyd)</option>
          <option value="skip">Skjul helt</option>
        </select>
      </label>

      <h3>Planlægning</h3>
      <label>Nye kort pr. dag <input type="number" min="0" bind:value={progress.settings.newPerDay} /></label>
      <label>Gennemgange pr. dag <input type="number" min="0" bind:value={progress.settings.reviewsPerDay} /></label>
      <p class="muted">0 betyder ubegrænset.</p>
      <label>Ønsket fastholdelse <input type="number" min="0.7" max="0.99" step="0.01" bind:value={progress.settings.retention} /></label>
      <label>Leech efter antal "Igen" <input type="number" min="1" bind:value={progress.settings.leechThreshold} /></label>
    </div>
    <h3>Sikkerhedskopi</h3>
    <div class="row backup">
      <button onclick={doExport}>Eksportér …</button>
      <button onclick={doImport}>Importér …</button>
    </div>
    <p class="muted" aria-live="polite">{backupStatus || 'Fremskridt, indstillinger og lektioner i én JSON-fil. Lyden hentes igen efter import.'}</p>
  </details>
</main>
