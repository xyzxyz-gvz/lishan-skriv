<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { Rating, type Grade } from 'ts-fsrs';
  import { base, check, graphemes, normalize, verdict as judge, type Op, type Verdict } from '$lib/arabic';
  import { effective, interval, kind, nextInSession, nextWord, preview, remaining, sessionLeft, rate, sameMeaning, type Progress, type Session, type Word } from '$lib/srs';
  import { audioUrl } from '$lib/store';
  import { clock } from '$lib/clock.svelte';

  let { progress = $bindable(), pool, save, onExit, session = { title: 'Øvelse' } }: {
    progress: Progress; pool: Word[]; save: () => void; onExit: () => void; session?: Session;
  } = $props();

  const GRADES: { r: Grade; label: string }[] = [
    { r: Rating.Again, label: 'Igen' }, { r: Rating.Hard, label: 'Svær' },
    { r: Rating.Good, label: 'God' }, { r: Rating.Easy, label: 'Let' },
  ];
  const SUGGEST: Record<Verdict, Grade> = { perfect: Rating.Good, harakat: Rating.Hard, letters: Rating.Again };
  // Fysiske taster (e.code), så genvejene virker uanset om tastaturet står på arabisk.
  const DIGIT: Record<string, Grade> = { Digit1: 1, Digit2: 2, Digit3: 3, Digit4: 4, Numpad1: 1, Numpad2: 2, Numpad3: 3, Numpad4: 4 };

  const words = untrack(() => session.queue); // fast session: kortene i den
  let queue = $state(untrack(() => session.queue && [...session.queue])); // dem der ikke er vist endnu
  const next = () => (queue && words ? nextInSession(queue, words, progress) : nextWord(pool, progress));
  let word = $state<Word | undefined>(untrack(next)); // puljen ligger fast i sessionen
  let phase = $state<'skriv' | 'svar'>('skriv');
  let typed = $state('');
  let ops = $state<Op[]>([]);
  let hints = $state(0);
  let input = $state<HTMLInputElement>();
  let shownAt = performance.now();
  let answeredAt = $state(new Date()); // samme tidspunkt til forhåndsvisning og bedømmelse
  let undoStack: { undo: () => void; word: Word; typed: string; hints: number; queue?: Word[] }[] = [];

  const s = $derived(word ? effective(progress, word) : progress.settings);
  const others = $derived(word ? sameMeaning(pool, word) : []);
  // Visning med fallback: skriftsprogsord har ingen translit, og nogle ord har ingen lyd.
  const mode = $derived(!word ? s.prompt : s.prompt === 'lyd' && !Object.keys(word.lyd).length ? 'begge'
    : s.prompt === 'translit' && !word.translit ? 'dansk' : s.prompt);
  const showDansk = $derived(mode === 'dansk' || mode === 'begge');
  const showTranslit = $derived(!!word?.translit && (mode === 'translit' || mode === 'begge'
    || (mode === 'dansk' && others.length > 0 && progress.settings.ambiguous === 'hint')));
  // "Godtag alle" giver kun mening, når prompten er dansk alene.
  const answer = $derived(!word ? '' : progress.settings.ambiguous === 'accept' && others.length && mode === 'dansk'
    ? [word, ...others].map((w) => w.arabisk).join('/') : word.arabisk);
  const letters = $derived(word ? graphemes(normalize(word.arabisk.split(/\s*[،,/]\s*/)[0], 'none')).filter((g) => g.trim()) : []);
  const v = $derived(judge(ops));
  const suggested = $derived(Math.max(Rating.Again, SUGGEST[v] - hints) as Grade);
  let done = $state(0);
  // fast kø: tæl kortene i køen; ellers det der er tilbage i dag
  const left = $derived(queue && words ? sessionLeft(queue, words, progress, clock.now) : remaining(pool, progress, clock.now));
  const total = $derived(left.fresh + left.learning + left.review);
  const current = $derived(word && kind(word, progress));
  const shown = $derived(word ? (progress.settings.showHarakat ? word.arabisk : normalize(word.arabisk, 'none')) : '');
  const next4 = $derived(word && phase === 'svar' ? preview(progress, word, answeredAt) : undefined);
  const revealed = $derived(Math.max(1, hints - 1));

  $effect(() => {
    if (word && phase === 'skriv' && mode === 'lyd') untrack(play); // diktat: lyden er spørgsmålet
  });

  async function play() {
    const l = word?.lyd ?? {};
    const name = l[progress.settings.audio] ?? l['0'] ?? l['3'] ?? Object.values(l)[0];
    if (name) new Audio(await audioUrl(name)).play().catch(() => {});
  }

  function submit(e: SubmitEvent) {
    e.preventDefault();
    if (!word || phase !== 'skriv' || !typed.trim()) return;
    ops = check(answer, typed, s.marks);
    answeredAt = new Date();
    phase = 'svar';
    if (s.autoAudio && mode !== 'lyd') play();
  }

  function hint() {
    if (phase === 'skriv' && hints <= letters.length) hints++;
    input?.focus();
  }

  async function grade(r: Grade) {
    if (!word) return;
    const confusions = ops.flatMap((o) => (o.kind === 'wrong' ? [[base(o.exp), base(o.got)] as [string, string]] : []));
    const ms = Math.min(60_000, Math.round(performance.now() - shownAt));
    const undo = rate(progress, word, r, typed, v, confusions, answeredAt, { ms, hints });
    undoStack.push({ undo, word, typed, hints, queue: queue && [...queue] });
    save();
    done++;
    // fast kø: kortet er vist; læringskort kommer selv igen via nextInSession
    if (queue) queue = queue.filter((w) => w.key !== word!.key);
    // vent til tastetrykket (1–4) er færdigt, så tegnet ikke lander i det næste svarfelt
    await new Promise((done) => setTimeout(done));
    clock.now = new Date();
    word = next();
    phase = 'skriv';
    typed = '';
    hints = 0;
    shownAt = performance.now();
    await tick();
    input?.focus();
  }

  function undo() {
    const last = undoStack.pop();
    if (!last) return;
    last.undo();
    save();
    done--;
    ({ word, typed, hints } = last);
    if (last.queue) queue = last.queue;
    ops = check(answer, typed, s.marks);
    answeredAt = new Date();
    phase = 'svar';
  }

  function onKey(e: KeyboardEvent) {
    const mod = e.metaKey || e.ctrlKey;
    if (e.key === 'Escape') return onExit();
    if (mod && e.code === 'KeyZ' && (phase === 'svar' || !typed)) { e.preventDefault(); return undo(); }
    if (e.ctrlKey && e.code === 'KeyH') { e.preventDefault(); return hint(); }
    if (mod && e.code === 'KeyR') { e.preventDefault(); return void play(); }
    if (phase !== 'svar' || mod || e.altKey) return;
    if (DIGIT[e.code]) { e.preventDefault(); grade(DIGIT[e.code]); }
    else if (e.key === 'Enter') grade(suggested);
    else if (e.code === 'KeyR') play();
  }

  const typedClass: Record<Op['kind'], string> = { ok: 'ok', harakat: 'harakat', wrong: 'wrong', missing: 'gap', extra: 'gap' };
