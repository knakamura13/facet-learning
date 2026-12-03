/**
 * The living tree: every drawn node hangs on a spring at its resting spot on screen, so the tree
 * moves like something physical instead of a picture being slid around. Pure (no DOM, no clock);
 * the map steps it once per frame and paints each node at its pose.
 *
 * - Camera lag: when the camera moves, each node falls a little behind its resting spot and springs
 *   back with a small wobble. Branches are heavy and lag least, skills most, and each node's lag is
 *   a little different so the tree never moves in lockstep. Pans, zooms and flies all feel elastic.
 * - Hover: the node under the pointer grows, and its neighbors lean away to make room for it.
 * - Lift: hovered nodes and edges, and the route back to the radar, brighten (0 to 1).
 * - Grow-in: a node that appears grows out of its parent, a path's skills one after another.
 * - Sway: at rest each node drifts a pixel or two on a slow loop, so the tree looks alive.
 * - Tug: a node held and dragged follows the pointer on an elastic leash, pulling its neighbors a
 *   little with it, and springs back when let go.
 *
 * With Reduce effects nothing moves: every node rests at its spot at full size, and lift alone
 * still shows what the pointer is on.
 */
import type { Point, TreeNodeKind } from './treeLayout';

/** Where a node is drawn now, relative to its resting spot, and how strongly. */
export interface NodePose {
	/** Offset from the resting spot, in px. */
	dx: number;
	dy: number;
	/** Multiplies the drawn radius: hover growth and grow-in. */
	scale: number;
	/** Hover emphasis, 0 to 1. */
	lift: number;
	/** How far the node has grown in, 0 to 1 (it may overshoot a little). */
	reveal: number;
}

export const REST_POSE: NodePose = Object.freeze({ dx: 0, dy: 0, scale: 1, lift: 0, reveal: 1 });

export interface MotionNode {
	key: string;
	kind: TreeNodeKind;
	/** The resting spot on screen now, in px. */
	x: number;
	y: number;
	/**
	 * The node it grows out of when it first appears, which must come earlier in `nodes`; it follows
	 * that node as both move. `from` is the spot to grow from when it has none (the radar's center).
	 */
	parent: string | null;
	from: Point | null;
	/** Steps from the radar: a branch is 1, a path under it 2, and so on. */
	depth: number;
}

export interface MotionInput {
	nodes: readonly MotionNode[];
	/** The node under the pointer: it grows and its neighbors make room. */
	hover: string | null;
	/** Lift targets (0 to 1) for nodes and edges by key; any key left out fades to 0. */
	lit: ReadonlyMap<string, number>;
	/** Seconds on a steady clock, for the sway. */
	time: number;
	/** The sway's reach in px, 0 for none. */
	sway: number;
	/** Reduce effects: nothing moves. */
	reduced: boolean;
	/** The first nodes ever seen grow out from the radar, branch by branch, then path by path. */
	intro: boolean;
	/** A node held and dragged by (`dx`, `dy`) px from its spot. */
	tug?: { key: string; dx: number; dy: number } | null;
}

/** The offset spring: about half damped, so a node overshoots once and settles. */
export const NODE_SPRING = { stiffness: 170, damping: 13 } as const;
/** How far a node falls behind each px the camera moves its resting spot, by kind. */
export const LAG: Record<TreeNodeKind, number> = { branch: 0.05, path: 0.1, skill: 0.14, checkpoint: 0.14 };
/** A node never strays farther than this from its resting spot, in px. */
export const MAX_OFFSET = 18;
/** A jump this large in one frame is a cut (a resize, a fade under Reduce effects), not motion. */
const CUT = 160;
/** The hovered node grows by `scale`; nodes within `reach` px lean up to `push` px away. */
export const HOVER = { scale: 1.16, reach: 90, push: 9 } as const;
const SCALE_SPRING = { stiffness: 320, damping: 19 } as const;
const REVEAL_SPRING = { stiffness: 150, damping: 15 } as const;
/** Lift eases toward its target at this rate per second. */
const LIFT_RATE = 14;
/** A tugged node stretches toward `reach` px at most; nodes within `pull` px follow by up to `share`. */
export const TUG = { reach: 72, pull: 170, share: 0.45 } as const;
/** Grow-in delays, in s: per step out from the radar on the first paint, per item in a path's fan. */
export const STAGGER = { intro: 0.07, fan: 0.028 } as const;
/** One sway loop takes about this long, in s. */
const SWAY_PERIOD = 7;

