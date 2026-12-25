/**
 * The tree's camera (#206): where it rests at home, how a zoom keeps the point under the pointer
 * still, how far it may pan and zoom, and where opening a path or a branch takes it. Pure; the map
 * component animates between the cameras these return.
 *
 * Tree home log (text 9737): the whole tree sits at zoom 0.36 on phone and landscape, running off
 * the screen edges, and 0.38 on desktop, with the radar centered. A path opens at `PATH_ZOOM`.
 * A branch opens at or above the path-label zoom, so every path in view is labeled.
 */
import type { Size } from './labelPlacement';
import type { TreeCamera } from './treeLabels';
import { PATH_LABEL_ZOOM } from './treeLabels';
import { HOME_ZOOM, PATH_ZOOM, screenRadius, type Point, type TreeLayout } from './treeLayout';

export type ScreenLayout = 'portrait' | 'landscape' | 'desktop';

/** The whole tree fits at 0.38 on a 1440x900 desktop (frame 37562). */
export const DESKTOP_HOME_ZOOM = 0.38;
/** Closest zoom, a little past the open path. */
export const MAX_ZOOM = PATH_ZOOM * 1.25;
/** One press of zoom in or out. */
export const ZOOM_STEP = 1.5;
/** A branch opens just past the zoom where path labels appear. */
export const BRANCH_MIN_ZOOM = PATH_LABEL_ZOOM * 1.15;
const BRANCH_MAX_ZOOM = 1.2;
/** Room kept around a branch when it is fitted to the screen, in px. */
const BRANCH_PADDING = 64;

/**
 * The phone's offline strip (#209) covers the top of the screen, and the whole tree refits below it
 * at this share of its usual zoom. The Lesson decisions log (offline and sync failed) drew 0.88, which
 * leaves a phone no spot for the Foundations label. On a Mac the label goes between 0.95 and 0.93, on
 * Linux above 0.95.
 */
export const STRIP_FIT = 0.98;

/** `covered` is the height in px the screen's top chrome takes; zero leaves the usual fit. */
export function homeZoom(screen: ScreenLayout, covered = 0): number {
	return (screen === 'desktop' ? DESKTOP_HOME_ZOOM : HOME_ZOOM) * (covered > 0 ? STRIP_FIT : 1);
}

/** The whole tree, radar centered in what `covered` leaves. */
export function homeCamera(screen: ScreenLayout, covered = 0): TreeCamera {
	const zoom = homeZoom(screen, covered);
	return { x: 0, y: covered > 0 ? -covered / 2 / zoom : 0, zoom };
}

export function isHome(camera: TreeCamera, screen: ScreenLayout, covered = 0): boolean {
	const home = homeCamera(screen, covered);
	return Math.abs(camera.zoom - home.zoom) < 1e-3 && Math.hypot(camera.x - home.x, camera.y - home.y) * camera.zoom < 0.5;
}

export interface Bounds {
	minX: number;
	minY: number;
	maxX: number;
	maxY: number;
}

/** Every node's center, with its radius at zoom 1. */
export function treeBounds(layout: TreeLayout): Bounds {
	const bounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
	for (const node of layout.nodes) {
		const r = screenRadius(node.kind, 1);
		bounds.minX = Math.min(bounds.minX, node.x - r);
		bounds.minY = Math.min(bounds.minY, node.y - r);
		bounds.maxX = Math.max(bounds.maxX, node.x + r);
		bounds.maxY = Math.max(bounds.maxY, node.y + r);
	}
	return bounds;
}

export const toWorld = (camera: TreeCamera, box: Size, [sx, sy]: Point): Point => [
	(sx - box.w / 2) / camera.zoom + camera.x,
	(sy - box.h / 2) / camera.zoom + camera.y
];

/**
 * Keeps the zoom between the whole tree and `MAX_ZOOM`, and the screen's center over the tree, so
 * the tree can never be panned out of sight.
 */
export function clampCamera(camera: TreeCamera, bounds: Bounds, screen: ScreenLayout, covered = 0): TreeCamera {
	const zoom = Math.min(MAX_ZOOM, Math.max(homeZoom(screen, covered), camera.zoom));
	return {
		x: Math.min(bounds.maxX, Math.max(bounds.minX, camera.x)),
		y: Math.min(bounds.maxY, Math.max(bounds.minY, camera.y)),
		zoom
	};
}

/** Zooms by `factor` keeping the world point under `at` (screen px) where it is. */
export function zoomAt(camera: TreeCamera, box: Size, at: Point, factor: number, bounds: Bounds, screen: ScreenLayout, covered = 0): TreeCamera {
	const [wx, wy] = toWorld(camera, box, at);
	const zoom = Math.min(MAX_ZOOM, Math.max(homeZoom(screen, covered), camera.zoom * factor));
	return clampCamera({ x: wx - (at[0] - box.w / 2) / zoom, y: wy - (at[1] - box.h / 2) / zoom, zoom }, bounds, screen, covered);
}

