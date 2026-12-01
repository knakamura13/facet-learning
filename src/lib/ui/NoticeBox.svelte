<!--
	The shape every notice shares (issues #222 and #209): a cloud icon, one line of text, and a borderless
	44px close X. A strip across the screen on a phone; on desktop and landscape a 44px box with the
	header buttons' Night fill, as wide as its parent unless `hug` is set (the home header, where the box
	takes its text's width, shrinking and wrapping when the row is short). The layout comes from
	`static/layout.js`. `OfflineNotice` and `HomeNotices` fill it in; they decide when it shows and what closing it does.
-->
<script lang="ts">
	import Icon from './Icon.svelte';

	let {
		icon,
		failed = false,
		text,
		hug = false,
		alert = false,
		onclose,
		close = $bindable()
	}: {
		icon: 'cloud-off' | 'cloud-alert';
		/** Mist instead of Starlight: the notice reports something that went wrong. Rose is never used. */
		failed?: boolean;
		text: string;
		hug?: boolean;
		/** Announced at once: for a result the learner must hear, since a status inserted already filled may not be read. */
		alert?: boolean;
		onclose: () => void;
		/** The close control, for a notice that moves focus to it. */
		close?: HTMLButtonElement | undefined;
	} = $props();

	const textId = $props.id();
</script>

<div class="notice" class:hug role={alert ? 'alert' : 'status'}>
	<span class="icon" class:failed>
		<Icon name={icon} />
	</span>
	<p id={textId}>{text}</p>
	<button type="button" class="close" bind:this={close} aria-label="Close the notice" aria-describedby={textId} onclick={onclose}>
		<Icon name="close" />
	</button>
</div>

<style>
	/* Phone: a strip across the screen. Its icon and X sit 16px from the edges, like the top bar's. */
	.notice {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-height: 44px;
		padding-left: var(--space-screen-edge);
		background: var(--color-surface-card);
		border-bottom: 1px solid var(--color-border-default);
		color: var(--color-text-primary);
	}

	.icon {
		display: grid;
		flex: none;
		color: var(--color-text-primary);
	}

	.icon.failed {
		color: var(--color-text-secondary);
	}

	p {
		flex: 1;
		min-width: 0;
		font-size: var(--text-label-size);
		line-height: var(--text-label-line);
		font-weight: var(--text-label-weight);
		text-wrap: pretty;
	}

	/* A 44px target around the 24px X, whose glyph then sits 16px from the edge. */
	.close {
		display: grid;
		place-items: center;
		flex: none;
		width: 44px;
		height: 44px;
		margin-right: calc(var(--space-screen-edge) - 10px);
		border-radius: var(--radius-control);
	}

	/* Desktop and landscape: the compact box, 12px of padding at the left and between parts. */
	:global(html:not([data-layout='portrait'])) .notice {
		padding-left: var(--space-3);
		border: 1px solid var(--color-border-default);
		border-radius: var(--radius-control);
		min-height: 44px;
	}

	/* The 1px border leaves 42px inside, so the 44px target overlaps it by 1px each way. */
	:global(html:not([data-layout='portrait'])) .close {
		margin: -1px 0;
	}

	/* Hugs its text, but gives way (and wraps) on a short row, so it never runs under the title. */
	:global(html:not([data-layout='portrait'])) .notice.hug {
		display: inline-flex;
		width: max-content;
		max-width: 100%;
	}

	:global(html:not([data-layout='portrait'])) .notice.hug p {
		flex: 0 1 auto;
	}
</style>
