/**
 * Paints a tree scene onto a canvas (#206) through a camera: edges, glows, nodes and due rings, with
 * every dimmed node and edge on its own layer at 30%, under the bright ones. The status shapes are
 * `glyphs.ts`, so the tree and the rows show the same pixels. Values are from frame 26329.
 */
import type { Size } from './labelPlacement';
import { branchIconShapes } from './branchIcons';
import { drawShapes, glyphShapes, type CheckpointState, type NodeState } from './glyphs';
import { branchColor, hexA, ROLE } from './palette';
import type { TreeCamera } from './treeLabels';
import { toScreen } from './treeLabels';
import { RADAR_RADIUS, screenRadius, type Point } from './treeLayout';
import { DIM_ALPHA, type SceneEdge, type SceneNode, type TreeScene } from './treeScene';

const TAU = Math.PI * 2;
/** Glow reach as a multiple of the node's radius: branches 2.4, every other node 2.52 (frame 26329). */
const GLOW_REACH = { branch: 2.4, other: 2.52 } as const;
/** The due ring: 1.5px in the branch hue at 55%, 3px outside the node. */
export const DUE_RING = { width: 1.5, gap: 3, alpha: 0.55 } as const;

/** An edge's points on screen. A trunk starts at the radar's 100% ring, not its center (#205). */
export function edgeOnScreen(edge: SceneEdge, camera: TreeCamera, box: Size): Point[] {
	const points = edge.edge.points.map((point) => toScreen(camera, box, point));
	if (edge.edge.kind !== 'trunk') return points;
	const [x, y] = edge.edge.points[1]!;
	const length = Math.hypot(x, y) || 1;
	return [toScreen(camera, box, [(x / length) * RADAR_RADIUS, (y / length) * RADAR_RADIUS]), points[1]!];
}

function strokeEdge(g: CanvasRenderingContext2D, edge: SceneEdge, points: readonly Point[]): void {
	g.globalAlpha = edge.alpha;
	g.strokeStyle = edge.color;
	g.lineWidth = edge.width;
	g.lineCap = 'round';
	g.setLineDash(edge.dash ? [...edge.dash] : []);
	g.beginPath();
	g.moveTo(...points[0]!);
	if (points.length === 2) g.lineTo(...points[1]!);
	else g.bezierCurveTo(...points[1]!, ...points[2]!, ...points[3]!);
	g.stroke();
	g.setLineDash([]);
}

function glow(g: CanvasRenderingContext2D, node: SceneNode, x: number, y: number, r: number): void {
	const reach = r * (node.node.kind === 'branch' ? GLOW_REACH.branch : GLOW_REACH.other);
	const hue = branchColor(node.node.branchId);
	const gradient = g.createRadialGradient(x, y, 0, x, y, reach);
	gradient.addColorStop(0, hexA(hue, 0.34));
	gradient.addColorStop(0.45, hexA(hue, 0.12));
	gradient.addColorStop(1, hexA(hue, 0));
	g.globalAlpha = 1;
	g.fillStyle = gradient;
	g.beginPath();
	g.arc(x, y, reach, 0, TAU);
	g.fill();
}

function paintNode(g: CanvasRenderingContext2D, node: SceneNode, x: number, y: number, r: number): void {
	const hue = branchColor(node.node.branchId);
	g.globalAlpha = 1;
	if (node.node.kind === 'branch') {
		const planned = node.node.planned;
		const tone = planned ? hexA(hue, 0.6) : hue;
		drawShapes(g, [
			{
				kind: 'path',
				segs: [{ k: 'A', cx: x, cy: y, r, a0: 0, a1: TAU }, { k: 'Z' }],
				fill: ROLE['surface-card'],
				stroke: tone,
				width: 2,
				dash: planned ? [4, 3] : undefined
			},
			...branchIconShapes(node.node.id, x, y, r * 0.62, tone)
		]);
		return;
	}
	if (node.node.kind === 'checkpoint') drawShapes(g, glyphShapes('checkpoint', x, y, r, node.state as CheckpointState, hue));
	else drawShapes(g, glyphShapes(node.node.kind, x, y, r, node.state as NodeState, hue));
	if (node.due > 0) {
		g.globalAlpha = DUE_RING.alpha;
		g.strokeStyle = hue;
		g.lineWidth = DUE_RING.width;
		g.beginPath();
		g.arc(x, y, r + DUE_RING.gap + DUE_RING.width / 2, 0, TAU);
		g.stroke();
	}
}

