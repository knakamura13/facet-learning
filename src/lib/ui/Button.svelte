<!--
	The lesson button (FigCraft Components: Button). One verb, one primary action per screen. Primary
	is neutral, Starlight with Midnight text; branch color never fills a button. Secondary is Dusk
	with a Twilight border (Retry, Quit). Full width, 52 tall. Focus uses the global ring in the
	branch accent, 2px outside.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';

	// With `href` the button is a link that loads the page afresh, for screens that cannot count on
	// the client router still working (the error page). `external` opens it in a new tab instead,
	// for a page outside the app, so the lesson or settings screen stays where it was.
	let {
		variant = 'primary',
		href,
		external = false,
		children,
		...rest
	}: { variant?: 'primary' | 'secondary'; href?: string; external?: boolean; children: Snippet } & HTMLButtonAttributes = $props();
</script>

{#if href && external}
	<a class="button {variant}" {href} target="_blank" rel="noopener noreferrer">{@render children()}</a>
{:else if href}
	<a class="button {variant}" {href} data-sveltekit-reload>{@render children()}</a>
{:else}
	<button type="button" class="button {variant}" {...rest}>{@render children()}</button>
{/if}

<style>
	.button {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 100%;
		min-height: 52px;
		padding: 0 var(--space-4);
		/* Reset here, not only in theme.css: the error page renders a button without that sheet. */
		appearance: none;
		border: 0;
		border-radius: var(--radius-control);
		cursor: pointer;
		font-size: var(--text-button-size);
		line-height: var(--text-button-line);
		font-weight: var(--text-button-weight);
		text-decoration: none;
		transition:
			background-color var(--dur-state) var(--ease),
			border-color var(--dur-state) var(--ease),
			color var(--dur-state) var(--ease);
	}

	.primary {
		background: var(--color-action-primary);
		color: var(--color-action-on-primary);
	}

	.primary:active:not(:disabled) {
		background: var(--color-action-primary-pressed);
	}

	.secondary {
		background: var(--color-surface-hover);
		border: 1px solid var(--color-border-default);
		color: var(--color-text-primary);
	}

	.secondary:active:not(:disabled) {
		background: var(--neutral-twilight);
		border-color: var(--color-border-strong);
	}

	.button:disabled {
		background: var(--color-surface-hover);
		border-color: transparent;
		color: var(--color-text-secondary);
		cursor: default;
	}
</style>
