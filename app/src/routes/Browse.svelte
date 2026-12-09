<script lang="ts">
  import { untrack } from 'svelte';
  import { State } from 'ts-fsrs';
  import { normalize } from '$lib/arabic';
  import type { Lesson } from '$lib/lishan';
  import { againCounts, buildWords, isDue, type EditableField, type Progress, type Word } from '$lib/srs';
  import { audioUrl } from '$lib/store';

  let { lessons, progress = $bindable(), save, initialFilter }: {
    lessons: Lesson[]; progress: Progress; save: () => void; initialFilter?: string;
  } = $props();

  const STATE = { [State.New]: 'Ny', [State.Learning]: 'Lærer', [State.Review]: 'Gennemgang', [State.Relearning]: 'Genlærer' };
  const SOUND: Record<string, string> = { '0': 'Skriftsprog', '1': 'Skriftsprog, flertal', '3': 'Dialekt', '4': 'Dialekt, flertal' };
  const FILTERS = { alle: 'Alle', nye: 'Nye', forfaldne: 'Forfaldne', lærte: 'Øvede', leeches: 'Leeches', rettet: 'Rettede', uden: 'Uden arabisk' };
  const FIELDS: [EditableField, string][] = [['arabisk', 'Arabisk'], ['translit', 'Translitteration'], ['dansk', 'Dansk'], ['ordklasse', 'Ordklasse'], ['ekstra', 'Ekstra info']];
  type SortKey = 'lektion' | 'arabisk' | 'translit' | 'dansk' | 'status' | 'due' | 'lapses';
  const COLS: [SortKey, string][] = [['arabisk', 'Arabisk'], ['translit', 'Translit'], ['dansk', 'Dansk'], ['lektion', 'Lektion'], ['status', 'Status'], ['due', 'Forfalder'], ['lapses', 'Fejl']];

  let query = $state('');
  let filter = $state(untrack(() => (initialFilter ?? 'alle') as keyof typeof FILTERS));
  let lessonFilter = $state('');
  let sort = $state<{ key: SortKey; dir: 1 | -1 }>({ key: 'lektion', dir: 1 });
  let selected = $state<string>();
  let draft = $state<Record<EditableField, string>>();

  const order = $derived(new Map(lessons.map((l, i) => [l.url, i])));
  const lessonId = $derived(new Map(lessons.map((l) => [l.url, l.id])));
  const original = $derived(buildWords(lessons, {}, true)); // til at se, hvad der er rettet
  const all = $derived([...buildWords(lessons, progress.edits, progress.settings.noArabic === 'info' || filter === 'uden').values()]);
  const now = new Date();
  const again = $derived(againCounts(progress));
  const isLeech = (w: Word) => (again.get(w.key) ?? 0) >= progress.settings.leechThreshold;

  function sortValue(w: Word, key: SortKey): string | number {
    const c = progress.cards[w.key];
    switch (key) {
      case 'lektion': return Math.min(...w.lessons.map((u) => order.get(u) ?? 1e9));
      case 'status': return !w.arabisk ? 9 : c ? c.state : -1;
      case 'due': return c ? +c.due : Infinity;
      case 'lapses': return c?.lapses ?? 0;
      case 'arabisk': return normalize(w.arabisk, 'none');
      default: return w[key].toLowerCase();
    }
  }

  const rows = $derived.by(() => {
    const q = normalize(query, 'none').toLowerCase();
    const list = all.filter((w) => {
      const c = progress.cards[w.key];
      const ok = { alle: true, nye: !c && !!w.arabisk, forfaldne: !!c && isDue(c, now), lærte: !!c, leeches: isLeech(w), rettet: !!progress.edits[w.key], uden: !w.arabisk }[filter];
      return ok && (!lessonFilter || w.lessons.includes(lessonFilter))
        && (!q || `${normalize(w.arabisk, 'none')} ${w.translit} ${w.dansk}`.toLowerCase().includes(q));
    });
    const { key, dir } = sort;
    return list.sort((a, b) => {
      const x = sortValue(a, key), y = sortValue(b, key);
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'da')) * dir;
    });
  });
  const current = $derived(all.find((w) => w.key === selected));
  const history = $derived(current ? progress.log.filter((e) => e.key === current.key).slice(-8).reverse() : []);

  const fmt = (d: Date) => d.toLocaleDateString('da-DK', { day: 'numeric', month: 'short', year: 'numeric' });
  async function play(name: string) {
    new Audio(await audioUrl(name)).play().catch(() => {});
  }
  function sortBy(key: SortKey) {
    sort = { key, dir: sort.key === key ? (-sort.dir as 1 | -1) : 1 };
  }
  function select(key: string) {
    selected = key;
    draft = undefined;
  }

  function startEdit() {
    if (current) draft = Object.fromEntries(FIELDS.map(([f]) => [f, current[f]])) as Record<EditableField, string>;
  }
  function saveEdit(e: SubmitEvent) {
    e.preventDefault();
    if (!current || !draft) return;
    const orig = original.get(current.key)!;
    // gem kun felter, der afviger fra lishan, så en ny import stadig opdaterer resten
    const changed = Object.fromEntries(FIELDS.filter(([f]) => draft![f].trim() !== orig[f]).map(([f]) => [f, draft![f].trim()]));
    if (Object.keys(changed).length) progress.edits[current.key] = changed;
    else delete progress.edits[current.key];
    draft = undefined;
    save();
  }
  function resetEdit() {
    if (!current) return;
    delete progress.edits[current.key];
    draft = undefined;
    save();
  }

  function onKey(e: KeyboardEvent) {
    if (draft) { if (e.key === 'Escape') draft = undefined; return; } // redigerer
    const inField = ['INPUT', 'SELECT', 'TEXTAREA'].includes((e.target as HTMLElement).tagName);
    if (!rows.length || (inField && e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    const i = rows.findIndex((w) => w.key === selected);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = rows[Math.min(rows.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)))];
      select(next.key);
      document.getElementById(`w-${CSS.escape(next.key)}`)?.scrollIntoView({ block: 'nearest' });
    } else if (e.code === 'Space' && current) {
      e.preventDefault();
      const name = current.lyd[progress.settings.audio] ?? Object.values(current.lyd)[0];
      if (name) play(name);
    } else if (e.key === 'Enter' && current) {
      e.preventDefault();
      startEdit();
    }
  }
