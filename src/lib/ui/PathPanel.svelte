<!--
	An open path's sheet (phone) or card (desktop and landscape), #207. Frames 14692, 15098, 15504,
	15910, 18660, 19559, 38370 and 38616; Tree home log text 9737.

	The phone sheet is a half sheet that hugs its content, capped at 55% of the screen, with rows
	scrolling inside and the button pinned. The card is 362px wide (wider, up to 400, so every row
	title fits on one line), Night with a Twilight border and radius 16, placed by the map beside the
	path node. Both hold: the branch name in its hue, the path title, a close button, one row per
	skill and checkpoint, and one primary button that is never disabled. What each row shows and what
	the button does come from pathSheet.ts.

	The panel is not modal: the tree stays live above or beside it. Escape (handled by the map) and
	the close button both close it.
-->
<script lang="ts">
	import HeaderButton from './HeaderButton.svelte';
	import Icon from './Icon.svelte';
	import Shapes from './Shapes.svelte';
	import { glyphShapes, statusLabel, type CheckpointState, type NodeState } from './glyphs';
	import type { SkipTarget } from '#lib/storage/types.ts';
	import type { PathSheet, PrimaryLabel, SheetRow } from './pathSheet';
	import { branchColor } from './palette';

	let {
		sheet,
		branchTitle,
		mode,
		height = $bindable(0),
		width = $bindable(0),
		onclose,
		onselect,
		onskip
	}: {
		sheet: PathSheet;
		branchTitle: string;
		mode: 'sheet' | 'card';
		/** The panel's rendered size, for the map's camera and card placement. */
		height?: number;
		width?: number;
		onclose: () => void;
		onselect: (key: string) => void;
		/** 'I know this' on a primer or a skippable path (#210). Without it the footer keeps one button. */
		onskip?: (target: SkipTarget) => void;
	} = $props();

	/** What the primary button opens, as its tooltip. */
	const OPENS: Record<PrimaryLabel, string> = {
		Start: 'Start this lesson',
		Continue: 'Go on to the next step',
		Review: 'Review what you missed',
		'Take exam': 'Start this exam',
		Practice: 'Practice questions from this path'
	};

	const hue = $derived(branchColor(sheet.branchId));
	const titleId = $derived(`path-sheet-${sheet.pathId}`);
	let heading: HTMLHeadingElement;

	/** The row glyph in its 24px box: a 20px node, or the diamond that fits the box. */
	const glyph = (row: SheetRow) =>
		row.kind === 'checkpoint'
			? glyphShapes('checkpoint', 12, 12, 7, row.state as CheckpointState, hue)
			: glyphShapes('skill', 12, 12, 10, row.state as NodeState, hue);

	// More rows than the panel has room for scroll. The bottom edge fades while some are still below, and a
	// list with no button in it (a locked path) takes focus itself, so the keyboard can scroll it.
	let list: HTMLUListElement;
	let listHeight = $state(0);
	let scrolls = $state(false);
	let more = $state(false);
	function measure() {
		scrolls = list.scrollHeight > list.clientHeight + 1;
		more = list.scrollTop + list.clientHeight < list.scrollHeight - 1;
	}
	$effect(() => {
		void listHeight;
		void sheet.rows;
		measure();
	});
	const keyScroll = $derived(scrolls && !sheet.rows.some((row) => row.selectable));

	let announcement = $state('');

	/**
	 * 'I know this' removes its own button, which would drop focus to the page. Focus goes to the
	 * panel's heading instead, and the change is announced (WCAG 2.4.3, 4.1.3).
	 */
	function skip() {
		const target = sheet.skip!;
		const name = target.kind === 'path' ? sheet.title : (sheet.rows.find((row) => row.kind === 'skill' && row.id === target.id)?.title ?? '');
		onskip?.(target);
		// Named, so a second skip changes the text and is read again.
		announcement = `Skipped ${name}`;
		heading?.focus();
	}

	// A long path scrolls its rows, so the row to act on, or the one that says what comes next, is
	// brought into view, clear of the fade. Only the list scrolls: `scrollIntoView` would move the map
	// under the panel too.
	const FADE = 32;
	const shownKey = $derived((sheet.rows.find((row) => row.highlighted) ?? sheet.rows.find((row) => row.line))?.key);
	$effect(() => {
		const row = list.children[sheet.rows.findIndex((one) => one.key === shownKey)]?.getBoundingClientRect();
		if (!row) return;
		const box = list.getBoundingClientRect();
		if (row.top < box.top) list.scrollTop -= box.top - row.top;
		else if (row.bottom > box.bottom - FADE) list.scrollTop += row.bottom - box.bottom + FADE;
	});

	/** Focus moves into the panel when it opens, so the keyboard reaches its rows next. */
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
	style:--hue={hue}
	bind:clientHeight={height}
	bind:clientWidth={width}
