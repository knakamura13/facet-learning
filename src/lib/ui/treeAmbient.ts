/**
 * The tree's ambient and celebration effects (Kyle, 2026-12-01). Every one is decoration under the
 * nodes and labels, never in the way of panning or zooming, and none runs under Reduce effects (the
 * map does not call them). Ambient ones are toned down, as the radar's breathing is.
 *
 * - Motes: faint specks behind the tree that move slower than it, so the canvas has depth.
 * - Flowing light: now and then a soft light runs out from the radar along a lit route.
 * - Mastery burst: a skill or path mastered since the tree was last shown sends a bright light down
 *   its route into the radar, and its branch's corner ripples.
 * - Location tint: the page takes a faint tint of the branch nearest the screen's center.
 * - Branch welcome: zooming into a branch the first time on a visit lights its paths one by one.
 */
import { branchColor as branchColorOf, hexA, ROLE } from './palette';
import type { Point } from './treeLayout';

const TAU = Math.PI * 2;

/** A small seeded random source, so the motes are the same on every visit. */
export function seeded(seed: number): () => number {
	let state = seed >>> 0 || 1;
	return () => {
		state ^= state << 13;
		state ^= state >>> 17;
		state ^= state << 5;
		return (state >>> 0) / 4294967296;
	};
}

// ---------- motes ----------

interface Mote {
	/** Spot in the field, centered on 0, in px at the home zoom. */
	x: number;
	y: number;
	/** 0.2 (far, moves least) to 0.65 (near). */
	depth: number;
	size: number;
	alpha: number;
	drift: number;
	phase: number;
}

/** Motes per million px of screen, and their field's margin past the screen edge. */
const MOTE_DENSITY = 70;
const MOTE_MARGIN = 24;

export class Motes {
	#motes: Mote[];

	constructor(seed = 7) {
		const random = seeded(seed);
		this.#motes = Array.from({ length: 220 }, () => {
			const depth = 0.2 + random() * 0.45;
			return {
				x: random() - 0.5,
				y: random() - 0.5,
				depth,
				size: 0.5 + depth * 1.6 + random() * 0.4,
				alpha: 0.05 + depth * 0.16,
				drift: 2 + random() * 5,
				phase: random() * TAU
			};
		});
	}

	/**
	 * Draws the motes for a camera: each moves `depth` times as far as the tree when it pans, and
	 * spreads by the zoom to the power `depth` when it zooms, wrapping round the screen.
	 */
	draw(g: CanvasRenderingContext2D, box: { w: number; h: number }, camera: { x: number; y: number; zoom: number }, homeZoom: number, time: number, strength: number): void {
		if (strength <= 0) return;
		const [w, h] = [box.w + 2 * MOTE_MARGIN, box.h + 2 * MOTE_MARGIN];
		const count = Math.min(this.#motes.length, Math.round((box.w * box.h * MOTE_DENSITY) / 1e6));
		const wrap = (value: number, size: number) => ((value % size) + size) % size;
		g.save();
		g.fillStyle = ROLE['text-primary'];
		for (let index = 0; index < count; index++) {
			const mote = this.#motes[index]!;
			const spread = (camera.zoom / homeZoom) ** mote.depth;
			const sway = Math.sin(time / mote.drift + mote.phase) * 6;
			const x = wrap(mote.x * w * spread - camera.x * camera.zoom * mote.depth + sway, w) - MOTE_MARGIN;
			const y = wrap(mote.y * h * spread - camera.y * camera.zoom * mote.depth + time * mote.drift * 0.6, h) - MOTE_MARGIN;
			g.globalAlpha = mote.alpha * strength;
			g.beginPath();
			g.arc(x, y, mote.size, 0, TAU);
			g.fill();
		}
		g.restore();
	}
}

// ---------- lights that run along routes ----------

/** A light running along a route of edges, out from the radar or (a burst) in toward it. */
export interface Runner {
	/** Edge keys from the radar outward. */
	route: readonly string[];
	color: string;
	start: number;
	/** In s. */
	duration: number;
	inward: boolean;
	burst: boolean;
	/** The branch whose radar corner ripples when a burst arrives. */
	branchId: string;
}

