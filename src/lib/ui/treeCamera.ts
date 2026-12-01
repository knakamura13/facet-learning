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
const BRANCH_MIN_ZOOM = PATH_LABEL_ZOOM * 1.15;
const BRANCH_MAX_ZOOM = 1.2;
/** Room kept around a branch when it is fitted to the screen, in px. */
const BRANCH_PADDING = 64;

export function homeZoom(screen: ScreenLayout): number {
	return screen === 'desktop' ? DESKTOP_HOME_ZOOM : HOME_ZOOM;
}

/** The whole tree, radar centered. */
export function homeCamera(screen: ScreenLayout): TreeCamera {
	return { x: 0, y: 0, zoom: homeZoom(screen) };
}

export function isHome(camera: TreeCamera, screen: ScreenLayout): boolean {
	const home = homeCamera(screen);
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
export function clampCamera(camera: TreeCamera, bounds: Bounds, screen: ScreenLayout): TreeCamera {
	const zoom = Math.min(MAX_ZOOM, Math.max(homeZoom(screen), camera.zoom));
	return {
		x: Math.min(bounds.maxX, Math.max(bounds.minX, camera.x)),
		y: Math.min(bounds.maxY, Math.max(bounds.minY, camera.y)),
		zoom
	};
}

/** Zooms by `factor` keeping the world point under `at` (screen px) where it is. */
export function zoomAt(camera: TreeCamera, box: Size, at: Point, factor: number, bounds: Bounds, screen: ScreenLayout): TreeCamera {
	const [wx, wy] = toWorld(camera, box, at);
	const zoom = Math.min(MAX_ZOOM, Math.max(homeZoom(screen), camera.zoom * factor));
	return clampCamera({ x: wx - (at[0] - box.w / 2) / zoom, y: wy - (at[1] - box.h / 2) / zoom, zoom }, bounds, screen);
}

/** Moves the camera so the drawing follows a drag of (`dx`, `dy`) px. */
export function panBy(camera: TreeCamera, dx: number, dy: number, bounds: Bounds, screen: ScreenLayout): TreeCamera {
	return clampCamera({ x: camera.x - dx / camera.zoom, y: camera.y - dy / camera.zoom, zoom: camera.zoom }, bounds, screen);
}

/** An open path: centered on the path and its fan of skills, at `PATH_ZOOM`. */
export function pathCamera(layout: TreeLayout, pathId: string): TreeCamera | null {
	const items = layout.nodes.filter((node) => node.pathId === pathId);
	if (items.length === 0) return null;
	const xs = items.map((node) => node.x);
	const ys = items.map((node) => node.y);
	return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2, zoom: PATH_ZOOM };
}

/** A branch: its node and paths fitted to the screen, at a zoom where every path is labeled. */
export function branchCamera(layout: TreeLayout, branchId: string, box: Size): TreeCamera | null {
	const items = layout.nodes.filter((node) => node.branchId === branchId && (node.kind === 'branch' || node.kind === 'path'));
	if (items.length === 0) return null;
	const xs = items.map((node) => node.x);
	const ys = items.map((node) => node.y);
	const [w, h] = [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
	const fit = Math.min((box.w - 2 * BRANCH_PADDING) / Math.max(w, 1), (box.h - 2 * BRANCH_PADDING) / Math.max(h, 1));
	return {
		x: (Math.min(...xs) + Math.max(...xs)) / 2,
		y: (Math.min(...ys) + Math.max(...ys)) / 2,
		zoom: Math.min(BRANCH_MAX_ZOOM, Math.max(BRANCH_MIN_ZOOM, fit))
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