</script>

<svelte:window onkeydown={onKey} />

<main class="page wide browse">
  <div class="toolbar">
    <input type="search" bind:value={query} placeholder="Søg i arabisk, translitteration eller dansk" aria-label="Søg i kort" />
    <select bind:value={filter} aria-label="Status">
      {#each Object.entries(FILTERS) as [v, t] (v)}<option value={v}>{t}</option>{/each}
    </select>
    <select bind:value={lessonFilter} aria-label="Lektion">
      <option value="">Alle lektioner</option>
      {#each lessons as l (l.url)}<option value={l.url}>{l.id}</option>{/each}
    </select>
    <span class="muted">{rows.length} kort</span>
  </div>

  <div class="browse-split">
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            {#each COLS as [key, label] (key)}
              <th aria-sort={sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
                <button class="th" onclick={() => sortBy(key)}>{label}{sort.key === key ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}</button>
              </th>
            {/each}
          </tr>
        </thead>
        <tbody>
          {#each rows as w (w.key)}
            {@const c = progress.cards[w.key]}
            <tr id="w-{w.key}" class:selected={w.key === selected} onclick={() => select(w.key)}>
              <td class="arabic cell-ar" dir="rtl" lang="ar">{w.arabisk || '—'}</td>
              <td class="translit-cell">{w.translit}</td>
              <td>{w.dansk}{progress.edits[w.key] ? ' ✎' : ''}{isLeech(w) ? ' ⚑' : ''}</td>
              <td class="num">{w.lessons.map((u) => lessonId.get(u)).join(', ')}</td>
              <td>{w.arabisk ? (c ? STATE[c.state] : 'Ny') : 'Kun info'}</td>
              <td class="num">{c ? fmt(c.due) : ''}</td>
              <td class="num">{c?.lapses || ''}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>

    <aside class="detail" aria-live="polite">
      {#if current && draft}
        <form class="edit" onsubmit={saveEdit}>
          {#each FIELDS as [f, label] (f)}
            <label>{label}
              {#if f === 'arabisk'}
                <input class="arabic" dir="rtl" lang="ar" bind:value={draft[f]} />
              {:else}
                <input bind:value={draft[f]} />
              {/if}
            </label>
          {/each}
          <p class="muted">Rettelser gemmes hos dig og overlever ny hentning af lektionen. Fremskridtet på kortet bevares.</p>
          <div class="row">
            <button class="primary">Gem</button>
            <button type="button" onclick={() => (draft = undefined)}>Annullér</button>
          </div>
        </form>
      {:else if current}
        {@const c = progress.cards[current.key]}
        {#if current.arabisk}<p class="arabic detail-ar" dir="rtl" lang="ar">{current.arabisk}</p>{/if}
        {#if current.translit}<p class="translit">{current.translit}</p>{/if}
        <p class="detail-da">{current.dansk}</p>
        {#if current.ordklasse || current.ekstra}<p class="muted">{[current.ordklasse, current.ekstra].filter(Boolean).join(' · ')}</p>{/if}
        <div class="sounds">
          {#each Object.entries(current.lyd) as [k, name] (k)}
            <button onclick={() => play(name)}>▶ {SOUND[k] ?? k}</button>
          {/each}
        </div>
        <div class="row">
          <button onclick={startEdit} title="Enter">Redigér</button>
          {#if progress.edits[current.key]}<button class="quiet" onclick={resetEdit}>Brug lishans version</button>{/if}
        </div>
        {#if c}
          <dl class="facts">
            <dt>Status</dt><dd>{STATE[c.state]}</dd>
            <dt>Forfalder</dt><dd>{fmt(c.due)}</dd>
            <dt>Gennemgange</dt><dd>{c.reps}</dd>
            <dt>Glemt</dt><dd>{c.lapses} gange</dd>
            <dt>"Igen" i alt</dt><dd>{again.get(current.key) ?? 0}{isLeech(current) ? ' · leech' : ''}</dd>
            <dt>Stabilitet</dt><dd>{c.stability.toFixed(1)} dage</dd>
          </dl>
          <h3>Seneste svar</h3>
          <ul class="history">
            {#each history as e (e.at)}
              <li><span class="arabic" dir="rtl" lang="ar">{e.typed}</span> <span class="muted">{['', 'Igen', 'Svær', 'God', 'Let'][e.rating]} · {fmt(new Date(e.at))}</span></li>
            {/each}
          </ul>
        {:else if current.arabisk}
          <p class="muted">Ikke øvet endnu.</p>
        {:else}
          <p class="muted">Lishan har ingen arabisk skrift for dette ord. Tryk Redigér og skriv den selv, så kan ordet øves.</p>
        {/if}
      {:else}
        <p class="muted">Vælg et kort. ↑/↓ flytter, mellemrum afspiller lyd, Enter redigerer. Klik på en kolonne for at sortere.</p>
      {/if}
    </aside>
  </div>
</main>
