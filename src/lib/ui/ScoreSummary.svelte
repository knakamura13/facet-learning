<!--
	The score result: Review summary C (frame 30809, #217) and both exam results. The title small and centered in the
	close-button row, the score ring with one segment per question in that question's branch hue
	(rose when missed) and no glow, since a session can span branches, then the misses on a raised
	Night card that reaches the footer, each naming its path in the branch hue, then the screen's
	buttons. A passed exam that opened paths adds its tree moment (frame 31321, #219) between the ring
	and the card, and the card then hugs its one row. Portrait only: desktop and a landscape phone show the split result (`SplitResult`, #220).
	The body scrolls when the misses do not fit.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { MissedQuestion } from '#lib/domain/lesson.ts';
	import LessonTopBar from './LessonTopBar.svelte';
	import MissList from './MissList.svelte';
	import { summaryTimeline } from './motion';
	import { ringArcs, scoreWidthEm } from './trailGeometry';

	let {
		title,
		results,
		branches,
		misses,
		note,
		place,
		onclose,
		actions,
		tree
	}: {
		title: string;
		/** Whether each question was right the first time, in the order answered. */
		results: readonly boolean[];
		/** Each result's branch, in the same order. */
		branches: readonly (string | null)[];
		misses: readonly MissedQuestion[];
		/** One line under the ring: why an exam did not pass. */
		note?: string;
		/** Where a miss sits in the tree, shown under its question. */
		place?: (miss: MissedQuestion) => { title: string; branch: string | null } | null;
		onclose: () => void;
		/** The footer's buttons, primary first. */
		actions: Snippet;
		/** Drawn under the ring, taking the room the card leaves: a passed exam's tree moment. */
		tree?: Snippet;
	} = $props();

	let heading: HTMLElement;
	$effect(() => heading.focus());

	const right = $derived(results.filter(Boolean).length);
	const score = $derived(`${right} of ${results.length}`);

	// The frame's result node at 1.3x (frame 30809): a 98.8 box holding an 88.4 ring 7.8 wide around
	// an 18.2 score, with the 5.2 between kept for the glow a lesson's leaf has. The ring grows when a
	// long score needs it, keeping 6px clear on each side of the text.
	const RING = 7.8;
	const INSET = 5.2;
	const SCORE = 18.2;
	const ring = $derived(Math.max(44.2, (scoreWidthEm(score) * SCORE) / 2 + 6 + RING));
	const r = $derived(ring + INSET);
	const arcs = $derived(ringArcs(ring - RING / 2, results.length));
	const timeline = $derived(summaryTimeline(0, results.length));

	let bodyHeight = $state(0);
	let contentHeight = $state(0);
	const bodyScrolls = $derived(contentHeight > bodyHeight + 1);
</script>

<div class="summary">
	<div class="top">
		<div class="column"><LessonTopBar {title} quitLabel="Close" onquit={onclose} ghost={false} /></div>
	</div>

	<!-- The body takes focus only when it scrolls, so the keyboard can scroll it. -->
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<main class="body" bind:clientHeight={bodyHeight} tabindex={bodyScrolls ? 0 : undefined}>
		<div class="content" bind:offsetHeight={contentHeight}>
			<h1 class="visually-hidden" tabindex="-1" bind:this={heading}>{title} {right} of {results.length} right the first time</h1>
			<svg class="ring" width={r * 2} height={r * 2} viewBox="{-r} {-r} {r * 2} {r * 2}" aria-hidden="true">
				<circle class="core" r={ring - RING} />
				{#each arcs as arc, index (index)}<path
						class="segment"
						class:missed={!results[index]}
						data-branch={branches[index] ?? undefined}
						style:--delay="{timeline.segment(index)}ms"
						d={arc}
						stroke-width={RING}
					/>{/each}
				<text class="score" text-anchor="middle" dominant-baseline="central" font-size={SCORE}>{score}</text>
			</svg>
			{#if note}<p class="note">{note}</p>{/if}
			{#if tree}<div class="tree">{@render tree()}</div>{/if}
			{#if misses.length > 0}
				<section class="misses" class:hug={tree !== undefined} aria-label="Missed questions" style:--delay="{timeline.misses}ms">
					<MissList {misses} {place} />
				</section>
			{/if}
		</div>
	</main>

	<footer class="actions">
		<div class="buttons">{@render actions()}</div>
	</footer>
</div>

<style>
	.summary {
		display: flex;
		flex-direction: column;
		height: 100dvh;
		overflow: hidden;
		background: var(--color-surface-page);
		color: var(--color-text-primary);
		font-family: var(--font-sans);
	}

	.column {
		width: 100%;
		max-width: 672px;
		margin: 0 auto;
		padding: 0 var(--space-screen-edge);
	}

	.top {
		flex: none;
		padding-top: max(var(--space-4), env(safe-area-inset-top));
	}

	.body {
		flex: 1;
		min-height: 0;
		overflow: hidden auto;
	}

	.body:focus-visible {
		outline: 2px solid var(--color-focus-ring);
		outline-offset: -2px;
	}

	/* At least the body's height, so the misses card reaches the footer. */
	.content {
		display: flex;
		flex-direction: column;
		align-items: center;
		min-height: 100%;
	}

	/* 14px under the close row, 20px above the card (frame 30809). */
	.ring {
		flex: none;
		margin: 14px 0 20px;
		overflow: visible;
	}

	/* The ring's own margin is the space above it; the same below, to the card. */
	.note {
		max-width: 672px;
		margin: 0 0 20px;
		padding: 0 var(--space-screen-edge);
		color: var(--color-text-secondary);
		font-size: 14px;
		line-height: 20px;
		text-align: center;
		text-wrap: balance;
	}

	.core {
		fill: var(--color-surface-card);
	}

	.segment {
		fill: none;
		stroke: var(--accent);
		animation: arrive var(--dur-state) var(--ease) backwards;
		animation-delay: calc(var(--delay, 0ms) * var(--shift));
	}

	.segment.missed {
		stroke: var(--color-status-missed);
	}

	.score {
		fill: var(--color-text-primary);
		font-family: var(--font-sans);
		font-weight: 600;
	}

	@keyframes arrive {
		from {
			opacity: 0;
		}
	}

	/* The raised Night card: top corners 16, a Twilight edge, down to the footer. The misses rise 8px
	   and fade in after the ring's last segment, as on the lesson summary. */
	.misses {
		flex: 1 0 auto;
		width: 100%;
		max-width: 672px;
		padding: 28px var(--space-screen-edge) var(--space-4);
		background: var(--color-surface-card);
		border: 1px solid var(--color-border-default);
		border-bottom: 0;
		border-radius: var(--radius-sheet) var(--radius-sheet) 0 0;
		animation: rise var(--dur-state) var(--ease) backwards;
		animation-delay: calc(var(--delay, 0ms) * var(--shift));
	}

	/* The tree moment fills what the ring and the card leave, and never shrinks below a readable
	   size: a short screen scrolls the body instead. */
	.tree {
		position: relative;
		flex: 1 0 220px;
		width: 100%;
		max-width: 672px;
	}

	.misses.hug {
		flex: none;
	}

	@keyframes rise {
		from {
			opacity: 0;
			translate: 0 calc(8px * var(--shift));
		}
	}

	/* The footer strip, as on the lesson screen: pinned, with a Twilight top edge. */
	.actions {
		flex: none;
		border-top: 1px solid var(--color-border-default);
		background: var(--color-surface-page);
		padding: var(--space-4) var(--space-screen-edge) max(var(--space-4), env(safe-area-inset-bottom));
	}

	.buttons {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		max-width: 640px;
		margin: 0 auto;
	}
</style>