/** A point `share` (0 to 1) of the way along a polyline. */
export function along(points: readonly Point[], share: number): Point | null {
	if (points.length === 0) return null;
	const lengths = points.slice(1).map((point, index) => Math.hypot(point[0] - points[index]![0], point[1] - points[index]![1]));
	const total = lengths.reduce((sum, length) => sum + length, 0);
	let left = Math.max(0, Math.min(1, share)) * total;
	for (let index = 0; index < lengths.length; index++) {
		const length = lengths[index]!;
		if (left <= length || index === lengths.length - 1) {
			const t = length === 0 ? 0 : Math.min(1, left / length);
			const [a, b] = [points[index]!, points[index + 1]!];
			return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
		}
		left -= length;
	}
	return points[0]!;
}

/**
 * Flowing light: one every few seconds, two at most at once, at about 260 px a second: a bright
 * head with a tail along the line behind it (`tail` px).
 */
export const FLOW = { every: 2.6, most: 2, speed: 260, radius: 2, halo: 7, tail: 56, width: 2.5, alpha: 0.7 } as const;
/** A burst: faster, larger and brighter, then a ripple at the radar corner. */
export const BURST = { speed: 560, radius: 3, halo: 11, tail: 96, width: 3.5, alpha: 1, ripple: 0.8, rippleReach: 42 } as const;

/** The line's length in px. */
function lengthOf(points: readonly Point[]): number {
	let total = 0;
	for (let index = 1; index < points.length; index++) total += Math.hypot(points[index]![0] - points[index - 1]![0], points[index]![1] - points[index - 1]![1]);
	return total;
}

/**
 * Draws a runner at `now` along `line` (its route in px now, from the radar out). Returns false once
 * it has finished.
 */
export function drawRunner(g: CanvasRenderingContext2D, runner: Runner, line: readonly Point[], now: number): boolean {
	const t = (now - runner.start) / runner.duration;
	if (t >= 1 || line.length < 2) return false;
	if (t < 0) return true;
	const share = runner.inward ? 1 - t : t;
	const style = runner.burst ? BURST : FLOW;
	// Fades in over the first fifth and out over the last.
	const fade = Math.min(1, t / 0.2, (1 - t) / 0.2) * style.alpha;
	const head = along(line, share);
	if (!head) return true;
	const total = lengthOf(line) || 1;
	// The tail runs back along the line, the way the light came from.
	const back = (style.tail / total) * (runner.inward ? 1 : -1);
	const tail = Array.from({ length: 9 }, (_, index) => along(line, share + (back * (8 - index)) / 8)!);
	g.save();
	g.globalCompositeOperation = 'lighter';
	g.lineCap = 'round';
	g.lineJoin = 'round';
	const fadeTail = g.createLinearGradient(tail[0]![0], tail[0]![1], head[0], head[1]);
	fadeTail.addColorStop(0, hexA(runner.color, 0));
	fadeTail.addColorStop(1, hexA(runner.color, fade));
	g.strokeStyle = fadeTail;
	g.lineWidth = style.width;
	g.beginPath();
	tail.forEach(([x, y], index) => (index === 0 ? g.moveTo(x, y) : g.lineTo(x, y)));
	g.stroke();
	const halo = g.createRadialGradient(head[0], head[1], 0, head[0], head[1], style.halo);
	halo.addColorStop(0, hexA(runner.color, fade * 0.8));
	halo.addColorStop(1, hexA(runner.color, 0));
	g.fillStyle = halo;
	g.beginPath();
	g.arc(head[0], head[1], style.halo, 0, TAU);
	g.fill();
	g.fillStyle = hexA('#ffffff', fade);
	g.beginPath();
	g.arc(head[0], head[1], style.radius, 0, TAU);
	g.fill();
	g.restore();
	return true;
}

/** An expanding ring in a branch hue at a radar corner, after a burst arrives. */
export interface Ripple {
	branchId: string;
	color: string;
	start: number;
}

export function drawRipple(g: CanvasRenderingContext2D, ripple: Ripple, [x, y]: Point, now: number): boolean {
	const t = (now - ripple.start) / BURST.ripple;
	if (t >= 1) return false;
	if (t < 0) return true;
	const eased = 1 - (1 - t) ** 3;
	g.save();
	g.strokeStyle = ripple.color;
	for (const [lag, width] of [
		[0, 2],
		[0.18, 1.25]
	] as const) {
		const u = Math.max(0, eased - lag);
		g.globalAlpha = (1 - t) * 0.85 * (u > 0 ? 1 : 0);
		g.lineWidth = width;
		g.beginPath();
		g.arc(x, y, 3 + u * BURST.rippleReach, 0, TAU);
		g.stroke();
	}
	g.restore();
	return true;
}

