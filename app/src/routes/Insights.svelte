<script lang="ts">
  import { againCounts, leeches, type Progress, type Word } from '$lib/srs';
  import { confusions, retention } from '$lib/stats';
  import Forecast from './Forecast.svelte';

  let { progress, words, onLeeches, onShowLeeches }: {
    progress: Progress; words: Word[]; onLeeches: (w: Word[]) => void; onShowLeeches: () => void;
  } = $props();

  const ret = $derived(retention(progress.log));
  const cards = $derived(words.map((w) => progress.cards[w.key]).filter(Boolean));
  const conf = $derived(confusions(progress.log));
  const lee = $derived(leeches(words, progress));
  const again = $derived(againCounts(progress));
</script>

<section class="insights">
  <div class="insight">
    <h3>Fastholdelse</h3>
    <p class="big">{ret.n ? `${ret.pct} %` : '–'}</p>
    <p class="muted">{ret.n} gennemgange, 30 dage</p>
  </div>

  <div class="insight">
    <h3>Forvekslinger</h3>
    {#if conf.length}
      <ul class="pairs">
        {#each conf.slice(0, 5) as [want, got, n] (want + got)}
          <li title="Du skrev {got}, hvor der skulle stå {want}, {n} gange">
            <span class="arabic">{want}</span><span class="muted">→</span><span class="arabic wrong">{got}</span>
            <span class="muted">{n}×</span>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="muted">Ingen endnu</p>
    {/if}
  </div>

  <div class="insight">
    <h3>Leeches</h3>
    <p class="big">{lee.length}</p>
    {#if lee.length}
      <div class="row">
        <button onclick={() => onLeeches([...lee].sort((a, b) => (again.get(b.key) ?? 0) - (again.get(a.key) ?? 0)))}>Øv</button>
        <button class="quiet" onclick={onShowLeeches}>Vis liste</button>
      </div>
    {:else}
      <p class="muted">Kort med {progress.settings.leechThreshold}+ gange "Igen"</p>
    {/if}
  </div>
</section>

<Forecast {cards} />
