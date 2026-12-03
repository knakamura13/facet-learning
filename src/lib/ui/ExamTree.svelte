<!--
	The passed exam's tree moment (#219, frame 31321): the passed path and each path the sitting
	opened, joined by lit route edges and labeled by the tree's label rules. The scene, the framing
	and the route rule are `examTree.ts`; painting and labels are the home tree's (`treePaint.ts`,
	`treeLabels.ts`). Nothing here moves or takes input: the drawing fades in once, and its words are
	in the accessible name.
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import type { TreeView } from '#lib/domain/mastery.ts';
	import type { Placement, Side } from './labelPlacement';
	import { branchColor } from './palette';
	import { clearRoutes, examTreeCamera, examTreeScene } from './examTree';
	import { placeTreeLabels, TREE_LABEL_FORMS, type TreeLabelForm } from './treeLabels';
	import type { TreeLayout } from './treeLayout';
	import { labelGeometry, paintTree } from './treePaint';

	let { layout, view, pathId, opened }: { layout: TreeLayout; view: TreeView; pathId: string; opened: readonly string[] } = $props();

	/** Room around the outermost nodes for their labels, in px. */
	const PAD = 56;

	let box = $state({ w: 0, h: 0 });
	let canvas: HTMLCanvasElement;
	let measurer: HTMLSpanElement;
	let fontsReady = $state(false);

	const drawn = $derived(examTreeScene(layout, view, pathId, opened));
	const camera = $derived(examTreeCamera(drawn, box, PAD));
	const scene = $derived(box.w > 0 ? clearRoutes(drawn, camera, box) : drawn);

	const title = (id: string) => layout.byKey.get(`path:${id}`)?.title ?? id;
	const description = $derived(
		opened.length > 0 ? `${title(pathId)}, then the paths it opened: ${opened.map(title).join(', ')}` : title(pathId)
	);

	// Labels are measured in the 500 weight, which may not be loaded yet even once fonts.ready settles
	// (as in ResultTree): load it, then drop any size measured in a fallback.
	onMount(() => {
		const fonts = document.fonts;
		let disposed = false;
		const onfonts = () => {
			if (disposed) return;
			sizes.clear();
			fontsReady = true;
		};
		if (fonts) {
			const family = getComputedStyle(measurer).fontFamily;
			void Promise.all(['500 12px', '500 11px'].map((font) => fonts.load(`${font} ${family}`))).then(onfonts, onfonts);
		} else fontsReady = true;
		return () => (disposed = true);
	});

	$effect(() => {
		if (box.w === 0 || box.h === 0) return;
		const scale = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
		canvas.width = Math.round(box.w * scale);
		canvas.height = Math.round(box.h * scale);
		const g = canvas.getContext('2d');
		if (!g) return;
		g.setTransform(scale, 0, 0, scale, 0, 0);
		g.clearRect(0, 0, box.w, box.h);
		paintTree(g, null, scene, camera, box, scale);
	});

	const sizes = new Map<string, { w: number; h: number }>();
	function measure(key: string, form: TreeLabelForm) {
		const id = `${key}|${TREE_LABEL_FORMS.indexOf(form)}`;
		const known = sizes.get(id);
		if (known) return known;
		measurer.textContent = layout.byKey.get(key)?.title ?? '';
		measurer.classList.toggle('wrap', form.wrap !== null);
		measurer.classList.toggle('small', form.small);
		measurer.style.maxWidth = form.wrap === null ? '' : `${form.wrap}px`;
		const range = document.createRange();
		range.selectNodeContents(measurer);
		const size = { w: Math.ceil(range.getBoundingClientRect().width) + 1, h: Math.ceil(measurer.offsetHeight) };
		sizes.set(id, size);
		return size;
	}

	const labels = $derived.by((): Map<string, Placement | null> => {
		if (!fontsReady || box.w === 0) return new Map();
		const geometry = labelGeometry(scene, camera, box, []);
		return placeTreeLabels({
			nodes: geometry.nodes,
			edges: geometry.edges,
			targets: scene.nodes.map((one) => one.node.key),
			measure,
			box,
			first: [`path:${pathId}`]
		});
	});

	const ALIGN: Record<Side, string> = {
		right: 'left',
		left: 'right',
		below: 'center',
		lower: 'center',
		above: 'center',
		upleft: 'right',
		upright: 'left',
		downleft: 'right',
		downright: 'left'
	};
</script>

<div class="tree" role="img" aria-label={description} bind:clientWidth={box.w} bind:clientHeight={box.h}>
	<canvas bind:this={canvas} aria-hidden="true" style:width="{box.w}px" style:height="{box.h}px"></canvas>
	<div class="labels" aria-hidden="true">
		{#each [...labels] as [key, place] (key)}
			{#if place}
				{@const node = layout.byKey.get(key)}
				<span
					class="label"
					class:wrap={place.wrap !== null}
					class:small={place.small}
					style:left="{place.x}px"
					style:top="{place.y}px"
					style:width="{place.w}px"
					style:text-align={ALIGN[place.side]}
					style:color={branchColor(node?.branchId ?? '')}>{node?.title}</span
				>
			{/if}
		{/each}
		<span class="label measure" bind:this={measurer}></span>
	</div>
</div>

<style>
	/* Fills the slot the result screen gives it. */
	.tree {
		position: absolute;
		inset: 0;
		overflow: hidden;
		animation: arrive var(--dur-state) var(--ease) backwards;
	}

	@keyframes arrive {
		from {
			opacity: 0;
		}
	}

	canvas {
		position: absolute;
		inset: 0;
	}

	.labels {
		position: absolute;
		inset: 0;
		pointer-events: none;
	}

	/* The home tree's caption: 12/16 Medium in the branch hue, 11px only where nothing else fits. */
	.label {
		position: absolute;
		font-size: 12px;
		line-height: 16px;
		font-weight: 500;
		white-space: nowrap;
	}

	.label.wrap {
		white-space: normal;
		text-wrap: balance;
	}

	.label.small {
		font-size: 11px;
		line-height: 15px;
	}

	.label.measure {
		visibility: hidden;
		left: 0;
		top: 0;
	}

	/* The measurer's wrap class is set by hand, so Svelte cannot see this rule is used. */
	.labels :global(.label.measure.wrap) {
		width: max-content;
	}
</style>
