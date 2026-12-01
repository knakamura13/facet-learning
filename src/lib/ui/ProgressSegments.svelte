<!--
	One 4px segment per question, done in the branch accent, the rest Twilight. A Review spans
	branches, so it passes each card's branch (#217) and a done segment takes that hue. No counter on screen
	(lesson Round 1); assistive technology reads it as a progress bar. A segment fills left to right
	in 150 ms when it completes (Round 7); with Reduce effects it fades in instead.
-->
<script lang="ts">
	let {
		total,
		done,
		label = 'Lesson progress',
		branches
	}: { total: number; done: number; label?: string; branches?: readonly (string | null)[] } = $props();
</script>

<div
	class="segments"
	role="progressbar"
	aria-label={label}
	aria-valuemin="0"
	aria-valuemax={total}
	aria-valuenow={done}
	aria-valuetext="{done} of {total} questions done"
	style:--count={total}
>
	{#each { length: total }, index (index)}
		<span class="segment" data-branch={branches?.[index] ?? undefined}><span class="fill" class:done={index < done}></span></span>
	{/each}
</div>

<style>
	/* A long Review has many segments: the gaps narrow so every segment keeps some width. */
	.segments {
		display: flex;
		gap: min(var(--space-1), calc(40% / var(--count)));
	}

	.segment {
		flex: 1;
		height: 4px;
		border-radius: 2px;
		overflow: hidden;
		background: var(--color-border-default);
	}

	/* --shift 1 grows the fill from nothing; --shift 0 starts it full width, so it only fades. */
	.fill {
		display: block;
		height: 100%;
		background: var(--accent);
		opacity: 0;
		transform: scaleX(calc(1 - var(--shift)));
		transform-origin: left;
		transition:
			transform var(--dur-state) var(--ease),
			opacity var(--dur-state) var(--ease);
	}

	.done {
		opacity: 1;
		transform: scaleX(1);
	}
</style>