/** Edges, then glows, then nodes, for the nodes and edges `pick` keeps. */
function paintLayer(g: CanvasRenderingContext2D, scene: TreeScene, camera: TreeCamera, box: Size, dimmed: boolean): void {
	const near = (x: number, y: number, pad: number) => x > -pad && y > -pad && x < box.w + pad && y < box.h + pad;
	for (const edge of scene.edges) if (edge.dimmed === dimmed) strokeEdge(g, edge, edgeOnScreen(edge, camera, box));
	const placed = scene.nodes
		.filter((node) => node.dimmed === dimmed)
		.map((node) => {
			const [x, y] = toScreen(camera, box, [node.node.x, node.node.y]);
			return { node, x, y, r: screenRadius(node.node.kind, camera.zoom) };
		})
		.filter(({ x, y, r }) => near(x, y, r * 3));
	for (const { node, x, y, r } of placed) if (node.glow) glow(g, node, x, y, r);
	for (const { node, x, y, r } of placed) paintNode(g, node, x, y, r);
	g.globalAlpha = 1;
}

/**
 * The tree without the radar. `dimLayer` is a spare canvas of the same size: dimmed nodes cover
 * their own edges there before the whole layer is drawn at 30%, so nothing shows through.
 */
export function paintTree(g: CanvasRenderingContext2D, dimLayer: HTMLCanvasElement | null, scene: TreeScene, camera: TreeCamera, box: Size, scale: number): void {
	if (dimLayer && scene.nodes.some((node) => node.dimmed)) {
		const d = dimLayer.getContext('2d')!;
		d.setTransform(1, 0, 0, 1, 0, 0);
		d.clearRect(0, 0, dimLayer.width, dimLayer.height);
		d.setTransform(scale, 0, 0, scale, 0, 0);
		paintLayer(d, scene, camera, box, true);
		g.save();
		g.setTransform(1, 0, 0, 1, 0, 0);
		g.globalAlpha = DIM_ALPHA;
		g.drawImage(dimLayer, 0, 0);
		g.restore();
	}
	paintLayer(g, scene, camera, box, false);
}

/** The minimap's lines are thinner, so lit ones are a little stronger (frame 26591): 90%, 55%, planned 50%. */
export function minimapAlpha(edge: SceneEdge): number {
	if (edge.dash) return 0.5;
	if (edge.color === ROLE['border-strong'] || edge.alpha === 1) return edge.alpha;
	return edge.alpha >= 0.8 ? 0.9 : 0.55;
}

/** The minimap: every drawn edge as a straight 1px line, in its edge color, fitted into `size` with `inset`. */
export function paintMinimap(
	g: CanvasRenderingContext2D,
	scene: TreeScene,
	fit: { scale: number; cx: number; cy: number },
	size: number
): void {
	const at = ([x, y]: Point): Point => [size / 2 + (x - fit.cx) * fit.scale, size / 2 + (y - fit.cy) * fit.scale];
	g.lineWidth = 1;
	g.lineCap = 'round';
	for (const edge of scene.edges) {
		if (edge.edge.kind === 'inPath' || edge.edge.kind === 'prerequisite') continue;
		const [from, to] = [edge.edge.points[0]!, edge.edge.points.at(-1)!];
		const start = edge.edge.kind === 'trunk' ? ([(to[0] / Math.hypot(...to)) * RADAR_RADIUS, (to[1] / Math.hypot(...to)) * RADAR_RADIUS] as Point) : from;
		g.globalAlpha = minimapAlpha(edge);
		g.strokeStyle = edge.color;
		g.beginPath();
		g.moveTo(...at(start));
		g.lineTo(...at(to));
		g.stroke();
	}
	g.globalAlpha = 1;
}
