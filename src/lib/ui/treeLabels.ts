/**
 * Labels for the radial tree (#205), on top of `labelPlacement.ts`. Everything here is in screen px:
 * a camera maps the layout's world units onto a box, and the renderer draws what comes back.
 *
 * Rules (Tree home log, text 9737, and the desktop result screens, 2026-11-25 to 2026-11-28):
 * - Only bright nodes are labeled; dimmed ones never are, but they still count as obstacles and in
 *   the nearest-node check.
 * - Branches are labeled at every zoom. Paths are overview marks until a zoom of 0.525 (about 1.5x
 *   the whole-tree zoom), then every bright path in view is labeled.
 * - A label's nearest node is its own, and labels keep more than 1.5x the node gap plus 4px apart.
 * - Sides first (left, right, above, below), then the diagonals, then fine sideways slides.
 * - Caption 12/16 Medium, wrapped at 140 and then 96; the 11px size only where nothing else fits.
 * - On whole-tree result screens, each highlighted skill moves to the nearest spot around its path
 *   that clears every node by 24px, retrying spots until every label places.
 */
import { placeLabels, type Circle, type LabelForm, type Placement, type Side, type Size } from './labelPlacement';
import { screenRadius, type Point, type TreeNode } from './treeLayout';

/** Past this zoom, every bright path in view is labeled. */
export const PATH_LABEL_ZOOM = 0.525;
/** Clear space between a label and its own node, in px. */
export const LABEL_GAP = 8;
/** Clear space between a label and any other node or edge, in px. */
export const LABEL_MARGIN = 6;
/** Two labels sit more than 1.5x the node gap plus 4px apart: 17px, in whole px. */
export const LABEL_SPACING = 1.5 * LABEL_GAP + 4 + 1;
/** The caption, and the smaller size the solver falls back to where nothing else fits. */
export const LABEL_FONT = { size: 12, line: 16, smallSize: 11, smallLine: 15 } as const;
/** Sides in the logged order; `slides` adds the sideways slides after them. */
export const TREE_SIDES: readonly Side[] = ['left', 'right', 'above', 'below', 'upleft', 'upright', 'downleft', 'downright'];
/** One line, wrapped to 140px, then 96px, then the same at 11px. */
export const TREE_LABEL_FORMS = [
	{ wrap: null, small: false },
	{ wrap: 140, small: false },
	{ wrap: 96, small: false },
	{ wrap: null, small: true },
	{ wrap: 140, small: true },
	{ wrap: 96, small: true }
] as const satisfies readonly Omit<LabelForm, 'w' | 'h'>[];
export type TreeLabelForm = (typeof TREE_LABEL_FORMS)[number];

/** More than the number of labels any screen shows. */
const BRANCH_WEIGHT = 1000;
/** Clearance a highlighted skill keeps from every node on whole-tree result screens. */
export const SPACING_GAP = 24;
/** Clearance between a moved skill's line from its path and every other node. */
const SPACING_LINE_GAP = 6;
/** Rings around the path the spacing pass tries, in px, and the step around each ring. */
const SPACING_RINGS = { from: 56, to: 150, step: 6 } as const;
const SPACING_STEP = (5 * Math.PI) / 180;
/** Edges are 2px wide: a sample stands for its half width plus half a pixel. */
const EDGE_SAMPLE_R = 1.5;
const EDGE_SAMPLE_STEP = 6;

/** The world point shown at the box's center, and the zoom. */
export interface TreeCamera {
	x: number;
	y: number;
	zoom: number;
}

export interface ScreenNode extends Circle {
	key: string;
}

export const toScreen = (camera: TreeCamera, box: Size, [x, y]: Point): Point => [
	(x - camera.x) * camera.zoom + box.w / 2,
	(y - camera.y) * camera.zoom + box.h / 2
];

/** Drawn nodes in px, at their on-screen radius for the zoom. */
export function screenNodes(nodes: readonly TreeNode[], camera: TreeCamera, box: Size): ScreenNode[] {
	return nodes.map((node) => {
		const [x, y] = toScreen(camera, box, [node.x, node.y]);
		return { key: node.key, x, y, r: screenRadius(node.kind, camera.zoom) };
	});
}

/** The nodes that get a label: bright ones, and paths only past `PATH_LABEL_ZOOM`. */
export function labelTargets(nodes: readonly TreeNode[], dimmed: ReadonlySet<string>, zoom: number): string[] {
	return nodes.filter((node) => !dimmed.has(node.key) && (node.kind !== 'path' || zoom > PATH_LABEL_ZOOM)).map((node) => node.key);
}

