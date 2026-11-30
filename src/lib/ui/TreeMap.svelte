<!--
	The mastery tree on its canvas (#206, Tree home log text 9737; frames 26329, 26649, 37562, 38714).
	The whole tree rests at zoom 0.36 (0.38 on desktop) with the radar centered, and the screen edge
	is the only thing that cuts it. Drag or swipe to pan, pinch or scroll to zoom, the stack's buttons
	zoom by steps, and tapping the minimap shows the whole tree again. 'Facet Learning' shows only at
	the whole tree and fades as soon as the camera moves. Tapping a path opens it: the camera zooms to
	it, its skills and checkpoint appear, and every other path dims to 30%. Tapping a branch zooms to
	it. Escape or the minimap closes an open path.

	The canvas is decoration. Branch and path nodes are buttons laid over it in curriculum order,
	named by title and status; the planned branch is read once and skipped by focus. The list view
	(#211) is the full keyboard and screen-reader alternative.

	Reduce effects: the radar holds still, camera moves and progress springs become crossfades.
-->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { onMount, untrack } from 'svelte';
	import type { TreeView } from '$lib/domain/mastery';
	import { APP_NAME } from '$lib/config';
	import Icon from './Icon.svelte';
	import { effects } from './effects.svelte';
	import type { Placement, Side } from './labelPlacement';
	import { tween } from './motion';
	import { branchColor, hexA, ROLE } from './palette';
	import { MOTION } from './tokens';
	import {
		blend,
		branchCamera,
		homeCamera,
		isHome,
		MAX_ZOOM,
		panBy,
		pathCamera,
		treeBounds,
		zoomAt,
		ZOOM_STEP,
		homeZoom,
		type ScreenLayout
	} from './treeCamera';
	import { labelTargets, placeTreeLabels, toScreen, TREE_LABEL_FORMS, type Rect, type TreeCamera, type TreeLabelForm } from './treeLabels';
	import { RADAR_RADIUS, screenRadius, type Point, type TreeLayout, type TreeNode } from './treeLayout';
	import { edgeOnScreen, paintMinimap, paintTree } from './treePaint';
	import { drawRadar, drawRings, glowLayer, glowStrength, radarVertices, Spring, type RadarVertex } from './treeRadar';
	import { treeScene } from './treeScene';

	let {
		layout,
		view,
		ready,
		open = $bindable(null)
	}: {
		layout: TreeLayout;
		view: TreeView;
		/** False until the attempt log is read; the radar snaps to the first real values instead of springing. */
		ready: boolean;
		/** The open path's id. */
		open?: string | null;
	} = $props();

	let box = $state({ w: 0, h: 0 });
	const screen = $derived<ScreenLayout>(box.w >= 1024 ? 'desktop' : box.w > box.h ? 'landscape' : 'portrait');
	let camera = $state<TreeCamera>({ x: 0, y: 0, zoom: 0.36 });
	let hover = $state<string | null>(null);
	let moving = $state(false);

	const scene = $derived(treeScene(layout, view, open, hover));
	const bounds = $derived(treeBounds(layout));
	const atHome = $derived(open === null && isHome(camera, screen));
	const buttons = $derived(layout.nodes.filter((node) => (node.kind === 'branch' || node.kind === 'path') && !node.planned));
	const planned = $derived(layout.nodes.find((node) => node.kind === 'branch' && node.planned) ?? null);

	let canvas: HTMLCanvasElement;
	let minimap: HTMLCanvasElement;
	let map: HTMLElement;
	let measurer: HTMLSpanElement;
	let dimLayer: HTMLCanvasElement | null = null;
	let scale = 1;

	// ---------- camera ----------

	let stopFly: (() => void) | null = null;

	/** Moves to `target`: a fly with full effects, a cut with a short fade under Reduce effects. */
	function fly(target: TreeCamera) {
		stopFly?.();
		if (effects.reduced) {
			camera = target;
			canvas.animate([{ opacity: 0 }, { opacity: 1 }], { duration: MOTION.duration.state, easing: MOTION.ease });
			settleSoon();
			return;
		}
		const from = camera;
		moving = true;
		stopFly = tween(
			MOTION.duration.sheet,
			(t) => (camera = blend(from, target, t)),
			() => {
				stopFly = null;
				moving = false;
				settleSoon();
			}
		);
	}

	function goHome() {
		open = null;
		fly(homeCamera(screen));
	}

	function zoomBy(factor: number) {
		fly(zoomAt(camera, box, [box.w / 2, box.h / 2], factor, bounds, screen));
	}

	function select(node: TreeNode) {
		if (node.kind === 'path') {
			open = node.id;
			const target = pathCamera(layout, node.id);
			if (target) fly(target);
		} else {
			open = null;
			const target = branchCamera(layout, node.id, box);
			if (target) fly(target);
		}
	}

	// The first real size puts the camera home; after a rotation or resize, a camera at home stays home.
	let homed = false;
	let lastScreen: ScreenLayout | null = null;
	$effect(() => {
		if (box.w === 0 || box.h === 0) return;
		const now = screen;
		untrack(() => {
			if (!homed || (lastScreen !== now && open === null && isHome(camera, lastScreen!))) camera = homeCamera(now);
		});
		homed = true;
		lastScreen = now;
	});

	// ---------- gestures ----------

	const pointers = new Map<number, Point>();
	let dragged = false;
	let travel = 0;
	let pinch: { distance: number; mid: Point } | null = null;

	function localPoint(event: PointerEvent | WheelEvent): Point {
		const rect = map.getBoundingClientRect();
		return [event.clientX - rect.left, event.clientY - rect.top];
	}

	function onpointerdown(event: PointerEvent) {
		if (event.button !== 0 || (event.target as Element).closest('.chrome')) return;
		pointers.set(event.pointerId, localPoint(event));
		stopFly?.();
		if (pointers.size === 1) {
			dragged = false;
			travel = 0;
		}
		if (pointers.size === 2) pinch = pinchOf();
	}

	function pinchOf() {
		const [a, b] = [...pointers.values()] as [Point, Point];
		return { distance: Math.hypot(a[0] - b[0], a[1] - b[1]), mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as Point };
	}

	function onpointermove(event: PointerEvent) {
		const last = pointers.get(event.pointerId);
		if (!last) return;
		const at = localPoint(event);
		pointers.set(event.pointerId, at);
		if (pointers.size >= 2 && pinch) {
			const next = pinchOf();
			let moved = panBy(camera, next.mid[0] - pinch.mid[0], next.mid[1] - pinch.mid[1], bounds, screen);
			moved = zoomAt(moved, box, next.mid, next.distance / Math.max(pinch.distance, 1), bounds, screen);
			camera = moved;
			pinch = next;
			dragged = true;
			moving = true;
			return;
		}
		travel += Math.hypot(at[0] - last[0], at[1] - last[1]);
		// A press that moves less than a few px is a tap on whatever it started on.
		if (!dragged && travel < 6) return;
		if (!dragged) map.setPointerCapture(event.pointerId);
		dragged = true;
		moving = true;
		camera = panBy(camera, at[0] - last[0], at[1] - last[1], bounds, screen);
	}

	function onpointerup(event: PointerEvent) {
		pointers.delete(event.pointerId);
		if (pointers.size < 2) pinch = null;
		if (pointers.size === 0 && moving) {
			moving = false;
			settleSoon();
		}
	}

	// A drag that ends on a node must not also press it.
	function onclickcapture(event: MouseEvent) {
		if (!dragged) return;
		dragged = false;
		event.stopPropagation();
		event.preventDefault();
	}

	// A mouse wheel and a trackpad pinch (which arrives with ctrlKey) zoom around the pointer; a
	// two-finger trackpad scroll pans. A mouse wheel sends whole steps of 50px or more on one axis.
	function onwheel(event: WheelEvent) {
		if ((event.target as Element).closest('.chrome')) return;
		event.preventDefault();
		stopFly?.();
		const wheel = event.deltaMode === 1 || (event.deltaX === 0 && Number.isInteger(event.deltaY) && Math.abs(event.deltaY) >= 50);
		if (event.ctrlKey || wheel) {
			const lines = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
			camera = zoomAt(camera, box, localPoint(event), Math.exp(-lines * (event.ctrlKey ? 0.01 : 0.002)), bounds, screen);
		} else {
			camera = panBy(camera, -event.deltaX, -event.deltaY, bounds, screen);
		}
		settleSoon();
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.key === 'Escape' && open !== null) {
			event.preventDefault();
			const id = open;
			goHome();
			map.querySelector<HTMLElement>(`[data-key="path:${id}"]`)?.focus();
		} else if ((event.key === '+' || event.key === '=') && !event.metaKey && !event.ctrlKey) {
			zoomBy(ZOOM_STEP);
		} else if (event.key === '-' && !event.metaKey && !event.ctrlKey) {
			zoomBy(1 / ZOOM_STEP);
		}
	}

	// A node reached by keyboard comes into view.
	function onfocusnode(node: TreeNode, event: FocusEvent) {
		if (!(event.target as Element).matches(':focus-visible')) return;
		const [x, y] = toScreen(camera, box, [node.x, node.y]);
		const margin = 80;
		if (x < margin || y < margin || x > box.w - margin || y > box.h - margin) fly({ x: node.x, y: node.y, zoom: camera.zoom });
	}

	// ---------- labels ----------

	let labels = $state(new Map<string, Placement | null>());
	let labelCamera = $state<TreeCamera | null>(null);
	let fontsReady = $state(false);
	const sizes = new Map<string, { w: number; h: number }>();

	function measure(key: string, form: TreeLabelForm) {
		const id = `${key}|${TREE_LABEL_FORMS.indexOf(form)}`;
		const known = sizes.get(id);
		if (known) return known;
		measurer.textContent = layout.byKey.get(key)?.title ?? '';
		// classList, not className: the scoped style class must stay on the element.
		measurer.classList.toggle('wrap', form.wrap !== null);
		measurer.classList.toggle('small', form.small);
		measurer.style.maxWidth = form.wrap === null ? '' : `${form.wrap}px`;
		const size = { w: Math.ceil(measurer.offsetWidth), h: Math.ceil(measurer.offsetHeight) };
		sizes.set(id, size);
		return size;
	}

	/** The controls on screen, which labels keep out of. */
	function chromeRects(): Rect[] {
		return [...map.querySelectorAll<HTMLElement>('[data-chrome]')].map((element) => {
				const rect = element.getBoundingClientRect();
				const origin = map.getBoundingClientRect();
				return { x: rect.left - origin.left - 4, y: rect.top - origin.top - 4, w: rect.width + 8, h: rect.height + 8 };
			});
	}

	function solveLabels() {
		if (!fontsReady || box.w === 0) return;
		const nodes = scene.nodes.map((one) => {
			const [x, y] = toScreen(camera, box, [one.node.x, one.node.y]);
			return { key: one.node.key, x, y, r: screenRadius(one.node.kind, camera.zoom) };
		});
		const dimmed = new Set(scene.nodes.filter((one) => one.dimmed).map((one) => one.node.key));
		labels = placeTreeLabels({
			nodes,
			edges: scene.edges.map((edge) => edgeOnScreen(edge, camera, box)),
			targets: labelTargets(
				scene.nodes.map((one) => one.node),
				dimmed,
				camera.zoom
			),
			measure,
			box,
			blocked: chromeRects()
		});
		labelCamera = { ...camera };
	}

	let settleTimer: ReturnType<typeof setTimeout> | undefined;
	function settleSoon() {
		clearTimeout(settleTimer);
		settleTimer = setTimeout(() => {
			if (pointers.size === 0 && !stopFly) solveLabels();
		}, 120);
	}

	// A new scene (progress, an open path) or size relabels once things are still.
	$effect(() => {
		void scene;
		void box.w;
		void box.h;
		void fontsReady;
		void atHome;
		settleSoon();
	});

	// While the camera only pans, labels ride along with the tree; a zoom hides them until it settles.
	const labelShift = $derived.by(() => {
		if (!labelCamera || Math.abs(labelCamera.zoom - camera.zoom) > 1e-6) return null;
		return { x: (labelCamera.x - camera.x) * camera.zoom, y: (labelCamera.y - camera.y) * camera.zoom };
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

	// ---------- drawing ----------

	const springs = new Map<string, Spring>();
	let snapped = false;
	let fadeFrom: { vertices: RadarVertex[]; at: number } | null = null;
	let glowCache: { key: string; layer: ReturnType<typeof glowLayer> } | null = null;
	let dirty = true;
	let lastBreath = 0;

	$effect(() => {
		void camera;
		void scene;
		void box.w;
		void box.h;
		dirty = true;
	});

	// Progress changes spring to their new values, or crossfade under Reduce effects.
	$effect(() => {
		const axes = scene.radar;
		const reduced = effects.reduced;
		const radius = RADAR_RADIUS * camera.zoom;
		const before = radarVertices(
			axes,
			axes.map((axis) => springs.get(axis.branchId)?.value ?? 0),
			radius
		);
		let changed = false;
		for (const axis of axes) {
			const spring = springs.get(axis.branchId) ?? new Spring(axis.value);
			springs.set(axis.branchId, spring);
			if (spring.target === axis.value) continue;
			changed = true;
			if (!ready || !snapped || reduced) spring.snap(axis.value);
			else spring.target = axis.value;
		}
		if (ready && snapped && reduced && changed) fadeFrom = { vertices: before, at: performance.now() };
		if (ready) snapped = true;
		dirty = true;
	});

	function draw(now: number) {
		const g = canvas.getContext('2d');
		if (!g || box.w === 0) return;
		g.setTransform(1, 0, 0, 1, 0, 0);
		g.clearRect(0, 0, canvas.width, canvas.height);
		g.setTransform(scale, 0, 0, scale, 0, 0);
		const [cx, cy] = toScreen(camera, box, [0, 0]);
		const radius = RADAR_RADIUS * camera.zoom;
		drawRings(g, cx, cy, radius);

		const axes = scene.radar;
		const vertices = radarVertices(
			axes,
			axes.map((axis) => springs.get(axis.branchId)?.value ?? axis.value),
			radius
		);
		const fade = fadeFrom ? Math.min(1, (now - fadeFrom.at) / MOTION.duration.morph) : 1;
		const key = `${vertices.map((vertex) => vertex.r.toFixed(1)).join(',')}|${scale}`;
		if (glowCache?.key !== key) glowCache = { key, layer: glowLayer(vertices, radius, scale) };
		const layer = glowCache.layer;
		if (layer) {
			g.save();
			g.globalCompositeOperation = 'lighter';
			g.globalAlpha = glowStrength(now, effects.reduced) * fade;
			g.drawImage(layer.canvas, cx - layer.offset, cy - layer.offset, layer.canvas.width / scale, layer.canvas.height / scale);
			g.restore();
		}
		if (fadeFrom && fade < 1) drawRadar(g, cx, cy, radius, fadeFrom.vertices, 1 - fade);
		drawRadar(g, cx, cy, radius, vertices, fade);
		if (fade >= 1) fadeFrom = null;

		paintTree(g, dimLayer, scene, camera, box, scale);
		drawMinimap();
	}

	const MINIMAP_INSET = { portrait: 10, landscape: 6, desktop: 10 } as const;
	const minimapSize = $derived(screen === 'landscape' ? 56 : 96);

	function drawMinimap() {
		const g = minimap?.getContext('2d');
		if (!g) return;
		const size = minimapSize;
		g.setTransform(1, 0, 0, 1, 0, 0);
		g.clearRect(0, 0, minimap.width, minimap.height);
		g.setTransform(scale, 0, 0, scale, 0, 0);
		const inset = MINIMAP_INSET[screen];
		const fit = {
			scale: (size - 2 * inset) / Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY),
			cx: (bounds.minX + bounds.maxX) / 2,
			cy: (bounds.minY + bounds.maxY) / 2
		};
		paintMinimap(g, scene, fit, size);
		// The part of the tree on screen, clipped to the minimap's inside.
		const w = (box.w / camera.zoom) * fit.scale;
		const h = (box.h / camera.zoom) * fit.scale;
		const x = size / 2 + (camera.x - fit.cx) * fit.scale - w / 2;
		const y = size / 2 + (camera.y - fit.cy) * fit.scale - h / 2;
		const edge = 6;
		const [x0, y0] = [Math.max(edge, x), Math.max(edge, y)];
		const [x1, y1] = [Math.min(size - edge, x + w), Math.min(size - edge, y + h)];
		g.strokeStyle = hexA(ROLE['text-primary'], 0.7);
		g.lineWidth = 1;
		if (x1 > x0 && y1 > y0) g.strokeRect(x0 + 0.5, y0 + 0.5, x1 - x0 - 1, y1 - y0 - 1);
	}

	function resizeCanvases() {
		scale = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
		for (const target of [canvas, dimLayer]) {
			if (!target) continue;
			target.width = Math.round(box.w * scale);
			target.height = Math.round(box.h * scale);
		}
		if (minimap) minimap.width = minimap.height = Math.round(minimapSize * scale);
		dirty = true;
	}

	$effect(() => {
		void box.w;
		void box.h;
		void minimapSize;
		if (canvas) resizeCanvases();
	});

	onMount(() => {
		dimLayer = document.createElement('canvas');
		resizeCanvases();
		void document.fonts?.ready.then(() => (fontsReady = true));
		if (!document.fonts) fontsReady = true;
		map.addEventListener('wheel', onwheel, { passive: false });
		let frame = 0;
		let last = performance.now();
		const loop = (now: number) => {
			const dt = Math.min(1 / 30, (now - last) / 1000);
			last = now;
			let springing = false;
			for (const spring of springs.values()) springing = spring.step(dt) || springing;
			// The glow breathes on a slow loop: redraw for it about 20 times a second.
			const breathing = !effects.reduced && now - lastBreath > 50;
			if (dirty || springing || fadeFrom || breathing) {
				if (breathing) lastBreath = now;
				dirty = false;
				draw(now);
			}
			frame = requestAnimationFrame(loop);
		};
		frame = requestAnimationFrame(loop);
		return () => {
			cancelAnimationFrame(frame);
			stopFly?.();
			clearTimeout(settleTimer);
			map.removeEventListener('wheel', onwheel);
		};
	});

	const nodeAt = (node: TreeNode) => toScreen(camera, box, [node.x, node.y]);
	const hitSize = (node: TreeNode) => Math.max(24, screenRadius(node.kind, camera.zoom) * 2 + 8);
	const zoomedIn = $derived(camera.zoom >= MAX_ZOOM - 1e-6);
	const zoomedOut = $derived(camera.zoom <= homeZoom(screen) + 1e-6);
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<section
	class="map {screen}"
	aria-label="Mastery tree"
	bind:this={map}
	bind:clientWidth={box.w}
	bind:clientHeight={box.h}
	{onpointerdown}
	{onpointermove}
	{onpointerup}
	onpointercancel={onpointerup}
	{onclickcapture}
	{onkeydown}
>
	<canvas class="tree" bind:this={canvas} aria-hidden="true"></canvas>

	<div class="labels" class:hidden={!labelShift} style:transform={labelShift ? `translate(${labelShift.x}px, ${labelShift.y}px)` : null} aria-hidden="true">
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

	<div class="nodes">
		{#each buttons as node (node.key)}
			{@const [x, y] = nodeAt(node)}
			{@const size = hitSize(node)}
			{@const info = scene.byKey.get(node.key)}
			<button
				type="button"
				class="node"
				data-key={node.key}
				aria-label={ready ? (info?.label ?? node.title) : node.title}
				aria-expanded={node.kind === 'path' ? open === node.id : undefined}
				style:width="{size}px"
				style:height="{size}px"
				style:transform="translate({x - size / 2}px, {y - size / 2}px)"
				onclick={() => select(node)}
				onfocus={(event) => onfocusnode(node, event)}
				onpointerenter={() => node.kind === 'path' && (hover = node.id)}
				onpointerleave={() => hover === node.id && (hover = null)}
			></button>
		{/each}
		{#if planned}
			{@const [x, y] = nodeAt(planned)}
			<span class="planned" role="img" aria-label="{planned.title}, not written yet" style:transform="translate({x - 17}px, {y - 17}px)"></span>
		{/if}
	</div>

	<!-- Labels keep out of the title only while it shows. -->
	<h1 class="title" class:hidden={!atHome} data-chrome={atHome ? '' : undefined}>{APP_NAME}</h1>

	<button type="button" class="chrome control minimap" data-chrome aria-label="Show the whole tree" onclick={goHome}>
		<canvas bind:this={minimap} style:width="{minimapSize}px" style:height="{minimapSize}px" aria-hidden="true"></canvas>
	</button>

	<div class="chrome stack" data-chrome>
		<button type="button" class="control" aria-label="Zoom in" disabled={zoomedIn} onclick={() => zoomBy(ZOOM_STEP)}><Icon name="plus" /></button>
		<button type="button" class="control" aria-label="Zoom out" disabled={zoomedOut} onclick={() => zoomBy(1 / ZOOM_STEP)}><Icon name="minus" /></button>
		<a class="control" href={resolve('/settings')} aria-label="Settings"><Icon name="settings" /></a>
	</div>
</section>

<style>
	.map {
		--edge: 16px;
		position: fixed;
		inset: 0;
		overflow: hidden;
		background: var(--color-surface-page);
		touch-action: none;
		user-select: none;
		-webkit-user-select: none;
	}

	.map.desktop {
		--edge: 40px;
	}

	canvas.tree {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
	}

	.labels {
		position: absolute;
		inset: 0;
		pointer-events: none;
		transition: opacity var(--dur-state) var(--ease);
	}

	.labels.hidden {
		opacity: 0;
		transition: none;
	}

	/* Caption 12/16 Medium in the branch hue; the 11px form only where nothing else fits. */
	.label {
		position: absolute;
		font-size: 12px;
		line-height: 16px;
		font-weight: 500;
		letter-spacing: 0;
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

	.label.measure.wrap {
		width: max-content;
	}

	.nodes {
		position: absolute;
		inset: 0;
		pointer-events: none;
	}

	.node,
	.planned {
		position: absolute;
		top: 0;
		left: 0;
		border-radius: 50%;
	}

	.node {
		padding: 0;
		border: 0;
		background: transparent;
		cursor: pointer;
		pointer-events: auto;
	}

	.planned {
		width: 34px;
		height: 34px;
	}

	.title {
		position: absolute;
		top: calc(var(--edge) + env(safe-area-inset-top) + 8px);
		left: calc(var(--edge) + var(--safe-left));
		color: var(--color-text-primary);
		font-size: 22px;
		line-height: 28px;
		font-weight: 600;
		letter-spacing: 0;
		pointer-events: none;
		transition: opacity var(--dur-state) var(--ease);
	}

	.title.hidden {
		opacity: 0;
	}

	/* The header buttons' surface: Night, Twilight border, a light top edge, radius 8. */
	.control {
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
		padding: 0;
		border: 1px solid var(--color-border-default);
		border-radius: 8px;
		background: var(--color-surface-card);
		box-shadow: inset 0 1px 0 var(--color-card-edge);
		color: var(--color-text-primary);
		cursor: pointer;
	}

	.control:disabled {
		cursor: default;
	}

	.control:disabled :global(svg) {
		opacity: 0.4;
	}

	.minimap {
		position: absolute;
		left: calc(var(--edge) + var(--safe-left));
		bottom: calc(var(--edge) + env(safe-area-inset-bottom));
		width: auto;
		height: auto;
		overflow: hidden;
	}

	.stack {
		position: absolute;
		right: calc(var(--edge) + var(--safe-right));
		bottom: calc(var(--edge) + env(safe-area-inset-bottom));
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
</style>
