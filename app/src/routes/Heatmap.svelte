<script lang="ts">
  import type { Progress } from '$lib/srs';
  import { dayKey, perDay, streaks, yearSummary, yearWeeks } from '$lib/stats';

  let { progress }: { progress: Progress } = $props();

  const today = new Date();
  let year = $state(today.getFullYear());
  let tip = $state<{ text: string; x: number; y: number }>();

  const days = $derived(perDay(progress.log));
  const weeks = $derived(yearWeeks(year));
  const t = $derived(days.get(dayKey(today)) ?? { n: 0, ms: 0 });
  const st = $derived(streaks(days, today));
  const sum = $derived(yearSummary(days, year, today));
  const max = $derived(Math.max(1, ...[...days].filter(([k]) => k.startsWith(`${year}-`)).map(([, v]) => v.n)));
  // Månedsnavn over den første uge, der indeholder den 1. i måneden.
  const months = $derived(weeks.map((w) => w.find((d) => d?.getDate() === 1)));

  const level = (n: number) => (n ? Math.min(4, Math.ceil((n / max) * 4)) : 0);
  const fmt = (d: Date) => d.toLocaleDateString('da-DK', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const min = (ms: number) => (ms / 60_000).toLocaleString('da-DK', { maximumFractionDigits: 1 });
  const dage = (n: number) => `${n} ${n === 1 ? 'dag' : 'dage'}`;
  const DAYS = ['M', '', 'O', '', 'F', '', 'S'];

  function show(e: MouseEvent, day: Date) {
    const v = days.get(dayKey(day));
    const text = v ? `${fmt(day)} · ${v.n} kort${v.ms ? ` · ${min(v.ms)} min` : ''}` : `${fmt(day)} · ingen kort`;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    tip = { text, x: r.left + r.width / 2, y: r.top };
  }
</script>

<section class="heat">
  <div class="heat-head">
    <p class="muted">
      {#if t.n}I dag: <strong>{t.n} kort</strong>{#if t.ms}{' '}på {min(t.ms)} min ({(t.ms / 1000 / t.n).toLocaleString('da-DK', { maximumFractionDigits: 1 })} s/kort){/if}
      {:else}Ingen kort i dag endnu{/if}
    </p>
    <div class="year-nav">
      <button class="quiet" aria-label="Forrige år" onclick={() => year--}>‹</button>
      <button class="quiet" title="Gå til i år" onclick={() => (year = today.getFullYear())}>{year}</button>
      <button class="quiet" aria-label="Næste år" onclick={() => year++}>›</button>
    </div>
  </div>

  <div class="heatmap" style="--weeks: {weeks.length}" role="img" aria-label="Kort øvet pr. dag i {year}" onmouseleave={() => (tip = undefined)}>
    <span></span>
    {#each months as m, i (i)}<span class="month">{m ? m.toLocaleDateString('da-DK', { month: 'short' }) : ''}</span>{/each}
    {#each DAYS as d, row (row)}
      <span class="weekday">{d}</span>
      {#each weeks as w, col (col)}
        {@const day = w[row]}
        {#if day}
          <span role="presentation" class="cell l{level(days.get(dayKey(day))?.n ?? 0)}" class:now={dayKey(day) === dayKey(today)}
            onmouseenter={(e) => show(e, day)}></span>
        {:else}
          <span></span>
        {/if}
      {/each}
    {/each}
  </div>
  {#if tip}<div class="tip" style="left: {tip.x}px; top: {tip.y}px" role="tooltip">{tip.text}</div>{/if}

  <dl class="summary">
    <div><dt>Dagligt gennemsnit</dt><dd>{sum.dailyAverage} kort</dd></div>
    <div><dt>Dage øvet</dt><dd>{sum.daysLearnedPct} %</dd></div>
    <div><dt>Længste streak</dt><dd>{dage(st.longest)}</dd></div>
    <div><dt>Nuværende streak</dt><dd>{dage(st.current)}</dd></div>
  </dl>
</section>
