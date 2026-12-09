<script lang="ts">
  import type { Progress } from '$lib/srs';
  import { dayKey, dueByDay, perDay, streaks, yearSummary, yearWeeks } from '$lib/stats';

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

  // Som review-heatmap: kommende dage viser, hvor mange kort der forfalder, i en anden farve.
  const due = $derived(dueByDay(Object.values(progress.cards), today));
  const dueMax = $derived(Math.max(1, ...due.values()));
  const future = (d: Date) => dayKey(d) > dayKey(today);
  const level = (n: number, m = max) => (n ? Math.min(4, Math.ceil((n / m) * 4)) : 0);
  const cellClass = (d: Date) => (future(d) ? `d${level(due.get(dayKey(d)) ?? 0, dueMax)}` : `l${level(days.get(dayKey(d))?.n ?? 0)}`);
  const fmt = (d: Date) => d.toLocaleDateString('da-DK', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const min = (ms: number) => (ms / 60_000).toLocaleString('da-DK', { maximumFractionDigits: 1 });
  const dage = (n: number) => `${n} ${n === 1 ? 'dag' : 'dage'}`;
  const DAYS = ['M', '', 'O', '', 'F', '', 'S'];

  function show(e: MouseEvent, day: Date) {
    const v = days.get(dayKey(day)), n = due.get(dayKey(day)) ?? 0;
    const done = v ? `${v.n} kort${v.ms ? ` · ${min(v.ms)} min` : ''}` : 'ingen kort';
    const text = future(day) ? `${fmt(day)} · ${n ? `${n} kort forfalder` : 'intet forfalder'}`
      : dayKey(day) === dayKey(today) ? `${fmt(day)} · ${done} · ${n} forfaldne` : `${fmt(day)} · ${done}`;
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

  <div class="heatmap" style="--weeks: {weeks.length}" role="img" aria-label="Kort øvet pr. dag i {year}, og kort der forfalder de kommende dage" onmouseleave={() => (tip = undefined)}>
    <span></span>
    {#each months as m, i (i)}<span class="month">{m ? m.toLocaleDateString('da-DK', { month: 'short' }) : ''}</span>{/each}
    {#each DAYS as d, row (row)}
      <span class="weekday">{d}</span>
      {#each weeks as w, col (col)}
        {@const day = w[row]}
        {#if day}
          <span role="presentation" class="cell {cellClass(day)}" class:now={dayKey(day) === dayKey(today)}
            onmouseenter={(e) => show(e, day)}></span>
        {:else}
          <span></span>
        {/if}
      {/each}
    {/each}
  </div>
  <p class="heat-legend muted" aria-hidden="true">
    <span>Øvet</span>{#each [1, 2, 3, 4] as l (l)}<span class="cell l{l}"></span>{/each}
    <span class="gapl">Forfalder</span>{#each [1, 2, 3, 4] as l (l)}<span class="cell d{l}"></span>{/each}
  </p>
  {#if tip}<div class="tip" style="left: {tip.x}px; top: {tip.y}px" role="tooltip">{tip.text}</div>{/if}

  <dl class="summary">
    <div><dt>Dagligt gennemsnit</dt><dd>{sum.dailyAverage} kort</dd></div>
    <div><dt>Dage øvet</dt><dd>{sum.daysLearnedPct} %</dd></div>
    <div><dt>Længste streak</dt><dd>{dage(st.longest)}</dd></div>
    <div><dt>Nuværende streak</dt><dd>{dage(st.current)}</dd></div>
  </dl>
</section>
