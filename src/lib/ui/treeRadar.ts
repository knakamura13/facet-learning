/**
 * The progress radar at the tree's center (#206), with the Radar Lab settings Kyle approved (Tree
 * home log, text 9737): one corner per branch with lessons, at the share of its skills mastered,
 * never below 8% of the 100% ring. Colored through the branch hues with hard stops. Fill 30%,
 * outline 60% at 1.5px, an outer glow at 35% and 40px that breathes slowly (still under Reduce
 * effects), a radial shine from the center at 30%, and 2px dots in the branch hue at each corner.
 *
 * On the home the 100% and 50% rings gave way to one axis per branch (Kyle, 2026-12-01): a faint
 * line in the branch hue, as wide as a trunk, from the branch's corner out to the 100% mark, where
 * its trunk continues it. Every branch runs into the radar, and a near-empty radar reads as the hub
 * the branches meet at instead of a speck inside an empty ring. An axis breaks around any label
 * over it. The result screens keep the rings.
 */
import { hexA, ROLE } from './palette';
import type { RadarAxis } from './treeScene';

const TAU = Math.PI * 2;
export const RADAR_FLOOR = 0.08;
export const RADAR = { fill: 0.3, stroke: 0.6, strokeWidth: 1.5, glow: 0.35, glowRadius: 40, shine: 0.3, dot: 2, ring: 0.08 } as const;
/** The home's axes: as wide as a trunk, in the branch hue. A lit axis (hover) is as bright and wide as a lit trunk. */
export const AXIS = { alpha: 0.2, width: 2, litAlpha: 1, litWidth: 3 } as const;
/**
 * How the home lights a line under the pointer: a soft halo `halo` px wider at `haloAlpha`, and the
 * line itself whitened by `whiten` at full lift. Axes, trunks and edges share it, so a lit route
 * reads as one line.
 */
export const LIT = { halo: 8, haloAlpha: 0.3, whiten: 0.35 } as const;

/** `hex` mixed toward white by `share` (0 to 1), as `#rrggbb`. */
export function whiten(hex: string, share: number): string {
	const n = parseInt(hex.slice(1), 16);
	const mix = (channel: number) => Math.round(channel + (255 - channel) * share);
	return `#${[n >> 16, (n >> 8) & 255, n & 255].map((channel) => mix(channel).toString(16).padStart(2, '0')).join('')}`;
}
/** One slow breath of the glow, in ms (the tree breathes on a 5s loop). */
const BREATH_MS = 5000;

export interface RadarVertex {
	angle: number;
	r: number;
	color: string;
	branchId?: string;
}

/** Corners at `radius` times each value, held at the floor so zero never collapses to the center. */
export function radarVertices(axes: readonly RadarAxis[], values: readonly number[], radius: number): RadarVertex[] {
	return axes.map((axis, index) => ({
		angle: axis.angle,
		r: Math.min(1, Math.max(RADAR_FLOOR, values[index] ?? 0)) * radius,
		color: axis.color,
		branchId: axis.branchId
	}));
}

/**
 * Hard color stops around the center, from the first corner's angle: each branch owns the wedge up
 * to halfway to its neighbors. Offsets are shares of a full turn.
 */
export function radarStops(vertices: readonly RadarVertex[]): { start: number; stops: [number, string][] } {
	const start = vertices[0]?.angle ?? 0;
	if (vertices.length < 2) return { start, stops: vertices.length ? [[0, vertices[0]!.color], [1, vertices[0]!.color]] : [] };
	const offset = (angle: number) => ((((angle - start) % TAU) + TAU) % TAU) / TAU;
	const at = vertices.map((vertex) => offset(vertex.angle));
	const stops: [number, string][] = [[0, vertices[0]!.color]];
	vertices.forEach((vertex, index) => {
		const next = index + 1 < vertices.length ? at[index + 1]! : 1;
		const edge = (at[index]! + next) / 2;
		stops.push([edge, vertex.color], [edge, vertices[(index + 1) % vertices.length]!.color]);
	});
	stops.push([1, vertices[0]!.color]);
	return { start, stops };
}

