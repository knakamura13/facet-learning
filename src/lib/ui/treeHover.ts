/**
 * What the pointer is on, and what lights up with it. Every part of the tree answers the pointer,
 * clickable or not: a node or its label lights the node and its route back to the radar; an edge
 * lights itself and its two ends; the radar lights the wedge of the branch nearest the pointer, with
 * that branch's axis, trunk and node. Pure; the map hit-tests in screen px and paints the lift.
 */
import { sampleEdge } from './treeLabels';
import type { Point, TreeEdge, TreeLayout } from './treeLayout';

export type HoverTarget = { kind: 'node'; key: string } | { kind: 'edge'; key: string } | { kind: 'radar'; branchId: string };

/** An edge's key: its two ends. The trunk runs from 'radar'. */
export const edgeKey = (edge: { from: string; to: string }): string => `${edge.from}>${edge.to}`;
/** The lift key of a branch's radar axis and corner. */
export const axisKey = (branchId: string): string => `radar:${branchId}`;

export interface HitScene {
	/** Nodes as drawn, each with the radius that counts as on it, in px. */
	nodes: readonly { key: string; x: number; y: number; r: number }[];
	/** Labels as drawn: pointing at one points at its node. */
	labels: readonly { key: string; x: number; y: number; w: number; h: number }[];
	/** Edges as drawn: two points for a line, four for a cubic. */
	edges: readonly { key: string; points: readonly Point[] }[];
	/** The radar's center and 100% radius, and its axes. */
	radar: { x: number; y: number; r: number; axes: readonly { branchId: string; angle: number }[] } | null;
}

/** How near an edge the pointer must be, in px. */
export const EDGE_REACH = 5;

function segmentDistance([px, py]: Point, [ax, ay]: Point, [bx, by]: Point): number {
	const [vx, vy] = [bx - ax, by - ay];
	const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy || 1)));
	return Math.hypot(px - ax - vx * t, py - ay - vy * t);
}

/** Nodes first (the one the pointer is deepest inside, for its size), then labels, then edges, then the radar. */
export function hitTest(scene: HitScene, at: Point): HoverTarget | null {
	const [px, py] = at;
	// Depth as a share of the radius, so a small skill wins inside a big path's reach.
	let node: { key: string; depth: number } | null = null;
	for (const one of scene.nodes) {
		const depth = Math.hypot(px - one.x, py - one.y) / Math.max(one.r, 1e-6);
		if (depth <= 1 && (!node || depth < node.depth)) node = { key: one.key, depth };
	}
	if (node) return { kind: 'node', key: node.key };

	const label = scene.labels.find((one) => px >= one.x && px <= one.x + one.w && py >= one.y && py <= one.y + one.h);
	if (label) return { kind: 'node', key: label.key };

	let edge: { key: string; distance: number } | null = null;
	for (const one of scene.edges) {
		const xs = one.points.map((point) => point[0]);
		const ys = one.points.map((point) => point[1]);
		// A cubic stays inside its points' box.
		if (px < Math.min(...xs) - EDGE_REACH || px > Math.max(...xs) + EDGE_REACH || py < Math.min(...ys) - EDGE_REACH || py > Math.max(...ys) + EDGE_REACH) continue;
		const samples = one.points.length === 2 ? one.points : sampleEdge(one.points);
		for (let index = 1; index < samples.length; index++) {
			const distance = segmentDistance(at, samples[index - 1]!, samples[index]!);
			if (distance <= EDGE_REACH && (!edge || distance < edge.distance)) edge = { key: one.key, distance };
		}
	}
	if (edge) return { kind: 'edge', key: edge.key };

	const radar = scene.radar;
	if (radar && radar.axes.length > 0 && Math.hypot(px - radar.x, py - radar.y) <= radar.r) {
		const angle = Math.atan2(py - radar.y, px - radar.x);
		const apart = (axis: number) => Math.abs(Math.atan2(Math.sin(angle - axis), Math.cos(angle - axis)));
		const nearest = radar.axes.reduce((best, axis) => (apart(axis.angle) < apart(best.angle) ? axis : best));
		return { kind: 'radar', branchId: nearest.branchId };
	}
	return null;
}

export interface Routes {
	/** Each node's edge from its parent (trunk, link or in-path line). */
	parent: ReadonlyMap<string, TreeEdge>;
	/** Each node's edges to its children. */
	children: ReadonlyMap<string, readonly TreeEdge[]>;
}

/** The tree's own edges, without the dashed prerequisites: every node has one route to the radar. */
export function routes(layout: TreeLayout): Routes {
	const parent = new Map<string, TreeEdge>();
	const children = new Map<string, TreeEdge[]>();
	for (const edge of layout.edges) {
		if (edge.kind === 'prerequisite') continue;
		parent.set(edge.to, edge);
		children.set(edge.from, [...(children.get(edge.from) ?? []), edge]);
	}
	return { parent, children };
}

/** Lift for each part, at full strength. */
export const LIFT = { target: 1, route: 1, routeNode: 0.45, child: 0.5, end: 0.6 } as const;

/**
 * What lights for a target, as lift (0 to 1) by node, edge and axis key: a node, its route back to
 * the radar and the edges to its children; an edge and its ends; a radar wedge and its branch.
 */
export function litBy(target: HoverTarget | null, { parent, children }: Routes): Map<string, number> {
	const lit = new Map<string, number>();
	const raise = (key: string, lift: number) => lit.set(key, Math.max(lit.get(key) ?? 0, lift));
	if (!target) return lit;
	if (target.kind === 'radar') {
		const branch = `branch:${target.branchId}`;
		raise(axisKey(target.branchId), LIFT.target);
		raise(edgeKey({ from: 'radar', to: branch }), LIFT.target);
		raise(branch, LIFT.end);
		return lit;
	}
	if (target.kind === 'edge') {
		const [from, to] = target.key.split('>') as [string, string];
		raise(target.key, LIFT.target);
		raise(from, LIFT.end);
		raise(to, LIFT.end);
		if (from === 'radar') raise(axisKey(to.slice('branch:'.length)), LIFT.end);
		return lit;
	}
	raise(target.key, LIFT.target);
	for (const edge of children.get(target.key) ?? []) raise(edgeKey(edge), LIFT.child);
	let at = target.key;
	for (let guard = 0; guard < 64; guard++) {
		const edge = parent.get(at);
		if (!edge) break;
		raise(edgeKey(edge), LIFT.route);
		if (edge.from === 'radar') {
			raise(axisKey(at.slice('branch:'.length)), LIFT.route);
			break;
		}
		raise(edge.from, LIFT.routeNode);
		at = edge.from;
	}
	return lit;
}