>
	{#if mode === 'sheet'}<div class="grabber" aria-hidden="true"></div>{/if}
	<header>
		<div class="heading">
			<p class="branch">{branchTitle}</p>
			<h2 id={titleId} tabindex="-1" bind:this={heading}>{sheet.title}</h2>
			{#if sheet.needs}
				<p class="needs">Needs <span style:color={branchColor(sheet.needs.branchId)}>{sheet.needs.title}</span></p>
			{/if}
		</div>
		<HeaderButton label="Close" onclick={onclose}><Icon name="close" /></HeaderButton>
	</header>

	<div class="visually-hidden" role="status" aria-live="polite">{announcement}</div>

	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<ul
		class="rows"
		class:more
		bind:this={list}
		bind:clientHeight={listHeight}
		onscroll={measure}
		tabindex={keyScroll ? 0 : undefined}
		aria-label={keyScroll ? 'Skills and checkpoints' : undefined}
	>
		{#each sheet.rows as row (row.key)}
			<li>
				{#if row.selectable}
					<button
						type="button"
						class="row"
						class:highlighted={row.highlighted}
						class:pressable={!row.highlighted}
						title={row.highlighted ? undefined : `Select this ${row.kind === 'skill' ? 'skill' : 'exam'}`}
						aria-current={row.highlighted ? 'true' : undefined}
						onclick={() => onselect(row.key)}
					>
						<Shapes shapes={glyph(row)} size={24} label={statusLabel(row.kind, row.state)} />
						<span class="text"><span class="title">{row.title}</span>{#if row.line}<span class="line">{row.line}</span>{/if}</span>
					</button>
				{:else}
					<div class="row" class:locked={row.state === 'locked'} class:highlighted={row.highlighted} aria-current={row.highlighted ? 'true' : undefined}>
						<Shapes shapes={glyph(row)} size={24} label={statusLabel(row.kind, row.state)} />
						<span class="text"><span class="title">{row.title}</span>{#if row.line}<span class="line">{row.line}</span>{/if}</span>
					</div>
				{/if}
			</li>
		{/each}
	</ul>

	{#if sheet.primary.rule}<p class="rule">The exam is next. {sheet.primary.rule}</p>{/if}
	<footer class:split={sheet.skip && onskip}>
		{#if sheet.skip && onskip}
			<button type="button" class="secondary pressable" title="Skip this and count it as done" onclick={skip}>I know this</button>
		{/if}
		<a class="primary pressable hued" title={OPENS[sheet.primary.label]} href={sheet.primary.href}>{sheet.primary.label}</a>
	</footer>
</div>

<style>
	.panel {
		display: flex;
		flex-direction: column;
		background: var(--color-surface-card);
		border: 1px solid var(--color-border-default);
		color: var(--color-text-primary);
		pointer-events: auto;
		user-select: text;
		-webkit-user-select: text;
		touch-action: auto;
	}

	/* The phone's half sheet: hugs its content, capped at 55%, rows scroll and the button stays. */
	.sheet {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		max-height: 55%;
		border-bottom: 0;
		border-radius: 16px 16px 0 0;
		padding: 13px calc(16px + var(--safe-right)) calc(16px + env(safe-area-inset-bottom)) calc(16px + var(--safe-left));
	}

	.card {
		position: absolute;
		top: 0;
		left: 0;
		width: max-content;
		/* 16px clear on each side of a window zoomed to 400 percent. */
		min-width: min(362px, calc(100vw - 32px));
		max-width: min(400px, calc(100vw - 32px));
		border-radius: 16px;
		padding: 16px;
	}

	.grabber {
		align-self: center;
		width: 36px;
		height: 4px;
		margin-bottom: 12px;
		border-radius: 2px;
		background: var(--color-border-strong);
		flex: none;
	}

	header {
		display: flex;
		align-items: flex-start;
		gap: 12px;
		flex: none;
	}

	.heading {
		display: flex;
		flex-direction: column;
		gap: 2px;
		flex: 1;
		min-width: 0;
	}

	.branch {
		color: var(--hue);
		font-size: 12px;
		line-height: 16px;
		font-weight: 500;
		letter-spacing: 0;
	}

	h2 {
		font-size: 22px;
		line-height: 28px;
		font-weight: 600;
		letter-spacing: 0;
		outline: none;
	}

	.needs {
		margin-top: 2px;
		color: var(--color-text-secondary);
		font-size: 14px;
		line-height: 20px;
		letter-spacing: 0;
	}

	.rows {
		display: flex;
		flex-direction: column;
		/* A row's fill keeps 8px clear of the highlighted row beside it. */
		gap: 8px;
		/* 4px of room for a row's focus ring, which the scroll box would clip, taken back by the margin. */
		margin: 8px -4px -4px;
		padding: 4px;
		list-style: none;
		overflow-y: auto;
		/* A row that takes focus scrolls clear of the edges, with its ring: 4px above, the 32px fade below. */
		scroll-padding: 4px 0 36px;
		min-height: 0;
	}

	/* More rows below: the last one in sight fades into the panel, so the cut reads as a cut. */
	.rows.more::after {
		content: '';
		position: sticky;
		bottom: -4px;
		z-index: 1;
		flex: none;
		height: 32px;
		/* Its height and the row gap, so the fade adds nothing to scroll. */
		margin-top: -40px;
		background: linear-gradient(to bottom, transparent, var(--color-surface-card));
		pointer-events: none;
	}

	.row {
		position: relative;
		display: flex;
		align-items: flex-start;
		gap: 12px;
		width: 100%;
		min-height: 44px;
		padding: 10px 12px;
		border: 0;
		border-radius: 8px;
		background: transparent;
		color: inherit;
		font: inherit;
		text-align: left;
	}

	/* The row the button acts on: 10% branch fill and a 3px bar (the tree rings the same item). */
	.row.highlighted {
		background: color-mix(in srgb, var(--hue) 10%, transparent);
		box-shadow: inset 3px 0 0 var(--hue);
		/* Already selected, so a press does nothing. */
		cursor: default;
	}

	.row :global(svg) {
		flex: none;
	}

	.text {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-width: 0;
	}

	.title {
		font-size: 16px;
		line-height: 24px;
		letter-spacing: 0;
		text-wrap: balance;
	}

	.locked .title {
		color: var(--color-text-secondary);
	}

	.line {
		color: var(--color-text-secondary);
		font-size: 14px;
		line-height: 20px;
		letter-spacing: 0;
	}

	/* What the exam behind the button takes, when it is on another path. */
	.rule {
		margin-top: 16px;
		color: var(--color-text-secondary);
		font-size: 14px;
		line-height: 20px;
		letter-spacing: 0;
		flex: none;
	}

	footer {
		display: grid;
		gap: 12px;
		margin-top: 24px;
		flex: none;
	}

	.rule + footer {
		margin-top: 12px;
	}

	/* A landscape phone: the rows get the room the spacing gives up. */
	@media (max-height: 480px) {
		.card .rows {
			gap: 0;
		}

		.card footer,
		.card .rule {
			margin-top: 12px;
		}
	}

	footer.split {
		grid-template-columns: 1fr 1fr;
	}

	.primary,
	.secondary {
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: 52px;
		border-radius: 8px;
		font-size: 16px;
		line-height: 20px;
		font-weight: 600;
		letter-spacing: 0;
		text-decoration: none;
	}

	.secondary {
		border: 1px solid var(--color-border-default);
		background: var(--color-surface-card);
		color: var(--color-text-primary);
	}
</style>
