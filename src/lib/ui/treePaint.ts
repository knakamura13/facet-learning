/**
 * Paints a tree scene onto a canvas (#206) through a camera: edges, glows, nodes and due rings, with
 * every dimmed node and edge on its own layer at 30%, under the bright ones. The status shapes are
 * `glyphs.ts`, so the tree and the rows show the same pixels. Values are from frame 26329.
 */
import type { Size } from './labelPlacement';
import { branchIconShapes } from './branchIcons';
import { drawShapes, glyphExtent, glyphShapes, type CheckpointState, type NodeState } from './glyphs';
import { branchColor, hexA, ROLE } from './palette';
import { toScreen, type Rect, type ScreenNode, type TreeCamera } from './treeLabels';
import type { RadarVertex } from './treeRadar';
import { RADAR } from './treeRadar';
import { RADAR_RADIUS, screenRadius, type Point } from './treeLayout';
import { DIM_ALPHA, type SceneEdge, type SceneNode, type TreeScene } from './treeScene';

const TAU = Math.PI * 2;
/** Glow reach as a multiple of the node's radius: branches 2.4, every other node 2.52 (frame 26329). */
const GLOW_REACH = { branch: 2.4, other: 2.52 } as const;
/** The due ring: 1.5px in the branch hue at 55%, 3px outside the node. */
export const DUE_RING = { width: 1.5, gap: 3, alpha: 0.55 } as const;
/**
 * The selection ring on the item the sheet highlights (frame 14692): 1.5px dashed 3/3 in the
 * branch hue, 5px outside the node, with four ticks from 3px to 7px outside the ring.
 */
export const SELECTION_RING = { gap: 5, width: 1.5, dash: [3, 3], tickFrom: 3, tickTo: 7 } as const;

function selectionRing(g: CanvasRenderingContext2D, node: SceneNode, x: number, y: number, r: number): void {
	const ring = r + SELECTION_RING.gap;
	g.globalAlpha = 1;
	g.strokeStyle = branchColor(node.node.branchId);
	g.lineWidth = SELECTION_RING.width;
	g.setLineDash([...SELECTION_RING.dash]);
	g.beginPath();
	g.arc(x, y, ring, 0, TAU);
	g.stroke();
	g.setLineDash([]);
	g.lineCap = 'butt';
	g.beginPath();
	for (let quarter = 0; quarter < 4; quarter++) {
		const [dx, dy] = [Math.cos((quarter * Math.PI) / 2), Math.sin((quarter * Math.PI) / 2)];
		g.moveTo(x + dx * (ring + SELECTION_RING.tickFrom), y + dy * (ring + SELECTION_RING.tickFrom));
		g.lineTo(x + dx * (ring + SELECTION_RING.tickTo), y + dy * (ring + SELECTION_RING.tickTo));
	}
	g.stroke();
}

/** A node's drawn radius in px: its kind's at the zoom, or more where the scene asks (`minRadius`). */
export const nodeRadius = (node: SceneNode, zoom: number): number => Math.max(screenRadius(node.node.kind, zoom), node.minRadius ?? 0);

/** The opacity of the layer a node or edge is drawn in. */
export const layerOpacity = (item: SceneNode | SceneEdge): number => item.opacity ?? (item.dimmed ? DIM_ALPHA : 1);

/**
 * An edge's points on screen. A trunk starts at the radar's 100% ring, not its center (#205), unless
 * `fromCenter` (the result screens, #220).
 */