// ---------- location tint ----------

/** The tint at full weight, and how fast it crossfades (per second). */
export const TINT = { alpha: 0.075, rate: 2.5 } as const;

/** Eases each branch's tint weight toward 1 for `nearest` and 0 for the rest, in place. */
export function stepTint(weights: Map<string, number>, nearest: string | null, dt: number): boolean {
	const blend = 1 - Math.exp(-TINT.rate * dt);
	let moving = false;
	for (const key of new Set([...weights.keys(), ...(nearest ? [nearest] : [])])) {
		const target = key === nearest ? 1 : 0;
		const now = weights.get(key) ?? 0;
		const next = Math.abs(target - now) < 0.004 ? target : now + (target - now) * blend;
		if (next === 0) weights.delete(key);
		else weights.set(key, next);
		moving ||= next !== target;
	}
	return moving;
}

export function drawTint(g: CanvasRenderingContext2D, box: { w: number; h: number }, weights: ReadonlyMap<string, number>, color: (branchId: string) => string): void {
	for (const [branchId, weight] of weights) {
		const reach = Math.hypot(box.w, box.h) * 0.6;
		const gradient = g.createRadialGradient(box.w / 2, box.h / 2, 0, box.w / 2, box.h / 2, reach);
		gradient.addColorStop(0, hexA(color(branchId), TINT.alpha * weight));
		gradient.addColorStop(1, hexA(color(branchId), 0));
		g.fillStyle = gradient;
		g.fillRect(0, 0, box.w, box.h);
	}
}

// ---------- branch welcome ----------

/** Each step out from the branch lights this much later, in s, for this long. */
export const WELCOME = { step: 0.09, length: 0.6, lift: 0.75 } as const;

/** The lift a node `depth` steps out from its branch has, `elapsed` s into the welcome. */
export function welcomeLift(depth: number, elapsed: number): number {
	const u = (elapsed - depth * WELCOME.step) / WELCOME.length;
	return u <= 0 || u >= 1 ? 0 : Math.sin(Math.PI * u) * WELCOME.lift;
}

/** How long a welcome runs for a branch whose deepest node is `deepest` steps out, in s. */
export const welcomeLength = (deepest: number): number => deepest * WELCOME.step + WELCOME.length;

// ---------- the pointer light ----------

/** The pointer light: how far it reaches, in px, and how much it brightens at its center. */
export const POINTER_LIGHT = { reach: 150, alpha: 0.3 } as const;

/** Brightens only what is already drawn near the pointer (`source-atop`), by `strength` (0 to 1). */
export function drawPointerLight(g: CanvasRenderingContext2D, [x, y]: Point, strength: number): void {
	if (strength <= 0.01) return;
	const reach = POINTER_LIGHT.reach;
	const light = g.createRadialGradient(x, y, 0, x, y, reach);
	light.addColorStop(0, hexA(ROLE['text-primary'], POINTER_LIGHT.alpha * strength));
	light.addColorStop(1, hexA(ROLE['text-primary'], 0));
	g.save();
	g.globalCompositeOperation = 'source-atop';
	g.fillStyle = light;
	g.fillRect(x - reach, y - reach, reach * 2, reach * 2);
	g.restore();
}

// ---------- the effects together ----------

/** What the effects need from the tree: routes out from the radar, and where they are on screen now. */
export interface EffectsWorld {
	/** Edge keys from the radar out to a node. */
	routeTo(key: string): string[];
	/** A route as one line in px now, from the radar's center out. */
	line(route: readonly string[]): Point[];
}

/** A route's end, for a light: the node it reaches, and its branch. */
export interface RouteEnd {
	key: string;
	branchId: string;
}

/** A node a welcome lights: its key, its steps out from the branch, and the edge into it. */
export interface WelcomeNode {
	key: string;
	depth: number;
	edge: string | null;
}

/**
 * The tree's running effects, for one map: lights on routes, ripples, the tint, the welcome and the
 * flashes a burst adds. The map decides when each starts; this keeps their state, their lift and
 * their drawing.
 */
export class TreeEffects {
	readonly motes = new Motes();
	#tint = new Map<string, number>();
	#runners: Runner[] = [];
	#ripples: Ripple[] = [];
	#nextFlow = 0;
	#welcome: { start: number; length: number; nodes: readonly WelcomeNode[] } | null = null;
	#welcomed = new Set<string>();
	/** Lift a burst adds to a node as it leaves, until the time given (s). */
	#flashes: { key: string; until: number }[] = [];

