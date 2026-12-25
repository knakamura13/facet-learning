<script lang="ts">
	import '#lib/ui/theme.css';
	import geistLatin from '@fontsource-variable/geist/files/geist-latin-wght-normal.woff2?url';
	import { beforeNavigate, onNavigate } from '$app/navigation';
	import { onMount, type Snippet } from 'svelte';
	import { initPreferences } from '#lib/preferences/store.svelte.ts';
	import { rememberTree, stepsFromTree } from '#lib/nav/layers.svelte.ts';
	import { leaveForNewBuild, registerServiceWorker } from '#lib/pwa/register.ts';
	import { loadShortcuts } from '#lib/settings/shortcuts.svelte.ts';
	import { effects } from '#lib/ui/effects.svelte.ts';
	import { initSync } from '#lib/sync/store.svelte.ts';

	let { children }: { children: Snippet } = $props();

	onMount(() => {
		initPreferences();
		effects.init();
		registerServiceWorker();
		loadShortcuts();
		void initSync();
	});

	beforeNavigate(leaveForNewBuild);

	let content: HTMLElement;

	/** Moves focus without the link's own history entry, which Back would stop on. */
	function skipToContent(event: MouseEvent) {
		event.preventDefault();
		content.focus();
	}

	// Page changes cross-fade where the browser supports it. Reduced motion skips the fade.
	onNavigate((navigation) => {
		// Opening or closing something over the page changes only the history entry.
		if (navigation.from?.url.pathname === navigation.to?.url.pathname) return;
		const steps = stepsFromTree(navigation);
		if (steps) void navigation.complete.then(() => rememberTree(steps), () => undefined);
		if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		return new Promise((resolve) => {
			document.startViewTransition(async () => {
				resolve();
				await navigation.complete;
			});
		});
	});
</script>

<svelte:head>
	<link rel="preload" href={geistLatin} as="font" type="font/woff2" crossorigin="anonymous" />
</svelte:head>

<a class="skip-link" href="#content" onclick={skipToContent}>Skip to content</a>

<div id="content" tabindex="-1" bind:this={content}>
	{@render children()}
</div>

<style>
	/* Off screen until a keyboard user tabs to it. */
	.skip-link {
		position: absolute;
		top: var(--space-2);
		left: max(var(--space-4), var(--safe-left));
		z-index: 100;
		padding: var(--space-2) var(--space-3);
		border-radius: var(--radius-control);
		background: var(--color-action-primary);
		color: var(--color-action-on-primary);
		font-size: var(--text-button-size);
		line-height: var(--text-button-line);
		font-weight: var(--text-button-weight);
		text-decoration: none;
		transform: translateY(-200%);
	}

	.skip-link:focus {
		transform: none;
	}

	#content:focus {
		outline: none;
	}
</style>