export function edgeOnScreen(edge: SceneEdge, camera: TreeCamera, box: Size, fromCenter = false): Point[] {
	const points = edge.edge.points.map((point) => toScreen(camera, box, point));
	if (edge.edge.kind !== 'trunk' || fromCenter) return points;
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

/** Edges, then glows, then nodes, for the nodes and edges drawn at `opacity`. */
function paintLayer(g: CanvasRenderingContext2D, scene: TreeScene, camera: TreeCamera, box: Size, opacity: number): void {
	const near = (x: number, y: number, pad: number) => x > -pad && y > -pad && x < box.w + pad && y < box.h + pad;
	for (const edge of scene.edges) if (layerOpacity(edge) === opacity) strokeEdge(g, edge, edgeOnScreen(edge, camera, box, scene.trunkFromCenter));
	const placed = scene.nodes
		.filter((node) => layerOpacity(node) === opacity)
		.map((node) => {
			const [x, y] = toScreen(camera, box, [node.node.x, node.node.y]);
			return { node, x, y, r: nodeRadius(node, camera.zoom) };
		})
		.filter(({ x, y, r }) => near(x, y, r * 3));
	for (const { node, x, y, r } of placed) if (node.glow) glow(g, node, x, y, r);
	for (const { node, x, y, r } of placed) paintNode(g, node, x, y, r);
	for (const { node, x, y, r } of placed) if (node.node.key === scene.ring) selectionRing(g, node, x, y, r);
	g.globalAlpha = 1;
}

/**
 * The tree without the radar. `dimLayer` is a spare canvas of the same size: each faded layer (30%
 * on the home; 33% and 60% on a result screen) is drawn there first, its nodes covering their own
 * edges, then onto the tree at its opacity, faintest first, so nothing shows through.
 */
export function paintTree(g: CanvasRenderingContext2D, dimLayer: HTMLCanvasElement | null, scene: TreeScene, camera: TreeCamera, box: Size, scale: number): void {
	const d = dimLayer?.getContext('2d');
	const faded = [...new Set([...scene.nodes, ...scene.edges].map(layerOpacity))].filter((opacity) => opacity < 1).sort((a, b) => a - b);
	for (const opacity of dimLayer && d ? faded : []) {
		d!.setTransform(1, 0, 0, 1, 0, 0);
		d!.clearRect(0, 0, dimLayer!.width, dimLayer!.height);
		d!.setTransform(scale, 0, 0, scale, 0, 0);
		paintLayer(d!, scene, camera, box, opacity);
		g.save();
		g.setTransform(1, 0, 0, 1, 0, 0);
		g.globalAlpha = opacity;
		g.drawImage(dimLayer!, 0, 0);
		g.restore();
	}
	paintLayer(g, scene, camera, box, 1);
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

/**
 * What the label solver needs from a drawn scene, in px. Each node at its drawn reach (a checkpoint's
 * diamond corners, a due ring), every edge, and the radar: its outline as lines and its corner dots
 * as small blocked squares, so no label crosses the shape. The faint rings stay behind labels.
 */
export function labelGeometry(
	scene: TreeScene,
	camera: TreeCamera,
	box: Size,
	radar: readonly RadarVertex[]
): { nodes: ScreenNode[]; edges: Point[][]; blocked: Rect[] } {
	const nodes = scene.nodes.map((one) => {
		const [x, y] = toScreen(camera, box, [one.node.x, one.node.y]);
		const r = nodeRadius(one, camera.zoom);
		const ringed = one.node.key === scene.ring ? r + SELECTION_RING.gap + SELECTION_RING.tickTo + 1 : 0;
		const reach = Math.max(glyphExtent(one.node.kind, one.state, r), one.due > 0 ? r + DUE_RING.gap + DUE_RING.width : 0, ringed);
		return { key: one.node.key, x, y, r: reach };
	});
	const [cx, cy] = toScreen(camera, box, [0, 0]);
	const corners = radar.map((vertex): Point => [cx + Math.cos(vertex.angle) * vertex.r, cy + Math.sin(vertex.angle) * vertex.r]);
	const outline = corners.length > 1 ? corners.map((corner, index): Point[] => [corner, corners[(index + 1) % corners.length]!]) : [];
	const dot = RADAR.dot + 1.5;
	return {
		nodes,
		edges: [...scene.edges.map((edge) => edgeOnScreen(edge, camera, box, scene.trunkFromCenter)), ...outline],
		blocked: corners.map(([x, y]) => ({ x: x - dot, y: y - dot, w: dot * 2, h: dot * 2 }))
	};
}