/** Points along a line (two points) or a cubic (four), every few px. */
export function sampleEdge(points: readonly Point[]): Point[] {
	const length = points.slice(1).reduce((sum, point, index) => sum + Math.hypot(point[0] - points[index]![0], point[1] - points[index]![1]), 0);
	const count = Math.max(2, Math.ceil(length / EDGE_SAMPLE_STEP));
	return Array.from({ length: count + 1 }, (_, index) => {
		const t = index / count;
		if (points.length === 2) {
			const [a, b] = points as readonly [Point, Point];
			return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] as Point;
		}
		const [p0, p1, p2, p3] = points as readonly [Point, Point, Point, Point];
		const u = 1 - t;
		const [a, b, c, d] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
		return [a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]] as Point;
	});
}

export interface TreeLabelScene {
	/** Every drawn node in px, dimmed ones included. */
	nodes: readonly ScreenNode[];
	/** Every drawn edge in px: two points for a line, four for a cubic. */
	edges: readonly (readonly Point[])[];
	/** Keys of the nodes to label, in priority order. */
	targets: readonly string[];
	/** A label's size in a form; the renderer measures the real font. */
	measure: (key: string, form: TreeLabelForm) => Size;
	box: Size;
	/** Screen areas labels must keep out of, such as the map's controls, in px. */
	blocked?: readonly Rect[];
	/**
	 * Keys labeled first and ranked with the branches, such as an open path's own node: every name
	 * its sheet uses appears on the tree (#207).
	 */
	first?: readonly string[];
}

export interface Rect {
	x: number;
	y: number;
	w: number;
	h: number;
}

/** Circles that cover a rectangle, for the solver, which only knows circles. */
export function rectObstacles({ x, y, w, h }: Rect): Circle[] {
	const step = 6;
	const out: Circle[] = [];
	for (let cy = y + step / 2; cy < y + h + step / 2; cy += step) {
		for (let cx = x + step / 2; cx < x + w + step / 2; cx += step) out.push({ x: Math.min(cx, x + w - step / 2), y: Math.min(cy, y + h - step / 2), r: (step / 2) * Math.SQRT2 });
	}
	return out;
}

/** Each target's placement, or `null` when nothing clear fits (the renderer hides it). A target whose node is not wholly in the box gets `null`. */
export function placeTreeLabels(scene: TreeLabelScene): Map<string, Placement | null> {
	const { nodes, edges, targets, measure, box } = scene;
	const byKey = new Map(nodes.map((node) => [node.key, node]));
	const near = (x: number, y: number, pad: number) => x > -pad && x < box.w + pad && y > -pad && y < box.h + pad;
	const obstacles: Circle[] = [
		...nodes.filter((node) => near(node.x, node.y, node.r)).map((node) => ({ x: node.x, y: node.y, r: node.r + 1 })),
		...edges.flatMap((edge) => sampleEdge(edge).filter(([x, y]) => near(x, y, EDGE_SAMPLE_R)).map(([x, y]) => ({ x, y, r: EDGE_SAMPLE_R }))),
		...(scene.blocked ?? []).flatMap(rectObstacles)
	];
	const isBranch = (key: string) => key.startsWith('branch:') || (scene.first ?? []).includes(key);
	// Branches first: the search fills labels in order, so a branch is never crowded out by paths it outranks.
	const placeable = targets
		.filter((key) => {
			const node = byKey.get(key);
			return node !== undefined && near(node.x, node.y, -node.r);
		})
		.sort((a, b) => Number(isBranch(b)) - Number(isBranch(a)));
	const placements = placeLabels(
		placeable.map((key) => {
			const node = byKey.get(key)!;
			return {
				node: { x: node.x, y: node.y, r: node.r },
				forms: TREE_LABEL_FORMS.map((form) => ({ ...form, ...measure(key, form) })),
				sides: TREE_SIDES,
				slides: true,
				// Every branch is labeled: one outranks any number of path and skill labels.
				weight: isBranch(key) ? BRANCH_WEIGHT : 1
			};
		}),
		obstacles,
		box,
		{ gap: LABEL_GAP, margin: LABEL_MARGIN, inset: 8, labelMargin: LABEL_SPACING, nodes }
	);
	const out = new Map<string, Placement | null>(targets.map((key) => [key, null]));
	placeable.forEach((key, index) => out.set(key, placements[index]!));
	return out;
}

/** A highlighted skill or checkpoint on a whole-tree screen, and the path node it hangs from. */
export interface SpacedNode {
	key: string;
	/** Where the layout puts it, in px. */
	at: Circle;
	/** Its path node, in px. */
	path: Circle;
}

export interface SpacedLabels {
	/** Where each highlighted node is drawn, in px; it hangs from its path by a straight line. */
	positions: Map<string, Point>;
	labels: Map<string, Placement | null>;
	/** Highlighted nodes with no spot that clears everything: they stay at the layout's spot. */
	unspaced: string[];
}

