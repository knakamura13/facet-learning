<!--
	The lesson button (FigCraft Components: Button). One verb, one primary action per screen. Primary
	is neutral, Starlight with Midnight text; branch color never fills a button. Secondary is Dusk
	with a Twilight border (Retry, Quit). Full width, 52 tall. Focus uses the global ring in the
	branch accent, 2px outside. Hover and pressed come from controls.css.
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
		title,
		children,
		...rest
	}: { variant?: 'primary' | 'secondary'; href?: string; external?: boolean; children: Snippet } & HTMLButtonAttributes = $props();

	const look = $derived(`button pressable ${variant === 'secondary' ? 'raised' : 'primary'}`);
</script>

{#if href && external}
	<a class={look} {href} {title} target="_blank" rel="noopener noreferrer">{@render children()}</a>
{:else if href}
	<a class={look} {href} {title} data-sveltekit-reload>{@render children()}</a>
{:else}
	<button type="button" class={look} {title} {...rest}>{@render children()}</button>
{/if}

<style>
	.button {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 100%;
		min-height: 52px;
		padding: 0 var(--space-4);
		appearance: none;
		border-radius: var(--radius-control);
		font-size: var(--text-button-size);
		line-height: var(--text-button-line);
		font-weight: var(--text-button-weight);
		text-decoration: none;
	}

	.primary {
		--hover-fill: var(--neutral-frost);
		--pressed-fill: var(--color-action-primary-pressed);
		background: var(--color-action-primary);
		color: var(--color-action-on-primary);
	}

	.button:disabled {
		background: var(--color-surface-hover);
		border-color: transparent;
		color: var(--color-text-secondary);
		cursor: default;
	}
</style>
