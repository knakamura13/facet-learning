<script lang="ts">
	import type { Snippet } from 'svelte';
	import HeaderButton from './HeaderButton.svelte';
	import Icon from './Icon.svelte';

	// `search` replaces the visible title in the header with a field beside Close; the title stays as the
	// dialog's name for screen readers. `flush` lets the content run to the screen's edges.
	let { open = $bindable(false), title, opener, onback, children, surface = 'card', search, flush = false }: {
		opener: HTMLButtonElement | undefined; open?: boolean; title: string; onback?: () => void; children: Snippet; surface?: 'card' | 'page';
		search?: Snippet; flush?: boolean;
	} = $props();
	let dialog: HTMLDialogElement;
	let heading: HTMLHeadingElement;
	let previousTitle: string | undefined;
	const titleId = $props.id();

	// Before the effects of what is inside, so that a sheet open in the view from the start, as after a
	// reload, shows on top of it. The dialog does not exist yet on the first run.
	$effect.pre(() => {
		if (open && !dialog?.open) dialog?.showModal();
		else if (!open && dialog?.open) dialog.close();
	});

	// Nested views replace their opener. Give keyboard and screen-reader users the new title.
	$effect(() => {
		if (open && previousTitle && title !== previousTitle) heading.focus();
		previousTitle = open ? title : undefined;
	});

	function close() {
		dialog.close();
	}

	function closed() {
		// The event comes a moment after the close, and Forward may have opened the view again by then.
		if (dialog.open) return;
		open = false;
		opener?.focus();
	}

	// Escape goes back one level when there is one, as the Back control does. The key is caught before
	// it becomes a close request, because Chrome lets a page refuse only a few of those (`cancel`,
	// which is also Android's Back). A sheet open over the view answers its own Escape.
	function onkeydown(event: KeyboardEvent) {
		if (event.key === 'Escape' && (event.target as Element).closest('dialog') === dialog) back(event);
	}

	function back(event: Event) {
		if (!onback) return;
		event.preventDefault();
		onback();
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<dialog bind:this={dialog} class:page={surface === 'page'} aria-labelledby={titleId} {onkeydown} oncancel={back}
	onclose={closed} onclick={(event) => { if (event.target === dialog) close(); }}>
	<div class="view" class:flush>
		<header>
			{#if onback}
				<HeaderButton label="Back" onclick={onback}><span aria-hidden="true">←</span></HeaderButton>
			{/if}
			<h2 bind:this={heading} tabindex="-1" id={titleId} class:hidden={!!search}>{title}</h2>
			{#if search}{@render search()}{/if}
			<HeaderButton label="Close" onclick={close}><Icon name="close" /></HeaderButton>
		</header>
		<div class="content">{@render children()}</div>
	</div>
</dialog>

<style>
	dialog {
		inset: 0 0 0 auto;
		margin: 0;
		padding: 0;
		border: 0;
		width: 100%;
		max-width: 100%;
		height: 100dvh;
		max-height: 100dvh;
		background: var(--color-surface-card);
		color: var(--color-text-primary);
	}
	:global(body):has(dialog[open]) { overflow: hidden; }
	dialog.page { background: var(--color-surface-page); }
	dialog::backdrop { background: color-mix(in srgb, var(--color-surface-page) 40%, transparent); }
	:global([data-view='drawer']) dialog {
		width: 400px;
		border-left: 1px solid var(--color-border-default);
	}
	.view {
		display: flex;
		flex-direction: column;
		height: 100%;
		padding: env(safe-area-inset-top) var(--edge-right) env(safe-area-inset-bottom) var(--edge-left);
	}
	header { display: flex; align-items: center; gap: 12px; padding: 20px 0; }
	h2 { flex: 1; font-size: var(--text-heading-size); }
	h2.hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
	.view.flush { padding-inline: 0; }
	/* The same side insets the padded view uses, so flush content can pad its own rows to match. */
	.view { --edge-left: max(16px, calc(var(--safe-left) - (100vw - 100%))); --edge-right: max(16px, var(--safe-right)); }
	.flush header { padding-inline: var(--edge-left) var(--edge-right); }
	.content { overflow: auto; overscroll-behavior: contain; }
	/* Room for a row's fill (12px past its text, `.list-row`) and for the focus ring, which the scroll box would
	   clip. Flush rows draw theirs inside. */
	.view:not(.flush) .content { margin: calc(-1 * var(--space-1)) calc(-1 * var(--space-4)) 0; padding: var(--space-1) var(--space-4); }
</style>
