<!--
	The lesson top bar (lesson Rounds 1 and 6): quit at left, the title centered in Mist, and one
	progress segment per question below. The summary passes no `total`, so it shows only its title.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import Icon from './Icon.svelte';
	import OfflineGhost from './OfflineGhost.svelte';
	import ProgressSegments from './ProgressSegments.svelte';

	let {
		title,
		total,
		done = 0,
		onquit,
		quitLabel = 'Quit lesson',
		ghost = true,
		branches,
		actions
	}: {
		title: string;
		total?: number;
		done?: number;
		onquit: (event: MouseEvent & { currentTarget: HTMLButtonElement }) => void;
		quitLabel?: string;
		/** Shows the offline ghost button. A screen that has no `OfflineNotice` to reopen turns it off. */
		ghost?: boolean;
		/** Each question's branch, when they differ (a Review). */
		branches?: readonly (string | null)[];
		actions?: Snippet;
	} = $props();
</script>

<header class="bar">
	<div class="row">
		<button type="button" class="quit" aria-label={quitLabel} onclick={onquit}><Icon name="close" /></button>
		<p class="title">{title}</p>
		<span class="end">
			{#if ghost}<OfflineGhost />{/if}
			{#if actions}{@render actions()}{/if}
		</span>
	</div>
	{#if total}
		<ProgressSegments {total} {done} {branches} />
	{/if}
</header>

<style>
	.bar {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}

	.row {
		display: grid;
		/* Equal sides keep the title centered. */
		grid-template-columns: 44px 1fr 44px;
		align-items: center;
		height: 24px;
	}

	/* Room for the ghost beside the screen's own action. */
	.row:has(:global(.ghost)) {
		grid-template-columns: 92px 1fr 92px;
	}

	/* A 44px touch target around the 24px icon, aligned to the screen edge. */
	.quit {
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
		margin: -10px 0 -10px -10px;
		border-radius: var(--radius-control);
	}

	/* The right end: the ghost, then the screen's own actions. Each action brings its own edge margin. The
	   ghost's glyph sits 16px from the edge when it is alone, like the quit control's at the left. */
	.end {
		display: flex;
		justify-content: flex-end;
		align-items: center;
	}

	.end > :global(.ghost) {
		margin: -10px 0;
	}

	.end > :global(.ghost:last-child) {
		margin-right: -10px;
	}

	.title {
		text-align: center;
		color: var(--color-text-secondary);
		font-size: var(--text-label-size);
		line-height: var(--text-label-line);
		font-weight: var(--text-label-weight);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
</style>
