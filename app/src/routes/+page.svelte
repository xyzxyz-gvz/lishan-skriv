<script lang="ts">
  import '@fontsource/noto-naskh-arabic/arabic-400.css';
  import '@fontsource/noto-naskh-arabic/arabic-700.css';
  import '../app.css';
  import { onMount } from 'svelte';
  import type { Lesson } from '$lib/lishan';
  import { buildWords, nextWord, remaining, type Progress, type Session } from '$lib/srs';
  import { loadLessons, loadProgress, saveProgress } from '$lib/store';
  import { clock } from '$lib/clock.svelte';
  import Browse from './Browse.svelte';
  import Overview from './Overview.svelte';
  import Practice from './Practice.svelte';

  const TABS = [['lektioner', 'Lektioner'], ['kort', 'Kort']] as const;
  type Tab = (typeof TABS)[number][0];

  let lessons = $state<Lesson[]>([]);
  let progress = $state<Progress>();
  let tab = $state<Tab>('lektioner');
  let session = $state<Session>(); // åben øvelse
  let browseFilter = $state<string>();
  let error = $state('');

  // Puljen: ord fra lektioner, der er slået til, i lektionsrækkefølge.
  const pool = $derived(progress ? [...buildWords(lessons.filter((l) => progress!.enabled.includes(l.url)), progress.edits).values()] : []);
  const ready = $derived(!!progress && !!nextWord(pool, progress));
  const queued = $derived(progress ? Object.values(remaining(pool, progress, clock.now)).reduce((a, b) => a + b) : 0);

  onMount(async () => {
    try {
      [lessons, progress] = await Promise.all([loadLessons(), loadProgress()]);
    } catch (e) {
      error = `Dine data kunne ikke læses, og intet er overskrevet: ${e}`;
    }
  });

  const save = () => saveProgress($state.snapshot(progress!) as Progress).catch((e) => (error = `Kunne ikke gemme: ${e}`));

  const NORMAL: Session = { title: 'Øvelse' };

  function onKey(e: KeyboardEvent) {
    if (!session && e.key === 'Enter' && (e.metaKey || e.ctrlKey) && ready) session = NORMAL;
  }
</script>

<svelte:window onkeydown={onKey} />

{#if error}
  <p class="banner" role="alert">{error}</p>
{/if}
{#if progress}
  {#if session}
    <Practice bind:progress {pool} {save} {session} onExit={() => (session = undefined)} />
  {:else}
    <header class="bar">
      <div class="bar-inner">
        <h1>Lishan Skriv</h1>
        <nav class="segmented" aria-label="Visning">
          {#each TABS as [id, label] (id)}
            <button class:active={tab === id} aria-current={tab === id ? 'page' : undefined} onclick={() => (tab = id)}>{label}</button>
          {/each}
        </nav>
        <button class="primary" disabled={!ready} onclick={() => (session = NORMAL)} title="⌘/Ctrl + Enter">
          {ready ? `Øv nu · ${queued}` : 'Intet at øve'}
        </button>
      </div>
    </header>
    {#if tab === 'lektioner'}
      <Overview bind:lessons bind:progress {save} onPractice={(s) => (session = s)}
        onShowLeeches={() => { browseFilter = 'leeches'; tab = 'kort'; }} />
    {:else if tab === 'kort'}
      <Browse {lessons} bind:progress {save} initialFilter={browseFilter} />
    {/if}
  {/if}
{/if}