function shape(cx: number, cy: number, vertices: readonly RadarVertex[]): Path2D {
	const path = new Path2D();
	vertices.forEach((vertex, index) => {
		const [x, y] = [cx + Math.cos(vertex.angle) * vertex.r, cy + Math.sin(vertex.angle) * vertex.r];
		if (index === 0) path.moveTo(x, y);
		else path.lineTo(x, y);
	});
	path.closePath();
	return path;
}

function paint(g: CanvasRenderingContext2D, cx: number, cy: number, vertices: readonly RadarVertex[]): CanvasGradient {
	const { start, stops } = radarStops(vertices);
	const gradient = g.createConicGradient(start, cx, cy);
	for (const [offset, color] of stops) gradient.addColorStop(offset, color);
	return gradient;
}

/** The faint 100% and 50% rings. Labels run over them. */
export function drawRings(g: CanvasRenderingContext2D, cx: number, cy: number, radius: number): void {
	g.save();
	g.lineWidth = 1;
	g.strokeStyle = hexA(ROLE['text-primary'], RADAR.ring);
	for (const share of [1, 0.5]) {
		g.beginPath();
		g.arc(cx, cy, radius * share, 0, TAU);
		g.stroke();
	}
	g.restore();
}

/**
 * The home's axes, from each branch's corner out to the 100% mark, in its hue. Butt ends, so each
 * meets its trunk without a seam. `lift` (0 to 1, by branch) brightens the one the pointer is on.
 * They are not label obstacles; the map breaks them around labels instead.
 */
export function drawAxes(g: CanvasRenderingContext2D, cx: number, cy: number, radius: number, vertices: readonly RadarVertex[], lift: (branchId: string) => number = () => 0): void {
	g.save();
	g.lineCap = 'butt';
	for (const vertex of vertices) {
		if (vertex.r >= radius - 0.5) continue;
		const lit = vertex.branchId ? lift(vertex.branchId) : 0;
		const [dx, dy] = [Math.cos(vertex.angle), Math.sin(vertex.angle)];
		const line = () => {
			g.beginPath();
			g.moveTo(cx + dx * vertex.r, cy + dy * vertex.r);
			g.lineTo(cx + dx * radius, cy + dy * radius);
			g.stroke();
		};
		if (lit > 0.02) {
			g.globalAlpha = LIT.haloAlpha * lit;
			g.lineWidth = AXIS.width + LIT.halo * lit;
			g.strokeStyle = vertex.color;
			line();
		}
		g.globalAlpha = AXIS.alpha + (AXIS.litAlpha - AXIS.alpha) * lit;
		g.lineWidth = AXIS.width + (AXIS.litWidth - AXIS.width) * lit;
		g.strokeStyle = whiten(vertex.color, LIT.whiten * lit);
		line();
	}
	g.restore();
}

/**
 * The glow, drawn once per shape into its own canvas: a blurred, wider copy of the outline with the
 * shape cut out, so only the outside glows. The blur goes through a shadow, which every engine
 * draws (WebKit has no canvas `filter`).
 */
export function glowLayer(vertices: readonly RadarVertex[], radius: number, scale: number): { canvas: HTMLCanvasElement; offset: number } | null {
	if (vertices.length < 2 || typeof document === 'undefined') return null;
	const pad = RADAR.glowRadius * 2;
	const size = Math.ceil((radius + pad) * 2);
	const canvas = document.createElement('canvas');
	canvas.width = canvas.height = Math.ceil(size * scale);
	const g = canvas.getContext('2d');
	if (!g) return null;
	const c = size / 2;
	const path = shape(c, c, vertices);
	const far = canvas.width + 64;
	g.setTransform(scale, 0, 0, scale, -far, 0);
	g.shadowColor = '#fff';
	g.shadowBlur = RADAR.glowRadius * scale;
	g.shadowOffsetX = far;
	g.lineJoin = 'round';
	g.lineWidth = RADAR.glowRadius * 0.6;
	g.strokeStyle = '#fff';
	g.stroke(path);
	g.shadowColor = 'transparent';
	g.setTransform(scale, 0, 0, scale, 0, 0);
	g.globalCompositeOperation = 'source-in';
	g.fillStyle = paint(g, c, c, vertices);
	g.fillRect(0, 0, size, size);
	g.globalCompositeOperation = 'destination-out';
	g.fillStyle = '#000';
	g.fill(path);
	return { canvas, offset: c };
}

