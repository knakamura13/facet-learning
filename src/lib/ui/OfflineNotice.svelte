<!--
	The offline notice (issue #222, from the FigCraft decision logs). On a phone it is a strip under the
	header or top bar; on desktop and landscape it is a 44px box with the header buttons' Night fill. Both
	hold the same parts: a cloud icon, the text, and a borderless 44px close X. Closing it leaves the
	`OfflineGhost` button, which reopens it. The same notice says "Can't sync" after two failed syncs.

	The screen decides the width: the strip fills its parent, and the box fills it too unless `hug` is
	set (the home header, where the box takes its text's width). The layout comes from `static/layout.js`.
-->
<script lang="ts">
	import Icon from './Icon.svelte';
	import { closeNotice, keepFocus, NOTICE_TEXT, noticeKind, noticeOpen, offlineNotice } from './noticeState.svelte';

	let { hug = false }: { hug?: boolean } = $props();

	const kind = $derived(noticeKind());
	let close: HTMLButtonElement | undefined = $state();
	const textId = 'offline-notice-text';

	// Reopening from the ghost moves focus to the close control, which takes the ghost's place.
	$effect(() => {
		if (close && offlineNotice.focus === 'close') {
			close.focus();
			offlineNotice.focus = null;
		}
	});

	// Before the DOM updates, while the close control is still there to lose focus.
	$effect.pre(() => {
		if (kind === null) keepFocus(close);
	});
</script>

{#if kind && noticeOpen()}
	<div class="notice" class:hug role="status">
		<!-- Starlight for offline, Mist for a failed sync (the log). Rose is never used. -->
		<span class="icon" class:failed={kind === 'failed'}>
			<Icon name={kind === 'offline' ? 'cloud-off' : 'cloud-alert'} />
		</span>
		<p id={textId}>{NOTICE_TEXT[kind]}</p>
		<button type="button" class="close" bind:this={close} aria-label="Close the notice" aria-describedby={textId} onclick={closeNotice}>
			<Icon name="close" />
		</button>
	</div>
{/if}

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

	:global(html:not([data-layout='portrait'])) .notice.hug {
		display: inline-flex;
		width: max-content;
	}

	:global(html:not([data-layout='portrait'])) .notice.hug p {
		flex: none;
	}
</style>
