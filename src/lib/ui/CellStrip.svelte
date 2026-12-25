<!--
	A sequence as one joined strip of cells (lesson Round 3, Cells B; Round 4 feedback on cells).
	Indices sit above in Mist mono, markers below in Frost mono. By default the cells are a native
	radio group, like the answer tiles: a tap or the arrow keys pick a cell, and Check answers. With
	"Check on tap" on, a tap is the answer, so the cells become buttons whose arrow keys only
	move focus. After Check: the right cell takes the branch tint and border with a check, a wrong
	tap a rose border and '!', both inside the cell's top-right corner, and the rest dim to Mist.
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
		selectedId,
		checked,
		name,
		atOnce = false,
		onselect = () => {},
		oncell,
		hint = '',
		below,
		markerRow = true,
		readonly = false,
		track = $bindable()
	}: {
		board: BoardView;
		/** The learner's pick, before and after Check. */
		selectedId: string | null;
		/** True once the answer has been checked: the cells show the result and stop taking taps. */
		checked: boolean;
		name: string;
		/** A tap answers at once: buttons with arrow-key focus instead of radios. */
		atOnce?: boolean;
		onselect?: (id: string) => void;
		/** Placing pointers: a cell takes the picked-up pointer. */
		oncell?: (index: number) => void;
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
	const keyScroll = $derived(scrolls && !reachable);

	function look(cell: BoardCellView): string {
		if (oncell || readonly) return 'rest';
		if (!checked) return cell.tone === 'selected' ? 'selected' : 'rest';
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
							data-index={cell.index}
							aria-label={accessibleName(cell, state)}
							tabindex="-1"
							onclick={() => oncell(cell.index)}
						>
							{@render face(cell, state)}
						</button>
					{:else if atOnce}
						<button
							type="button"
							class="cell {state}"
							data-index={cell.index}
							aria-label={accessibleName(cell, state)}
							tabindex={cell.index === 0 ? 0 : -1}
							onkeydown={roving}
							onclick={() => onselect(cell.id)}
						>
							{@render face(cell, state)}
						</button>
					{:else}
						<label class="cell {state}" data-index={cell.index}>
							<input
								class="radio"
								type="radio"
								{name}
								value={cell.id}
								aria-label={accessibleName(cell, state)}
								checked={cell.id === selectedId}
								onchange={() => onselect(cell.id)}
							/>
							{@render face(cell, state)}
						</label>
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
		cursor: pointer;
		transition:
			background-color var(--dur-state) var(--ease),
			border-color var(--dur-state) var(--ease),
			box-shadow var(--dur-state) var(--ease),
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

	span.cell {
		cursor: default;
	}

	.rest:active {
		background: var(--color-surface-hover);
		border-color: var(--color-border-strong);
		z-index: 1;
	}

	/* The Tile B outline: a 2px edge drawn as border plus inset ring, so the value does not move. */
	.selected {
		background: var(--color-surface-hover);
		border-color: var(--color-text-primary);
		box-shadow: inset 0 0 0 1px var(--color-text-primary);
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

	.strip:disabled .cell {
		cursor: default;
	}

	.badge {
		position: absolute;
		top: 3px;
		right: 3px;
		display: grid;
	}

	.radio {
		position: absolute;
		inset: 0;
		opacity: 0;
		margin: 0;
		cursor: inherit;
	}

	.cell:has(.radio:focus-visible),
	button.cell:focus-visible {
		outline: 2px solid var(--color-focus-ring);
		outline-offset: 2px;
		z-index: 2;
	}
</style>