function segmentDistance([px, py]: Point, [ax, ay]: Point, [bx, by]: Point): number {
	const [vx, vy] = [bx - ax, by - ay];
	const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy || 1)));
	return Math.hypot(px - ax - vx * t, py - ay - vy * t);
}

/**
 * The spacing pass for whole-tree result screens. Each highlighted node moves to the nearest spot
 * around its path that clears every other node by 24px, with its line from the path clearing every
 * node by 6px. Then the labels are placed. A highlighted node whose label finds no spot tries its
 * next spots, up to three rounds, taking a spot only when it adds a label without costing another.
 * `scene.nodes` and `scene.edges` are the rest of the drawing, without the highlighted nodes or
 * their lines; the highlighted nodes are always labeled, with `scene.targets` besides.
 */
export function spaceAndLabel(highlighted: readonly SpacedNode[], scene: TreeLabelScene): SpacedLabels {
	const fixed = scene.nodes.filter((node) => !highlighted.some((one) => one.key === node.key));
	const targets = [...new Set([...highlighted.map((one) => one.key), ...scene.targets])];
	const positions = new Map<string, Point>();
	const unspaced: string[] = [];
	const fits = (one: SpacedNode, [x, y]: Point): boolean => {
		const r = one.at.r;
		if (x - r < 8 || y - r < 8 || x + r > scene.box.w - 8 || y + r > scene.box.h - 8) return false;
		for (const node of fixed) {
			if (Math.hypot(node.x - x, node.y - y) - node.r - r < SPACING_GAP) return false;
			if (node.x === one.path.x && node.y === one.path.y) continue;
			if (segmentDistance([node.x, node.y], [one.path.x, one.path.y], [x, y]) < node.r + SPACING_LINE_GAP) return false;
		}
		for (const other of highlighted) {
			const at = positions.get(other.key);
			if (other === one || !at) continue;
			if (Math.hypot(at[0] - x, at[1] - y) - other.at.r - r < SPACING_GAP) return false;
			// Neither line may run through the other node.
			if (segmentDistance(at, [one.path.x, one.path.y], [x, y]) < other.at.r + SPACING_LINE_GAP) return false;
			if (segmentDistance([x, y], [other.path.x, other.path.y], at) < r + SPACING_LINE_GAP) return false;
		}
		return true;
	};
	// Every spot around the path, nearest to the layout's spot first.
	const spots = new Map<string, Point[]>();
	for (const one of highlighted) {
		const list: Point[] = [];
		for (let radius = SPACING_RINGS.from; radius <= SPACING_RINGS.to; radius += SPACING_RINGS.step) {
			for (let angle = 0; angle < 2 * Math.PI - 1e-9; angle += SPACING_STEP) list.push([one.path.x + Math.cos(angle) * radius, one.path.y + Math.sin(angle) * radius]);
		}
		list.sort((a, b) => Math.hypot(a[0] - one.at.x, a[1] - one.at.y) - Math.hypot(b[0] - one.at.x, b[1] - one.at.y));
		spots.set(one.key, list);
		const first = list.find((spot) => fits(one, spot));
		if (!first) unspaced.push(one.key);
		positions.set(one.key, first ?? [one.at.x, one.at.y]);
	}

	const drawing = () => ({
		nodes: [
			...fixed,
			...highlighted.map((one) => {
				const [x, y] = positions.get(one.key)!;
				return { key: one.key, x, y, r: one.at.r };
			})
		],
		edges: [...scene.edges, ...highlighted.map((one) => [[one.path.x, one.path.y], positions.get(one.key)!] as const)]
	});
	const label = (only = targets) => placeTreeLabels({ ...scene, ...drawing(), targets: only });
	let labels = label();
	for (let round = 0; round < 3; round += 1) {
		const missing = highlighted.filter((one) => labels.get(one.key) === null);
		if (missing.length === 0) break;
		for (const one of missing) {
			// An earlier move this round may have freed room for it already.
			if (labels.get(one.key)) continue;
			const kept = positions.get(one.key)!;
			// Take the nearest next spot that labels this node without costing another label. A spot
			// where its label has no room even alone is skipped before the joint search runs.
			for (const spot of spots.get(one.key)!) {
				if (spot === kept || !fits(one, spot)) continue;
				positions.set(one.key, spot);
				if (!label([one.key]).get(one.key)) {
					positions.set(one.key, kept);
					continue;
				}
				const next = label();
				// Every label placed before must still be placed: gaining two for one is still a cost.
				const keepsEvery = [...labels].every(([key, placement]) => !placement || next.get(key));
				if (next.get(one.key) && keepsEvery) {
					labels = next;
					break;
				}
				positions.set(one.key, kept);
			}
		}
	}
	return { positions, labels, unspaced };
}