/** Moves the camera so the drawing follows a drag of (`dx`, `dy`) px. */
export function panBy(camera: TreeCamera, dx: number, dy: number, bounds: Bounds, screen: ScreenLayout, covered = 0): TreeCamera {
	return clampCamera({ x: camera.x - dx / camera.zoom, y: camera.y - dy / camera.zoom, zoom: camera.zoom }, bounds, screen, covered);
}

/** An open path: centered on the path and its fan of skills, at `PATH_ZOOM`. */
export function pathCamera(layout: TreeLayout, pathId: string): TreeCamera | null {
	const items = layout.nodes.filter((node) => node.pathId === pathId);
	if (items.length === 0) return null;
	const xs = items.map((node) => node.x);
	const ys = items.map((node) => node.y);
	return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2, zoom: PATH_ZOOM };
}

/** A branch: its node and paths fitted to the screen below `covered` px of top chrome, at a zoom where every path is labeled. */
export function branchCamera(layout: TreeLayout, branchId: string, box: Size, covered = 0, bottom = 0): TreeCamera | null {
	const items = layout.nodes.filter((node) => node.branchId === branchId && (node.kind === 'branch' || node.kind === 'path'));
	if (items.length === 0) return null;
	const xs = items.map((node) => node.x);
	const ys = items.map((node) => node.y);
	const [w, h] = [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
	const fit = Math.min((box.w - 2 * BRANCH_PADDING) / Math.max(w, 1), (box.h - covered - bottom - 2 * BRANCH_PADDING) / Math.max(h, 1));
	const zoom = Math.min(BRANCH_MAX_ZOOM, Math.max(BRANCH_MIN_ZOOM, fit));
	return {
		x: (Math.min(...xs) + Math.max(...xs)) / 2,
		// Centered in what the top chrome and the branch bar (`bottom`, on a phone) leave.
		y: (Math.min(...ys) + Math.max(...ys)) / 2 - (covered - bottom) / 2 / zoom,
		zoom
	};
}

/** The camera partway from `a` to `b`. The zoom moves on a log scale, so a long zoom feels even. */
export function blend(a: TreeCamera, b: TreeCamera, t: number): TreeCamera {
	return {
		x: a.x + (b.x - a.x) * t,
		y: a.y + (b.y - a.y) * t,
		zoom: Math.exp(Math.log(a.zoom) + (Math.log(b.zoom) - Math.log(a.zoom)) * t)
	};
}

// ---------- mouse and trackpad (2026-12-01) ----------

/**
 * How much one wheel event zooms. Every wheel event zooms, mouse wheel and trackpad alike, and only
 * along its vertical axis: scrolling never pans (Kyle, 2026-12-01). A trackpad pinch arrives with
 * `ctrlKey` and moves faster per px. A line-mode wheel (Firefox) counts each line as 40px.
 */
export function wheelZoomFactor(deltaY: number, deltaMode: number, ctrlKey: boolean): number {
	const px = deltaMode === 1 ? deltaY * 40 : deltaMode === 2 ? deltaY * 400 : deltaY;
	// One event never zooms more than a mouse notch's worth, however fast the wheel spins.
	const step = Math.max(-120, Math.min(120, px));
	return Math.exp(-step * (ctrlKey ? 0.01 : 0.0025));
}

/** A double click zooms in (out with Shift) by this much, centering the point clicked. */
export const DOUBLE_CLICK_ZOOM = 2;

/** How far past its limits a drag or pinch can stretch the camera, in screen px and as a zoom share. */
export const RUBBER = { px: 110, zoom: 0.18 } as const;

/** How much of a move outward still applies `over` px (or zoom share) past a limit that stretches `reach`. */
export const resistance = (over: number, reach: number): number => Math.max(0, 1 - over / reach) ** 2;

/** How far the camera is past its limits: in screen px on each axis, and as a log share of zoom. */
export function overshoot(camera: TreeCamera, bounds: Bounds, screen: ScreenLayout, covered = 0): { x: number; y: number; zoom: number } {
	const past = (value: number, low: number, high: number) => (value < low ? value - low : value > high ? value - high : 0);
	const zoom = Math.log(camera.zoom) - Math.log(Math.min(MAX_ZOOM, Math.max(homeZoom(screen, covered), camera.zoom)));
	return { x: past(camera.x, bounds.minX, bounds.maxX) * camera.zoom, y: past(camera.y, bounds.minY, bounds.maxY) * camera.zoom, zoom };
}

/**
 * A drag of (`dx`, `dy`) px that may stretch past the limits: each step outward counts for less the
 * farther out the camera already is, so the tree pulls back like a rubber band. Release flies to
 * `clampCamera`.
 */
export function stretchPan(camera: TreeCamera, dx: number, dy: number, bounds: Bounds, screen: ScreenLayout, covered = 0): TreeCamera {
	const over = overshoot(camera, bounds, screen, covered);
	// Dragging right moves the camera left: outward is where the move and the overshoot agree.
	const scaled = (move: number, past: number) => (past !== 0 && Math.sign(-move) === Math.sign(past) ? move * resistance(Math.abs(past), RUBBER.px) : move);
	return { x: camera.x - scaled(dx, over.x) / camera.zoom, y: camera.y - scaled(dy, over.y) / camera.zoom, zoom: camera.zoom };
}

/** A zoom by `factor` around `at` that may stretch past the zoom limits, as `stretchPan` does. */
export function stretchZoom(camera: TreeCamera, box: Size, at: Point, factor: number, bounds: Bounds, screen: ScreenLayout, covered = 0): TreeCamera {
	const over = overshoot(camera, bounds, screen, covered).zoom;
	const step = Math.log(factor);
	const applied = over !== 0 && Math.sign(step) === Math.sign(over) ? step * resistance(Math.abs(over), RUBBER.zoom) : step;
	const [wx, wy] = toWorld(camera, box, at);
	const zoom = camera.zoom * Math.exp(applied);
	return { x: wx - (at[0] - box.w / 2) / zoom, y: wy - (at[1] - box.h / 2) / zoom, zoom };
}

/** Whether a camera is within its limits. */
export const inLimits = (camera: TreeCamera, bounds: Bounds, screen: ScreenLayout, covered = 0): boolean => {
	const over = overshoot(camera, bounds, screen, covered);
	return Math.abs(over.x) < 0.5 && Math.abs(over.y) < 0.5 && Math.abs(over.zoom) < 1e-3;
};

/**
 * A swooping flight from `a` to `b` (van Wijk and Nuij, "Smooth and efficient zooming and panning",
 * 2003): a long trip zooms out on the way and back in on arrival, so the learner sees where they are
 * going. `rho` sets how far it pulls out. Returns the camera at `t` (0 to 1) and a duration in ms.
 */
export function swoop(a: TreeCamera, b: TreeCamera, box: Size, rho = 1.2): { at: (t: number) => TreeCamera; ms: number } {
	// The width of the world in view stands for the zoom.
	const [w0, w1] = [box.w / a.zoom, box.w / b.zoom];
	const [dx, dy] = [b.x - a.x, b.y - a.y];
	const d = Math.hypot(dx, dy);
	const rho2 = rho * rho;
	if (d < 1e-6 || box.w === 0) {
		const s = Math.abs(Math.log(w1 / w0)) / rho;
		return { at: (t) => blend(a, b, t), ms: clampMs(s) };
	}
	const bi = (i: 0 | 1) => (w1 * w1 - w0 * w0 + (i ? -1 : 1) * rho2 * rho2 * d * d) / (2 * (i ? w1 : w0) * rho2 * d);
	const r = (i: 0 | 1) => {
		const value = bi(i);
		return Math.log(Math.sqrt(value * value + 1) - value);
	};
	const [r0, r1] = [r(0), r(1)];
	const s = (r1 - r0) / rho;
	const at = (t: number): TreeCamera => {
		if (t >= 1) return b;
		const u = t * s;
		const coshR0 = Math.cosh(r0);
		const along = (w0 / rho2) * (coshR0 * Math.tanh(rho * u + r0) - Math.sinh(r0));
		const width = (w0 * coshR0) / Math.cosh(rho * u + r0);
		return { x: a.x + (dx * along) / d, y: a.y + (dy * along) / d, zoom: box.w / width };
	};
	return { at, ms: clampMs(s) };
}

/** A flight's length, from van Wijk's path length: never under the sheet's 300 ms, never over 900. */
const clampMs = (s: number) => Math.round(Math.min(900, Math.max(300, (s * 1000 * 1.2) / Math.SQRT2)));

/** The minimap's fit: the tree's bounds scaled into a square `size` px wide with `inset` px around it. */
export function minimapFit(bounds: Bounds, size: number, inset: number): { scale: number; cx: number; cy: number } {
	return {
		scale: (size - 2 * inset) / Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY),
		cx: (bounds.minX + bounds.maxX) / 2,
		cy: (bounds.minY + bounds.maxY) / 2
	};
}

/** The world point under a point on the minimap, in its px. */
export const minimapToWorld = (fit: { scale: number; cx: number; cy: number }, size: number, [mx, my]: Point): Point => [
	fit.cx + (mx - size / 2) / fit.scale,
	fit.cy + (my - size / 2) / fit.scale
];

/** The part of the tree on screen, in minimap px (unclipped). */
export function minimapView(fit: { scale: number; cx: number; cy: number }, size: number, camera: TreeCamera, box: Size): { x: number; y: number; w: number; h: number } {
	const w = (box.w / camera.zoom) * fit.scale;
	const h = (box.h / camera.zoom) * fit.scale;
	return { x: size / 2 + (camera.x - fit.cx) * fit.scale - w / 2, y: size / 2 + (camera.y - fit.cy) * fit.scale - h / 2, w, h };
}
