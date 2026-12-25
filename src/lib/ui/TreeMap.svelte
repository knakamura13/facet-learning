<!--
	The mastery tree on its canvas (#206, Tree home log text 9737; frames 26329, 26649, 37562, 38714).
	The whole tree rests at zoom 0.36 (0.38 on desktop) with the radar centered, and the screen edge
	is the only thing that cuts it. Drag or swipe to pan, pinch or scroll to zoom, the stack's buttons
	zoom by steps, and tapping the minimap shows the whole tree again. 'Facet Learning' shows only at
	the whole tree and fades as soon as the camera moves. Tapping a path opens it: the camera zooms to
	it, its skills and checkpoint appear, and every other path dims to 30%. Tapping a branch zooms to
	it. What is open is in the browser's history (`layers.svelte.ts`): Back closes it and the camera returns
	to where it was, and Escape, the close button or the open node again closes it and shows the whole tree.

	Mouse and motion (Kyle, 2026-12-01): every wheel event zooms around the pointer, smoothly, and
	never pans. A double click zooms in on the point clicked (Shift zooms out). A drag keeps its
	momentum, and pulling past the tree's limits stretches and springs back. Long flights swoop out and
	back in. Everything under the pointer answers it (`treeHover.ts`), the tree wobbles and makes room
	(`treeMotion.ts`), labels ride with their nodes and glide to new spots (`treeLabelMotion.ts`), and
	the ambient effects live in `treeAmbient.ts`. The minimap can be dragged, and a click on it flies
	there (inside the view box, or from the keyboard, it shows the whole tree).

	The canvas is decoration. Branch and path nodes are buttons laid over it in curriculum order,
	named by title and status; the planned branch is read once and skipped by focus. The list view
	(#211) is the full keyboard and screen-reader alternative.

	Reduce effects: the radar holds still, camera moves and progress springs become crossfades, and
	nothing wobbles, swoops, drifts or glides. Hover still lights what the pointer is on.
-->
<script lang="ts" module>
	/** Mastered skills and paths when the tree was last shown in this visit, for the mastery burst. */
	let lastMastered: Set<string> | null = null;
	/** The tree grows in once per visit, not on every return to it. */
	let grown = false;
</script>

<script lang="ts">
	import { resolve } from '$app/paths';
	import { onMount, tick, untrack } from 'svelte';
	import { devicePixelRatio } from 'svelte/reactivity/window';
	import type { Curriculum } from '#lib/content/curriculum.ts';
	import type { Deck } from '#lib/content/schema.ts';
	import type { TreeView } from '#lib/domain/mastery.ts';
	import type { SkipTarget } from '#lib/storage/types.ts';
	import { APP_NAME } from '#lib/config.ts';
	import { closeLayer, layer, openLayer, selectRow } from '#lib/nav/layers.svelte.ts';
	import { status } from '#lib/nav/status.svelte.ts';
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
		branchCamera,
		clampCamera,
		DOUBLE_CLICK_ZOOM,
		homeCamera,
		inLimits,
		isHome,
		MAX_ZOOM,
		minimapFit,
		minimapToWorld,
		minimapView,
		overshoot,
		pathCamera,
		RUBBER,
		stretchPan,
		stretchZoom,
		swoop,
		toWorld,
		treeBounds,
		wheelZoomFactor,
		zoomAt,
		ZOOM_STEP,
		homeZoom,
		type ScreenLayout
	} from './treeCamera';
	import { drawPointerLight, TreeEffects, type EffectsWorld } from './treeAmbient';
	import { axisKey, edgeKey, hitTest, litBy, routes, type HitScene, type HoverTarget } from './treeHover';
	import { solveInto, stepLabels, type LabelMotion } from './treeLabelMotion';
	import { labelTargets, PATH_LABEL_ZOOM, placeTreeLabels, sampleEdge, toScreen, TREE_LABEL_FORMS, type Rect, type TreeCamera, type TreeLabelForm } from './treeLabels';
	import { BRANCH_DISTANCE, RADAR_RADIUS, screenRadius, type Point, type TreeLayout, type TreeNode } from './treeLayout';
	import { TreeMotion, type MotionNode } from './treeMotion';
	import { edgeNow, labelGeometry, nodeRadius, paintMinimap, paintTree, type PaintMotion } from './treePaint';
	import { AXIS, drawAxes, drawRadar, glowLayer, glowStrength, radarVertices, Spring, type RadarVertex } from './treeRadar';
	import { treeScene, type SceneNode } from './treeScene';
	import BranchPanel from './BranchPanel.svelte';
	import PathPanel from './PathPanel.svelte';
	import SettingsView from './SettingsView.svelte';
	import { pathSheet } from './pathSheet';
	import { CARD_GAP, cornerCard, placeCard } from './cardPlacement';

	let {
		layout,
		view,
		ready,
		onskip,
		curriculum,
		loadDeck
	}: {
		layout: TreeLayout;
		view: TreeView;
		/** False until the attempt log is read; the radar snaps to the first real values instead of springing. */
		ready: boolean;
		/** 'I know this' on the open path's sheet (#210): the page records the skip in the attempt log. */
		onskip?: (target: SkipTarget) => void;
		/** For Settings, which opens over the tree: the flagged questions' paths and text. */
		curriculum: Curriculum;
		loadDeck: (deckId: string) => Promise<Deck | undefined>;
	} = $props();

	let box = $state({ w: 0, h: 0 });
	const screen = $derived<ScreenLayout>(box.w >= 1024 ? 'desktop' : box.w > box.h ? 'landscape' : 'portrait');

	// The header (#209): Search opens the list view, Review shows what is due. On a phone a notice is
	// a strip under the header, and the whole tree refits below it. `topH` is the header plus strip.
	let searchButton = $state<HTMLButtonElement>();
	const listOpen = $derived(ready && layer('list') !== undefined);
	const settingsOpen = $derived(ready && layer('settings') !== undefined);
	let settingsButton = $state<HTMLButtonElement>();
	let topH = $state(0);
	const noticeShown = $derived(signInNotice.failure !== null || noticeOpen());
	const covered = $derived(screen === 'portrait' && noticeShown ? topH : 0);
	const dueCount = $derived(status.snapshot.dueCount);
	const dueText = $derived(dueCount !== null && dueCount > 99 ? '99+' : String(dueCount));
	let camera = $state<TreeCamera>({ x: 0, y: 0, zoom: 0.36 });
	/** The path the pointer is on (or peeking): its prerequisites show as dashes. */
	let hover = $state<string | null>(null);
	/** A path the pointer rested on, shown as a ghost of its skills. */
	let peek = $state<string | null>(null);
	let moving = false;

	// The open path or branch. History can hold one that the learner's level no longer shows.
	const open = $derived(ready && layout.byKey.has(`path:${layer('path')?.id}`) ? layer('path')!.id : null);
	const branchOpen = $derived(ready && layout.byKey.has(`branch:${layer('branch')?.id}`) ? layer('branch')!.id : null);
	const openKey = $derived(open !== null ? `path:${open}` : branchOpen !== null ? `branch:${branchOpen}` : null);

	// The open path's sheet. A locked path opens its prerequisite on the tree (E) and stays one
	// bright node beside it; the ring marks the row the button acts on.
	const selectedRow = $derived(layer('path')?.row ?? null);
	const sheet = $derived(open ? pathSheet(view, open, selectedRow) : null);
	const treeOpen = $derived(sheet ? sheet.opens : open);
	const focus = $derived({ also: sheet?.needs ? open : null, ring: sheet?.ring ?? null });
	const scene = $derived(treeScene(layout, view, treeOpen, hover, { ...focus, peek }));
	// Labels ignore the dashes a hover adds and a peek's ghosts, so resting the pointer never moves them.
	const labelScene = $derived(treeScene(layout, view, treeOpen, null, focus));
	const bounds = $derived(treeBounds(layout));
	const homeZoomNow = $derived(homeZoom(screen, covered));
	// A zoom out that stretches past the whole tree is still the whole tree, so the title holds.
	const atHome = $derived(open === null && (isHome(camera, screen, covered) || camera.zoom < homeZoomNow - 1e-4));
	const buttons = $derived(layout.nodes.filter((node) => (node.kind === 'branch' || node.kind === 'path') && !node.planned));
	// Each piece of roadmap material with no drills yet is read once: a planned branch as a whole, or a
	// planned path inside a written branch.
	const planned = $derived(
		layout.nodes.filter((node) => node.planned && (node.kind === 'branch' || (node.kind === 'path' && !layout.byKey.get(`branch:${node.branchId}`)?.planned)))
	);
	const tree = $derived(routes(layout));
	const edgesByKey = $derived(new Map(layout.edges.map((edge) => [edgeKey(edge), edge])));
	/** Steps out from the radar: a branch 1, its first paths 2, and so on; a skill one past its path. */
	const depths = $derived.by(() => {
		const out = new Map<string, number>();
		for (const node of layout.nodes) {
			let depth = 0;
			for (let at: string | undefined = node.key; at && at !== 'radar'; at = tree.parent.get(at)?.from) depth++;
			out.set(node.key, depth);
		}
		return out;
	});

	let canvas: HTMLCanvasElement;
	let glowCanvas: HTMLCanvasElement;
	let backCanvas: HTMLCanvasElement;
	let minimap: HTMLCanvasElement;
	let map: HTMLElement;
	let measurer: HTMLSpanElement;
	let dimLayer: HTMLCanvasElement | null = null;
	let scale = 1;

	// ---------- camera ----------

	let stopFly: (() => void) | null = null;
	/** Where the running fly is headed. */
	let flyingTo: TreeCamera | null = null;
	/** Where a fly that a press stopped was headed. It goes on when the press lifts, unless it became a drag. */
	let cutFly: TreeCamera | null = null;
	/** A drag's momentum after release, in px a second. */
	let glide: { vx: number; vy: number } | null = null;
	/** A smooth wheel zoom: where it is headed (`raw` keeps counting past the limits), around `anchor`. */
	let zoomGoal: { raw: number; zoom: number; anchor: Point; at: number } | null = null;

	/** Ends a fly, glide or wheel zoom where it is, as a touch or a wheel does. */
	function stopFlying() {
		stopFly?.();
		stopFly = null;
		flyingTo = null;
		cutFly = null;
		glide = null;
		zoomGoal = null;
		moving = false;
	}

	/** The camera is at home, or on its way there: `covered` is the top chrome it was fitted below. */
	function restingAtHome(layoutNow: ScreenLayout, coveredNow: number): boolean {
		const heading = flyingTo ?? cutFly;
		return isHome(camera, layoutNow, coveredNow) || (heading !== null && isHome(heading, layoutNow, coveredNow));
	}

	/** Moves to `target`: a swooping fly with full effects, a cut with a short fade under Reduce effects. */
	function fly(target: TreeCamera) {
		stopFlying();
		if (effects.reduced) {
			camera = target;
			canvas.animate([{ opacity: 0 }, { opacity: 1 }], { duration: MOTION.duration.state, easing: MOTION.ease });
			settleSoon();
			return;
		}
		const path = swoop(camera, target, box);
		moving = true;
		flyingTo = target;
		stopFly = tween(
			path.ms,
			(t) => (camera = path.at(t)),
			() => {
				stopFly = null;
				flyingTo = null;
				moving = false;
				settleSoon();
			}
		);
	}

	/** After a drag, pinch, glide or wheel that stretched past the limits, the camera springs back. */
	function settleBack() {
		if (inLimits(camera, bounds, screen, covered)) settleSoon();
		else fly(clampCamera(camera, bounds, screen, covered));
	}

	/** Shows the whole tree, closing an open path or branch. */
	function goHome() {
		if (openKey === null) return fly(homeCamera(screen, covered));
		homeward = true;
		void closeLayer(open !== null ? 'path' : 'branch');
	}

	/** The path or branch open so far, by node key. */
	let shownKey: string | null = null;
	/** Where Back returns the camera from the open path or branch; none for the whole tree. */
	let before: TreeCamera | undefined;
	/** The open path or branch is closing to the whole tree. */
	let homeward = false;
	/** The page arrived with a path or branch open: the camera starts there instead of flying to it. */
	let arriving = false;
	let read = false;

	// Every way to open or close a path or branch ends here, Back and Forward included.
	$effect(() => {
		const key = openKey;
		if (!ready) return;
		untrack(() => {
			const first = !read;
			read = true;
			if (key === shownKey) return;
			const closed = shownKey;
			shownKey = key;
			framed = null;
			branchFramed = null;
			peek = null;
			if (key !== null) {
				arriving = first;
				before = (layer('path') ?? layer('branch'))?.from;
				// The panel renders first: its size decides the framing. Focus moves into it.
				focusPanel = open !== null;
				focusBranch = branchOpen !== null;
				// The branch's card is placed against the camera at rest on the branch, never the one before the fly.
				if (branchOpen !== null) settledCamera = null;
				return;
			}
			fly(before && !homeward ? clampCamera(before, bounds, screen, covered) : homeCamera(screen, covered));
			homeward = false;
			// The camera is on its way, so the node must not pull it back to itself.
			revealing = false;
			map.querySelector<HTMLElement>(`[data-key="${closed}"]`)?.focus();
			revealing = true;
		});
	});

	/** Moves to an opened path or branch, or starts there when the page arrived with it open. */
	function frame(target: TreeCamera) {
		if (!arriving) return fly(target);
		arriving = false;
		stopFlying();
		camera = target;
		settleSoon();
	}

	/** One zoom step, counted from where a running fly is headed, so quick presses add up. */
	function zoomBy(factor: number) {
		fly(zoomAt(flyingTo ?? camera, box, [box.w / 2, box.h / 2], factor, bounds, screen, covered));
	}

	const DOUBLE_TAP_MS = 400;
	/** When a node was last opened. */
	let openedAt = -DOUBLE_TAP_MS;

	function select(node: TreeNode) {
		if (openKey === node.key) goHome();
		else {
			openedAt = performance.now();
			const from = restingAtHome(screen, covered) ? undefined : clampCamera(flyingTo ?? cutFly ?? camera, bounds, screen, covered);
			void openLayer({ kind: node.kind === 'path' ? 'path' : 'branch', id: node.id, from });
		}
	}

	/** Where a card sits, rounded to whole px: equal keys mean the card did not move. */
	const rectKey = (rect: Rect | null) => (rect ? `${Math.round(rect.x)},${Math.round(rect.y)},${Math.round(rect.w)},${Math.round(rect.h)}` : '');

	// ---------- a tapped branch's bar or card (#208) ----------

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
		if (target) frame(target);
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
		if (target) frame(target);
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
	/** The drag's last positions, for its momentum on release. */
	let samples: { t: number; at: Point }[] = [];
	/** The cursor shows a closed hand while a drag pans. */
	let dragging = $state(false);
	/** A press on a node that has not moved yet: held long enough, it tugs the node instead of panning. */
	let hold: { id: number; key: string; at: Point; timer: ReturnType<typeof setTimeout> } | null = null;
	let tug: { key: string; from: Point; at: Point } | null = null;
	/** How long a press must rest on a node before a drag tugs it, in ms. */
	const TUG_HOLD = 280;

	function localPoint(event: PointerEvent | WheelEvent | MouseEvent): Point {
		const rect = map.getBoundingClientRect();
		return [event.clientX - rect.left, event.clientY - rect.top];
	}

	function cancelHold() {
		if (hold) clearTimeout(hold.timer);
		hold = null;
	}

	function onpointerdown(event: PointerEvent) {
		// A new press anywhere ends the last drag, so a tap on a control after a swipe still works.
		if (pointers.size === 0) {
			dragged = false;
			travel = 0;
		}
		if (event.button !== 0 || (event.target as Element).closest('.chrome')) return;
		const at = localPoint(event);
		pointers.set(event.pointerId, at);
		const heading = flyingTo ?? cutFly;
		stopFlying();
		cutFly = heading;
		samples = [{ t: event.timeStamp, at }];
		cancelHold();
		if (pointers.size === 2) {
			// A second finger turns a held node back into a pinch.
			tug = null;
			pinch = pinchOf();
		} else if (pointers.size === 1 && !effects.reduced) {
			const hit = hitAt(at);
			if (hit?.kind === 'node') {
				const id = event.pointerId;
				hold = { id, key: hit.key, at, timer: setTimeout(() => startTug(id), TUG_HOLD) };
			}
		}
	}

	function startTug(id: number) {
		if (!hold || hold.id !== id || dragged) return;
		tug = { key: hold.key, from: hold.at, at: pointers.get(id) ?? hold.at };
		try {
			map.setPointerCapture(id);
		} catch {
			// A pointer that already ended cannot be captured.
		}
		hold = null;
	}

	function pinchOf() {
		const [a, b] = [...pointers.values()] as [Point, Point];
		return { distance: Math.hypot(a[0] - b[0], a[1] - b[1]), mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as Point };
	}

	function onpointermove(event: PointerEvent) {
		if (event.pointerType !== 'touch') pointer = (event.target as Element).closest('.chrome') ? null : localPoint(event);
		const last = pointers.get(event.pointerId);
		if (!last) return;
		const at = localPoint(event);
		pointers.set(event.pointerId, at);
		if (tug) {
			tug.at = at;
			// Once the node has moved, letting go must not also press it; a slow click still does.
			if (Math.hypot(at[0] - tug.from[0], at[1] - tug.from[1]) > 4) dragged = true;
			return;
		}
		if (pointers.size >= 2 && pinch) {
			const next = pinchOf();
			let moved = stretchPan(camera, next.mid[0] - pinch.mid[0], next.mid[1] - pinch.mid[1], bounds, screen, covered);
			moved = stretchZoom(moved, box, next.mid, next.distance / Math.max(pinch.distance, 1), bounds, screen, covered);
			camera = moved;
			pinch = next;
			cutFly = null;
			dragged = true;
			moving = true;
			samples = [];
			return;
		}
		travel += Math.hypot(at[0] - last[0], at[1] - last[1]);
		// A press that moves less than a few px is a tap on whatever it started on.
		if (!dragged && travel < 6) return;
		cancelHold();
		if (!dragged) {
			try {
				map.setPointerCapture(event.pointerId);
			} catch {
				// A pointer that already ended cannot be captured; the drag still pans.
			}
			dragging = true;
		}
		cutFly = null;
		dragged = true;
		moving = true;
		camera = stretchPan(camera, at[0] - last[0], at[1] - last[1], bounds, screen, covered);
		samples.push({ t: event.timeStamp, at });
		while (samples.length > 2 && event.timeStamp - samples[0]!.t > 100) samples.shift();
	}

	/** The drag's speed as it was let go, in px a second; none if it had stopped first. */
	function releaseVelocity(now: number): { vx: number; vy: number } | null {
		const first = samples[0];
		const last = samples.at(-1);
		if (!first || !last || last === first || now - last.t > 60) return null;
		const seconds = Math.max(0.016, (last.t - first.t) / 1000);
		return { vx: (last.at[0] - first.at[0]) / seconds, vy: (last.at[1] - first.at[1]) / seconds };
	}

	function onpointerup(event: PointerEvent) {
		// A press on a control never started a gesture, so it ends none.
		if (!pointers.delete(event.pointerId)) return;
		cancelHold();
		// With a third finger still down, the pinch goes on from the two that are left.
		pinch = pointers.size >= 2 ? pinchOf() : null;
		if (pointers.size > 0) return;
		// Let go of a tugged node: the spring brings it home.
		tug = null;
		dragging = false;
		// A fly that began under the press (an opened path, a notice) or a wheel zoom settles by itself.
		if (stopFly || zoomGoal) return;
		const velocity = moving && event.type === 'pointerup' ? releaseVelocity(event.timeStamp) : null;
		moving = false;
		if (cutFly) fly(cutFly);
		else if (!effects.reduced && velocity && Math.hypot(velocity.vx, velocity.vy) > 120 && inLimits(camera, bounds, screen, covered)) {
			glide = { vx: Math.max(-4000, Math.min(4000, velocity.vx)), vy: Math.max(-4000, Math.min(4000, velocity.vy)) };
			moving = true;
		}
		// Also after a press that only stopped a glide: the map settles where it stopped.
		else settleBack();
	}

	/** The first click of a double click was on a node or a control, which may have moved or closed under the pointer since. */
	let pressedControl = false;

	// A drag that ends on a node must not also press it, and neither must the second click of a
	// double click: it would close what the first opened. Safari counts the second tap of a double tap
	// as a first click, so the time since a node opened tells there. A key press always counts.
	function onclickcapture(event: MouseEvent) {
		if (event.detail <= 1) pressedControl = (event.target as Element).closest('.chrome, .node') !== null;
		// A touch drag ends without a click, so the next one may be Enter on a control, which counts 0 clicks.
		const second = event.detail > 1 || performance.now() - openedAt < DOUBLE_TAP_MS;
		const swallow = event.detail > 0 && (dragged || (second && (event.target as Element).closest('.node')));
		dragged = false;
		if (swallow) {
			event.stopPropagation();
			event.preventDefault();
		}
	}

	/** A double click zooms in, centering the point clicked; with Shift it zooms out. */
	function ondblclick(event: MouseEvent) {
		if (pressedControl || (event.target as Element).closest('.chrome, .node')) return;
		const [x, y] = toWorld(camera, box, localPoint(event));
		const zoom = camera.zoom * (event.shiftKey ? 1 / DOUBLE_CLICK_ZOOM : DOUBLE_CLICK_ZOOM);
		fly(clampCamera({ x, y, zoom }, bounds, screen, covered));
	}

	/** A zoom target past the limits gives way, stretching at most `RUBBER.zoom` past them. */
	function softZoom(raw: number): number {
		const [low, high] = [homeZoomNow, MAX_ZOOM];
		if (raw < low) return low * Math.exp(-RUBBER.zoom * Math.tanh(Math.log(low / raw) / RUBBER.zoom));
		if (raw > high) return high * Math.exp(RUBBER.zoom * Math.tanh(Math.log(raw / high) / RUBBER.zoom));
		return raw;
	}

	// Every wheel event zooms around the pointer (Kyle, 2026-12-01): a mouse wheel, a trackpad
	// scroll and a trackpad pinch alike. Scrolling never pans; a drag does.
	function onwheel(event: WheelEvent) {
		if ((event.target as Element).closest('.chrome')) return;
		event.preventDefault();
		if (event.deltaY === 0) return;
		const at = localPoint(event);
		const factor = wheelZoomFactor(event.deltaY, event.deltaMode, event.ctrlKey);
		stopFly?.();
		stopFly = null;
		flyingTo = null;
		cutFly = null;
		glide = null;
		if (effects.reduced) {
			camera = zoomAt(camera, box, at, factor, bounds, screen, covered);
			settleSoon();
			return;
		}
		const raw = (zoomGoal?.raw ?? camera.zoom) * factor;
		zoomGoal = { raw, zoom: softZoom(raw), anchor: at, at: performance.now() };
		moving = true;
	}

	/** Moves the smooth wheel zoom and the drag's glide one frame. */
	function stepCamera(dt: number, now: number) {
		if (zoomGoal) {
			const goal = zoomGoal;
			const next = Math.exp(Math.log(camera.zoom) + (Math.log(goal.zoom) - Math.log(camera.zoom)) * (1 - Math.exp(-dt * 16)));
			const done = Math.abs(Math.log(goal.zoom / next)) < 0.002;
			const zoom = done ? goal.zoom : next;
			const [wx, wy] = toWorld(camera, box, goal.anchor);
			const x = wx - (goal.anchor[0] - box.w / 2) / zoom;
			const y = wy - (goal.anchor[1] - box.h / 2) / zoom;
			camera = { x: Math.min(bounds.maxX, Math.max(bounds.minX, x)), y: Math.min(bounds.maxY, Math.max(bounds.minY, y)), zoom };
			if (done) {
				const limit = Math.min(MAX_ZOOM, Math.max(homeZoomNow, goal.zoom));
				// Past a limit, it springs back once the wheel stops.
				if (Math.abs(limit - goal.zoom) > 1e-6) {
					if (now - goal.at > 90) zoomGoal = { raw: limit, zoom: limit, anchor: goal.anchor, at: now };
				} else {
					zoomGoal = null;
					moving = false;
					settleSoon();
				}
			}
		}
		if (glide) {
			camera = stretchPan(camera, glide.vx * dt, glide.vy * dt, bounds, screen, covered);
			const over = overshoot(camera, bounds, screen, covered);
			// Friction, and much more of it past a limit, so the tree bumps and comes back.
			glide.vx *= Math.exp(-dt * (over.x !== 0 ? 24 : 4.5));
			glide.vy *= Math.exp(-dt * (over.y !== 0 ? 24 : 4.5));
			if (Math.hypot(glide.vx, glide.vy) < 18) {
				glide = null;
				moving = false;
				settleBack();
			}
		}
	}

	// Escape closes an open path wherever focus is, even before focus has moved into its panel.
	function onwindowkeydown(event: KeyboardEvent) {
		if (event.key !== 'Escape' || openKey === null || event.defaultPrevented) return;
		// Escape in the list view or another dialog closes that, not the panel under it.
		if (listOpen || (event.target instanceof Element && event.target.closest('dialog[open]'))) return;
		event.preventDefault();
		goHome();
	}

	function onkeydown(event: KeyboardEvent) {
		if ((event.key === '+' || event.key === '=') && !event.metaKey && !event.ctrlKey) {
			zoomBy(ZOOM_STEP);
		} else if (event.key === '-' && !event.metaKey && !event.ctrlKey) {
			zoomBy(1 / ZOOM_STEP);
		}
	}

	// A node reached by keyboard comes into view, and lights as the pointer would light it.
	let revealing = true;
	let focusKey: string | null = null;
	function onfocusnode(node: TreeNode, event: FocusEvent) {
		if (!(event.target as Element).matches(':focus-visible')) return;
		focusKey = node.key;
		if (!revealing) return;
		const [x, y] = toScreen(camera, box, [node.x, node.y]);
		const margin = 80;
		// Not under the header, or the strip below it on a phone.
		const top = Math.max(margin, topH + 16);
		// Not under the branch bar, on a phone.
		const bottom = box.h - margin - (branchOpen !== null && branchMode === 'bar' ? branchSize.h : 0);
		if (x < margin || y < top || x > box.w - margin || y > bottom) fly({ x: node.x, y: node.y, zoom: camera.zoom });
	}

	// ---------- the minimap ----------

	const MINIMAP_INSET = { portrait: 10, landscape: 6, desktop: 10 } as const;
	const minimapSize = $derived(screen === 'landscape' ? 56 : 96);
	/** A press on the minimap: dragging it pans the tree, keeping the view box under the pointer as grabbed. */
	let minimapPress: { id: number; at: Point; grab: Point; moved: boolean } | null = null;
	let minimapDragged = false;

	function minimapGeometry() {
		const size = minimapSize - 2;
		return { size, fit: minimapFit(bounds, size, MINIMAP_INSET[screen] - 1) };
	}

	function minimapPoint(event: PointerEvent | MouseEvent): Point {
		const rect = minimap.getBoundingClientRect();
		return [event.clientX - rect.left, event.clientY - rect.top];
	}

	function onminimapdown(event: PointerEvent) {
		if (event.button !== 0) return;
		const { size, fit } = minimapGeometry();
		const [wx, wy] = minimapToWorld(fit, size, minimapPoint(event));
		minimapPress = { id: event.pointerId, at: [event.clientX, event.clientY], grab: [camera.x - wx, camera.y - wy], moved: false };
		minimapDragged = false;
	}

	function onminimapmove(event: PointerEvent) {
		const press = minimapPress;
		if (!press || press.id !== event.pointerId) return;
		if (!press.moved && Math.hypot(event.clientX - press.at[0], event.clientY - press.at[1]) < 3) return;
		if (!press.moved) {
			press.moved = true;
			stopFlying();
			(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
		}
		const { size, fit } = minimapGeometry();
		const [wx, wy] = minimapToWorld(fit, size, minimapPoint(event));
		// Inside the view box, the box stays where it was grabbed; outside it, the box centers on the pointer.
		camera = clampCamera({ x: wx + press.grab[0], y: wy + press.grab[1], zoom: camera.zoom }, bounds, screen, covered);
		moving = true;
	}

	function onminimapup(event: PointerEvent) {
		if (!minimapPress || minimapPress.id !== event.pointerId) return;
		minimapDragged = minimapPress.moved;
		minimapPress = null;
		if (minimapDragged) {
			moving = false;
			settleSoon();
		}
	}

	/**
	 * A click flies the view to the spot clicked. A click inside the view box (where the learner
	 * already is), or Enter or Space on the button, shows the whole tree.
	 */
	function onminimapclick(event: MouseEvent) {
		if (minimapDragged) {
			minimapDragged = false;
			return;
		}
		if (event.detail === 0 || openKey !== null) return goHome();
		const { size, fit } = minimapGeometry();
		const at = minimapPoint(event);
		const box_ = minimapView(fit, size, camera, box);
		if (at[0] >= box_.x && at[0] <= box_.x + box_.w && at[1] >= box_.y && at[1] <= box_.y + box_.h) return goHome();
		const [x, y] = minimapToWorld(fit, size, at);
		fly(clampCamera({ x, y, zoom: camera.zoom }, bounds, screen, covered));
	}

	// ---------- labels ----------

	let fontsReady = $state(false);
	const sizes = new Map<string, { w: number; h: number }>();
	/** Each label's motion, branches first. */
	let labelMotion = new Map<string, LabelMotion>();
	/** The labels in the page: shown, gliding, or fading out. */
	let labelItems = $state<{ key: string; place: Placement }[]>([]);
	const labelEls = new Map<string, HTMLElement>();
	/** What was last written to each label's style. */
	const written = new WeakMap<HTMLElement, string>();
	/** The camera the labels were solved at, and each labeled node's radius then. */
	let labelCamera = $state<TreeCamera | null>(null);
	let solvedRadius = new Map<string, number>();
	/** True while the camera is at another zoom than the labels were solved at (the next settle re-solves). */
	const labelsStale = $derived(!labelCamera || Math.abs(Math.log(camera.zoom / labelCamera.zoom)) > 0.01);
	const isBranchKey = (key: string) => key.startsWith('branch:');

	function measure(key: string, form: TreeLabelForm) {
		const id = `${key}|${TREE_LABEL_FORMS.indexOf(form)}`;
		const known = sizes.get(id);
		if (known) return known;
		measurer.textContent = layout.byKey.get(key)?.title ?? '';
		// classList, not className: the scoped style class must stay on the element.
		measurer.classList.toggle('wrap', form.wrap !== null);
		measurer.classList.toggle('small', form.small);
		measurer.classList.toggle('branch', isBranchKey(key));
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
		const placed = placeTreeLabels({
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
		// Branches first: while zooming, a label that crowds a branch's gives way.
		const ordered = new Map([...placed].sort(([a], [b]) => Number(isBranchKey(b)) - Number(isBranchKey(a))));
		labelMotion = solveInto(labelMotion, ordered, (key) => {
			const node = layout.byKey.get(key);
			return node ? toScreen(camera, box, [node.x, node.y]) : null;
		});
		solvedRadius = new Map(labelScene.nodes.map((one) => [one.node.key, nodeRadius(one, camera.zoom)]));
		labelCamera = { ...camera };
		labelItems = [...labelMotion.values()].map(({ key, place }) => ({ key, place }));
		labelsDirty = true;
		// Under Reduce effects the labels jump to their spots now, before the page can be read.
		stepLabelsNow(0);
	}

	/** Registers a label's element, placed where its motion says before it first paints. */
	function labelElement(element: HTMLElement, key: string) {
		labelEls.set(key, element);
		const label = labelMotion.get(key);
		if (label) {
			element.style.transform = `translate3d(${label.rect.x}px, ${label.rect.y}px, 0)`;
			element.style.opacity = String(label.opacity);
		}
		return { destroy: () => labelEls.get(key) === element && labelEls.delete(key) };
	}

	let settleTimer: ReturnType<typeof setTimeout> | undefined;
	function settleSoon() {
		clearTimeout(settleTimer);
		settleTimer = setTimeout(() => {
			if (pointers.size > 0 || stopFly || glide || zoomGoal || minimapPress?.moved) return;
			// At rest: the glow is rebuilt at the new zoom, and labels are placed.
			moving = false;
			dirty = true;
			settledCamera = { ...camera };
			welcomeBranch();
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

	// ---------- the living tree: hover, motion and effects ----------

	const motion = new TreeMotion();
	const paintMotion: PaintMotion = { pose: (key) => motion.pose(key), lift: (key) => motion.lift(key), trunkFrom: { alpha: AXIS.alpha, lit: AXIS.litAlpha } };
	/** The pointer over the tree (a mouse or pen), in px; null when it is off it or over a control. */
	let pointer: Point | null = null;
	let hoverTarget: HoverTarget | null = null;
	/** The pointer light's strength, easing in and out as the pointer arrives and leaves. */
	let pointerLight = 0;
	let peekTimer: ReturnType<typeof setTimeout> | undefined;
	let peekCandidate: string | null = null;
	/** How long the pointer rests on a path before its skills peek, in ms, and the zoom from which skills are large enough to read. */
	const PEEK_AFTER = 450;
	const PEEK_ZOOM = 1;
	/** Each frame's nodes as drawn, for hit tests and labels. */
	let drawnNodes: { key: string; x: number; y: number; r: number; scene: SceneNode; clickable: boolean }[] = [];
	const fx = new TreeEffects();
	let labelsDirty = true;

	/** The ambient effects run with full effects only. */
	const ambient = () => !effects.reduced;

	/** What is under a point, for a press (tug) or the pointer (hover). */
	function hitAt(at: Point): HoverTarget | null {
		if (box.w === 0) return null;
		const [cx, cy] = toScreen(camera, box, [0, 0]);
		const hit: HitScene = {
			nodes: drawnNodes.map((one) => ({ key: one.key, x: one.x, y: one.y, r: one.clickable ? Math.max(12, one.r + 4) : one.r + 5 })),
			labels: [...labelMotion.values()].filter((label) => label.opacity > 0.5).map((label) => ({ key: label.key, ...label.rect })),
			edges: scene.edges.map((edge) => ({ key: edgeKey(edge.edge), points: edgeNow(edge.edge, camera, box, scene.trunkFromCenter, paintMotion) })),
			radar: scene.radar.length > 0 ? { x: cx, y: cy, r: RADAR_RADIUS * camera.zoom, axes: scene.radar } : null
		};
		return hitTest(hit, at);
	}

	/** Routes for the effects' lights: out from the radar's center, where a light starts, along the tree as drawn now. */
	const world: EffectsWorld = {
		routeTo(key) {
			const out: string[] = [];
			for (let at: string | undefined = key; at && at !== 'radar'; ) {
				const edge = tree.parent.get(at);
				if (!edge) break;
				out.unshift(edgeKey(edge));
				at = edge.from;
			}
			return out;
		},
		line(route) {
			const line: Point[] = [];
			for (const key of route) {
				const edge = edgesByKey.get(key);
				if (!edge) continue;
				const points = edgeNow(edge, camera, box, true, paintMotion);
				line.push(...(points.length === 4 ? sampleEdge(points) : points));
			}
			return line;
		}
	};

	/** Which branch's region the camera looks at: the nearest branch by angle, once it is zoomed past the whole tree. */
	function regionBranch(): string | null {
		const distance = Math.hypot(camera.x, camera.y);
		if (camera.zoom < homeZoomNow * 1.25 || distance < BRANCH_DISTANCE * 0.45) return null;
		const angle = Math.atan2(camera.y, camera.x);
		const apart = (dir: number) => Math.abs(Math.atan2(Math.sin(angle - dir), Math.cos(angle - dir)));
		const branches = layout.nodes.filter((node) => node.kind === 'branch');
		return branches.length ? branches.reduce((best, node) => (apart(node.dir) < apart(best.dir) ? node : best)).id : null;
	}

	/** At rest inside a branch for the first time on this map, its paths light one after another. */
	function welcomeBranch() {
		if (!ambient() || camera.zoom < PATH_LABEL_ZOOM || open !== null) return;
		const branchId = regionBranch();
		if (!branchId || fx.welcomed(branchId)) return;
		const nodes = labelScene.nodes
			// A locked path stays dark: lighting it would look like an invitation.
			.filter((one) => one.node.branchId === branchId && (one.node.kind === 'path' || one.node.kind === 'branch') && one.state !== 'locked')
			.map((one) => {
				const edge = tree.parent.get(one.node.key);
				return { key: one.node.key, depth: (depths.get(one.node.key) ?? 1) - 1, edge: edge ? edgeKey(edge) : null };
			});
		fx.welcome(branchId, performance.now() / 1000, nodes);
	}

	/** Lift targets now: what the pointer (or keyboard focus) is on, the welcome, and burst flashes. */
	function liftsNow(time: number): Map<string, number> {
		const target = hoverTarget ?? (focusKey ? { kind: 'node' as const, key: focusKey } : null);
		const lit = litBy(target, tree);
		fx.raise(lit, time);
		return lit;
	}

	/** Follows what the pointer is on: the scene's hover dashes, and the peek after a rest on a path. */
	function followHover(target: HoverTarget | null) {
		hoverTarget = target;
		const node = target?.kind === 'node' ? layout.byKey.get(target.key) : undefined;
		const onPath = node?.kind === 'path' && !node.planned ? node.id : null;
		// The peeked path's ghosts count as the path, so the pointer can wander over them.
		const onGhost = peek !== null && node !== undefined && node.pathId === peek ? peek : null;
		const path = onPath ?? onGhost;
		if (hover !== path) hover = path;
		if (path === null || open !== null || camera.zoom < PEEK_ZOOM) {
			clearTimeout(peekTimer);
			peekCandidate = null;
			if (peek !== null) peek = null;
		} else if (path !== peekCandidate && path !== peek) {
			clearTimeout(peekTimer);
			peekCandidate = path;
			peekTimer = setTimeout(() => {
				if (peekCandidate === path && open === null) peek = path;
			}, PEEK_AFTER);
		}
	}

	/** Steps the living tree one frame. Returns whether it still moves. */
	function stepLife(dt: number, time: number): boolean {
		const reduced = effects.reduced;
		const [cx, cy] = toScreen(camera, box, [0, 0]);
		const input: MotionNode[] = scene.nodes.map((one) => {
			const [x, y] = toScreen(camera, box, [one.node.x, one.node.y]);
			const parent = tree.parent.get(one.node.key)?.from ?? null;
			return { key: one.node.key, kind: one.node.kind, x, y, parent: parent === 'radar' ? null : parent, from: [cx, cy], depth: depths.get(one.node.key) ?? 1 };
		});
		const lit = liftsNow(time);
		const moved = motion.step(dt, {
			nodes: input,
			// A held node stays the one that grows, wherever the pointer drags it.
			hover: tug?.key ?? (hoverTarget?.kind === 'node' ? hoverTarget.key : null),
			lit,
			time,
			sway: reduced ? 0 : 3 * effects.factor,
			reduced,
			intro: !grown && !reduced,
			tug: tug ? { key: tug.key, dx: tug.at[0] - tug.from[0], dy: tug.at[1] - tug.from[1] } : null
		});
		if (input.length > 0) grown = true;
		drawnNodes = scene.nodes.map((one, index) => {
			const pose = motion.pose(one.node.key);
			const clickable = (one.node.kind === 'branch' || one.node.kind === 'path') && !one.node.planned && one.opacity === undefined;
			return { key: one.node.key, x: input[index]!.x + pose.dx, y: input[index]!.y + pose.dy, r: nodeRadius(one, camera.zoom) * pose.scale, scene: one, clickable };
		});
		if (pointer) followHover(hitAt(pointer));
		else if (hoverTarget) followHover(null);
		const goal = pointer && !reduced ? 1 : 0;
		pointerLight += (goal - pointerLight) * (1 - Math.exp(-dt * 8));
		if (Math.abs(goal - pointerLight) < 0.01) pointerLight = goal;
		return moved || pointerLight !== goal;
	}

	/** Moves the labels one frame and writes them to the page. Returns whether they still move. */
	function stepLabelsNow(dt: number): boolean {
		if (!labelCamera) return false;
		const zooming = labelsStale;
		const byKey = new Map(drawnNodes.map((one) => [one.key, one]));
		const { gone, moving: still } = stepLabels(labelMotion, {
			dt,
			anchor: (key) => {
				const one = byKey.get(key);
				if (!one) return null;
				return { x: one.x, y: one.y, r: one.r, solvedR: solvedRadius.get(key) ?? one.r, reveal: motion.pose(key).reveal };
			},
			zooming,
			nodes: drawnNodes,
			reduced: effects.reduced
		});
		for (const label of labelMotion.values()) {
			const element = labelEls.get(label.key);
			if (!element) continue;
			// Written only when changed: the browser rewrites the strings it is given, so compare our own.
			const style = `${label.rect.x.toFixed(1)},${label.rect.y.toFixed(1)},${label.opacity.toFixed(3)}`;
			if (written.get(element) !== style) {
				written.set(element, style);
				element.style.transform = `translate3d(${label.rect.x.toFixed(1)}px, ${label.rect.y.toFixed(1)}px, 0)`;
				element.style.opacity = label.opacity.toFixed(3);
			}
			element.classList.toggle('lit', motion.lift(label.key) > 0.5);
		}
		if (gone.length > 0) labelItems = labelItems.filter((item) => labelMotion.has(item.key));
		return still;
	}

	/** Where flowing light runs: out to paths with progress, or along the trunks when there is none yet. */
	function flowEnds() {
		const lit = scene.nodes.filter((one) => one.node.kind === 'path' && !one.dimmed && one.opacity === undefined && ['practicing', 'mastered', 'skipped', 'passed'].includes(one.state));
		const ends = lit.length > 0 ? lit : scene.nodes.filter((one) => one.node.kind === 'branch' && !one.node.planned && !one.dimmed);
		return ends.map((one) => ({ key: one.node.key, branchId: one.node.branchId }));
	}

	// ---------- the mastery burst ----------

	/** Paths with a skill mastered, and mastered paths, from the learner's tree. */
	function masteredPaths(): Set<string> {
		const keys = new Set<string>();
		for (const branch of view.branches) {
			for (const path of branch.paths) {
				const skills = [...path.main, ...path.forks.flatMap((fork) => fork.skills)];
				for (const skill of skills) if (skill.state === 'mastered') keys.add(`skill:${skill.id}`);
			}
		}
		for (const one of labelScene.nodes) if (one.node.kind === 'path' && one.state === 'mastered') keys.add(one.node.key);
		return keys;
	}

	// Anything mastered since the tree was last shown in this visit sends a burst into the radar.
	$effect(() => {
		if (!ready) return;
		void view;
		untrack(() => {
			const now = masteredPaths();
			const before = lastMastered;
			lastMastered = now;
			if (!before || effects.reduced) return;
			const paths = new Set<string>();
			for (const key of now) {
				if (before.has(key)) continue;
				const node = layout.byKey.get(key);
				if (node?.pathId) paths.add(`path:${node.pathId}`);
			}
			const ends = [...paths].flatMap((key) => {
				const node = layout.byKey.get(key);
				return node ? [{ key, branchId: node.branchId }] : [];
			});
			// After the tree has grown in.
			fx.burst(ends, performance.now() / 1000 + 0.7, world);
		});
	});

	// ---------- drawing ----------

	const springs = new Map<string, Spring>();
	let snapped = false;
	let fadeFrom: { vertices: RadarVertex[]; at: number } | null = null;
	let glowCache: { key: string; radius: number; layer: ReturnType<typeof glowLayer> } | null = null;
	let dirty = true;
	let minimapDirty = true;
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
		minimapDirty = true;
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

	/** Clear space between a label and an axis that runs under it, in px. */
	const AXIS_GAP = 3;

	/** The pointer as a light on the radar: where it leans its shine. */
	const radarLight = (): Point | null => (pointer && pointerLight > 0.05 ? pointer : null);

	function draw(now: number) {
		const g = canvas.getContext('2d');
		if (!g || box.w === 0) return;
		g.setTransform(1, 0, 0, 1, 0, 0);
		g.clearRect(0, 0, canvas.width, canvas.height);
		g.setTransform(scale, 0, 0, scale, 0, 0);
		const [cx, cy] = toScreen(camera, box, [0, 0]);
		const radius = RADAR_RADIUS * camera.zoom;
		const vertices = radarNow();
		const axisLift = (branchId: string) => motion.lift(axisKey(branchId));
		drawAxes(g, cx, cy, radius, vertices, axisLift);
		// Axes are not obstacles to the label solver (a near-empty radar's axes reach almost to its
		// center, and would leave some branch labels no spot). They break around labels instead:
		// nothing else is drawn on this canvas yet, so this clears only axis pixels.
		for (const label of labelMotion.values()) {
			if (label.opacity < 0.05) continue;
			const { x, y, w, h } = label.rect;
			g.clearRect(x - AXIS_GAP, y - AXIS_GAP, w + 2 * AXIS_GAP, h + 2 * AXIS_GAP);
		}

		const fade = fadeFrom ? Math.min(1, (now - fadeFrom.at) / MOTION.duration.morph) : 1;
		drawGlow(now, vertices, radius, fade);
		if (fadeFrom && fade < 1) drawRadar(g, cx, cy, radius, fadeFrom.vertices, 1 - fade, axisLift);
		drawRadar(g, cx, cy, radius, vertices, fade, axisLift, radarLight());
		if (fade >= 1) fadeFrom = null;

		paintTree(g, dimLayer, scene, camera, box, scale, paintMotion);
		if (ambient()) fx.drawFront(g, now / 1000, world, (branchId) => {
			const corner = vertices.find((vertex) => vertex.branchId === branchId);
			return corner ? [cx + Math.cos(corner.angle) * corner.r, cy + Math.sin(corner.angle) * corner.r] : null;
		});
		if (pointer) drawPointerLight(g, pointer, pointerLight);
		if (minimapDirty) {
			minimapDirty = false;
			drawMinimap();
		}
	}

	/** Motes and the location tint, behind everything. */
	function drawBack(time: number) {
		const g = backCanvas?.getContext('2d');
		if (!g) return;
		g.setTransform(1, 0, 0, 1, 0, 0);
		g.clearRect(0, 0, backCanvas.width, backCanvas.height);
		if (!ambient()) return;
		g.setTransform(scale, 0, 0, scale, 0, 0);
		fx.drawBack(g, box, camera, homeZoomNow, time, effects.factor * 2);
	}

	/**
	 * The radar's glow, on its own canvas under the tree so its slow breath redraws only itself. The
	 * blurred bitmap is rebuilt when progress changes or the camera settles on a new zoom; while the
	 * camera moves it is scaled. It never moves off the radar: its shape is cut out of it, and a
	 * shifted cut leaves a dark band beside the radar. The shine leans toward the pointer instead.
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

	function drawMinimap() {
		const g = minimap?.getContext('2d');
		if (!g) return;
		// The canvas sits inside the button's 1px border.
		const { size, fit } = minimapGeometry();
		g.setTransform(1, 0, 0, 1, 0, 0);
		g.clearRect(0, 0, minimap.width, minimap.height);
		g.setTransform(scale, 0, 0, scale, 0, 0);
		paintMinimap(g, scene, fit, size);
		// The part of the tree on screen, clipped to the minimap's inside.
		const { x, y, w, h } = minimapView(fit, size, camera, box);
		const edge = 5;
		const [x0, y0] = [Math.max(edge, x), Math.max(edge, y)];
		const [x1, y1] = [Math.min(size - edge, x + w), Math.min(size - edge, y + h)];
		g.strokeStyle = hexA(ROLE['text-primary'], 0.7);
		g.lineWidth = 1;
		if (x1 > x0 && y1 > y0) g.strokeRect(x0 + 0.5, y0 + 0.5, x1 - x0 - 1, y1 - y0 - 1);
	}

	function resizeCanvases() {
		scale = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
		for (const target of [canvas, glowCanvas, backCanvas, dimLayer]) {
			if (!target) continue;
			target.width = Math.round(box.w * scale);
			target.height = Math.round(box.h * scale);
		}
		if (minimap) minimap.width = minimap.height = Math.round((minimapSize - 2) * scale);
		dirty = true;
		minimapDirty = true;
	}

	$effect(() => {
		void box.w;
		void box.h;
		void minimapSize;
		// The window can move to a sharper or a softer screen at the same size.
		void devicePixelRatio.current;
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
			void Promise.all(['500 12px', '500 11px', '700 12px', '700 11px'].map((font) => fonts.load(`${font} ${family}`))).then(onfonts, onfonts);
			fonts.addEventListener('loadingdone', onfonts);
		} else fontsReady = true;
		map.addEventListener('wheel', onwheel, { passive: false });
		let frame = 0;
		let last = performance.now();
		let wasAlive = false;
		const loop = (now: number) => {
			const dt = Math.min(1 / 30, (now - last) / 1000);
			const time = now / 1000;
			last = now;
			// A phone's list or Settings covers the whole map: nothing to step or draw until it closes.
			if (box.w > 0 && !(screen === 'portrait' && (listOpen || settingsOpen))) {
				stepCamera(dt, now);
				let springing = false;
				for (const spring of springs.values()) springing = spring.step(dt) || springing;
				const alive = stepLife(dt, time);
				const labelsMoving = stepLabelsNow(dt) || labelsDirty;
				labelsDirty = false;
				let effectsOn = false;
				if (ambient()) {
					fx.flow(time, flowEnds(), world);
					fx.step(dt, regionBranch());
					// The motes and the sway move every frame.
					effectsOn = true;
					drawBack(time);
				} else if (wasAlive) {
					// Reduce effects turned on: whatever was running or queued ends now, not when it would have.
					fx.stop();
					drawBack(time);
				}
				wasAlive = ambient();
				effectsOn ||= fx.running;
				if (dirty || springing || fadeFrom || alive || labelsMoving || effectsOn) {
					dirty = false;
					lastBreath = now;
					draw(now);
				} else if (!effects.reduced && now - lastBreath > 50) {
					// The glow breathes on a slow loop: redraw only it, about 20 times a second.
					lastBreath = now;
					drawGlow(now, radarNow(), RADAR_RADIUS * camera.zoom);
				}
			}
			frame = requestAnimationFrame(loop);
		};
		frame = requestAnimationFrame(loop);
		return () => {
			disposed = true;
			cancelAnimationFrame(frame);
			stopFlying();
			cancelHold();
			clearTimeout(settleTimer);
			clearTimeout(peekTimer);
			map.removeEventListener('wheel', onwheel);
			fonts?.removeEventListener('loadingdone', onfonts);
		};
	});

	const nodeAt = (node: TreeNode) => toScreen(camera, box, [node.x, node.y]);
	const hitSize = (node: TreeNode) => Math.max(24, screenRadius(node.kind, camera.zoom) * 2 + 8);
	const zoomedIn = $derived(camera.zoom >= MAX_ZOOM - 1e-6);
	const zoomedOut = $derived(camera.zoom <= homeZoomNow + 1e-6);
</script>


<svelte:window onkeydown={onwindowkeydown} />

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<section
	class="map {screen}"
	class:opened={open !== null}
	class:branched={branchOpen !== null}
	class:dragging
	aria-label="Mastery tree"
	bind:this={map}
	bind:clientWidth={box.w}
	bind:clientHeight={box.h}
	{onpointerdown}
	{onpointermove}
	{onpointerup}
	onpointercancel={onpointerup}
	onpointerleave={() => (pointer = null)}
	{onclickcapture}
	{ondblclick}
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
			<button type="button" class="control chrome" bind:this={searchButton} aria-label="Search" title="Search paths and skills" aria-haspopup="dialog" onclick={() => void openLayer({ kind: 'list' })}>
				<Icon name="search" />
			</button>
			{#if dueCount === null}
				<!-- Not read yet (the prerendered page, before hydration): no count and no 'nothing due', in
				     the nothing-due footprint. It still leads to Review, which sends an empty one home. -->
				<a class="control review chrome" href={resolve('/review')} aria-label="Review" title="Review what is due">
					<Icon name="cards" />
				</a>
			{:else if dueCount > 0}
				<a class="control review chrome" href={resolve('/review')} aria-label="Review, {dueText} due" title="Review what is due">
					<Icon name="cards" /><span class="count">{dueText}</span>
				</a>
			{:else}
				<button type="button" class="control review chrome" aria-label="Review, nothing due" title="Nothing is due for review" disabled>
					<Icon name="cards" />
				</button>
			{/if}
		</div>
		{#if screen === 'portrait'}
			<div class="slot strip chrome" data-chrome={noticeShown ? '' : undefined}><HomeNotices onclosed={() => searchButton?.focus()} /></div>
		{/if}
	</div>

	<canvas class="layer back" bind:this={backCanvas} aria-hidden="true"></canvas>
	<canvas class="layer glow" bind:this={glowCanvas} aria-hidden="true"></canvas>
	<canvas class="layer tree" bind:this={canvas} aria-hidden="true"></canvas>

	<!-- `stale` while the camera is at another zoom than the labels were solved at; each label's spot
	     and opacity are written every frame by the motion. -->
	<div class="labels" class:stale={labelsStale} aria-hidden="true">
		{#each labelItems as { key, place } (key)}
			{@const node = layout.byKey.get(key)}
			<span
				class="label"
				class:wrap={place.wrap !== null}
				class:small={place.small}
				class:branch={isBranchKey(key)}
				use:labelElement={key}
				style:width="{place.w}px"
				style:text-align={ALIGN[place.side]}
				style:color={branchColor(node?.branchId ?? '')}>{node?.title}</span
			>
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
				onblur={() => focusKey === node.key && (focusKey = null)}
			></button>
		{/each}
		{#each planned as node (node.key)}
			{@const [x, y] = nodeAt(node)}
			{@const size = hitSize(node)}
			<span
				class="planned"
				role="img"
				aria-label="{node.title}, not written yet"
				style:width="{size}px"
				style:height="{size}px"
				style:transform="translate({x - size / 2}px, {y - size / 2}px)"
			></span>
		{/each}
	</div>

	<!-- Labels keep out of the title only while it shows. -->
	<h1 class="title" tabindex="-1" class:hidden={!atHome} data-chrome={atHome ? '' : undefined}>{APP_NAME}</h1>

	<button
		type="button"
		class="chrome control minimap"
		data-chrome
		aria-label="Show the whole tree"
		title="Show the whole tree"
		onpointerdown={onminimapdown}
		onpointermove={onminimapmove}
		onpointerup={onminimapup}
		onpointercancel={onminimapup}
		onclick={onminimapclick}
	>
		<canvas bind:this={minimap} style:width="{minimapSize - 2}px" style:height="{minimapSize - 2}px" aria-hidden="true"></canvas>
	</button>

	<div class="chrome stack" data-chrome>
		<button type="button" class="control" aria-label="Zoom in" title="Zoom in" disabled={zoomedIn} onclick={() => zoomBy(ZOOM_STEP)}><Icon name="plus" /></button>
		<button type="button" class="control" aria-label="Zoom out" title="Zoom out" disabled={zoomedOut} onclick={() => zoomBy(1 / ZOOM_STEP)}><Icon name="minus" /></button>
		<button type="button" class="control" bind:this={settingsButton} aria-label="Settings" title="Open settings" aria-haspopup="dialog" onclick={() => void openLayer({ kind: 'settings' })}><Icon name="settings" /></button>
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
				onclose={goHome}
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
				onclose={goHome}
				onselect={(key) => void selectRow(key)}
				{onskip}
			/>
		</div>
	{/if}
</section>

<!-- Outside the map: its pointer and wheel handlers would pan the tree behind the list. -->
<ListView tree={view} opener={searchButton} bind:open={() => listOpen, (value) => void (value || closeLayer('list'))} />
<SettingsView {curriculum} {loadDeck} opener={settingsButton} bind:open={() => settingsOpen, (value) => void (value || closeLayer('settings'))} />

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
		/* The whole canvas can be grabbed and panned; nodes and controls show their own cursor. */
		cursor: grab;
	}

	.map.dragging,
	.map.dragging .node {
		cursor: grabbing;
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
	}

	/* Caption 12/16 Medium in the branch hue; the 11px form only where nothing else fits. Each label's
	   spot and opacity come from its motion, every frame; it starts hidden until the first. */
	.label {
		position: absolute;
		left: 0;
		top: 0;
		font-size: 12px;
		line-height: 16px;
		font-weight: 500;
		letter-spacing: 0;
		white-space: nowrap;
		opacity: 0;
		will-change: transform, opacity;
		transition: text-shadow var(--dur-state) var(--ease);
	}

	/* A branch's name is bolder than its paths' and skills' (Kyle, 2026-12-01). */
	.label.branch {
		font-weight: 700;
	}

	/* The label of the node the pointer is on glows in its own hue. */
	.label.lit {
		text-shadow: 0 0 10px currentColor;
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
		opacity: 1;
		will-change: auto;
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
		/* Review is a link while something is due. */
		text-decoration: none;
		cursor: pointer;
		transition:
			background-color var(--dur-state) var(--ease),
			border-color var(--dur-state) var(--ease);
	}

	/* Hover and pressed follow the secondary button: Dusk on hover, Twilight and the strong border on press. */
	@media (hover: hover) {
		.control:hover:not(:disabled) {
			background: var(--color-surface-hover);
			border-color: var(--color-border-strong);
		}
	}

	.control:active:not(:disabled) {
		background: var(--neutral-twilight);
		border-color: var(--color-border-strong);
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
