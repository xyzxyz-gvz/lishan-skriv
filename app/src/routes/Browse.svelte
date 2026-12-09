<script lang="ts">
  import { untrack } from 'svelte';
  import { State, type Card } from 'ts-fsrs';
  import { normalize } from '$lib/arabic';
  import type { Lesson } from '$lib/lishan';
  import { againCounts, buildWords, interval, isDue, retrievability, type EditableField, type Progress, type Word } from '$lib/srs';
  import { audioUrl } from '$lib/store';
  import { clock } from '$lib/clock.svelte';

  let { lessons, progress = $bindable(), save, initialFilter }: {
    lessons: Lesson[]; progress: Progress; save: () => void; initialFilter?: string;
  } = $props();

  const STATE = { [State.New]: 'Ny', [State.Learning]: 'Lærer', [State.Review]: 'Gennemgang', [State.Relearning]: 'Genlærer' };
  const SOUND: Record<string, string> = { '0': 'Skriftsprog', '1': 'Skriftsprog, flertal', '3': 'Dialekt', '4': 'Dialekt, flertal' };
  const RATING = ['', 'Igen', 'Svær', 'God', 'Let'];
  // Som Ankis sidepanel: faste søgninger med antal.
  const FILTERS = { alle: 'Alle kort', nye: 'Nye', lærer: 'Lærer', forfaldne: 'Forfaldne i dag', lærte: 'Øvede', leeches: 'Leeches', rettet: 'Rettede', uden: 'Uden arabisk' };
  type Filter = keyof typeof FILTERS;
  const FIELDS: [EditableField, string][] = [['arabisk', 'Arabisk'], ['translit', 'Translitteration'], ['dansk', 'Dansk'], ['ordklasse', 'Ordklasse'], ['ekstra', 'Ekstra info']];
  type SortKey = 'lektion' | 'arabisk' | 'dansk' | 'status' | 'due';
  const COLS: [SortKey, string][] = [['arabisk', 'Arabisk'], ['dansk', 'Dansk'], ['lektion', 'Lektion'], ['status', 'Status'], ['due', 'Forfalder']];

  let query = $state('');
  let filter = $state<Filter>(untrack(() => (initialFilter ?? 'alle') as Filter));
  let scope = $state(''); // '' = alle, 'ch:3' = kapitel, ellers en lektions-url
  let sort = $state<{ key: SortKey; dir: 1 | -1 }>({ key: 'lektion', dir: 1 });
  let selected = $state<string>();
  let draft = $state<Record<EditableField, string>>();
  let search = $state<HTMLInputElement>();

  const now = $derived(clock.now);
  const chapters = $derived(Map.groupBy(lessons, (l) => l.kapitel));
  const order = $derived(new Map(lessons.map((l, i) => [l.url, i])));
  const lessonOf = $derived(new Map(lessons.map((l) => [l.url, l])));
  const original = $derived(buildWords(lessons, {}, true)); // til at se, hvad der er rettet
  const all = $derived([...buildWords(lessons, progress.edits, true).values()]);
  const again = $derived(againCounts(progress));
  const isLeech = (w: Word) => (again.get(w.key) ?? 0) >= progress.settings.leechThreshold;
  const learning = (c?: Card) => !!c && (c.state === State.Learning || c.state === State.Relearning);

  function matches(w: Word, f: Filter) {
    const c = progress.cards[w.key];
    if (f !== 'uden' && !w.arabisk) return false; // ord uden MSA-stavning øves ikke
    return { alle: true, nye: !c, lærer: learning(c), forfaldne: !!c && isDue(c, now), lærte: !!c, leeches: isLeech(w), rettet: !!progress.edits[w.key], uden: !w.arabisk }[f];
  }
  const inScope = (w: Word, s: string) =>
    !s || (s.startsWith('ch:') ? w.lessons.some((u) => lessonOf.get(u)?.kapitel === +s.slice(3)) : w.lessons.includes(s));
  const filterCounts = $derived(Object.fromEntries(Object.keys(FILTERS).map((f) => [f, all.filter((w) => inScope(w, scope) && matches(w, f as Filter)).length])));
  const scopeCount = (s: string) => all.filter((w) => inScope(w, s) && matches(w, filter)).length;

  function sortValue(w: Word, key: SortKey): string | number {
    const c = progress.cards[w.key];
    switch (key) {
      case 'lektion': return Math.min(...w.lessons.map((u) => order.get(u) ?? 1e9));
      case 'status': return !w.arabisk ? 9 : c ? c.state : -1;
      case 'due': return c ? +c.due : Infinity;
      case 'arabisk': return normalize(w.arabisk, 'none');
      default: return w[key].toLowerCase();
    }
  }

  const rows = $derived.by(() => {
    const q = normalize(query, 'none').toLowerCase();
    const list = all.filter((w) => matches(w, filter) && inScope(w, scope)
      && (!q || `${normalize(w.arabisk, 'none')} ${w.translit} ${w.dansk}`.toLowerCase().includes(q)));
    const { key, dir } = sort;
    return list.sort((a, b) => {
      const x = sortValue(a, key), y = sortValue(b, key);
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'da')) * dir;
    });
  });
  const current = $derived(all.find((w) => w.key === selected));
  const history = $derived(current ? progress.log.filter((e) => e.key === current.key).reverse() : []);

  const fmt = (d: Date) => d.toLocaleDateString('da-DK', { day: 'numeric', month: 'short', year: 'numeric' });
  const pct = (x: number) => `${Math.round(x * 100)} %`;
  /** Forfald relativt, så man kan se det med et blik: "i dag", "i morgen", "om 5d", "3d over". */
  function due(c: Card) {
    if (isDue(c, now)) return +c.due > +now - 86_400_000 ? 'i dag' : `${interval(now, c.due)} over`;
    const days = Math.round((new Date(c.due).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86_400_000);
    return days === 1 ? 'i morgen' : `om ${interval(c.due, now)}`;
  }
  const kind = (w: Word, c?: Card) => (!w.arabisk ? 'none' : !c ? 'fresh' : learning(c) ? 'learning' : 'review');

  async function play(name: string) {
    new Audio(await audioUrl(name)).play().catch(() => {});
  }
  function sortBy(key: SortKey) {
    sort = { key, dir: sort.key === key ? (-sort.dir as 1 | -1) : 1 };
  }
  function select(key?: string) {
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
    if ((e.metaKey || e.ctrlKey) && e.code === 'KeyF') { e.preventDefault(); return search?.focus(); }
    const inField = ['INPUT', 'SELECT', 'TEXTAREA'].includes((e.target as HTMLElement).tagName);
    if (e.key === 'Escape') { if (inField) (e.target as HTMLElement).blur(); else select(); return; }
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

<main class="browser" class:with-detail={!!current}>
  <nav class="side" aria-label="Filtre">
    <h3>Status</h3>
    <ul>
      {#each Object.entries(FILTERS) as [f, label] (f)}
        <li><button class="side-item" class:on={filter === f} aria-pressed={filter === f} onclick={() => (filter = f as Filter)}>
          <span>{label}</span><span class="side-n">{filterCounts[f]}</span>
        </button></li>
      {/each}
    </ul>
    <h3>Lektioner</h3>
    <ul>
      <li><button class="side-item" class:on={!scope} aria-pressed={!scope} onclick={() => (scope = '')}><span>Alle</span><span class="side-n">{scopeCount('')}</span></button></li>
      {#each chapters as [ch, list] (ch)}
        <li><button class="side-item" class:on={scope === `ch:${ch}`} aria-pressed={scope === `ch:${ch}`} onclick={() => (scope = `ch:${ch}`)}>
          <span>Kapitel {ch}</span><span class="side-n">{scopeCount(`ch:${ch}`)}</span>
        </button></li>
        {#each list as l (l.url)}
          <li><button class="side-item sub" class:on={scope === l.url} aria-pressed={scope === l.url} onclick={() => (scope = l.url)}>
            <span>{l.id}</span><span class="side-n">{scopeCount(l.url)}</span>
          </button></li>
        {/each}
      {/each}
    </ul>
  </nav>

  <section class="browse-main">
    <div class="toolbar">
      <input type="search" bind:this={search} bind:value={query} placeholder="Søg i arabisk, translitteration eller dansk (⌘F)" aria-label="Søg i kort" />
      <span class="muted">{rows.length} kort</span>
    </div>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            {#each COLS as [key, label] (key)}
              <th aria-sort={sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'} class="col-{key}">
                <button class="th" onclick={() => sortBy(key)}>{label}<span class="arrow">{sort.key === key ? (sort.dir === 1 ? '▲' : '▼') : ''}</span></button>
              </th>
            {/each}
          </tr>
        </thead>
        <tbody>
          {#each rows as w (w.key)}
            {@const c = progress.cards[w.key]}
            {@const k = kind(w, c)}
            <tr id="w-{w.key}" class:selected={w.key === selected} onclick={() => select(w.key)} aria-selected={w.key === selected}>
              <td class="arabic cell-ar" dir="rtl" lang="ar">{w.arabisk || '—'}</td>
              <td class="cell-da" title="{w.dansk}{w.translit ? ` · ${w.translit}` : ''}">
                <span class="da">{w.dansk}</span>
                {#if w.translit}<span class="tr">{w.translit}</span>{/if}
                {#if progress.edits[w.key]}<span class="tag" title="Rettet af dig">rettet</span>{/if}
                {#if isLeech(w)}<span class="tag leech" title="{again.get(w.key)} gange Igen">leech</span>{/if}
              </td>
              <td class="num col-lektion">{w.lessons.map((u) => lessonOf.get(u)?.id).join(', ')}</td>
              <td><span class="pill {k}">{k === 'none' ? 'Uden arabisk' : c ? STATE[c.state] : 'Ny'}</span></td>
              <td class="num" class:overdue={!!c && isDue(c, now)} title={c ? fmt(c.due) : ''}>{c ? due(c) : ''}</td>
            </tr>
          {:else}
            <tr><td colspan="5" class="empty muted">Ingen kort matcher.</td></tr>
          {/each}
        </tbody>
      </table>
    </div>
    <p class="keys muted">↑/↓ vælg · mellemrum lyd · Enter redigér · Esc luk · klik på en kolonne for at sortere</p>
  </section>

  {#if current}
    <aside class="detail" aria-label="Kort">
      <button class="quiet close" onclick={() => select()} aria-label="Luk" title="Esc">✕</button>
      {#if draft}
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
      {:else}
        {@const c = progress.cards[current.key]}
        {#if current.arabisk}<p class="arabic detail-ar" dir="rtl" lang="ar">{current.arabisk}</p>{/if}
        {#if current.translit}<p class="translit">{current.translit}</p>{/if}
        <p class="detail-da">{current.dansk}</p>
        {#if current.ordklasse || current.ekstra}<p class="muted">{[current.ordklasse, current.ekstra].filter(Boolean).join(' · ')}</p>{/if}
        <div class="sounds">
          {#each Object.entries(current.lyd) as [k, name] (k)}
            <button class="small" onclick={() => play(name)}>▶ {SOUND[k] ?? k}</button>
          {/each}
        </div>
        <div class="row">
          <button onclick={startEdit} title="Enter">Redigér</button>
          {#if progress.edits[current.key]}<button class="quiet" onclick={resetEdit}>Brug lishans version</button>{/if}
        </div>

        <h3>Kortinfo</h3>
        {#if c}
          <dl class="facts">
            <dt>Lektion</dt><dd>{current.lessons.map((u) => lessonOf.get(u)?.id).join(', ')}</dd>
            <dt>Status</dt><dd>{STATE[c.state]}</dd>
            <dt>Forfalder</dt><dd>{fmt(c.due)} · {due(c)}</dd>
            <dt>Genkaldelse nu</dt><dd>{pct(retrievability(progress, c, now))}</dd>
            <dt>Stabilitet</dt><dd>{c.stability.toLocaleString('da-DK', { maximumFractionDigits: 1 })} dage</dd>
            <dt>Sværhedsgrad</dt><dd>{c.difficulty.toLocaleString('da-DK', { maximumFractionDigits: 1 })} / 10</dd>
            <dt>Gennemgange</dt><dd>{c.reps}</dd>
            <dt>Glemt</dt><dd>{c.lapses} gange{isLeech(current) ? ' · leech' : ''}</dd>
            {#if history.length}<dt>Første gang</dt><dd>{fmt(new Date(history[history.length - 1].at))}</dd>{/if}
          </dl>
          <h3>Gennemgange</h3>
          <table class="revlog">
            <tbody>
              {#each history.slice(0, 12) as e (e.at)}
                <tr>
                  <td class="num muted">{new Date(e.at).toLocaleDateString('da-DK', { day: 'numeric', month: 'short' })}</td>
                  <td><span class="r r{e.rating}">{RATING[e.rating]}</span></td>
                  <td class="arabic" dir="rtl" lang="ar">{e.typed}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        {:else if current.arabisk}
          <p class="muted">Ikke øvet endnu.</p>
        {:else}
          <p class="muted">Lishan har ingen MSA-stavning for dette ord, så det springes over. Tryk Redigér, hvis du vil skrive den selv.</p>
        {/if}
      {/if}
    </aside>
  {/if}
</main>
