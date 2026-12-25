<!--
	The feedback panel (lesson Round 4, Feedback D). After Check the footer becomes this panel,
	rising from below the screen edge in 150 ms (Round 7, A Rise); with Reduce effects it fades in.
	Correct: 12% branch tint, branch-border top edge, branch check and title. Not quite: Night with
	the soft rose top edge and a rose '!'. It never repeats the answer, since the tiles show it.
	A first wrong pick adds the hint 'A follow-up checks why'. Focus moves to Continue when it appears, because the Check button it replaces is gone.
	The rise must not move the page (#186): the sticky slot clips the panel to the place it settles
	in, so the panel below the edge never makes the page taller, and focus never scrolls to reach it.
-->
<script lang="ts">
	import type { HintId } from '#lib/domain/hints.ts';
	import Button from './Button.svelte';
	import Hint from './Hint.svelte';
	import Icon from './Icon.svelte';
	import Prose from './Prose.svelte';

	let {
		correct,
		explanation,
		action = 'Continue',
		hint,
		oncontinue,
		panel = $bindable()
	}: {
		correct: boolean;
		explanation: string;
		action?: string;
		/** A first-time hint, shown under the explanation (#214). */
		hint?: HintId | null;
		oncontinue: () => void;
		/** The panel, for keeping what it explains in sight above it. */
		panel?: HTMLElement;
	} = $props();

	let actionWrap: HTMLDivElement;

	$effect(() => {
		// Continue starts below the edge, mid-rise; scrolling to it would throw the page up.
		actionWrap.querySelector('button')?.focus({ preventScroll: true });
	});
</script>

<div class="slot">
	<section class="panel" class:correct bind:this={panel} aria-label={correct ? 'Correct' : 'Not quite'}>
		<div class="actions-column">
			<p class="title">
				<Icon name={correct ? 'correct' : 'missed'} />
				{correct ? 'Correct' : 'Not quite'}
			</p>
			{#if explanation}<Prose source={explanation} />{/if}
			{#if hint}<Hint id={hint} />{/if}
			<div bind:this={actionWrap}><Button title={action === 'Continue' ? 'Go on with the lesson' : 'Go to the next step'} onclick={oncontinue}>{action}</Button></div>
		</div>
	</section>
</div>

<style>
	/* A transform still counts toward the page's scroll height; clipping here keeps the rising panel
	   out of it. Clip makes no scroll box, so the slot still sticks to the screen's bottom edge. */
	.slot {
		position: sticky;
		bottom: 0;
		z-index: 1;
		overflow: clip;
	}

	.panel {
		border-top: 1px solid var(--color-feedback-wrong-border);
		background: var(--color-surface-card);
		padding: var(--space-4) var(--space-screen-edge) max(var(--space-4), env(safe-area-inset-bottom));
		animation: rise var(--dur-state) var(--ease) both;
	}

	.correct {
		border-top-color: var(--accent-border);
		background: var(--accent-tint);
	}

	/* Full effects slide it up from below the edge; Reduce effects (--shift 0) only fades it in. */
	@keyframes rise {
		from {
			transform: translateY(calc(100% * var(--shift)));
			opacity: var(--shift);
		}
	}

	.actions-column {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		max-width: 640px;
		margin: 0 auto;
	}

	.title {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		font-size: var(--text-heading-size);
		line-height: var(--text-heading-line);
		font-weight: var(--text-heading-weight);
	}

	.correct .title {
		color: var(--accent);
	}

	/* Desktop lesson states (frames 49089, 49090): 24px under the button. */
	:global([data-layout='desktop']) .panel {
		padding-bottom: var(--space-6);
	}
</style>
