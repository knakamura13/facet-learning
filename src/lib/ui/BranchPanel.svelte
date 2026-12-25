<!--
	A tapped branch (#208; Tree home log, 'Branch tap' and 'Desktop branch tap'). Phone: a slim bottom
	bar with close, the branch title and Practice in the branch hue (frame 30088). Desktop and
	landscape: a 362px card with the title, a close button and a full-width Practice (frame 47127),
	placed by the map in an empty corner. Practice runs across the branch's skills (#216).

	Not modal: the tree stays live, and tapping a path opens its sheet. Escape (handled by the map) and
	the close button both close it.
-->
<script lang="ts">
	import Icon from './Icon.svelte';
	import { branchColor } from './palette';
	import { branchPracticeHref } from './pathSheet';

	let {
		branchId,
		title,
		mode,
		height = $bindable(0),
		width = $bindable(0),
		onclose
	}: {
		branchId: string;
		title: string;
		mode: 'bar' | 'card';
		/** The panel's rendered size, for the map's camera and card placement. */
		height?: number;
		width?: number;
		onclose: () => void;
	} = $props();

	const titleId = $derived(`branch-${branchId}`);
	let heading: HTMLHeadingElement | undefined = $state();

	/** Focus moves into the panel when it opens. */
	export function focus() {
		heading?.focus();
	}
</script>

<div
	class="panel chrome {mode}"
	role="dialog"
	aria-modal="false"
	aria-labelledby={titleId}
	data-chrome
	style:--hue={branchColor(branchId)}
	bind:offsetHeight={height}
	bind:offsetWidth={width}
>
	{#if mode === 'bar'}
		<button type="button" class="close" aria-label="Close" onclick={onclose}><Icon name="close" /></button>
		<h2 id={titleId} tabindex="-1" bind:this={heading}>{title}</h2>
		<a class="practice" href={branchPracticeHref(branchId)}>Practice</a>
	{:else}
		<header>
			<h2 id={titleId} tabindex="-1" bind:this={heading}>{title}</h2>
			<button type="button" class="close" aria-label="Close" onclick={onclose}><Icon name="close" /></button>
		</header>
		<a class="practice" href={branchPracticeHref(branchId)}>Practice</a>
	{/if}
</div>

<style>
	.panel {
		background: var(--color-surface-card);
		border: 1px solid var(--color-border-default);
		color: var(--color-text-primary);
		pointer-events: auto;
		touch-action: auto;
	}

	/* Frame 30088: 16px around a 44px row, the title between close and Practice. */
	.bar {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		display: flex;
		align-items: center;
		gap: 12px;
		border-width: 1px 0 0;
		padding: 16px calc(16px + var(--safe-right)) calc(16px + env(safe-area-inset-bottom)) calc(16px + var(--safe-left));
	}

	/* Frame 47127: 362 wide, radius 16, the title row over a full-width Practice. */
	.card {
		position: absolute;
		top: 0;
		left: 0;
		display: flex;
		flex-direction: column;
		gap: 16px;
		/* 16px clear on each side of a window zoomed to 400 percent. */
		width: min(362px, calc(100vw - 32px));
		border-radius: 16px;
		padding: 16px 16px 16px 20px;
	}

	header {
		display: flex;
		align-items: center;
		gap: 12px;
	}

	h2 {
		flex: 1;
		min-width: 0;
		font-size: 18px;
		line-height: 24px;
		font-weight: 600;
		letter-spacing: 0;
		outline: none;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.close {
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
		flex: none;
		padding: 0;
		border: 1px solid var(--color-border-default);
		border-radius: 8px;
		background: var(--color-surface-hover);
		cursor: pointer;
	}

	.practice {
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: 44px;
		padding: 0 20px;
		border-radius: 8px;
		background: var(--hue);
		color: var(--color-action-on-primary);
		font-size: 16px;
		line-height: 20px;
		font-weight: 600;
		letter-spacing: 0;
		text-decoration: none;
		flex: none;
	}
</style>
