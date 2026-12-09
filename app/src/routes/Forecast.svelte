<script lang="ts">
  import type { Card } from 'ts-fsrs';
  import { forecast } from '$lib/stats';
  import { clock } from '$lib/clock.svelte';

  let { cards }: { cards: Card[] } = $props();

  // Som Ankis "Fremtidige forfald": dage for kort sigt, uger for et år.
  const RANGES = { '1 md': [30, 1], '3 md': [90, 1], '1 år': [364, 7] } as const;
  type Range = keyof typeof RANGES;
  let range = $state<Range>('1 md');
  let tip = $state<{ text: string; x: number; y: number }>();

  const now = $derived(clock.now);
  const fc = $derived(forecast(cards, RANGES[range][0], now, RANGES[range][1]));
  const week = $derived(forecast(cards, 7, now));
  const max = $derived(Math.max(1, ...fc.map((b) => b.n)));
  const total = $derived(fc.reduce((s, b) => s + b.n, 0));
  const avg = $derived(total / RANGES[range][0]);
  const n1 = (x: number) => x.toLocaleString('da-DK', { maximumFractionDigits: 1 });
  const date = (d: Date) => d.toLocaleDateString('da-DK', { day: 'numeric', month: 'short' });

  function label(i: number) {
    const d = fc[i].day;
    if (RANGES[range][1] === 7) return `uge fra ${date(d)}`;
    return i === 0 ? 'i dag (inkl. forfaldne)' : i === 1 ? 'i morgen' : d.toLocaleDateString('da-DK', { weekday: 'short', day: 'numeric', month: 'short' });
  }
  // få, faste aksemærker: i dag og ca. hver fjerdedel
  const ticks = $derived(new Set([0, ...[1, 2, 3].map((q) => Math.round((fc.length * q) / 4))]));

  function show(e: MouseEvent, i: number) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    tip = { text: `${label(i)} · ${fc[i].n} kort`, x: r.left + r.width / 2, y: r.top };
  }
</script>

<section class="forecast">
  <div class="heat-head">
    <h3>Forfalder</h3>
    <div class="segmented small" role="group" aria-label="Periode">
      {#each Object.keys(RANGES) as r (r)}
        <button class:active={range === r} aria-pressed={range === r} onclick={() => (range = r as Range)}>{r}</button>
      {/each}
    </div>
  </div>

  <dl class="summary">
    <div><dt>I dag</dt><dd>{week[0].n}</dd></div>
    <div><dt>I morgen</dt><dd>{week[1].n}</dd></div>
    <div><dt>Næste 7 dage</dt><dd>{week.reduce((s, b) => s + b.n, 0)}</dd></div>
    <div><dt>Gns. pr. dag ({range})</dt><dd>{n1(avg)}</dd></div>
  </dl>

  {#if total}
    <div class="fc-chart" role="img" aria-label="Kort der forfalder de næste {range}: {total} i alt" onmouseleave={() => (tip = undefined)}>
      {#each fc as b, i (i)}
        <div class="fc-col" role="presentation" onmouseenter={(e) => show(e, i)}>
          <span class="fc-bar" class:today={i === 0} style="height: {b.n ? Math.max(3, (b.n / max) * 100) : 0}%"></span>
        </div>
      {/each}
    </div>
    <div class="fc-axis" aria-hidden="true">
      {#each fc as b, i (i)}<span>{ticks.has(i) ? (i === 0 ? 'i dag' : date(b.day)) : ''}</span>{/each}
    </div>
    {#if tip}<div class="tip" style="left: {tip.x}px; top: {tip.y}px" role="tooltip">{tip.text}</div>{/if}
  {:else}
    <p class="muted">Ingen kort forfalder i perioden.</p>
  {/if}
</section>
