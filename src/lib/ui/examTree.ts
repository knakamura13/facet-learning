/**
 * The tree moment of a passed exam (#219, Lesson log "Exam flow", frame 31321): the passed path and
 * a lit route edge to each path the sitting opened, open and labeled.
 *
 * Route edges must not cross other edges or pass near unrelated nodes (the log's fix before build).
 * Every line from a path node to a child runs through the path's own fan of skills, so the moment
 * draws the path node alone, its mastered check standing for the pass, and each route starts there
 * (Decision 1D, Kyle 2026-12-01). Each route is the tree's own line to the opened path: a rule 2 link
 * in the branch, a rule 4 dashed bow from another branch. Nothing else is drawn and the camera fits
 * every opened path, with a dash bent further where its own bow is not clear, up to three times as
 * deep and either way (Decision 2B, Kyle 2026-12-01, who accepts that bend of rule 4 in this view).
 * So a route can only meet another route or an opened path.
 */
import type { TreeView } from '#lib/domain/mastery.ts';
import { branchColor } from './palette';
import type { Size } from './labelPlacement';
import { sampleEdge, toScreen, type TreeCamera } from './treeLabels';
import { NODE_RADIUS, PATH_ZOOM, screenRadius, type Point, type TreeEdge, type TreeLayout } from './treeLayout';
import { EDGE_ALPHA, PLANNED_DASH, treeScene, type SceneEdge, type TreeScene } from './treeScene';

/** Route edges are 2px, as in the frame, against the tree's 1.5px. */
export const ROUTE_WIDTH = 2;

/** The passed path and the paths it opened, joined by the tree's own lines, all lit. */
export function examTreeScene(layout: TreeLayout, view: TreeView, pathId: string, opened: readonly string[]): TreeScene {
	const whole = treeScene(layout, view);
	const from = `path:${pathId}`;
	const ends = new Set(opened.map((id) => `path:${id}`));
	const nodes = whole.nodes
		.filter((one) => one.node.key === from || ends.has(one.node.key))
		// The moment is about what opened: no due rings.
		.map((one) => ({ ...one, due: 0, dimmed: false }));
	const byKey = new Map(nodes.map((one) => [one.node.key, one]));
	const edges: SceneEdge[] = layout.edges
		.filter((edge) => edge.from === from && ends.has(edge.to) && (edge.kind === 'link' || edge.kind === 'prerequisite'))
		.map((edge) => ({
			edge,
			// The tree's own hues (`edgeStyle` in treeScene.ts): a link takes its child's branch, a dash
			// its source's. A link never leaves its branch, so both are the passed path's hue.
			color: branchColor(byKey.get(edge.kind === 'link' ? edge.to : from)!.node.branchId),
			alpha: EDGE_ALPHA.done,
			width: ROUTE_WIDTH,
			dash: edge.kind === 'prerequisite' ? PLANNED_DASH : null,
			dimmed: false
		}));
	return { nodes, byKey, edges, radar: [], ring: null };
}

/**
 * Fits the scene's nodes in the box, `pad` px from every edge, at most at the path zoom. The pad
 * leaves the labels room around the outermost nodes.
 */
export function examTreeCamera(scene: TreeScene, box: Size, pad: number): TreeCamera {
	const nodes = scene.nodes.map((one) => one.node);
	const xs = nodes.flatMap((node) => [node.x - NODE_RADIUS[node.kind], node.x + NODE_RADIUS[node.kind]]);
	const ys = nodes.flatMap((node) => [node.y - NODE_RADIUS[node.kind], node.y + NODE_RADIUS[node.kind]]);
	const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
	const room = { w: Math.max(1, box.w - 2 * pad), h: Math.max(1, box.h - 2 * pad) };
	const zoom = Math.min(PATH_ZOOM, room.w / Math.max(1, maxX - minX), room.h / Math.max(1, maxY - minY));
	return { x: (minX + maxX) / 2, y: (minY + maxY) / 2, zoom };
}

/** Clear space a route keeps from every node it does not join, in px. */
export const ROUTE_CLEARANCE = 8;

interface RouteCheck {
	/** The other routes it crosses past the path node they share. */
	crossed: string[];
	/** The nodes it does not join, with the px between the route and each node's edge. */
	gaps: { key: string; gap: number }[];
}

