<!--
	Error and 404 (error-page decision logs, 2026-11-26 and 2026-11-28). Never prints the error's
	message or stack, and depends on nothing that may have failed: no curriculum, attempt log or sync.
	Phone portrait: plain, with the buttons in a footer strip. Desktop and landscape: one centered
	block with no footer, the buttons side by side below the line.
-->
<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { APP_NAME } from '$lib/config';
	import Button from '$lib/ui/Button.svelte';

	const notFound = $derived(page.status === 404);
</script>

<svelte:head>
	<title>{notFound ? 'Page not found' : 'Something went wrong'} · {APP_NAME}</title>
</svelte:head>

<div class="new-ui" data-new-ui>
	<main class="screen">
		<div class="message">
			<h1>{notFound ? 'Page not found' : 'Something went wrong'}</h1>
			<p>{notFound ? "That link doesn't lead anywhere." : "This page didn't load."}</p>
		</div>
		<div class="actions">
			{#if !notFound}
				<Button onclick={() => location.reload()}>Try again</Button>
			{/if}
			<Button variant={notFound ? 'primary' : 'secondary'} href={resolve('/tree')}>Back to the tree</Button>
		</div>
	</main>
</div>

<style>
	.new-ui {
		display: contents;
	}

	.screen {
		display: flex;
		flex-direction: column;
		min-height: 100dvh;
		background: var(--color-surface-page);
		color: var(--color-text-primary);
		font-family: var(--font-sans);
	}

	.message {
		flex: 1;
		padding: var(--space-6) var(--space-screen-edge);
		padding-top: max(var(--space-6), env(safe-area-inset-top));
	}

	h1 {
		font-size: var(--text-title-size);
		line-height: var(--text-title-line);
		font-weight: var(--text-title-weight);
		letter-spacing: var(--text-title-tracking);
	}

	/* The ring is set here as well: app.css gives focus its old, light-mode colour when theme.css is not loaded. */
	.screen :global(:focus-visible) {
		outline: 2px solid var(--color-focus-ring);
		outline-offset: 2px;
	}

	/* The Mist line, 16 Regular. */
	p {
		margin-top: var(--space-2);
		color: var(--color-text-secondary);
		font-size: var(--text-body-size);
		line-height: var(--text-body-line);
		font-weight: var(--text-body-weight);
	}

	/* The footer strip, as on the lesson screen. */
	.actions {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		border-top: 1px solid var(--color-border-default);
		padding: var(--space-4) var(--space-screen-edge) max(var(--space-4), env(safe-area-inset-bottom));
	}

	/* Desktop and landscape: the message and buttons form one block in the middle of the screen. */
	:global([data-layout='desktop']) .screen,
	:global([data-layout='landscape']) .screen {
		align-items: center;
		justify-content: center;
	}

	/* The log says 22 SemiBold on desktop; the title token grows to 26 from 1024 wide. */
	:global([data-layout='desktop']) h1 {
		font-size: 22px;
		line-height: 28px;
	}

	:global([data-layout='desktop']) .message,
	:global([data-layout='landscape']) .message {
		flex: none;
		padding: 0;
		text-align: center;
	}

	:global([data-layout='desktop']) .actions,
	:global([data-layout='landscape']) .actions {
		flex-direction: row;
		gap: var(--space-4);
		margin-top: var(--space-7);
		border-top: 0;
		padding: 0;
	}

	:global([data-layout='desktop']) .actions > :global(.button),
	:global([data-layout='landscape']) .actions > :global(.button) {
		width: 200px;
	}
</style>
