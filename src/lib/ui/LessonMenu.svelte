<!--
	The lesson's '...' menu (lesson decisions log, 2026-11-26 and 2026-11-28): a bare icon with a 44px
	tap area at the top bar's right end, opening a small menu under it, at the column's right edge.
	'Review later' confirms inside the menu: the item shows a check and 'Added to Review' for about
	0.8s, then the menu closes, with no toast. Saving is the caller's (`onreview`). A saved question's
	item reads 'Remove from Review' (`onremove`). The log gives no confirmation for removing, so this
	one mirrors saving with 'Removed from Review'. A live region outside the menu announces either
	confirmation, since the menu and its item are gone 0.8s later. 'Flag this question' becomes 'Edit flag' once the question is flagged. Escape closes the menu and returns
	focus to the button; arrow keys move between the items.
-->
<script lang="ts">
	import { onDestroy, tick } from 'svelte';
	import FlagSheet from './FlagSheet.svelte';
	import Icon from './Icon.svelte';

	let {
		flagged = false,
		saved = false,
		subject,
		note,
		onreview,
		onremove,
		onflag
	}: {
		flagged?: boolean;
		/** Whether the question is saved for the next Review session. */
		saved?: boolean;
		/** The question's title, for the flag sheet. */
		subject: string;
		/** The saved flag note, for the flag sheet. */
		note: string;
		/** Saves the question for the next Review session. */
		/** Without it the menu has no Review item: an exam item never joins Review (#218). */
		onreview?: () => void;
		/** Takes the question out of the next Review session. */
		onremove?: () => void;
		/** Saves the flag with its note. */
		onflag: (note: string) => void;
	} = $props();

	/** How long the confirmation shows before the menu closes. */
	const CONFIRM_MS = 800;

	let open = $state(false);
	let flagOpen = $state(false);
	/** The confirmation the Review item shows before the menu closes. */
	let confirmed = $state<'Added to Review' | 'Removed from Review' | null>(null);
	let root: HTMLElement | undefined = $state();
	let button: HTMLButtonElement | undefined = $state();
	let menu: HTMLElement | undefined = $state();
	let timer: ReturnType<typeof setTimeout> | undefined;
	const menuId = $props.id();

	const items = () => [...(menu?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];

	function close(refocus = true) {
		clearTimeout(timer);
		open = false;
		confirmed = null;
		if (refocus) button?.focus();
	}

	async function toggle() {
		if (open) return close();
		open = true;
		// The first item takes focus once the menu is in the DOM.
		await tick();
		items()[0]?.focus();
	}

	function review() {
		if (confirmed) return;
		// Read before acting: the caller flips `saved` as soon as it saves or removes.
		const wasSaved = saved;
		if (wasSaved) onremove?.();
		else onreview?.();
		confirmed = wasSaved ? 'Removed from Review' : 'Added to Review';
		timer = setTimeout(close, CONFIRM_MS);
	}

	function flag() {
		close(false);
		flagOpen = true;
	}

	function onkeydown(event: KeyboardEvent) {
		if (!open) return;
		if (event.key === 'Escape') {
			event.preventDefault();
			close();
		} else if (event.key === 'Tab') {
			// Focus goes to the button first, so Tab moves on from it instead of restarting at the page top.
			button?.focus();
			close(false);
		} else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
			event.preventDefault();
			const all = items();
			const at = all.indexOf(document.activeElement as HTMLButtonElement);
			const last = all.length - 1;
			const next =
				event.key === 'Home' ? 0 : event.key === 'End' ? last : event.key === 'ArrowDown' ? (at + 1) % all.length : (at - 1 + all.length) % all.length;
			all[next]?.focus();
		}
	}

	function onpointerdown(event: PointerEvent) {
		if (open && root && !root.contains(event.target as Node)) close(false);
	}

	onDestroy(() => clearTimeout(timer));
</script>

<svelte:window {onkeydown} {onpointerdown} />

<div class="wrap" bind:this={root}>
	<button
		type="button"
		class="more pressable icon-button"
		bind:this={button}
		aria-label="More options"
		title="Show more options"
		aria-haspopup="menu"
		aria-expanded={open}
		aria-controls={open ? menuId : undefined}
		onclick={toggle}
	>
		<Icon name="more" />
	</button>
	{#if open}
		<div class="menu" id={menuId} role="menu" aria-label="Question options" bind:this={menu}>
			{#if onreview}
				<button type="button" role="menuitem" class="item pressable" title={confirmed ? undefined : saved ? 'Take this question out of Review' : 'Save this question for Review'} onclick={review}>
					<Icon name={confirmed ? 'check' : 'cards'} />
					{confirmed ?? (saved ? 'Remove from Review' : 'Review later')}
				</button>
			{/if}
			<button type="button" role="menuitem" class="item pressable" title={flagged ? 'Change your note on this question' : 'Note what looks wrong here'} onclick={flag}>
				<Icon name="flag" />
				{flagged ? 'Edit flag' : 'Flag this question'}
			</button>
		</div>
	{/if}
</div>

<!-- A live region, not role="status": the lesson screen's verdict owns the page's status role. -->
<p class="visually-hidden" aria-live="polite">{confirmed ?? ''}</p>

<!-- Closing the sheet returns focus to the '...' button: the item that opened it is gone with the menu. -->
<FlagSheet bind:open={flagOpen} {subject} {note} onsave={onflag} onclose={() => button?.focus()} />

<style>
	.wrap {
		position: relative;
		justify-self: end;
	}

	/* A 44px touch target around the 24px icon, its right edge on the screen edge. */
	.more {
		margin: -10px -10px -10px 0;
		color: var(--color-text-secondary);
	}

	/* Under the button's 44px area (it overhangs the 24px row by 10px), its right edge on the column's right edge. */
	.menu {
		position: absolute;
		z-index: 2;
		top: calc(100% + var(--space-3));
		right: 0;
		display: flex;
		flex-direction: column;
		min-width: 220px;
		padding: var(--space-1);
		border: 1px solid var(--color-border-default);
		border-radius: var(--radius-card);
		background: var(--color-surface-card);
	}

	/* Desktop menu (frame 49091): 232 wide. */
	:global([data-layout='desktop']) .menu {
		min-width: 232px;
	}

	.item {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-height: 44px;
		padding: 0 var(--space-3);
		border-radius: var(--radius-control);
		color: var(--color-text-primary);
		font-size: var(--text-label-size);
		line-height: var(--text-label-line);
		font-weight: var(--text-label-weight);
		text-align: left;
		white-space: nowrap;
	}
</style>
