<!--
	Shows that a sideways scroller goes on: a short fade over each edge that has more behind it, gone at
	that end of the scroll. It wraps the scroller (its one child, which holds one track of content), so
	the fades stay still while the content moves. Used by CodeBlock and CellStrip.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		over,
		inset,
		children
	}: {
		/** The color behind the content, which the fades end in. */
		over: string;
		/** From the wrapper's edge to where the scroller clips its content: its border, or minus its bleed. */
		inset: string;
		children: Snippet;
	} = $props();

	let before = $state(false);
	let after = $state(false);

	function watch(wrap: HTMLElement) {
		const scroller = wrap.firstElementChild!;
		const track = scroller.firstElementChild!;
		// Boxes rather than scrollWidth, which a tab dragged past the last cell stretches for a moment.
		const update = () => {
			const edge = scroller.getBoundingClientRect();
			const content = track.getBoundingClientRect();
			before = content.left < edge.left - 1;
			after = content.right > edge.right + 1;
		};
		// Observing reports once at the start, then whenever the room or the content changes size.
		const observer = new ResizeObserver(update);
		observer.observe(scroller);
		observer.observe(track);
		scroller.addEventListener('scroll', update, { passive: true });
		return () => {
			observer.disconnect();
			scroller.removeEventListener('scroll', update);
		};
	}
</script>

<div class="wrap" style:--over={over} style:--inset={inset} {@attach watch}>
	{@render children()}
	<span class="fade before" class:shown={before}></span>
	<span class="fade after" class:shown={after}></span>
</div>

<style>
	/* A stacking context of its own keeps the fades over a selected cell and under nothing outside. */
	.wrap {
		display: flow-root;
		position: relative;
		isolation: isolate;
		min-width: 0;
	}

	.fade {
		position: absolute;
		inset-block: var(--inset);
		z-index: 3;
		width: 28px;
		opacity: 0;
		pointer-events: none;
		transition: opacity var(--dur-state) var(--ease);
	}

	.before {
		left: var(--inset);
		border-radius: var(--radius-control) 0 0 var(--radius-control);
		background: linear-gradient(to left, transparent, var(--over));
	}

	.after {
		right: var(--inset);
		border-radius: 0 var(--radius-control) var(--radius-control) 0;
		background: linear-gradient(to right, transparent, var(--over));
	}

	.shown {
		opacity: 1;
	}
</style>