function checkRoute(edge: TreeEdge, scene: TreeScene, camera: TreeCamera, box: Size): RouteCheck {
	const screen = (points: readonly Point[]) => sampleEdge(points.map((point) => toScreen(camera, box, point)));
	const start = toScreen(camera, box, edge.points[0]!);
	const reach = screenRadius('path', camera.zoom) + 2;
	const away = (points: Point[]) => points.filter(([x, y]) => Math.hypot(x - start[0], y - start[1]) > reach);
	const mine = screen(edge.points);
	return {
		crossed: scene.edges.filter((other) => other.edge.to !== edge.to && crosses(away(mine), away(screen(other.edge.points)))).map((other) => other.edge.to),
		gaps: scene.nodes
			.filter((one) => one.node.key !== edge.from && one.node.key !== edge.to)
			.map((one) => {
				const [x, y] = toScreen(camera, box, [one.node.x, one.node.y]);
				return { key: one.node.key, gap: Math.min(...mine.map(([px, py]) => Math.hypot(px - x, py - y))) - screenRadius(one.node.kind, camera.zoom) };
			})
	};
}

/** A route's faults on screen: routes it crosses, and nodes it passes closer than the clearance. Empty when clear. */
export function routeFaults(edge: TreeEdge, scene: TreeScene, camera: TreeCamera, box: Size): string[] {
	const { crossed, gaps } = checkRoute(edge, scene, camera, box);
	return [
		...crossed.map((key) => `crosses ${key}`),
		...gaps.filter(({ gap }) => gap < ROUTE_CLEARANCE).map(({ key, gap }) => `passes ${key} at ${gap.toFixed(1)}px`)
	];
}

/**
 * The fix before build, for the dashed routes to other branches: each keeps the tree's gentle bow
 * toward the center when it is clear on screen. Where it would meet another route or pass a node,
 * it bows the other way, then twice and three times as far either way, and keeps the first that is
 * clear, or else the one that stays furthest from trouble. Lines in the branch never need it: the
 * tree's links never cross (treeLayout.test.ts).
 */
export function clearRoutes(scene: TreeScene, camera: TreeCamera, box: Size): TreeScene {
	let edges = scene.edges;
	for (const [index, route] of scene.edges.entries()) {
		if (route.edge.kind !== 'prerequisite') continue;
		const options = [1, -1, 2, -2, 3, -3].map((factor) => {
			const option = { ...route, edge: bowed(route.edge, factor) };
			const trial = { ...scene, edges: edges.map((edge, at) => (at === index ? option : edge)) };
			return { option, gap: routeGap(option.edge, trial, camera, box) };
		});
		const best = options.find((one) => one.gap >= ROUTE_CLEARANCE) ?? options.reduce((a, b) => (b.gap > a.gap ? b : a));
		edges = edges.map((edge, at) => (at === index ? best.option : edge));
	}
	return { ...scene, edges };
}

/** How close a route comes to trouble, in px, up to the clearance: -Infinity when it crosses another route. */
function routeGap(edge: TreeEdge, scene: TreeScene, camera: TreeCamera, box: Size): number {
	const { crossed, gaps } = checkRoute(edge, scene, camera, box);
	return crossed.length > 0 ? -Infinity : Math.min(ROUTE_CLEARANCE, ...gaps.map(({ gap }) => gap));
}

/** The bow's handles moved `factor` times as far off the chord: -1 mirrors it. */
function bowed(edge: TreeEdge, factor: number): TreeEdge {
	const [a, p, q, b] = edge.points as readonly [Point, Point, Point, Point];
	const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
	const length = dx * dx + dy * dy;
	if (length === 0) return edge;
	const move = ([x, y]: Point): Point => {
		const t = ((x - a[0]) * dx + (y - a[1]) * dy) / length;
		const [fx, fy] = [a[0] + t * dx, a[1] + t * dy];
		return [fx + (x - fx) * factor, fy + (y - fy) * factor];
	};
	return { ...edge, points: [a, move(p), move(q), b] };
}

function crosses(a: readonly Point[], b: readonly Point[]): boolean {
	const side = (p: Point, q: Point, r: Point) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
	for (let i = 0; i < a.length - 1; i++) {
		for (let j = 0; j < b.length - 1; j++) {
			const [p, q, r, s] = [a[i]!, a[i + 1]!, b[j]!, b[j + 1]!];
			if (side(p, q, r) * side(p, q, s) < 0 && side(r, s, p) * side(r, s, q) < 0) return true;
		}
	}
	return false;
}
