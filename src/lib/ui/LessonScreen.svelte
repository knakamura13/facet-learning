<!--
	The new lesson screen (FigCraft "Lesson screen" page), on the existing lesson controller. This
	version runs every question format: top bar with progress, heading and prompt (with a link to
	the question's worked example, when it has one), then answer tiles, or a code snippet and a strip
	of cells (screen 5) to tap or to place pointer tabs on (Drag A), or a code snippet with its steps
	stacked below (Trace A), and Check. With
	"Check on tap" on, a pick is the answer and there is no Check. After Check the footer
	becomes the feedback panel, and a follow-up opens with a recap of the question. The quit control asks first once anything has been answered. Phone first; from 1024px the same parts sit in a 640px column.
-->
<script lang="ts">
	import { beforeNavigate } from '$app/navigation';
	import { tick, untrack, type Snippet } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { answersOnTap, hintFor, type LessonView, type Summary } from '#lib/domain/lesson.ts';
	import type { HintId } from '#lib/domain/hints.ts';
	import type { LessonTrail } from '#lib/domain/trail.ts';
	import { createLessonController, type LessonSource } from '#lib/lesson/controller.svelte.ts';
	import { plainText, renderInline } from '#lib/markdown/render.ts';
	import { returnToTree } from '#lib/nav/layers.svelte.ts';
	import { playAnswerSound, vibrateAnswer } from '#lib/preferences/feedback.ts';
	import { initPreferences, markHintSeen, preferences } from '#lib/preferences/store.svelte.ts';
	import { shortcuts } from '#lib/settings/shortcuts.svelte.ts';
	import { storage } from '#lib/storage/full.svelte.ts';
	import type { QuestionRef } from '#lib/storage/types.ts';
	import { firstSync } from '#lib/sync/store.svelte.ts';
	import AnswerTiles from './AnswerTiles.svelte';
	import Button from './Button.svelte';
	import CellStrip from './CellStrip.svelte';
	import PointerStrip from './PointerStrip.svelte';
	import CodeBlock from './CodeBlock.svelte';
	import FeedbackPanel from './FeedbackPanel.svelte';
	import Hint from './Hint.svelte';
	import LessonFooter from './LessonFooter.svelte';
	import LessonSummary from './LessonSummary.svelte';
	import SplitResult, { splitLayout } from './SplitResult.svelte';
	import { lessonPath, type ResultFocus } from './resultTree';
	import { curriculum } from 'virtual:curriculum';
	import { curriculumAt } from '#lib/domain/depth.ts';
	import { learnerDepth } from '#lib/preferences/store.svelte.ts';
	import LessonMenu from './LessonMenu.svelte';
	import LessonTopBar from './LessonTopBar.svelte';
	import OfflineNotice from './OfflineNotice.svelte';
	import { noticeOpen } from './noticeState.svelte';
	import { shift, slide } from './motion';
	import Prose from './Prose.svelte';
	import RecapCard from './RecapCard.svelte';
	import Sheet from './Sheet.svelte';
	import StepTrace from './StepTrace.svelte';
	import { applyBranch, type BranchId } from './branch';
	import { DOUBLE_TAP_MS } from './doubleTap';
	import { hold } from './hold.ts';

	let {
		title,
		branch,
		source,
		trail,
		opensExample,
		branchOf,
		result,
		workedExamples = true,
		reviewLater = true,
		quitSheet
	}: {
		title: string;
		branch: BranchId | null;
		source: LessonSource;
		/** The summary's tree piece, read from saved attempts when the lesson ends. Unused with `result`. */
		trail?: () => LessonTrail;
		/** Whether this screen opens its worked example by itself (lesson Round 2), read from saved attempts. */
		opensExample: (screen: LessonView | null) => boolean;
		/** Each question's branch, when a session spans branches (Review, #217): its progress segment takes that hue. */
		branchOf?: (card: QuestionRef) => string | null;
		/** The screen's own result in place of the lesson summary, such as Review's (#217) or an exam's (#218). */
		result?: Snippet<[Summary, { retry: () => void; done: () => void }]>;
		/** Shows the "Need help?" link to a question's worked example. An exam sitting hides it (#218). */
		workedExamples?: boolean;
		/** Offers 'Review later' in the menu. An exam item never joins Review (#218), so an exam hides it. */
		reviewLater?: boolean;
		/** What quitting partway means here: an exam's sitting ends for the day (#218). */
		quitSheet?: { title: string; body: string };
	} = $props();

	const quitText = $derived(
		quitSheet ?? {
			title: 'Quit this lesson?',
			body: `${storage.full ? '' : 'Your answers so far are saved on this device. '}The lesson won't count as finished.`
		}
	);

	// Child effects run before the layout's, and the hint rules read the saved choices.
	initPreferences();

	// The route re-creates this component per lesson, so the initial value is the one that matters.
	const lesson = createLessonController(untrack(() => source));
	const view = $derived(lesson.screen);

	// An answer is saved on Continue, so one marked but not continued is saved on the way out: before
	// the next page reads the log, and on `pagehide` for a reload or a closed tab.
	beforeNavigate(() => lesson.leave());

	const segmentBranches = $derived(branchOf ? lesson.cards.map(branchOf) : undefined);

	// The panel explains the pick (lesson Round 5 dropped the separate Why? step). A wrong
	// multiple-choice pick carries its own explanation in seeWhy; every other verdict, a missed cell
	// included, carries it directly.
	const explanation = $derived(!view?.verdict ? '' : (view.seeWhy?.pickedExplanation ?? view.verdict.explanation));

	// The "Check on tap" setting: a picked answer or a tapped cell is the answer, in a trace's
	// steps too. A drag answer has several pointers to place, so it always waits for Check.
	const atOnce = $derived(view ? answersOnTap(view.format, preferences.checkOnTap) : false);

	// First-time hints (#214). Chosen when the screen or its verdict changes, then marked seen at
	// once, so a pick on the same screen never takes the hint away and the next screen never shows it.
	let hint = $state<HintId | null>(null);
	let hintKey = '';
	$effect(() => {
		// The prompt joins the key because a lesson planned again after the first sync keeps the same
		// step key but may open on another question.
		const key = `${lesson.stepKey}:${view?.format}:${view?.prompt}:${Boolean(view?.verdict)}:${preferences.checkOnTap}`;
		// The same key means the same screen, so a rerun (a hint marked seen, a pick) keeps its hint.
		if (key === hintKey) return;
		hintKey = key;
		const current = untrack(() => view);
		hint = current ? untrack(() => hintFor(current, preferences.checkOnTap, preferences.hintsSeen)) : null;
		const shown = hint;
		if (shown) untrack(() => markHintSeen(shown));
	});

	// Whether anything sits under the answers: Check, the feedback panel, or the tap hint.
	const hasFoot = $derived(Boolean(view?.verdict) || !atOnce || hint === 'tapToCheck');

	// Every step of a trace but the last goes on to the next step.
	const nextAction = $derived(view?.trace && view.trace.step < view.trace.total ? 'Next step' : 'Continue');

	// Spoken as soon as the panel appears. The panel moves focus to Continue, which on its own would
	// only announce the button.
	const announcement = $derived(
		!view?.verdict
			? ''
			: [
					view.verdict.correct ? 'Correct.' : 'Not quite.',
					view.verdict.correct ? '' : `The right answer: ${plainText(view.verdict.correctText, 300)}.`,
					plainText(explanation, 1000)
				]
					.filter(Boolean)
					.join(' ')
	);

	$effect(() => applyBranch(branch));

	// The sticky header grows when the offline notice shows. Focus scrolling keeps clear of its real height.
	let topHeight = $state(0);
	$effect(() => {
		if (!topHeight) return;
		document.documentElement.style.scrollPaddingTop = `${topHeight + 8}px`;
		return () => document.documentElement.style.removeProperty('scroll-padding-top');
	});

	let quitOpen = $state(false);
	let quitButton: HTMLButtonElement | undefined;
	let exampleOpen = $state(false);
	/** The learner opened the example from its link, so it no longer needs to open by itself. */
	let exampleUsed = false;

	// A signed-in device learns about answers made on another device only at its first sync. If the
	// learner has not started by then, the lesson is planned again with them, since a deck plays its
	// unanswered questions first. Likewise the first question's worked example opens by itself, once,
	// only on a deck with no answers from any device. After that only the link opens it. On a slow
	// connection the learner may have a dialog open by then: nothing opens over it, and the question it
	// is about stays until it closes.
	$effect(() => {
		let live = true;
		const plan = () => {
			if (!live || !lesson.pristine) return;
			const dialog = document.querySelector('dialog[open]');
			if (dialog) return dialog.addEventListener('close', plan, { once: true });
			if (source.outdated?.()) lesson.restart();
			if (!exampleUsed && opensExample(view)) exampleOpen = true;
		};
		void firstSync().then(plan);
		return () => {
			live = false;
		};
	});
	// Each question is a keyed card, and the old and new cards overlap while they slide, so these
	// references use `hold` rather than `bind:this`.
	let exampleLink: HTMLButtonElement | undefined = $state();
	let heading: HTMLElement | undefined = $state();
	let stepAsk: HTMLElement | undefined = $state();
	let stepStrip: HTMLElement | undefined = $state();
	const holdExampleLink = hold<HTMLButtonElement>((node) => (exampleLink = node));
	const holdHeading = hold<HTMLElement>((node) => (heading = node));
	const holdStepAsk = hold<HTMLElement>((node) => (stepAsk = node));
	const holdStepStrip = hold<HTMLElement>((node) => (stepStrip = node));
	let feedbackPanel: HTMLElement | undefined = $state();

	// The landscape phone layout (static/layout.js): two columns that each scroll on their own.
	const twoColumns = new MediaQuery('(max-width: 1023.98px) and (orientation: landscape)');
	const landscape = () => twoColumns.current;
	// A column that scrolls takes focus, so it scrolls from the keyboard even when nothing in it can
	// (answers are disabled once checked).
	const pane = (label: string) => (twoColumns.current ? { role: 'region', 'aria-label': label, tabindex: 0 } : {});

	// Check, the feedback panel or the tap hint stays pinned over the bottom of the screen, and the
	// browser's own focus scrolling does not count it, so a pointer tab or a cell could take focus
	// under it. Focus that lands there scrolls the page just enough to bring it into sight above, never
	// past the top bar (WCAG 2.4.11). Keyboard focus only, so a tap or a drag never moves the page under
	// the finger. In landscape the footer sits under the answer column instead.
	let foot: HTMLDivElement | undefined = $state();
	function keepFocusInSight(event: FocusEvent) {
		const bar = foot?.firstElementChild;
		const target = event.target;
		if (landscape() || !bar || !(target instanceof Element) || !target.matches(':focus-visible') || bar.contains(target)) return;
		const box = target.getBoundingClientRect();
		const hidden = Math.min(box.bottom - bar.getBoundingClientRect().top + 8, box.top - topHeight - 8);
		if (hidden > 0) window.scrollBy({ top: hidden });
	}

	// After a cell step's Check the strip shows where the pointer truly went (Trace A). On a phone the
	// panel would cover it, so the page scrolls just enough to keep it in sight above the panel. In
	// landscape the panel sits under the answer column, which scrolls instead.
	$effect(() => {
		if (!view?.verdict || view.trace?.kind !== 'cell') return;
		void tick().then(() => {
			if (!stepStrip || !feedbackPanel) return;
			const behavior = shift() ? 'smooth' : 'auto';
			if (landscape()) return stepStrip.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior });
			const hidden = stepStrip.getBoundingClientRect().bottom - (window.innerHeight - feedbackPanel.offsetHeight) + 8;
			if (hidden > 0) window.scrollBy({ top: hidden, behavior });
		});
	});

	// Landscape (#215): at each step the question column centers the highlighted code line, so the
	// line a step is about is always beside the step. Only that column scrolls.
	let askColumn: HTMLElement | undefined = $state();
	const holdAskColumn = hold<HTMLElement>((node) => (askColumn = node));
	$effect(() => {
		const line = view?.trace?.line;
		const column = askColumn;
		// Tracked: a rotation into landscape, and a new step on the same line, center it again.
		void lesson.stepKey;
		if (!line || !column || !twoColumns.current) return;
		void tick().then(() => {
			const current = column.querySelector<HTMLElement>('[aria-current="step"]');
			if (!current) return;
			const box = column.getBoundingClientRect();
			const at = current.getBoundingClientRect();
			const top = column.scrollTop + at.top - box.top - (box.height - at.height) / 2;
			column.scrollTo({ top, behavior: shift() ? 'smooth' : 'auto' });
		});
	});

	// A new question or follow-up moves focus to its heading, so the change is announced, and a
	// trace's next step to its ask. The first question keeps the page's normal focus order.
	let shownStep = '';
	let shownQuestion = '';
	$effect(() => {
		const key = lesson.stepKey;
		const question = lesson.questionKey;
		if (key === shownStep) return;
		const first = shownStep === '';
		const sameQuestion = question === shownQuestion;
		shownStep = key;
		shownQuestion = question;
		if (first) return;
		void tick().then(() => {
			if (sameQuestion) return stepAsk?.focus();
			// A new card starts at the top, however far down the last one was read. Focus alone does not
			// do it: Safari leaves the page alone when the heading is on the screen but under the top bar.
			// In landscape the page never scrolls, and scrolling the question column to the heading would
			// undo centering a trace's running line.
			window.scrollTo(0, 0);
			heading?.focus({ preventScroll: true });
		});
	});

	// The screen can change under a finger: Continue comes up where Check was, and the next step's
	// answers where Next step was. The second tap of a double tap would press what arrived, so for a
	// moment after each change the controls take no pointer. The keyboard is never held up.
	let settling = $state(false);
	// Derived, so a pick, which changes the lesson but not the screen, never starts the pause.
	const screenKey = $derived(`${lesson.stepKey}:${Boolean(view?.verdict)}`);
	let opening = true;
	$effect(() => {
		void screenKey;
		if (opening) return void (opening = false);
		settling = true;
		const timer = setTimeout(() => (settling = false), DOUBLE_TAP_MS);
		return () => clearTimeout(timer);
	});
	/** That second tap lands beside the control, which must not take the focus from Continue. */
	function holdFocus(event: MouseEvent) {
		if (settling) event.preventDefault();
	}

	// Sound and haptics, as the settings ask, once per checked answer, whichever way it was answered.
	let heard = '';
	$effect(() => {
		const verdict = view?.verdict;
		// Cleared between answers: after Retry the same question at the same place is a new answer.
		if (!verdict) return void (heard = '');
		const token = `${lesson.stepKey}:${verdict.correct}`;
		if (heard === token) return;
		heard = token;
		if (preferences.sound) playAnswerSound(verdict.correct);
		if (preferences.haptics) vibrateAnswer(verdict.correct);
	});

	// A number key picks that answer tile, and Enter checks the pick. Number keys are single-character
	// shortcuts, so settings can switch them off (WCAG 2.1.4). After Check, focus is on Continue.
	function onkeydown(event: KeyboardEvent) {
		if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
		const target = event.target instanceof HTMLElement ? event.target : null;
		// Enter held down repeats, and Continue takes focus as it appears: one long press would check the
		// answer and skip its feedback.
		if (event.repeat && event.key === 'Enter' && target?.closest('button')) return event.preventDefault();
		if (!view || view.verdict || quitOpen || exampleOpen) return;
		// Keys typed in the menu or in a dialog's field are not the lesson's shortcuts.
		if (target?.closest('[role="menu"], dialog, textarea')) return;
		if (shortcuts.enabled && /^[1-9]$/.test(event.key)) {
			const option = view.options[Number(event.key) - 1];
			if (!option) return;
			event.preventDefault();
			lesson.select(option.id, atOnce);
		} else if (event.key === 'Enter' && !atOnce && view.canCheck && !target?.closest('button, a, summary')) {
			event.preventDefault();
			lesson.check();
		}
	}

	function openExample() {
		exampleUsed = true;
		exampleOpen = true;
	}

	function quit(event: { currentTarget: HTMLButtonElement }) {
		quitButton = event.currentTarget;
		if (lesson.pristine) returnToTree();
		else quitOpen = true;
	}