/** The glow's strength now: a slow breath, held still under Reduce effects. */
export function glowStrength(now: number, reduced: boolean): number {
	return RADAR.glow * (reduced ? 1 : 0.8 + 0.2 * Math.sin((now / BREATH_MS) * TAU));
}

/**
 * Fill, shine, outline and corner dots. The glow is blitted under this by the caller. `lift` grows a
 * branch's corner dot (hover); `light` moves the shine's brightest point toward a spot in px (the
 * pointer), up to a third of the way out.
 */
export function drawRadar(
	g: CanvasRenderingContext2D,
	cx: number,
	cy: number,
	radius: number,
	vertices: readonly RadarVertex[],
	alpha = 1,
	lift: (branchId: string) => number = () => 0,
	light: readonly [number, number] | null = null
): void {
	if (vertices.length === 0 || alpha <= 0) return;
	const path = shape(cx, cy, vertices);
	g.save();
	g.globalAlpha = RADAR.fill * alpha;
	g.fillStyle = paint(g, cx, cy, vertices);
	g.fill(path);

	g.save();
	g.clip(path);
	g.globalAlpha = alpha;
	let [sx, sy] = [cx, cy];
	if (light) {
		const [dx, dy] = [light[0] - cx, light[1] - cy];
		const reach = Math.hypot(dx, dy);
		const lean = Math.min(reach, radius / 3) / (reach || 1);
		[sx, sy] = [cx + dx * lean, cy + dy * lean];
	}
	const shine = g.createRadialGradient(sx, sy, 0, cx, cy, radius * 0.9);
	shine.addColorStop(0, hexA(ROLE['text-primary'], 0.5 * RADAR.shine));
	shine.addColorStop(0.55, hexA(ROLE['text-primary'], 0.12 * RADAR.shine));
	shine.addColorStop(1, hexA(ROLE['text-primary'], 0));
	g.fillStyle = shine;
	g.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
	g.restore();

	g.globalAlpha = RADAR.stroke * alpha;
	g.lineJoin = 'round';
	g.lineWidth = RADAR.strokeWidth;
	g.strokeStyle = paint(g, cx, cy, vertices);
	g.stroke(path);

	g.globalAlpha = alpha;
	for (const vertex of vertices) {
		const [x, y] = [cx + Math.cos(vertex.angle) * vertex.r, cy + Math.sin(vertex.angle) * vertex.r];
		const dot = RADAR.dot * (1 + 0.9 * (vertex.branchId ? lift(vertex.branchId) : 0));
		g.beginPath();
		g.arc(x, y, dot + 1.5, 0, TAU);
		g.fillStyle = ROLE['surface-page'];
		g.fill();
		g.beginPath();
		g.arc(x, y, dot, 0, TAU);
		g.fillStyle = vertex.color;
		g.fill();
	}
	g.restore();
}

/** A damped spring toward a target, for progress changes (Radar Lab: stiffness 140, damping 13). */
export class Spring {
	value: number;
	target: number;
	private velocity = 0;
	constructor(value: number) {
		this.value = value;
		this.target = value;
	}
	/** Advances `dt` seconds. Returns whether it is still moving. */
	step(dt: number): boolean {
		if (this.value === this.target && this.velocity === 0) return false;
		const accel = -140 * (this.value - this.target) - 13 * this.velocity;
		this.velocity += accel * dt;
		this.value += this.velocity * dt;
		if (Math.abs(this.velocity) < 1e-4 && Math.abs(this.value - this.target) < 1e-4) {
			this.value = this.target;
			this.velocity = 0;
		}
		return true;
	}
	snap(value: number): void {
		this.value = this.target = value;
		this.velocity = 0;
	}
}
