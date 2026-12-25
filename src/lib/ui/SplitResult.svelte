<!--
	The split result screen on desktop and on a landscape phone (#220; Lesson decisions log, desktop
	result screens and landscape results, 2026-11-28; frames 42184, 42719, 43181, 43675, 47942).

	Desktop at 1440x900: the tree on the left, and a right column at x 1000, 400 wide, from y 100: the
	title 24 SemiBold with the score as plain 16 SemiBold text at the right end of its line, then every
	question, one card each (17 padding, 16 radius), misses expanded, 8 between cards and 16 under the
	title. A full-width footer 100 tall with a top edge holds the buttons under the column. No close
	control. The column scrolls under the footer when it overflows.

	Landscape phone (844x390): the zoomed tree fills the left (clipped at 440, fading over its last
	36px), and the column (456 to 828, 372 wide) scrolls above a footer under it, as the landscape
	lesson pins Check.

	Motion is `resultTimeline`; with Reduce effects the screen fades in over 150 ms.
-->
<script lang="ts" module>
	import { MediaQuery } from 'svelte/reactivity';

	/** Desktop and a landscape phone show this split; a portrait phone keeps its own result (#219). */
	export const splitLayout = new MediaQuery('(min-width: 1024px), (orientation: landscape)');

	/** Results whose arrival has played: a rotation that remounts the screen shows it at rest. */
	const played = new WeakSet<object>();
</script>

<script lang="ts">
	import { onMount, type Snippet } from 'svelte';
	import { curriculum } from 'virtual:curriculum';
	import { curriculumAt } from '#lib/domain/depth.ts';
	import type { AnsweredQuestion, MissedQuestion, Summary } from '#lib/domain/lesson.ts';
	import { projectCurriculum } from '#lib/domain/mastery.ts';
	import { plainText, renderInline } from '#lib/markdown/render.ts';
	import { today } from '#lib/nav/today.svelte.ts';
	import { learnerDepth } from '#lib/preferences/store.svelte.ts';
	import { getRepository } from '#lib/storage/index.ts';
	import { effects } from './effects.svelte';
	import Icon from './Icon.svelte';
	import MissRow from './MissRow.svelte';
	import { RESULT_MOTION, resultTimeline } from './motion';
	import ResultTree from './ResultTree.svelte';
	import { cardNodes, resultTree, type ResultFocus } from './resultTree';
	import { MOTION } from './tokens';
	import { layoutTree, withPlanned } from './treeLayout';

	let {
		title,
		summary,
		note,
		focus,
		branchOf,
		place,
		actions
	}: {
		title: string;
		summary: Summary;
		/** One line under the title: why an exam did not pass. */
		note?: string;
		focus: ResultFocus;
		/** Each card's branch, for its icons' hue. */
		branchOf: (card: AnsweredQuestion) => string | null;
		/** Where a miss sits in the tree, shown under its question. */
		place?: (miss: MissedQuestion) => { title: string; branch: string | null } | null;
		/** The footer's buttons, primary first. */
		actions: Snippet;
	} = $props();

	// The tree as it stands once the session is saved: read once, when the result appears.
	const level = learnerDepth();
	const layout = layoutTree(withPlanned(curriculumAt(curriculum, level)));
	const view = projectCurriculum(curriculum, getRepository().log(), level, undefined, today.value);
	// svelte-ignore state_referenced_locally
	const tree = resultTree(layout, view, focus, cardNodes(curriculum, summary.answered));

	let innerWidth = $state(1440);
	const screen = $derived(innerWidth >= 1024 ? 'desktop' : 'landscape');

	const reduced = effects.reduced;
	// svelte-ignore state_referenced_locally
	const still = reduced || played.has(summary);
	// svelte-ignore state_referenced_locally
	played.add(summary);
	// svelte-ignore state_referenced_locally
	const timeline = resultTimeline(summary.answered.length);
	const right = $derived(summary.results.filter(Boolean).length);
	const missOf = (card: AnsweredQuestion) => summary.missed.find((miss) => miss.deckId === card.deckId && miss.questionId === card.questionId) ?? null;

	let heading: HTMLElement;
	let titleText: HTMLElement;
	let ghost = $state<HTMLElement>();
	let flying = $state(!still);
	// The buttons stay out of reach until they show.
	let footerShown = $state(still);

	onMount(() => {
		heading.focus({ preventScroll: true });
		if (still) return;
		const footerTimer = setTimeout(() => (footerShown = true), timeline.buttons);
		if (!ghost) return () => clearTimeout(footerTimer);
		// The title appears at the screen's center at 32, holds, then moves to rest at 24. The column
		// clips what scrolls, so a copy flies over the screen and the heading shows once it lands.
		const rest = titleText.getBoundingClientRect();
		Object.assign(ghost.style, { left: `${rest.left}px`, top: `${rest.top}px`, width: `${rest.width}px` });
		const dx = innerWidth / 2 - (rest.left + rest.width / 2);
		const dy = window.innerHeight / 2 - (rest.top + rest.height / 2);
		const scale = 32 / 24;
		const total = timeline.first;
		const flight = ghost.animate(
			[
				{ offset: 0, opacity: 0, transform: `translate(${dx}px, ${dy}px) scale(${scale * 0.94})`, easing: MOTION.ease },
				{ offset: RESULT_MOTION.titleIn / total, opacity: 1, transform: `translate(${dx}px, ${dy}px) scale(${scale})` },
				{ offset: timeline.titleMove / total, opacity: 1, transform: `translate(${dx}px, ${dy}px) scale(${scale})`, easing: MOTION.ease },
				{ offset: 1, opacity: 1, transform: 'none' }
			],
			{ duration: total, fill: 'both' }
		);
		flight.finished.then(
			() => (flying = false),
			() => (flying = false)
		);
		return () => {
			flight.cancel();
			clearTimeout(footerTimer);
		};
	});

	// The column takes focus only when it scrolls, so the keyboard can scroll it.
	let scrollHeight = $state(0);
	let columnHeight = $state(0);
	const scrolls = $derived(columnHeight > scrollHeight + 1);