</script>

<svelte:window onkeydown={onKey} />

<main class="page practice">
  <header class="top">
    <button class="quiet" onclick={onExit} title="Esc">‹ Tilbage</button>
    <span class="muted">{session.title}</span>
    <span class="left" aria-label="Tilbage: {left.fresh} nye, {left.learning} lærer, {left.review} {queue ? 'kendte' : 'forfaldne'}">
      <span class="fresh" class:now={current === 'fresh'} title="Nye kort">{left.fresh} nye</span>
      <span class="learning" class:now={current === 'learning'} title="Kort du er ved at lære">{left.learning} lærer</span>
      <span class="review" class:now={current === 'review'} title={queue ? 'Kort du har øvet før' : 'Forfaldne repetitioner'}>{left.review} {queue ? 'kendte' : 'forfaldne'}</span>
    </span>
  </header>
  <div class="session-bar" role="progressbar" aria-label="Sessionens fremskridt" aria-valuemin="0" aria-valuemax={done + total} aria-valuenow={done}>
    <span style="width: {done + total ? (done / (done + total)) * 100 : 100}%"></span>
  </div>

  {#if !word}
    <section class="done">
      <h2>Færdig for nu</h2>
      <p class="muted">{queue ? 'Du har været alle kortene igennem.' : 'Der er ikke flere kort i dag inden for dine grænser.'}</p>
      <button class="primary" onclick={onExit}>Til oversigten</button>
    </section>
  {:else}
    <section class="prompt">
      {#if mode === 'lyd'}
        <button class="play-big" onclick={play} aria-label="Afspil ordet">▶</button>
        <p class="muted">Skriv det ord, du hører</p>
      {/if}
      {#if showDansk}<p class="dansk">{word.dansk}</p>{/if}
      {#if showTranslit}<p class="translit">{word.translit}</p>{/if}
      {#if others.length && showDansk}
        <p class="muted">1 af {others.length + 1} mulige{progress.settings.ambiguous === 'accept' && mode === 'dansk' ? ' · alle godtages' : ''}</p>
      {/if}
    </section>

    <form onsubmit={submit}>
      <!-- svelte-ignore a11y_autofocus -->
      <input bind:this={input} bind:value={typed} class="answer arabic" dir="rtl" lang="ar" autofocus readonly={phase === 'svar'}
        aria-label="Skriv ordet på arabisk" autocomplete="off" spellcheck="false" style="font-size: {Math.round(progress.settings.arabicSize * 0.6)}px" />
    </form>

    {#if phase === 'skriv'}
      {#if hints}
        <p class="arabic hint-letters" dir="rtl" lang="ar" aria-live="polite">
          {hints === 1 ? `${letters[0]} …` : letters.slice(0, revealed).join(' ') + ' ·'.repeat(Math.max(0, letters.length - revealed))}
        </p>
        {#if hints >= 2}<p class="muted center">{letters.length} bogstaver</p>{/if}
      {/if}
      <p class="muted hint">
        Enter = tjek · <button class="link" onclick={hint}>Hint</button> (Ctrl+H){mode === 'lyd' ? ' · ⌘/Ctrl+R = lyd' : ''} · Esc = tilbage
      </p>
    {:else}
      <section class="result">
        <p class="arabic correct" dir="rtl" lang="ar" style="font-size: {progress.settings.arabicSize}px">{shown}</p>
        {#if !showDansk}<p class="dansk small">{word.dansk}</p>{/if}
        {#if !showTranslit && word.translit}<p class="translit">{word.translit}</p>{/if}
        <p class="arabic diff" dir="rtl" lang="ar" aria-label="Dit svar, farvet efter fejl">
          {#each ops as o, i (i)}
            {#if o.kind === 'missing'}<span class="gap missing" title="Mangler: {o.exp}">{o.exp}</span>
            {:else if o.kind === 'extra'}<span class="gap extra" title="Overskydende">{o.got}</span>
            {:else}<span class={typedClass[o.kind]} title={o.kind === 'ok' ? '' : `Facit: ${o.exp}`}>{o.got}</span>{/if}
          {/each}
        </p>
        <p class="legend muted">
          <span class="ok">●</span> korrekt <span class="wrong">●</span> forkert bogstav
          <span class="gap">●</span> mangler/for meget <span class="harakat">●</span> kun tegn
        </p>
        {#if word.ordklasse || word.ekstra}
          <p class="muted">{[word.ordklasse, word.ekstra].filter(Boolean).join(' · ')}</p>
        {/if}
        {#if hints}<p class="muted">{hints} {hints > 1 ? 'hints' : 'hint'} brugt: forslaget er sat ned</p>{/if}
        <button class="quiet" onclick={play} title="R">▶ Afspil igen</button>
        <div class="grades">
          {#each GRADES as g (g.r)}
            <button class:suggested={g.r === suggested} onclick={() => grade(g.r)}
              title={next4 ? `Igen ${next4[g.r].toLocaleString('da-DK', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}>
              <span class="ivl">{next4 ? interval(next4[g.r], answeredAt) : ''}</span>
              <span><kbd>{g.r}</kbd> {g.label}</span>
            </button>
          {/each}
        </div>
        <p class="muted hint">1–4 = bedøm · Enter = forslaget · R = lyd · ⌘/Ctrl+Z = fortryd</p>
      </section>
    {/if}
  {/if}
</main>
