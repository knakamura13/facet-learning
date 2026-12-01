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
	import { onMount, tick, untrack } from 'svelte';
	import type { TreeView } from '$lib/domain/mastery';
	import type { SkipTarget } from '$lib/storage/types';
	import { APP_NAME } from '$lib/config';
	import { status } from '$lib/nav/status.svelte';
	import HomeNotices from './HomeNotices.svelte';
	import Icon from './Icon.svelte';
	import ListView from './ListView.svelte';
	import { noticeKind, noticeOpen, signInNotice } from './noticeState.svelte';
	import OfflineGhost from './OfflineGhost.svelte';
	import { effects } from './effects.svelte';
	import type { Placement, Side } from './labelPlacement';
	import { tween } from './motion';
	import { branchColor, hexA, ROLE } from './palette';
	import { MOTION } from './tokens';
	import {
		blend,
		branchCamera,
		clampCamera,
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
	import { labelGeometry, paintMinimap, paintTree } from './treePaint';
	import { drawRadar, drawRings, glowLayer, glowStrength, radarVertices, Spring, type RadarVertex } from './treeRadar';
	import { treeScene } from './treeScene';
	import BranchPanel from './BranchPanel.svelte';
	import PathPanel from './PathPanel.svelte';
	import { pathSheet } from './pathSheet';
	import { CARD_GAP, cornerCard, placeCard } from './cardPlacement';

	let {
		layout,
		view,
		ready,
		open = $bindable(null),
		onskip
	}: {
		layout: TreeLayout;
		view: TreeView;
		/** False until the attempt log is read; the radar snaps to the first real values instead of springing. */
		ready: boolean;
		/** The open path's id. */
		open?: string | null;
		/** 'I know this' on the open path's sheet (#210): the page records the skip in the attempt log. */
		onskip?: (target: SkipTarget) => void;
	} = $props();

	let box = $state({ w: 0, h: 0 });
	const screen = $derived<ScreenLayout>(box.w >= 1024 ? 'desktop' : box.w > box.h ? 'landscape' : 'portrait');

	// The header (#209): Search opens the list view, Review shows what is due. On a phone a notice is
	// a strip under the header, and the whole tree refits below it. `topH` is the header plus strip.
	let searchButton = $state<HTMLButtonElement>();
	let listOpen = $state(false);
	let topH = $state(0);
	const noticeShown = $derived(signInNotice.failure !== null || noticeOpen());
	const covered = $derived(screen === 'portrait' && noticeShown ? topH : 0);
	const dueCount = $derived(status.snapshot.review?.dueCount ?? 0);
	const dueText = $derived(dueCount > 99 ? '99+' : String(dueCount));
	let camera = $state<TreeCamera>({ x: 0, y: 0, zoom: 0.36 });
	let hover = $state<string | null>(null);
	let moving = false;

	// The open path's sheet. A locked path opens its prerequisite on the tree (E) and stays one
	// bright node beside it; the ring marks the row the button acts on.
	let selectedRow = $state<string | null>(null);
	const sheet = $derived(open ? pathSheet(view, open, selectedRow) : null);
	const treeOpen = $derived(sheet ? sheet.opens : open);
	const focus = $derived({ also: sheet?.needs ? open : null, ring: sheet?.ring ?? null });
	const scene = $derived(treeScene(layout, view, treeOpen, hover, focus));
	// Labels ignore the dashes a hover adds, so resting the pointer on a path never moves them.
	const labelScene = $derived(treeScene(layout, view, treeOpen, null, focus));
	const bounds = $derived(treeBounds(layout));
	const atHome = $derived(open === null && isHome(camera, screen, covered));
	const buttons = $derived(layout.nodes.filter((node) => (node.kind === 'branch' || node.kind === 'path') && !node.planned));
	const planned = $derived(layout.nodes.find((node) => node.kind === 'branch' && node.planned) ?? null);

	let canvas: HTMLCanvasElement;
	let glowCanvas: HTMLCanvasElement;
	let minimap: HTMLCanvasElement;
	let map: HTMLElement;
	let measurer: HTMLSpanElement;
	let dimLayer: HTMLCanvasElement | null = null;
	let scale = 1;

	// ---------- camera ----------

	let stopFly: (() => void) | null = null;
	/** Where the running fly is headed. */
	let flyingTo: TreeCamera | null = null;

	/** Ends a fly where it is, as a touch or a wheel does. */
	function stopFlying() {
		stopFly?.();
		stopFly = null;
		flyingTo = null;
		moving = false;
	}

	/** The camera is at home, or on its way there: `covered` is the top chrome it was fitted below. */
	function restingAtHome(layoutNow: ScreenLayout, coveredNow: number): boolean {
		return isHome(camera, layoutNow, coveredNow) || (flyingTo !== null && isHome(flyingTo, layoutNow, coveredNow));
	}

	/** Moves to `target`: a fly with full effects, a cut with a short fade under Reduce effects. */
	function fly(target: TreeCamera) {
		stopFlying();
		if (effects.reduced) {
			camera = target;
			canvas.animate([{ opacity: 0 }, { opacity: 1 }], { duration: MOTION.duration.state, easing: MOTION.ease });
			settleSoon();
			return;
		}
		const from = camera;
		moving = true;
		flyingTo = target;
		stopFly = tween(
			MOTION.duration.sheet,
			(t) => (camera = blend(from, target, t)),
			() => {
				stopFly = null;
				flyingTo = null;
				moving = false;
				settleSoon();
			}
		);
	}

	function goHome() {
		open = null;
		branchOpen = null;
		selectedRow = null;
		framed = null;
		panelSize = { w: 0, h: 0 };
		fly(homeCamera(screen, covered));
	}

	function zoomBy(factor: number) {
		fly(zoomAt(camera, box, [box.w / 2, box.h / 2], factor, bounds, screen, covered));
	}

	function select(node: TreeNode) {
		if ((node.kind === 'path' && open === node.id) || (node.kind === 'branch' && branchOpen === node.id)) {
			goHome();
		} else if (node.kind === 'path') {
			open = node.id;
			branchOpen = null;
			selectedRow = null;
			framed = null;
			panelSize = { w: 0, h: 0 };
			// The panel renders first: its size decides the framing. Focus moves into it.
			focusPanel = true;
		} else {
			// The branch bar or card (#208): the camera fits the branch once the panel has a size.
			open = null;
			selectedRow = null;
			branchOpen = node.id;
			branchFramed = null;
			branchSize = { w: 0, h: 0 };
			// The card is placed against the camera at rest on the branch, never the one before the fly.
			settledCamera = null;
			focusBranch = true;
		}
	}

	/** Where a card sits, rounded to whole px: equal keys mean the card did not move. */
	const rectKey = (rect: Rect | null) => (rect ? `${Math.round(rect.x)},${Math.round(rect.y)},${Math.round(rect.w)},${Math.round(rect.h)}` : '');

	// ---------- a tapped branch's bar or card (#208) ----------

	let branchOpen = $state<string | null>(null);
	let branchRef = $state<{ focus: () => void } | null>(null);
	let branchSize = $state({ w: 0, h: 0 });
	let branchFramed: string | null = null;
	const branchMode = $derived<'bar' | 'card'>(screen === 'portrait' ? 'bar' : 'card');
	const openBranchTitle = $derived(branchOpen ? (view.branches.find((branch) => branch.id === branchOpen)?.title ?? '') : '');

	// The branch at a zoom where every path is labeled: above the phone's bar, or across the whole
	// screen on desktop and landscape, where the card takes an empty corner.
	$effect(() => {
		if (!branchOpen || box.w === 0 || (branchMode === 'bar' && branchSize.h === 0)) return;
		const bottom = branchMode === 'bar' ? branchSize.h : 0;
		const key = `${branchOpen}|${branchMode}|${box.w}x${box.h}|${Math.round(bottom)}|${covered}`;
		if (branchFramed === key) return;
		branchFramed = key;
		const target = untrack(() => branchCamera(layout, branchOpen!, box, covered, bottom));
		if (target) fly(target);
		else settleSoon();
	});

	const branchRect = $derived.by(() => {
		if (branchMode !== 'card' || !branchOpen || !settledCamera || branchSize.w === 0) return null;
		const geometry = labelGeometry(labelScene, settledCamera, box, []);
		const anchor = geometry.nodes.find((node) => node.key === `branch:${branchOpen}`);
		if (!anchor) return null;
		const edge = screen === 'desktop' ? 40 : SAFE;
		return cornerCard({ box, edge: { top: edge, right: edge, bottom: edge, left: edge }, card: { w: branchSize.w, h: branchSize.h }, anchor, nodes: geometry.nodes });
	});

	// Labels keep out of the card, so a card that moves relabels once it is placed. Only a real move
	// counts: a settle makes a fresh rectangle in the same place, which must not settle again.
	let placedBranch = '';
	$effect(() => {
		const key = rectKey(branchRect);
		if (key === placedBranch) return;
		placedBranch = key;
		if (key) settleSoon();
	});

	let focusBranch = $state(false);
	$effect(() => {
		if (!focusBranch || !branchOpen) return;
		if (branchMode === 'card' && !branchRect) return;
		focusBranch = false;
		void tick().then(() => branchRef?.focus());
	});

	function closeBranch() {
		const id = branchOpen;
		goHome();
		revealing = false;
		map.querySelector<HTMLElement>(`[data-key="branch:${id}"]`)?.focus();
		revealing = true;
	}

	// ---------- the open path's panel ----------

	let panelRef = $state<{ focus: () => void } | null>(null);
	let panelSize = $state({ w: 0, h: 0 });
	const panelMode = $derived<'sheet' | 'card'>(screen === 'portrait' ? 'sheet' : 'card');
	const branchTitle = $derived(sheet ? (view.branches.find((branch) => branch.id === sheet.branchId)?.title ?? '') : '');
	let framed: string | null = null;
	/** The camera when it last came to rest. */
	let settledCamera = $state<TreeCamera | null>(null);

	/**
	 * The open path at the path zoom, centered in the tree's share of the screen: above the phone's
	 * sheet, or left of the card with room for it on the right.
	 */
	function openCamera(): TreeCamera | null {
		const base = treeOpen ? pathCamera(layout, treeOpen) : null;
		if (!base) return null;
		if (panelMode === 'sheet') {
			// Centered between the top chrome (a notice strip, on a phone) and the sheet.
			const y = (covered + box.h - panelSize.h) / 2;
			return { ...base, y: base.y - (y - box.h / 2) / base.zoom };
		}
		const edge = screen === 'desktop' ? 40 : 16;
		const x = edge + (box.w - 2 * edge - panelSize.w - CARD_GAP) / 2;
		return { ...base, x: base.x - (x - box.w / 2) / base.zoom };
	}

	// Frame each opened path once its panel has a size.
	$effect(() => {
		if (!sheet || panelSize.h === 0 || box.w === 0) return;
		// The panel's size is in the key: a path with more rows, or a rotation, reframes.
		const key = `${treeOpen}|${panelMode}|${box.w}x${box.h}|${Math.round(panelSize.w)}x${Math.round(panelSize.h)}|${covered}`;
		if (framed === key) return;
		framed = key;
		const target = untrack(openCamera);
		if (!target) return;
		fly(target);
	});

	const SAFE = 16;
	const cardRect = $derived.by(() => {
		// Placed against the camera at rest, so a pan or zoom moves it with the tree once it settles.
		if (panelMode !== 'card' || !sheet || !settledCamera || panelSize.w === 0 || !treeOpen) return null;
		const scene = labelScene;
		const geometry = labelGeometry(scene, settledCamera, box, []);
		const reach = new Map(geometry.nodes.map((node) => [node.key, node]));
		const anchor = reach.get(`path:${treeOpen}`);
		if (!anchor) return null;
		const others = scene.nodes.filter((one) => one.node.key !== anchor.key);
		const bright = [anchor, ...others.filter((one) => !one.dimmed).map((one) => reach.get(one.node.key)!)];
		const room = 24;
		const xs = bright.flatMap((node) => [node.x - node.r, node.x + node.r]);
		const ys = bright.flatMap((node) => [node.y - node.r, node.y + node.r]);
		const keepClear = { x: Math.min(...xs) - room, y: Math.min(...ys) - room, w: Math.max(...xs) - Math.min(...xs) + 2 * room, h: Math.max(...ys) - Math.min(...ys) + 2 * room };
		return placeCard({
			keepClear,
			box,
			edge: { top: SAFE, right: SAFE, bottom: SAFE, left: SAFE },
			card: { w: panelSize.w, h: panelSize.h },
			anchor,
			bright: others.filter((one) => !one.dimmed).map((one) => reach.get(one.node.key)!),
			dimmed: others.filter((one) => one.dimmed).map((one) => reach.get(one.node.key)!)
		});
	});

	// Labels keep out of the card, so a card that moves relabels once it is placed (see the branch card).
	let placedCard = '';
	$effect(() => {
		const key = rectKey(cardRect);
		if (key === placedCard) return;
		placedCard = key;
		if (key) settleSoon();
	});

	// Focus moves into the panel once it shows: the card stays hidden until it is placed, and a
	// hidden element cannot take focus.
	let focusPanel = $state(false);
	$effect(() => {
		if (!focusPanel || !sheet) return;
		if (panelMode === 'card' && !cardRect) return;
		focusPanel = false;
		void tick().then(() => panelRef?.focus());
	});

	function closePanel() {
		const id = open;
		goHome();
		revealing = false;
		map.querySelector<HTMLElement>(`[data-key="path:${id}"]`)?.focus();
		revealing = true;
	}

	// The first real size puts the camera home; after a rotation or resize, a camera at home stays home.
	let homed = false;
	let lastScreen: ScreenLayout | null = null;
	let lastCovered = 0;
	$effect(() => {
		if (box.w === 0 || box.h === 0) return;
		const now = screen;
		const hidden = covered;
		untrack(() => {
			if (!homed || (lastScreen !== now && open === null && restingAtHome(lastScreen!, lastCovered))) {
				// A fly still running would overwrite this on its next frame.
				stopFlying();
				camera = homeCamera(now, hidden);
			}
			// A notice opening or closing on the phone refits a tree that is resting at home.
			else if (lastCovered !== hidden && open === null && restingAtHome(now, lastCovered)) fly(homeCamera(now, hidden));
			// Elsewhere on the tree, the closest zoom out changed: keep the camera inside it.
			else if (lastCovered !== hidden && !stopFly) camera = clampCamera(camera, bounds, now, hidden);
		});
		homed = true;
		lastScreen = now;
		lastCovered = hidden;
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
		// A new press anywhere ends the last drag, so a tap on a control after a swipe still works.
		if (pointers.size === 0) {
			dragged = false;
			travel = 0;
		}
		if (event.button !== 0 || (event.target as Element).closest('.chrome')) return;
		pointers.set(event.pointerId, localPoint(event));
		stopFlying();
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
			let moved = panBy(camera, next.mid[0] - pinch.mid[0], next.mid[1] - pinch.mid[1], bounds, screen, covered);
			moved = zoomAt(moved, box, next.mid, next.distance / Math.max(pinch.distance, 1), bounds, screen, covered);
			camera = moved;
			pinch = next;
			dragged = true;
			moving = true;
			return;
		}
		travel += Math.hypot(at[0] - last[0], at[1] - last[1]);
		// A press that moves less than a few px is a tap on whatever it started on.
		if (!dragged && travel < 6) return;
		if (!dragged) {
			try {
				map.setPointerCapture(event.pointerId);
			} catch {
				// A pointer that already ended cannot be captured; the drag still pans.
			}
		}
		dragged = true;
		moving = true;
		camera = panBy(camera, at[0] - last[0], at[1] - last[1], bounds, screen, covered);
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
		stopFlying();
		moving = true;
		const wheel = event.deltaMode === 1 || (event.deltaX === 0 && Number.isInteger(event.deltaY) && Math.abs(event.deltaY) >= 50);
		if (event.ctrlKey || wheel) {
			const lines = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
			camera = zoomAt(camera, box, localPoint(event), Math.exp(-lines * (event.ctrlKey ? 0.01 : 0.002)), bounds, screen, covered);
		} else {
			camera = panBy(camera, -event.deltaX, -event.deltaY, bounds, screen, covered);
		}
		settleSoon();
	}

	// Escape closes an open path wherever focus is, even before focus has moved into its panel.
	function onwindowkeydown(event: KeyboardEvent) {
		if (event.key !== 'Escape' || (open === null && branchOpen === null) || event.defaultPrevented) return;
		// Escape in the list view or another dialog closes that, not the panel under it.
		if (listOpen || (event.target instanceof Element && event.target.closest('dialog[open]'))) return;
		event.preventDefault();
		if (open !== null) closePanel();
		else closeBranch();
	}

	function onkeydown(event: KeyboardEvent) {
		if ((event.key === '+' || event.key === '=') && !event.metaKey && !event.ctrlKey) {
			zoomBy(ZOOM_STEP);
		} else if (event.key === '-' && !event.metaKey && !event.ctrlKey) {
			zoomBy(1 / ZOOM_STEP);
		}
	}

	// A node reached by keyboard comes into view.
	let revealing = true;
	function onfocusnode(node: TreeNode, event: FocusEvent) {
		if (!revealing || !(event.target as Element).matches(':focus-visible')) return;
		const [x, y] = toScreen(camera, box, [node.x, node.y]);
		const margin = 80;
		// Not under the header, or the strip below it on a phone.
		const top = Math.max(margin, topH + 16);
		// Not under the branch bar, on a phone.
		const bottom = box.h - margin - (branchOpen !== null && branchMode === 'bar' ? branchSize.h : 0);
		if (x < margin || y < top || x > box.w - margin || y > bottom) fly({ x: node.x, y: node.y, zoom: camera.zoom });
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
		// The text's own extent: a wrapped label's balanced lines are narrower than its wrap width.
		const range = document.createRange();
		range.selectNodeContents(measurer);
		const size = { w: Math.ceil(range.getBoundingClientRect().width) + 1, h: Math.ceil(measurer.offsetHeight) };
		sizes.set(id, size);
		return size;
	}

	/** The controls on screen, which labels keep out of. */
	function chromeRects(): Rect[] {
		return [...map.querySelectorAll<HTMLElement>('[data-chrome]')].filter((element) => element.getClientRects().length > 0).map((element) => {
				const rect = element.getBoundingClientRect();
				const origin = map.getBoundingClientRect();
				return { x: rect.left - origin.left - 4, y: rect.top - origin.top - 4, w: rect.width + 8, h: rect.height + 8 };
			});
	}

	function solveLabels() {
		if (!fontsReady || box.w === 0) return;
		const geometry = labelGeometry(labelScene, camera, box, radarNow());
		const dimmed = new Set(labelScene.nodes.filter((one) => one.dimmed).map((one) => one.node.key));
		labels = placeTreeLabels({
			nodes: geometry.nodes,
			edges: geometry.edges,
			targets: labelTargets(
				labelScene.nodes.map((one) => one.node),
				dimmed,
				camera.zoom
			),
			measure,
			box,
			blocked: [...chromeRects(), ...geometry.blocked],
			first: treeOpen ? [`path:${treeOpen}`, ...(sheet?.needs && open ? [`path:${open}`] : [])] : []
		});
		labelCamera = { ...camera };
	}

	let settleTimer: ReturnType<typeof setTimeout> | undefined;
	function settleSoon() {
		clearTimeout(settleTimer);
		settleTimer = setTimeout(() => {
			if (pointers.size > 0 || stopFly) return;
			// At rest: the glow is rebuilt at the new zoom, and labels are placed.
			moving = false;
			dirty = true;
			settledCamera = { ...camera };
			// The card is placed against the settled camera; labels are solved once it has moved.
			void tick().then(solveLabels);
		}, 120);
	}

	// A new scene (progress, an open path) or size relabels once things are still.
	$effect(() => {
		void labelScene;
		void box.w;
		void box.h;
		void fontsReady;
		void atHome;
		// The header's buttons and notice are chrome the labels keep out of.
		void noticeShown;
		void noticeKind();
		void dueCount;
		void open;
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
	let glowCache: { key: string; radius: number; layer: ReturnType<typeof glowLayer> } | null = null;
	let dirty = true;
	let lastBreath = 0;

	/** The radar's corners now, mid-spring included. */
	function radarNow(): RadarVertex[] {
		return radarVertices(
			scene.radar,
			scene.radar.map((axis) => springs.get(axis.branchId)?.value ?? axis.value),
			RADAR_RADIUS * camera.zoom
		);
	}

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
		const radius = untrack(() => RADAR_RADIUS * camera.zoom);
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

		const vertices = radarNow();
		const fade = fadeFrom ? Math.min(1, (now - fadeFrom.at) / MOTION.duration.morph) : 1;
		drawGlow(now, vertices, radius, fade);
		if (fadeFrom && fade < 1) drawRadar(g, cx, cy, radius, fadeFrom.vertices, 1 - fade);
		drawRadar(g, cx, cy, radius, vertices, fade);
		if (fade >= 1) fadeFrom = null;

		paintTree(g, dimLayer, scene, camera, box, scale);
		drawMinimap();
	}

	/**
	 * The radar's glow, on its own canvas under the tree so its slow breath redraws only itself. The
	 * blurred bitmap is rebuilt when progress changes or the camera settles on a new zoom; while the
	 * camera moves it is scaled.
	 */
	function drawGlow(now: number, vertices: RadarVertex[], radius: number, fade = 1) {
		const g = glowCanvas?.getContext('2d');
		if (!g) return;
		g.setTransform(1, 0, 0, 1, 0, 0);
		g.clearRect(0, 0, glowCanvas.width, glowCanvas.height);
		const shares = `${vertices.map((vertex) => (vertex.r / radius).toFixed(3)).join(',')}|${scale}`;
		const stale = !glowCache || glowCache.key !== shares || (!moving && pointers.size === 0 && Math.abs(glowCache.radius / radius - 1) > 0.01);
		if (stale) glowCache = { key: shares, radius, layer: glowLayer(vertices, radius, scale) };
		const layer = glowCache!.layer;
		if (!layer) return;
		const [cx, cy] = toScreen(camera, box, [0, 0]);
		const k = radius / glowCache!.radius;
		const size = (layer.canvas.width / scale) * k;
		g.setTransform(scale, 0, 0, scale, 0, 0);
		g.globalAlpha = glowStrength(now, effects.reduced) * fade;
		g.drawImage(layer.canvas, cx - layer.offset * k, cy - layer.offset * k, size, size);
	}

	const MINIMAP_INSET = { portrait: 10, landscape: 6, desktop: 10 } as const;
	const minimapSize = $derived(screen === 'landscape' ? 56 : 96);

	function drawMinimap() {
		const g = minimap?.getContext('2d');
		if (!g) return;
		// The canvas sits inside the button's 1px border.
		const size = minimapSize - 2;
		g.setTransform(1, 0, 0, 1, 0, 0);
		g.clearRect(0, 0, minimap.width, minimap.height);
		g.setTransform(scale, 0, 0, scale, 0, 0);
		const inset = MINIMAP_INSET[screen] - 1;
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
		const edge = 5;
		const [x0, y0] = [Math.max(edge, x), Math.max(edge, y)];
		const [x1, y1] = [Math.min(size - edge, x + w), Math.min(size - edge, y + h)];
		g.strokeStyle = hexA(ROLE['text-primary'], 0.7);
		g.lineWidth = 1;
		if (x1 > x0 && y1 > y0) g.strokeRect(x0 + 0.5, y0 + 0.5, x1 - x0 - 1, y1 - y0 - 1);
	}

	function resizeCanvases() {
		scale = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
		for (const target of [canvas, glowCanvas, dimLayer]) {
			if (!target) continue;
			target.width = Math.round(box.w * scale);
			target.height = Math.round(box.h * scale);
		}
		if (minimap) minimap.width = minimap.height = Math.round((minimapSize - 2) * scale);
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
		// Labels are measured in their own font. `fonts.ready` can settle before Geist starts loading,
		// so ask for the label weights by name, and measure again whenever more fonts arrive.
		const fonts = document.fonts;
		let disposed = false;
		const onfonts = () => {
			if (disposed) return;
			sizes.clear();
			fontsReady = true;
			settleSoon();
		};
		if (fonts) {
			const family = getComputedStyle(map).fontFamily;
			void Promise.all(['500 12px', '500 11px'].map((font) => fonts.load(`${font} ${family}`))).then(onfonts, onfonts);
			fonts.addEventListener('loadingdone', onfonts);
		} else fontsReady = true;
		map.addEventListener('wheel', onwheel, { passive: false });
		let frame = 0;
		let last = performance.now();
		const loop = (now: number) => {
			const dt = Math.min(1 / 30, (now - last) / 1000);
			last = now;
			let springing = false;
			for (const spring of springs.values()) springing = spring.step(dt) || springing;
			if (dirty || springing || fadeFrom) {
				dirty = false;
				lastBreath = now;
				draw(now);
			} else if (!effects.reduced && now - lastBreath > 50) {
				// The glow breathes on a slow loop: redraw only it, about 20 times a second.
				lastBreath = now;
				drawGlow(now, radarNow(), RADAR_RADIUS * camera.zoom);
			}
			frame = requestAnimationFrame(loop);
		};
		frame = requestAnimationFrame(loop);
		return () => {
			disposed = true;
			cancelAnimationFrame(frame);
			stopFlying();
			clearTimeout(settleTimer);
			map.removeEventListener('wheel', onwheel);
			fonts?.removeEventListener('loadingdone', onfonts);
		};
	});

	const nodeAt = (node: TreeNode) => toScreen(camera, box, [node.x, node.y]);
	const hitSize = (node: TreeNode) => Math.max(24, screenRadius(node.kind, camera.zoom) * 2 + 8);
	const zoomedIn = $derived(camera.zoom >= MAX_ZOOM - 1e-6);
	const zoomedOut = $derived(camera.zoom <= homeZoom(screen, covered) + 1e-6);
</script>

<svelte:window onkeydown={onwindowkeydown} />

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<section
	class="map {screen}"
	class:opened={open !== null}
	class:branched={branchOpen !== null}
	data-new-ui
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
	<!-- First in the document, so Search comes before the tree's many nodes for keyboard and screen-reader
	     users (the list view is their way around it). The header's controls step aside while a path is open. -->
	<div class="top" bind:clientHeight={topH}>
		<div class="bar" data-chrome={open === null && !(branchOpen !== null && screen !== 'portrait') ? '' : undefined}>
			{#if screen !== 'portrait'}
				<div class="slot chrome"><HomeNotices hug onclosed={() => searchButton?.focus()} /></div>
			{/if}
			<!-- The sign-in notice owns the slot while it shows, so a ghost would have nothing to reopen. -->
			{#if !signInNotice.failure}<OfflineGhost />{/if}
			<button type="button" class="control chrome" bind:this={searchButton} aria-label="Search" aria-haspopup="dialog" onclick={() => (listOpen = true)}>
				<Icon name="search" />
			</button>
			{#if dueCount > 0}
				<a class="control review chrome" href={resolve('/review')} aria-label="Review, {dueText} due">
					<Icon name="cards" /><span class="count">{dueText}</span>
				</a>
			{:else}
				<button type="button" class="control review chrome" aria-label="Review, nothing due" disabled>
					<Icon name="cards" />
				</button>
			{/if}
		</div>
		{#if screen === 'portrait'}
			<div class="slot strip chrome" data-chrome={noticeShown ? '' : undefined}><HomeNotices onclosed={() => searchButton?.focus()} /></div>
		{/if}
	</div>

	<canvas class="layer glow" bind:this={glowCanvas} aria-hidden="true"></canvas>
	<canvas class="layer tree" bind:this={canvas} aria-hidden="true"></canvas>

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
				aria-expanded={node.kind === 'path' ? open === node.id : branchOpen === node.id}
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
	<h1 class="title" tabindex="-1" class:hidden={!atHome} data-chrome={atHome ? '' : undefined}>{APP_NAME}</h1>

	<button type="button" class="chrome control minimap" data-chrome aria-label="Show the whole tree" onclick={goHome}>
		<canvas bind:this={minimap} style:width="{minimapSize - 2}px" style:height="{minimapSize - 2}px" aria-hidden="true"></canvas>
	</button>

	<div class="chrome stack" data-chrome>
		<button type="button" class="control" aria-label="Zoom in" disabled={zoomedIn} onclick={() => zoomBy(ZOOM_STEP)}><Icon name="plus" /></button>
		<button type="button" class="control" aria-label="Zoom out" disabled={zoomedOut} onclick={() => zoomBy(1 / ZOOM_STEP)}><Icon name="minus" /></button>
		<a class="control" href={resolve('/settings')} aria-label="Settings"><Icon name="settings" /></a>
	</div>

	{#if branchOpen}
		<div
			class="panel-place"
			class:card-place={branchMode === 'card'}
			class:unplaced={branchMode === 'card' && !branchRect}
			style:transform={branchRect ? `translate(${branchRect.x}px, ${branchRect.y}px)` : null}
		>
			{#key branchOpen}
			<BranchPanel
				bind:this={branchRef}
				branchId={branchOpen}
				title={openBranchTitle}
				mode={branchMode}
				bind:height={branchSize.h}
				bind:width={branchSize.w}
				onclose={closeBranch}
			/>
			{/key}
		</div>
	{/if}

	{#if sheet}
		<div
			class="panel-place"
			class:card-place={panelMode === 'card'}
			class:unplaced={panelMode === 'card' && !cardRect}
			style:transform={cardRect ? `translate(${cardRect.x}px, ${cardRect.y}px)` : null}
		>
			<PathPanel
				bind:this={panelRef}
				{sheet}
				{branchTitle}
				mode={panelMode}
				bind:height={panelSize.h}
				bind:width={panelSize.w}
				onclose={closePanel}
				onselect={(key) => (selectedRow = key)}
				{onskip}
			/>
		</div>
	{/if}
</section>

<!-- Outside the map: its pointer and wheel handlers would pan the tree behind the list. -->
<ListView tree={view} opener={searchButton} bind:open={listOpen} />

<style>
	.map {
		--edge: 16px;
		position: fixed;
		inset: 0;
		/* clip, not hidden: focusing an off-screen node must never scroll the layers off the canvas. */
		overflow: clip;
		background: var(--color-surface-page);
		touch-action: none;
		user-select: none;
		-webkit-user-select: none;
	}

	.map.desktop {
		--edge: 40px;
	}

	canvas.layer {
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
		/* Measured the moment a form's class changes, so nothing may animate in between. */
		transition: none;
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

	.minimap canvas {
		display: block;
	}

	/* The header: the buttons at the top right with 8px between them, and on a phone the notice strip
	   under them, full width. The layers are painted behind it. */
	.top {
		position: absolute;
		inset: 0 0 auto;
		z-index: 2;
		pointer-events: none;
	}

	/* Leaves the title its room on the left; a notice box in the row shrinks to fit what is left. */
	.bar {
		display: flex;
		align-items: center;
		gap: 8px;
		width: max-content;
		min-height: 44px;
		margin: calc(var(--edge) + env(safe-area-inset-top)) calc(var(--edge) + var(--safe-right)) 0 auto;
	}

	.slot:empty {
		display: none;
	}

	.map:not(.portrait) .bar {
		max-width: calc(100% - 2 * var(--edge) - var(--safe-left) - var(--safe-right) - 176px);
	}

	.bar > .slot {
		min-width: 0;
	}

	.slot,
	.bar > :global(button),
	.bar > a {
		pointer-events: auto;
	}

	.strip {
		margin-top: 12px;
	}

	.review {
		display: flex;
		gap: 6px;
		width: auto;
		min-width: 44px;
		padding: 0 12px;
	}

	.count {
		font-size: var(--text-label-size);
		line-height: var(--text-label-line);
		font-weight: var(--text-label-weight);
	}

	/* The header's controls step aside while a path is open; the bar keeps its height so a phone's strip stays put. */
	.opened .bar > :global(*) {
		display: none;
	}

	/* Under 360px the title and Review's count give way, so the title keeps clear of the buttons. */
	@media (max-width: 359px) {
		.title {
			font-size: 18px;
		}

		.count {
			display: none;
		}

		.review {
			padding: 0;
		}
	}

	/* While a path is open, the title, minimap and map controls step aside for its panel. */
	.opened .title,
	.opened .minimap,
	.opened .stack {
		display: none;
	}

	/* A tapped branch (#208) hides the same; on desktop and landscape the header steps aside too, while
	   the phone keeps Search and Review above its bar (frame 30088). */
	.branched .title,
	.branched .minimap,
	.branched .stack,
	.branched:not(.portrait) .bar > :global(*) {
		display: none;
	}

	.panel-place {
		position: absolute;
		inset: 0;
		pointer-events: none;
	}

	.panel-place.card-place {
		inset: auto;
		top: 0;
		left: 0;
		width: max-content;
		height: calc(100% - 32px);
		display: flex;
		align-items: flex-start;
	}

	.panel-place.card-place :global(.panel) {
		position: relative;
		max-height: 100%;
	}

	.panel-place.unplaced {
		visibility: hidden;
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
