<!--
	A sequence as one joined strip of cells (lesson Round 3, Cells B; Round 4 feedback on cells).
	Indices sit above in Mist mono, markers below in Frost mono. A tap on a cell is the answer
	(`answersOnTap`), so the cells are buttons whose arrow keys only move focus. Checked, the right cell
	takes the branch tint and border with a check, a wrong tap a rose border and '!', both inside the
	cell's top-right corner, and the rest dim to Mist.
	Cells grow to fit long values, and a strip wider than the screen scrolls sideways, with a fade over
	each edge that has more behind it.
	Placing pointers (drag-pointers questions), the cells are where a pointer goes rather than the
	answer: `oncell` makes each a button that takes the picked-up pointer, and `below` draws the
	pointer tabs under the strip, in the same scrolling track. A step-trace strip draws its markers
	as those tabs, so `markerRow` turns the text row off, and beside a value step the strip is
	`readonly`.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { BoardCellView, BoardView } from '#lib/domain/lesson.ts';
	import EdgeFade from './EdgeFade.svelte';
	import Icon from './Icon.svelte';
	import { roving } from './roving';

	let {
		board,
		checked,
		onselect = () => {},
		oncell,
		armed = true,
		hint = '',
		below,
		markerRow = true,
		readonly = false,
		track = $bindable()
	}: {
		board: BoardView;
		/** True once the answer has been checked: the cells show the result and stop taking taps. */
		checked: boolean;
		onselect?: (id: string) => void;
		/** Placing pointers: a cell takes the picked-up pointer. */
		oncell?: (index: number) => void;
		/** Placing pointers: false while none is picked up, when a tap on a cell does nothing. */
		armed?: boolean;
		/** Said after the strip's name, as how to use it. */
		hint?: string;
		/** Drawn under the strip in the same scrolling track. */
		below?: Snippet;
		/** False when `below` draws the markers instead, as pointer tabs (step-trace). */
		markerRow?: boolean;
		/** Only shown, never picked: the board beside a step-trace value step. */
		readonly?: boolean;
		/** The track holding the strip and `below`, for measuring cells. */
		track?: HTMLElement;
	} = $props();

	const kind = $derived(board.presentation === 'string' ? 'String' : 'Array');
	const label = $derived(
		`${kind}${board.name ? ` ${board.name}` : ''}, ${board.cells.length} ${board.cells.length === 1 ? 'cell' : 'cells'}${hint ? `. ${hint}` : ''}`
	);
	const lastValue = $derived(board.cells.findLast((cell) => !cell.pastEnd)?.index ?? -1);

	// A strip wider than the screen scrolls sideways. When nothing in it takes focus (checked cells, the
	// board beside a value step), the scroller takes a tab stop of its own so the keyboard can still
	// scroll it. Read from the DOM: pointer tabs stay focusable after Check, and they scroll it already.
	const FOCUSABLE = 'a[href], button, input:not([type="hidden"]), select, textarea, [tabindex]';
	let scroller: HTMLDivElement;
	let scrollerWidth = $state(0);
	let trackWidth = $state(0);
	let scrolls = $state(false);
	let reachable = $state(true);
	$effect(() => {
		void scrollerWidth;
		void trackWidth;
		void checked;
		void readonly;
		scrolls = scroller.scrollWidth > scroller.clientWidth;
		// `:disabled` also catches the cells a disabled fieldset turns off after Check.
		reachable = [...scroller.querySelectorAll<HTMLElement>(FOCUSABLE)].some((node) => node.tabIndex >= 0 && !node.matches(':disabled'));
	});
	const takesTap = $derived(armed && !checked);
	const keyScroll = $derived(scrolls && !reachable);

	function look(cell: BoardCellView): string {
		if (oncell || readonly || !checked) return 'rest';
		return cell.tone === 'correct' ? 'correct' : cell.tone === 'wrong' ? 'wrong' : 'dimmed';
	}

	function accessibleName(cell: BoardCellView, state: string): string {
		const parts = [`Index ${cell.index}`];
		if (cell.pastEnd) parts.push('past the end');
		else if (cell.value === '') parts.push('empty');
		else parts.push(cell.value);
		if (cell.markers.length > 0) parts.push(`marked ${cell.markers.join(' and ')}`);
		if (state === 'correct') parts.push('the right cell');
		else if (state === 'wrong') parts.push('your tap, not right');
		return parts.join(', ');
	}
</script>