const EPSILON = 0.02;

interface Body {
	kind: TreeNodeKind;
	/** The resting spot last step. */
	lastX: number;
	lastY: number;
	x: number;
	y: number;
	vx: number;
	vy: number;
	scale: number;
	vscale: number;
	reveal: number;
	vreveal: number;
	/** Seconds before it starts to grow in. */
	delay: number;
	/** Its own lag and sway, from its key, so neighbors never move in lockstep. */
	lag: number;
	phase: number;
	speed: number;
	pose: NodePose;
}

/** A stable number in [0, 1) from a string. */
export function hashUnit(text: string): number {
	let hash = 2166136261;
	for (let index = 0; index < text.length; index++) {
		hash ^= text.charCodeAt(index);
		hash = Math.imul(hash, 16777619);
	}
	return (hash >>> 0) / 4294967296;
}

/** One semi-implicit Euler step of a damped spring. Returns [value, velocity]. */
function spring(value: number, velocity: number, target: number, dt: number, stiffness: number, damping: number): [number, number] {
	const next = velocity + (-stiffness * (value - target) - damping * velocity) * dt;
	return [value + next * dt, next];
}

export class TreeMotion {
	#bodies = new Map<string, Body>();
	#lifts = new Map<string, number>();
	#seen = false;

	/** Advances `dt` seconds. Returns whether anything still moves. */
	step(dt: number, input: MotionInput): boolean {
		const intro = input.intro && !this.#seen;
		const present = new Set<string>();
		let moving = false;
		let fanIndex = 0;
		const hovered = input.hover ? input.nodes.find((node) => node.key === input.hover) : undefined;
		const tugged = input.tug ? input.nodes.find((node) => node.key === input.tug!.key) : undefined;
		// The leash: it gives freely at first and stiffens toward its reach.
		const leash = input.tug ? Math.hypot(input.tug.dx, input.tug.dy) : 0;
		const stretch = leash > 0 ? (TUG.reach * Math.tanh(leash / TUG.reach)) / leash : 0;
		const pull: Point = input.tug ? [input.tug.dx * stretch, input.tug.dy * stretch] : [0, 0];
		/** Where each node stepped so far is drawn, for the nodes growing out of it. */
		const drawn = new Map<string, Point>();

		for (const node of input.nodes) {
			present.add(node.key);
			let body = this.#bodies.get(node.key);
			if (!body) {
				const unit = hashUnit(node.key);
				const grows = !input.reduced && (node.parent !== null || node.from !== null) && (intro || this.#seen);
				const delay = !grows ? 0 : intro ? Math.max(0, node.depth - 1) * STAGGER.intro : node.kind === 'skill' || node.kind === 'checkpoint' ? fanIndex++ * STAGGER.fan : 0;
				body = {
					kind: node.kind,
					lastX: node.x,
					lastY: node.y,
					x: 0,
					y: 0,
					vx: 0,
					vy: 0,
					scale: 1,
					vscale: 0,
					reveal: grows ? 0 : 1,
					vreveal: 0,
					delay,
					lag: LAG[node.kind] * (0.75 + 0.5 * unit),
					phase: unit * Math.PI * 2,
					speed: (Math.PI * 2) / (SWAY_PERIOD * (0.8 + 0.4 * hashUnit(`${node.key}~`))),
					pose: REST_POSE
				};
				this.#bodies.set(node.key, body);
			}

			if (input.reduced) {
				body.x = body.y = body.vx = body.vy = body.vscale = body.vreveal = body.delay = 0;
				body.scale = body.reveal = 1;
			} else {
				// The camera moved the resting spot: the node keeps a share of where it was.
				const [mx, my] = [node.x - body.lastX, node.y - body.lastY];
				if (Math.hypot(mx, my) < CUT) {
					body.x -= mx * body.lag;
					body.y -= my * body.lag;
				}
				let [tx, ty] = [0, 0];
				if (input.sway > 0) {
					const angle = input.time * body.speed + body.phase;
					tx += Math.sin(angle) * input.sway;
					ty += Math.cos(angle * 0.83 + body.phase) * input.sway;
				}
				if (hovered && hovered.key !== node.key) {
					const [ax, ay] = [node.x - hovered.x, node.y - hovered.y];
					const distance = Math.hypot(ax, ay);
					if (distance > 0 && distance < HOVER.reach) {
						const push = HOVER.push * (1 - distance / HOVER.reach) ** 2;
						tx += (ax / distance) * push;
						ty += (ay / distance) * push;
					}
				}
				if (tugged) {
					if (tugged.key === node.key) [tx, ty] = [tx + pull[0], ty + pull[1]];
					else {
						const distance = Math.hypot(node.x - tugged.x, node.y - tugged.y);
						const share = distance < TUG.pull ? TUG.share * (1 - distance / TUG.pull) ** 2 : 0;
						[tx, ty] = [tx + pull[0] * share, ty + pull[1] * share];
					}
				}
				[body.x, body.vx] = spring(body.x, body.vx, tx, dt, NODE_SPRING.stiffness, NODE_SPRING.damping);
				[body.y, body.vy] = spring(body.y, body.vy, ty, dt, NODE_SPRING.stiffness, NODE_SPRING.damping);
				const away = Math.hypot(body.x, body.y);
				const cap = Math.max(MAX_OFFSET, Math.hypot(tx, ty) + 6);
				if (away > cap) {
					body.x *= cap / away;
					body.y *= cap / away;
				}
				const grow = node.key === input.hover ? HOVER.scale : 1;
				[body.scale, body.vscale] = spring(body.scale, body.vscale, grow, dt, SCALE_SPRING.stiffness, SCALE_SPRING.damping);
				if (body.delay > 0) body.delay = Math.max(0, body.delay - dt);
				else if (body.reveal !== 1 || body.vreveal !== 0) {
					[body.reveal, body.vreveal] = spring(body.reveal, body.vreveal, 1, dt, REVEAL_SPRING.stiffness, REVEAL_SPRING.damping);
					if (Math.abs(body.reveal - 1) < 1e-3 && Math.abs(body.vreveal) < 1e-2) [body.reveal, body.vreveal] = [1, 0];
				}
				const still =
					Math.abs(body.vx) + Math.abs(body.vy) < EPSILON &&
					Math.abs(body.x - tx) + Math.abs(body.y - ty) < EPSILON &&
					Math.abs(body.vscale) < 1e-3 &&
					Math.abs(body.scale - grow) < 1e-3 &&
					body.reveal === 1 &&
					body.delay === 0;
				if (still && input.sway === 0) {
					[body.x, body.y, body.vx, body.vy, body.scale, body.vscale] = [tx, ty, 0, 0, grow, 0];
				}
				moving ||= !still || input.sway > 0;
			}
			body.lastX = node.x;
			body.lastY = node.y;

			// Growing in, it travels out from its parent and grows from nothing.
			const reveal = body.reveal;
			const [fx, fy] = (node.parent !== null ? drawn.get(node.parent) : undefined) ?? node.from ?? [node.x, node.y];
			body.pose = {
				dx: body.x + (fx - node.x) * (1 - reveal),
				dy: body.y + (fy - node.y) * (1 - reveal),
				scale: body.scale * Math.max(0, reveal),
				lift: 0,
				reveal
			};
			drawn.set(node.key, [node.x + body.pose.dx, node.y + body.pose.dy]);
		}
		for (const key of this.#bodies.keys()) if (!present.has(key)) this.#bodies.delete(key);
		if (input.nodes.length > 0) this.#seen = true;

		// Lift eases in and out, or switches at once under Reduce effects (it is light, not motion).
		const blend = input.reduced ? 1 : 1 - Math.exp(-LIFT_RATE * dt);
		for (const key of new Set([...this.#lifts.keys(), ...input.lit.keys()])) {
			const target = input.lit.get(key) ?? 0;
			const now = this.#lifts.get(key) ?? 0;
			const next = Math.abs(target - now) < 0.005 ? target : now + (target - now) * blend;
			if (next === 0 && target === 0) this.#lifts.delete(key);
			else this.#lifts.set(key, next);
			if (next !== target) moving = true;
			const body = this.#bodies.get(key);
			if (body) body.pose = { ...body.pose, lift: next };
		}
		return moving;
	}

	/** A node's pose now; a node the motion has not seen rests. */
	pose(key: string): NodePose {
		return this.#bodies.get(key)?.pose ?? REST_POSE;
	}

	/** A node's or edge's lift now, 0 to 1. */
	lift(key: string): number {
		return this.#lifts.get(key) ?? 0;
	}
}
