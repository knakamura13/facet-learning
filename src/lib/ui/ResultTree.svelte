<!--
	The tree on the split result screens (#220): drawn by the home's painter at the three brightness
	levels `resultTree.ts` sets, labeled by the home's solver. Each lit node lights with its card
	(`lightAt`), at the route's 60% until then, and its label brightens with it. The drawing is
	decoration: its accessible name lists what lit.

	On a landscape phone the tree's right edge fades out over the last 36px, so nothing runs behind the
	column, and labels stay clear of the fade.
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import type { Placement, Side } from './labelPlacement';
	import { branchColor } from './palette';
	import { drawsRadar, LEVEL_OPACITY, placeResult, sceneAt, type PlacedResult, type ResultTree } from './resultTree';
	import { TREE_LABEL_FORMS, toScreen, type TreeLabelForm } from './treeLabels';
	import { RADAR_RADIUS, type TreeLayout } from './treeLayout';
	import { paintTree } from './treePaint';
	import { drawRadar, drawRings, radarVertices } from './treeRadar';

	let {
		tree,
		layout,
		screen,
		lightAt,
		reduced
	}: {
		tree: ResultTree;
		layout: TreeLayout;
		screen: 'desktop' | 'landscape';
		/** When the card at an index starts, in ms from the screen's start. */
		lightAt: (card: number) => number;
		reduced: boolean;
	} = $props();

	/** The landscape tree's right edge fades over this many px (frame 47942). */
	const FADE = 36;

	let box = $state({ w: 0, h: 0 });
	let canvas: HTMLCanvasElement;
	let measurer: HTMLSpanElement;
	let fontsReady = $state(false);
	let placed = $state.raw<PlacedResult | null>(null);
	/** Lit nodes whose card has started. */
	let litNow = $state<ReadonlySet<string>>(new Set());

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

	$effect(() => {
		if (!fontsReady || box.w === 0 || box.h === 0) return;
		const labelBox = { w: screen === 'landscape' ? box.w - FADE : box.w, h: box.h };
		placed = placeResult(tree, layout, box, labelBox, screen, measure);
	});

	/** Ms from the start at which a lit node lights. */
	const lightsIn = (key: string) => lightAt(tree.lightsAt.get(key) ?? 0);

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

		// Each lit node lights with its card; with Reduce effects, all at once.
		const timers: ReturnType<typeof setTimeout>[] = [];
		const keys = [...tree.lightsAt.keys()];
		if (reduced) litNow = new Set(keys);
		else {
			for (const at of new Set(keys.map(lightsIn))) {
				timers.push(setTimeout(() => (litNow = new Set(keys.filter((key) => lightsIn(key) <= at))), at));
			}
		}
		return () => {
			disposed = true;
			timers.forEach(clearTimeout);
		};
	});

	let dimLayer: HTMLCanvasElement | null = null;
	let scale = $state(1);
	// The canvases are sized only when the box changes; each light step repaints into them.
	$effect(() => {
		if (!canvas || box.w === 0) return;
		scale = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
		dimLayer ??= document.createElement('canvas');
		for (const target of [canvas, dimLayer]) {
			target.width = Math.round(box.w * scale);
			target.height = Math.round(box.h * scale);
		}
	});

	$effect(() => {
		if (!placed || !canvas || box.w === 0) return;
		const g = canvas.getContext('2d');
		if (!g) return;
		const lit = litNow;
		const scene = sceneAt(placed.tree, (key) => lit.has(key));
		const { camera } = placed;
		g.setTransform(1, 0, 0, 1, 0, 0);
		g.clearRect(0, 0, canvas.width, canvas.height);
		g.setTransform(scale, 0, 0, scale, 0, 0);
		const [cx, cy] = toScreen(camera, box, [0, 0]);
		const radius = RADAR_RADIUS * camera.zoom;
		// The radar is part of everything else: 33%. The tree moment draws nothing else (Decision 2B).
		if (drawsRadar(placed.tree)) {
			g.globalAlpha = LEVEL_OPACITY.dim;
			drawRings(g, cx, cy, radius);
			g.globalAlpha = 1;
		}
		drawRadar(
			g,
			cx,
			cy,
			radius,
			radarVertices(
				scene.radar,
				scene.radar.map((axis) => axis.value),
				radius
			),
			LEVEL_OPACITY.dim
		);
		paintTree(g, dimLayer, scene, camera, box, scale);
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

	const labels = $derived([...(placed?.labels ?? [])].filter((entry): entry is [string, Placement] => entry[1] !== null));
	/** A label is as bright as its node now: a lit node's stays at the route's 60% until its card lights it. */
	const opacityOf = (key: string) => {
		const level = tree.levels.get(key) ?? 'lit';
		return LEVEL_OPACITY[level === 'lit' && !litNow.has(key) ? 'route' : level];
	};
	const description = $derived(
		[...tree.lightsAt.keys()]
			.map((key) => layout.byKey.get(key)?.title)
			.filter(Boolean)
			.join(', ')
	);
</script>

<div
	class="tree"
	class:landscape={screen === 'landscape'}
	role="img"
	aria-label={description ? `Lit on the tree: ${description}` : 'The tree'}
	bind:clientWidth={box.w}
	bind:clientHeight={box.h}
>
	<canvas bind:this={canvas} aria-hidden="true"></canvas>
	<div class="labels" aria-hidden="true">
		{#each labels as [key, place] (key)}
			{@const node = layout.byKey.get(key)}
			<span
				class="label"
				class:wrap={place.wrap !== null}
				class:small={place.small}
				data-key={key}
				style:left="{place.x}px"
				style:top="{place.y}px"
				style:width="{place.w}px"
				style:text-align={ALIGN[place.side]}
				style:color={branchColor(node?.branchId ?? '')}
				style:opacity={opacityOf(key)}>{node?.title}</span
			>
		{/each}
		<span class="label measure" bind:this={measurer}></span>
	</div>
</div>

<style>
	.tree {
		position: absolute;
		inset: 0;
		overflow: hidden;
	}

	.tree.landscape {
		mask-image: linear-gradient(to right, #000 calc(100% - 36px), transparent);
	}

	canvas {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
	}

	.labels {
		position: absolute;
		inset: 0;
		pointer-events: none;
	}

	/* Caption 12/16 Medium in the branch hue, at its node's brightness. */
	.label {
		position: absolute;
		font-size: 12px;
		line-height: 16px;
		font-weight: 500;
		white-space: nowrap;
		transition: opacity var(--dur-state) var(--ease);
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
		opacity: 1;
	}

	.label.measure:global(.wrap) {
		width: max-content;
	}
</style>