</script>

<svelte:window bind:innerWidth />

<div
	class="split"
	class:reduced
	class:still
	class:landscape={screen === 'landscape'}
	style:--title-move="{timeline.titleMove}ms"
	style:--first="{timeline.first}ms"
	style:--buttons="{timeline.buttons}ms"
>
	<main class="main">
		<div class="tree-area">
			<ResultTree {tree} {layout} {screen} lightAt={timeline.lightAt} reduced={still} />
		</div>

		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div class="scroll" bind:clientHeight={scrollHeight} tabindex={scrolls ? 0 : undefined}>
			<div class="column" bind:offsetHeight={columnHeight}>
			<!-- One heading: the title, then the score at the right end of its line. -->
			<h1 class="title-row" tabindex="-1" bind:this={heading}>
				<span class="title" class:hidden={flying} bind:this={titleText}>{title}</span>
				<span class="score">{right} of {summary.results.length}<span class="visually-hidden"> right the first time</span></span>
			</h1>
			{#if note}<p class="note">{note}</p>{/if}
			<ol class="cards" aria-label="Questions">
				{#each summary.answered as card, index (`${card.deckId}/${card.questionId}`)}
					{@const miss = summary.results[index] ? null : missOf(card)}
					{@const where = miss ? (place?.(miss) ?? null) : null}
					<li class="card" data-branch={(where?.branch ?? branchOf(card)) || undefined} style:--delay="{timeline.card(index)}ms">
						{#if miss}
							<MissRow {miss} {where} />
						{:else}
							<!-- renderInline escapes HTML first, so the output is safe to inject. -->
							<p class="right">
								<Icon name="correct" /><span
									><span class="visually-hidden">Right:</span>
									{#if card.heading}{@html renderInline(card.heading)}{:else}{plainText(card.prompt, 90)}{/if}</span
								>
							</p>
						{/if}
					</li>
				{/each}
			</ol>
			</div>
		</div>
	</main>

	<footer class="footer" inert={!footerShown}>
		<div class="buttons">{@render actions()}</div>
	</footer>

	{#if flying}<div class="ghost" aria-hidden="true" bind:this={ghost}>{title}</div>{/if}
</div>

<style>
	.split {
		position: relative;
		height: 100dvh;
		overflow: hidden;
		background: var(--color-surface-page);
		color: var(--color-text-primary);
		font-family: var(--font-sans);
		/* Desktop: the column's right edge is 40 from the screen's, the footer 100 tall. */
		--column: 400px;
		--right: 40px;
		--footer: 100px;
	}

	/* Landscape: 16 above the button and 21 (or the safe area) below it, under the column only. */
	.split.landscape {
		/* Narrower only on a screen under 404 wide: a window zoomed to 400 percent. */
		--column: min(372px, calc(100vw - 32px));
		--right: calc(16px + env(safe-area-inset-right));
		--footer: calc(69px + max(21px, env(safe-area-inset-bottom)));
	}

	.main {
		position: absolute;
		inset: 0;
	}

	.tree-area {
		position: absolute;
		top: 0;
		left: 0;
		right: calc(var(--column) + var(--right));
		bottom: var(--footer);
		animation: fade var(--dur-state) var(--ease) backwards;
		animation-duration: 400ms;
		animation-delay: var(--title-move);
	}

	/* The landscape tree runs the full height, clipped at 440 on an 844 screen. */
	.landscape .tree-area {
		left: env(safe-area-inset-left);
		right: calc(var(--column) + var(--right) + 16px);
		bottom: 0;
	}

	.scroll {
		position: absolute;
		top: 0;
		bottom: 0;
		right: 0;
		width: calc(var(--column) + var(--right));
		overflow: hidden auto;
	}

	.scroll:focus-visible {
		outline: 2px solid var(--color-focus-ring);
		outline-offset: -2px;
	}

	/* From y 100; the last card clears the footer by 24 once scrolled to the end. */
	.column {
		width: var(--column);
		padding: 100px 0 calc(var(--footer) + 24px);
	}

	.landscape .scroll {
		right: var(--right);
		width: var(--column);
		bottom: var(--footer);
	}

	/* The column gives way to a classic scrollbar instead of running under it. */
	.landscape .column {
		width: 100%;
		padding: max(24px, env(safe-area-inset-top)) 0 16px;
	}

	/* Title 24/30 SemiBold, the score 16/24 SemiBold on its baseline; 16 to the first card. */
	.title-row {
		margin-top: 0;
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-3);
		padding-bottom: 8px;
		margin-bottom: 8px;
		font-size: 24px;
		line-height: 30px;
		font-weight: 600;
	}

	.title,
	.ghost {
		font-size: 24px;
		line-height: 30px;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.title.hidden {
		opacity: 0;
	}

	.title-row:focus {
		outline: none;
	}

	.score {
		flex: none;
		color: var(--color-text-primary);
		font-size: 16px;
		line-height: 24px;
		font-weight: 600;
		animation: fade var(--dur-state) var(--ease) backwards;
		animation-delay: var(--first);
	}

	/* Closer to the title than to the first card. */
	.note {
		margin: -8px 0 16px;
		color: var(--color-text-secondary);
		font-size: 14px;
		line-height: 20px;
		animation: fade var(--dur-state) var(--ease) backwards;
		animation-delay: var(--first);
	}

	.ghost {
		position: fixed;
		z-index: 2;
		margin: 0;
		transform-origin: 50% 50%;
		pointer-events: none;
		white-space: nowrap;
	}

	.cards {
		display: flex;
		flex-direction: column;
		gap: 8px;
		list-style: none;
		margin: 0;
		padding: 0;
	}

	/* One card per question: Night, a Twilight edge, 16 radius, 17 in from the edge. */
	.card {
		padding: 3px 17px;
		background: var(--color-surface-card);
		border: 1px solid var(--color-border-default);
		border-radius: 16px;
		animation: rise 200ms var(--ease) backwards;
		animation-delay: var(--delay);
	}

	/* A question right the first time: its check in the branch hue and its title 14/22. */
	.right {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		padding: 10px 0;
		font-size: 14px;
		line-height: 22px;
	}

	.right :global(code) {
		font-family: var(--font-mono);
		font-size: 0.9375em;
		white-space: nowrap;
	}

	.right :global(code.long) {
		white-space: normal;
		overflow-wrap: anywhere;
	}

	.right :global(svg) {
		flex: none;
	}

	.footer {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		z-index: 1;
		height: var(--footer);
		border-top: 1px solid var(--color-border-default);
		background: var(--color-surface-page);
		animation: fade 500ms var(--ease) backwards;
		animation-delay: var(--buttons);
	}

	.buttons {
		position: absolute;
		top: 24px;
		right: var(--right);
		width: var(--column);
		display: flex;
		gap: var(--space-3);
	}

	.buttons > :global(*) {
		flex: 1;
	}

	/* Landscape: the footer sits under the column only, 16 above and 21 below the button. */
	.landscape .footer {
		left: auto;
		right: var(--right);
		width: var(--column);
		padding: 16px 0 0;
	}

	.landscape .buttons {
		position: static;
		width: auto;
	}

	@keyframes fade {
		from {
			opacity: 0;
		}
	}

	@keyframes rise {
		from {
			opacity: 0;
			translate: 0 8px;
		}
	}

	/* Reduce effects: the screen fades in over 150 ms, and nothing else moves. */
	.split.reduced {
		animation: fade var(--dur-state) var(--ease) backwards;
	}

	/* At rest after a rotation, nothing animates again. */
	.still .tree-area,
	.still .score,
	.still .note,
	.still .card,
	.still .footer {
		animation: none;
	}
</style>