{#snippet face(cell: BoardCellView, state: string)}
	<span class="value">{cell.value}</span>
	{#if state === 'correct'}
		<span class="badge"><Icon name="correct" small /></span>
	{:else if state === 'wrong'}
		<span class="badge"><Icon name="missed" small /></span>
	{/if}
{/snippet}

<EdgeFade over="var(--color-surface-page)" inset="calc(-1 * var(--space-1))">
<!-- Padding inside the scroller leaves room for the focus ring, which a scroller would clip. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div class="scroller" bind:this={scroller} bind:clientWidth={scrollerWidth} tabindex={keyScroll ? 0 : undefined}>
	<div class="track" bind:this={track} bind:clientWidth={trackWidth}>
		<fieldset class="strip" class:bare={!markerRow || !board.cells.some((cell) => cell.markers.length > 0)} disabled={checked}>
			<legend class="visually-hidden">{label}</legend>
			{#each board.cells as cell (cell.id)}
				{@const state = look(cell)}
				<div class="column" class:past={cell.pastEnd} class:first={cell.index === 0} class:last={cell.index === lastValue}>
					<span class="index" aria-hidden="true">{cell.index}</span>
					{#if readonly}
						<span class="cell {state}" role="img" data-index={cell.index} aria-label={accessibleName(cell, state)}>
							{@render face(cell, state)}
						</span>
					{:else if oncell}
						<button
							type="button"
							class="cell {state}"
							class:pressable={takesTap}
							title={takesTap ? 'Put the pointer here' : undefined}
							data-index={cell.index}
							aria-label={accessibleName(cell, state)}
							tabindex="-1"
							onclick={() => oncell(cell.index)}
						>
							{@render face(cell, state)}
						</button>
					{:else}
						<button
							type="button"
							class="cell {state}"
							class:pressable={takesTap}
							title={takesTap ? 'Answer with this cell' : undefined}
							data-index={cell.index}
							aria-label={accessibleName(cell, state)}
							tabindex={cell.index === 0 ? 0 : -1}
							onkeydown={roving}
							onclick={() => onselect(cell.id)}
						>
							{@render face(cell, state)}
						</button>
					{/if}
					<span class="markers" aria-hidden="true">{cell.markers.join(' ')}</span>
				</div>
			{/each}
		</fieldset>
		{@render below?.()}
	</div>
</div>
</EdgeFade>

<style>
	.scroller {
		overflow-x: auto;
		/* A cell focused or scrolled to stops clear of the fade. */
		scroll-padding-inline: 28px;
		padding: var(--space-1);
		margin: calc(-1 * var(--space-1));
	}

	.track {
		position: relative;
		width: max-content;
	}

	.strip {
		display: flex;
		width: max-content;
		border: 0;
		min-width: 0;
	}

	.column {
		display: grid;
		grid-template-rows: 16px 48px 16px;
		row-gap: 6px;
		min-width: 44px;
		text-align: center;
		font-family: var(--font-mono);
		font-size: var(--text-caption-size);
		line-height: var(--text-caption-line);
	}

	/* Joined cells: each overlaps the one before by its border, so dividers stay 1px. */
	.column + .column {
		margin-left: -1px;
	}

	/* The slot past the end stands apart, dashed. */
	.column.past {
		margin-left: var(--space-2);
	}

	/* No markers on any cell: no empty row under the strip. */
	.bare .column {
		grid-template-rows: 16px 48px;
	}

	.bare .markers {
		display: none;
	}

	.index {
		color: var(--color-text-secondary);
	}

	.markers {
		color: var(--neutral-frost);
		font-weight: 500;
		white-space: nowrap;
	}

	.cell {
		position: relative;
		display: grid;
		place-items: center;
		padding: 0 var(--space-3);
		border: 1px solid var(--color-border-default);
		background: var(--color-surface-card);
		color: var(--color-text-primary);
		font: inherit;
		font-size: var(--text-code-size);
		line-height: 20px;
		white-space: nowrap;
		transition:
			background-color var(--dur-state) var(--ease),
			border-color var(--dur-state) var(--ease),
			color var(--dur-state) var(--ease);
	}

	.first .cell {
		border-radius: var(--radius-control) 0 0 var(--radius-control);
	}

	.last .cell {
		border-radius: 0 var(--radius-control) var(--radius-control) 0;
	}

	.first.last .cell,
	.past .cell {
		border-radius: var(--radius-control);
	}

	.past .cell {
		border-style: dashed;
	}

	.cell:not(:global(.pressable)) {
		cursor: default;
	}

	/* Over its neighbors, so the whole border shows; under a focus ring. */
	.cell:where(:global(.pressable)):is(:hover, :active) {
		z-index: 1;
	}

	.correct {
		background: var(--accent-tint);
		border-color: var(--accent-border);
		z-index: 1;
	}

	.wrong {
		border-color: var(--color-feedback-wrong-border);
		z-index: 1;
	}

	.dimmed {
		color: var(--color-text-secondary);
	}

	.badge {
		position: absolute;
		top: 3px;
		right: 3px;
		display: grid;
	}

	button.cell:focus-visible {
		outline: 2px solid var(--color-focus-ring);
		outline-offset: 2px;
		z-index: 2;
	}
</style>