	/** Whether a light or ripple is running. */
	get running(): boolean {
		return this.#runners.length > 0 || this.#ripples.length > 0;
	}

	/** Every few seconds, a light out along the route to one of `ends`, two at most at once. */
	flow(time: number, ends: readonly RouteEnd[], world: EffectsWorld, random = Math.random): void {
		if (time < this.#nextFlow) return;
		this.#nextFlow = time + FLOW.every * (0.7 + random() * 0.6);
		if (this.#runners.filter((runner) => !runner.burst).length >= FLOW.most) return;
		const end = ends[Math.floor(random() * ends.length)];
		if (!end) return;
		const route = world.routeTo(end.key);
		const length = lengthOf(world.line(route));
		if (length < 20) return;
		this.#runners.push({ route, color: branchColorOf(end.branchId), start: time, duration: Math.min(4, Math.max(0.8, length / FLOW.speed)), inward: false, burst: false, branchId: end.branchId });
	}

	/** A burst from each of `paths` (four at most) into the radar, one after another from `start`, each flashing its node. */
	burst(paths: readonly RouteEnd[], start: number, world: EffectsWorld): void {
		paths.slice(0, 4).forEach((path, index) => {
			const at = start + index * 0.35;
			this.#runners.push({ route: world.routeTo(path.key), color: branchColorOf(path.branchId), start: at, duration: 0.9, inward: true, burst: true, branchId: path.branchId });
			this.#flashes.push({ key: path.key, until: at + 0.5 });
		});
	}

	/** Whether a branch was welcomed on this map already. */
	welcomed(branchId: string): boolean {
		return this.#welcomed.has(branchId);
	}

	/** Lights `nodes` one step after another, once per branch per map. */
	welcome(branchId: string, time: number, nodes: readonly WelcomeNode[]): void {
		if (this.#welcomed.has(branchId)) return;
		this.#welcomed.add(branchId);
		this.#welcome = { start: time, length: welcomeLength(Math.max(0, ...nodes.map((node) => node.depth))), nodes };
	}

	/** Adds the welcome's and the flashes' lift at `time` to `lit`, keeping the larger of two. */
	raise(lit: Map<string, number>, time: number): void {
		const raise = (key: string, lift: number) => lift > 0 && lit.set(key, Math.max(lit.get(key) ?? 0, lift));
		const welcome = this.#welcome;
		if (welcome) {
			const elapsed = time - welcome.start;
			if (elapsed > welcome.length) this.#welcome = null;
			for (const node of welcome.nodes) {
				const lift = welcomeLift(node.depth, elapsed);
				raise(node.key, lift);
				if (node.edge) raise(node.edge, lift);
			}
		}
		this.#flashes = this.#flashes.filter((flash) => flash.until > time);
		for (const flash of this.#flashes) raise(flash.key, 1);
	}

	/** Ends everything running and queued at once: Reduce effects turned on (Codex on PR 253). */
	stop(): void {
		this.#runners = [];
		this.#ripples = [];
		this.#flashes = [];
		this.#welcome = null;
		this.#tint.clear();
	}

	/** Eases the tint toward the branch the camera looks at. Returns whether it still moves. */
	step(dt: number, region: string | null): boolean {
		return stepTint(this.#tint, region, dt);
	}

	/** The tint and the motes, behind everything. */
	drawBack(g: CanvasRenderingContext2D, box: { w: number; h: number }, camera: { x: number; y: number; zoom: number }, homeZoom: number, time: number, strength: number): void {
		drawTint(g, box, this.#tint, branchColorOf);
		this.motes.draw(g, box, camera, homeZoom, time, strength);
	}

	/** The lights on their routes and the ripples, over the tree. `corner` is a branch's radar corner in px now. */
	drawFront(g: CanvasRenderingContext2D, time: number, world: EffectsWorld, corner: (branchId: string) => Point | null): void {
		this.#runners = this.#runners.filter((runner) => {
			const going = drawRunner(g, runner, world.line(runner.route), time);
			// A burst that reaches the radar ripples at its branch's corner.
			if (!going && runner.burst) this.#ripples.push({ branchId: runner.branchId, color: runner.color, start: time });
			return going;
		});
		this.#ripples = this.#ripples.filter((ripple) => {
			const at = corner(ripple.branchId);
			return at ? drawRipple(g, ripple, at, time) : false;
		});
	}
}