</script>

<svelte:window {onkeydown} onpagehide={() => lesson.leave()} onmousedown={holdFocus} />

<div class="lesson" class:playing={view} class:settling>
	{#if view}
		<div class="top" class:noticed={noticeOpen()} bind:offsetHeight={topHeight}>
			<div class="column">
				<LessonTopBar {title} total={view.total} done={view.position - 1} branches={segmentBranches} onquit={quit}>
					{#snippet actions()}
						<LessonMenu
							flagged={lesson.flagged}
							saved={lesson.saved}
							onreview={reviewLater ? () => lesson.saveForReview() : undefined}
							onremove={() => lesson.removeFromReview()}
							subject={view.stage === 'followUp' ? lesson.flagLabel : (view.heading ? plainText(view.heading) : lesson.flagLabel)}
							note={lesson.flagNote}
							onflag={(note) => lesson.flag(note)}
						/>
					{/snippet}
				</LessonTopBar>
			</div>
			<!-- A strip under the top bar on a phone, a box in the column elsewhere (issue #222). -->
			<div class="notice-slot"><OfflineNotice /></div>
		</div>

		<!-- One card per question, keyed so a new question or follow-up slides in as the last slides
		     out (lesson Round 7, A Slide). The cards share one grid cell while they pass. A trace's
		     steps stack on one card. -->
		<main class="column stage" onfocusin={keepFocusInSight}>
			{#key lesson.questionKey}
				<div class="content" in:slide={{ direction: 'in' }} out:slide={{ direction: 'out' }}>
					<!-- The question, then the way to answer it. One column in portrait and on desktop; in
					     landscape each is a column that scrolls on its own. -->
					<div class="question-pane" {@attach holdAskColumn} {...pane('Question')}>
					{#if view.stage === 'followUp'}
						<p class="label">Follow-up</p>
						<RecapCard title={view.heading ?? 'The question'} prompt={view.prompt} picked={view.mainPickText ?? ''} />
						<h1 class="follow-up" tabindex="-1" {@attach holdHeading}>
							<span class="visually-hidden">Follow-up:</span>{' '}<Prose source={view.followUpPrompt ?? ''} />
						</h1>
					{:else}
						{#if view.heading}
							<!-- Focus lands here, and questions in a row can share a heading, so it opens with the number.
							     renderInline escapes HTML first, so the output is safe to inject. -->
							<h1 class="heading" tabindex="-1" {@attach holdHeading}><span class="visually-hidden">Question {view.position} of {view.total}:</span>{' '}{@html renderInline(view.heading)}</h1>
						{:else}
							<!-- Some decks have no heading: the prompt is the question. Screen readers still get a
							     heading to land on, and the progress the screen shows only as segments. -->
							<h1 class="visually-hidden" tabindex="-1" {@attach holdHeading}>Question {view.position} of {view.total}</h1>
						{/if}
						<Prose source={view.prompt} />
						{#if view.workedExample && workedExamples}
							<!-- Lesson Round 2, Example 10: a line under the prompt opens the worked example. -->
							<p class="help">
								Need help?
								<button type="button" class="example-link text-link" title="Open the worked example" {@attach holdExampleLink} onclick={openExample}>
									Walk through a worked example
								</button>
							</p>
						{/if}
					{/if}
					{#if view.code}<CodeBlock code={view.code} current={view.trace?.line ?? undefined} />{/if}
					</div>
					<div class="answer-pane" class:to-edge={!hasFoot} {...pane('Answers')}>
					{#if view.format === 'step-trace' && view.board && view.trace}
						{#key lesson.stepKey}
							<StepTrace
								trace={view.trace}
								board={view.board}
								options={view.options}
								name="step-{lesson.stepKey}"
								selectedId={lesson.selectedId}
								checked={Boolean(view.verdict)}
								{atOnce}
								onselect={(id) => lesson.select(id, atOnce)}
								ask={holdStepAsk}
								strip={holdStepStrip}
							/>
						{/key}
					{:else if view.format === 'drag-pointers' && view.board}
						<!-- Centered in the right column in landscape (frame 48938). -->
						<div class="board">
							<PointerStrip
								board={view.board}
								checked={Boolean(view.verdict)}
								onplace={(pointer, at) => lesson.place(pointer, at)}
							/>
						</div>
					{:else if view.format === 'tap-cell' && view.board}
						<CellStrip
							board={view.board}
							checked={Boolean(view.verdict)}
							onselect={(id) => lesson.select(id, atOnce)}
						/>
					{:else}
						<AnswerTiles
							name="answer-{lesson.stepKey}"
							label={plainText((view.stage === 'followUp' ? view.followUpPrompt : view.heading) ?? 'Answers', 1000)}
							options={view.options}
							selectedId={lesson.selectedId}
							checked={Boolean(view.verdict)}
							{atOnce}
							onselect={(id) => lesson.select(id, atOnce)}
						/>
					{/if}
					</div>
				</div>
			{/key}
		</main>

		{#snippet hintLine()}{#if hint}<Hint id={hint} />{/if}{/snippet}

		<p class="visually-hidden" role="status">{announcement}</p>

		<!-- Pinned to the bottom edge; in landscape, under the answer column only. -->
		<div class="foot" bind:this={foot}>
		{#if view.verdict}
			<FeedbackPanel
				correct={view.verdict.correct}
				{explanation}
				action={nextAction}
				hint={hint === 'followUpChecksWhy' ? hint : null}
				oncontinue={() => lesson.advance()}
				bind:panel={feedbackPanel}
			/>
		{:else if !atOnce}
			<LessonFooter hint={hint === 'pickThenCheck' || hint === 'placeThenCheck' ? hintLine : undefined}>
				<Button title="Check your answer" disabled={!view.canCheck} onclick={() => lesson.check()}>Check</Button>
			</LessonFooter>
		{:else if hint === 'tapToCheck'}
			<!-- Where Check would be: the question answers on tap, so there is no footer. -->
			<aside class="tap-hint" aria-label="Hint"><Hint id="tapToCheck" /></aside>
		{/if}
		</div>
	{:else if lesson.summary && result}
		{@render result(lesson.summary, { retry: () => lesson.restart(), done: returnToTree })}
	{:else if lesson.summary && trail && splitLayout.current}
		<!-- Desktop and landscape (#220, frame 43675): the split with the lesson's path zoomed. -->
		{@const summary = lesson.summary}
		{@const pathId = lessonPath(curriculumAt(curriculum, learnerDepth()), summary.answered)}
		{@const focus: ResultFocus = pathId ? { kind: 'path', pathId } : { kind: 'whole' }}
		{#snippet actions()}
			<Button title="Go back to the tree" onclick={returnToTree}>Done</Button>
			<Button variant="secondary" title="Answer the same questions again" onclick={() => lesson.restart()}>Retry</Button>
		{/snippet}
		<SplitResult title="Lesson complete!" {summary} {focus} branchOf={() => branch} {actions} />
	{:else if lesson.summary && trail}
		<!-- Read when the summary appears, so the lesson just saved counts toward the path's mastery. -->
		<LessonSummary summary={lesson.summary} trail={trail()} ondone={returnToTree} onretry={() => lesson.restart()} />
	{/if}
</div>

<!-- Focus goes back to the control by hand in both sheets: Safari never focuses a tapped button, so the
     dialog alone would return it to the page. -->
<Sheet bind:open={quitOpen} title={quitText.title} described onclose={() => quitButton?.focus()}>
	<p>{quitText.body}</p>
	{#snippet actions()}
		<Button title="Go back to the question" onclick={() => (quitOpen = false)}>Continue</Button>
		<Button variant="secondary" title="Leave and go back to the tree" onclick={returnToTree}>Quit</Button>
	{/snippet}
</Sheet>

<Sheet bind:open={exampleOpen} title="Worked example" onclose={() => exampleLink?.focus()}>
	<div class="worked-example"><Prose source={view?.workedExample ?? ''} /></div>
	{#snippet actions()}
		<Button title="Close the worked example" onclick={() => (exampleOpen = false)}>Close</Button>
	{/snippet}
</Sheet>

<style>
	.lesson {
		display: flex;
		flex-direction: column;
		min-height: 100dvh;
		background: var(--color-surface-page);
		color: var(--color-text-primary);
		font-family: var(--font-sans);
	}

	/* The controls only: a finger can still scroll the page or a column. */
	.settling :global(:is(a, button, input, label, summary)) {
		pointer-events: none;
	}

	.column {
		width: 100%;
		max-width: 672px;
		margin: 0 auto;
		padding: 0 var(--space-screen-edge);
	}

	/* The hint stands where Check would be, pinned to the bottom edge like the footer it replaces. */
	.tap-hint {
		position: sticky;
		bottom: 0;
		z-index: 1;
		background: var(--color-surface-page);
		padding: var(--space-4) var(--space-screen-edge) max(var(--space-4), env(safe-area-inset-bottom));
	}

	.top {
		position: sticky;
		top: 0;
		z-index: 1;
		background: var(--color-surface-page);
		padding-top: max(var(--space-4), env(safe-area-inset-top));
		padding-bottom: var(--space-4);
	}

	/* The notice sits 16px under the progress segments, and the content starts 24px under it. */
	.top.noticed {
		padding-bottom: 0;
	}

	.top.noticed .notice-slot :global(.notice) {
		margin-top: var(--space-4);
	}

	:global(html:not([data-layout='portrait'])) .notice-slot {
		width: 100%;
		max-width: 672px;
		margin: 0 auto;
		padding: 0 var(--space-screen-edge);
	}

	/* The leaving and arriving cards overlap in one cell; their 24px slide never widens the page. */
	/* minmax(0, 1fr): the card keeps the column's width, so a wide cell strip scrolls inside itself
	   rather than widening the card. */
	.stage {
		flex: 1;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		overflow-x: clip;
	}

	.content {
		grid-area: 1 / 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		padding-top: var(--space-6);
		padding-bottom: var(--space-6);
	}

	.heading {
		font-size: var(--text-title-size);
		line-height: var(--text-title-line);
		font-weight: var(--text-title-weight);
		letter-spacing: var(--text-title-tracking);
		text-wrap: balance;
	}

	.heading :global(code) {
		font-family: var(--font-mono);
		font-size: 0.9375em;
		white-space: nowrap;
	}

	.heading :global(code.long) {
		white-space: normal;
		overflow-wrap: anywhere;
	}

	.label {
		color: var(--color-text-secondary);
		font-size: var(--text-label-size);
		line-height: var(--text-label-line);
		font-weight: var(--text-label-weight);
	}

	/* Follow-up A (lesson Round 5): the follow-up question at 18/24 SemiBold. */
	.follow-up {
		font-size: var(--text-heading-size);
		line-height: var(--text-heading-line);
		font-weight: var(--text-heading-weight);
	}

	.follow-up :global(.prose) {
		font-size: inherit;
		line-height: inherit;
	}

	h1:focus {
		outline: none;
	}

	/* "Need help?" in Mist, the link underlined in Frost, 14/20 Medium. */
	.help {
		color: var(--color-text-secondary);
		font-size: var(--text-label-size);
		line-height: var(--text-label-line);
		font-weight: var(--text-label-weight);
	}

	/* 2px of padding each way, taken back by the margin, gives a 24px target without moving the line. */
	.example-link {
		margin: -2px 0;
		padding: 2px 0;
		border: 0;
		background: none;
		color: var(--neutral-frost);
		font: inherit;
	}

	/* Portrait and desktop: the question and its answer read as one column. */
	.question-pane,
	.answer-pane,
	.board,
	.foot {
		display: contents;
	}

	/* Desktop lesson states (frames 49089 to 49093): the top bar starts 40px down, and the content
	   38px under its segments. */
	:global([data-layout='desktop']) .top:not(.noticed) {
		padding-top: 40px;
		padding-bottom: 14px;
	}

	/* Landscape lesson B (frames 41328, 48938, 48976): the top bar spans the width; under it the
	   question and the answer are two columns that each scroll on their own, and the footer sits
	   under the answer column. The stage and its card are subgrids, so the question column runs to
	   the bottom edge beside the footer while a card slides as one piece. */
	:global([data-layout='landscape']) .playing {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		/* The answers keep at least one tile in sight (16 + 58); the footer takes the rest and scrolls past it. */
		grid-template-rows: auto minmax(74px, 1fr) minmax(0, auto);
		column-gap: var(--space-6);
		height: 100dvh;
		min-height: 0;
		overflow: hidden;
		padding: 0 calc(var(--space-screen-edge) + var(--safe-right)) 0 calc(var(--space-screen-edge) + var(--safe-left));
	}

	:global([data-layout='landscape']) .playing .top {
		grid-column: 1 / -1;
		padding-bottom: 0;
	}

	/* Landscape offline box (frame 49383): 4px under the segments, the columns 20px under it. */
	:global([data-layout='landscape']) .playing .top.noticed {
		padding-bottom: var(--space-1);
	}

	:global([data-layout='landscape']) .playing .top.noticed .notice-slot :global(.notice) {
		margin-top: var(--space-1);
	}

	:global([data-layout='landscape']) .playing .column,
	:global([data-layout='landscape']) .playing .notice-slot {
		max-width: none;
		padding: 0;
	}

	:global([data-layout='landscape']) .playing .stage,
	:global([data-layout='landscape']) .playing .content {
		grid-column: 1 / -1;
		grid-row: 2 / 4;
		display: grid;
		grid-template-columns: subgrid;
		grid-template-rows: subgrid;
		/* A subgrid with its own gap would move its columns off the parent's. */
		gap: normal;
		padding: 0;
	}

	:global([data-layout='landscape']) .playing .content {
		grid-row: 1 / -1;
	}

	/* The stage, the footer and its feedback clip sideways too, so each leaves a focus ring the same 4px. */
	:global([data-layout='landscape']) .playing .stage,
	:global([data-layout='landscape']) .playing .foot,
	:global([data-layout='landscape']) .playing .foot > :global(.slot) {
		width: auto;
		margin: 0 calc(-1 * var(--space-1));
		padding: 0 var(--space-1);
	}

	/* Each column scrolls on its own. 4px each side keeps a focus ring (2px, offset 2px) inside the
	   scroll box without moving the content. */
	:global([data-layout='landscape']) .playing .question-pane,
	:global([data-layout='landscape']) .playing .answer-pane {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		min-height: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
		margin: 0 calc(-1 * var(--space-1));
		padding: var(--space-4) var(--space-1) max(var(--space-4), env(safe-area-inset-bottom));
	}

	/* The code block and the cell strip scroll sideways, which would let them shrink in height
	   inside a column; the column scrolls instead. */
	:global([data-layout='landscape']) .playing .question-pane > :global(*),
	:global([data-layout='landscape']) .playing .answer-pane > :global(*) {
		flex-shrink: 0;
	}

	:global([data-layout='landscape']) .playing .question-pane {
		grid-column: 1;
		grid-row: 1 / -1;
	}

	:global([data-layout='landscape']) .playing .answer-pane {
		grid-column: 2;
		grid-row: 1;
		padding-bottom: var(--space-4);
	}

	/* With nothing under it (a step-trace, or answers on tap), it keeps clear of the home indicator. */
	:global([data-layout='landscape']) .playing .answer-pane.to-edge {
		padding-bottom: max(var(--space-4), env(safe-area-inset-bottom));
	}

	/* Drag-pointers: the board is centered in the answer column (frame 48938). Auto margins center
	   it without cutting off a board taller than the column. */
	:global([data-layout='landscape']) .playing .board {
		display: block;
		margin: auto;
		max-width: 100%;
	}

	:global([data-layout='landscape']) .playing .foot {
		display: block;
		grid-column: 2;
		grid-row: 3;
		min-height: 0;
		overflow-y: auto;
	}

	/* Frames 41328 and 48938: 20px under Check, or the safe area when it is taller. */
	:global([data-layout='landscape']) .playing .foot :global(.footer),
	:global([data-layout='landscape']) .playing .foot :global(.panel) {
		padding-bottom: max(var(--space-5), env(safe-area-inset-bottom));
	}

	/* The footer lines up with the answers. The feedback panel keeps its own side padding: it is filled. */
	:global([data-layout='landscape']) .playing .foot > :global(*),
	:global([data-layout='landscape']) .playing .foot :global(.footer),
	:global([data-layout='landscape']) .playing .foot :global(.hint) {
		padding-left: 0;
		padding-right: 0;
	}

	/* Desktop sheet B spaces the example's text and code by the dialog's 16px gap. */
	@media (min-width: 1024px) {
		.worked-example :global(.prose) {
			gap: var(--space-4);
		}
	}
</style>
