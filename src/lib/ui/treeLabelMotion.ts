/**
 * Labels that move with the tree instead of blinking (Kyle, 2026-12-01). The solver
 * (`placeTreeLabels`) still decides every spot, at rest. Between solves each label rides with its
 * node, as an offset from the node's spot: pans, zooms, flies and the living tree's wobble all
 * carry it. Where riding would make it collide while the camera zooms, it fades out instead of
 * vanishing. When the solver moves a label, it glides from its old spot to its new one; a new label
 * fades in near its node, and a dropped one fades out where it is.
 *
 * Pure; the map runs `stepLabels` once per frame and writes each label's spot and opacity.
 */
import type { Placement, Side } from './labelPlacement';
import type { Point } from './treeLayout';

export interface LabelAnchor {
	/** The node's spot as drawn now, in px. */
	x: number;
	y: number;
	/** The node's drawn radius now, and when the label was solved. */
	r: number;
	solvedR: number;
	/** How far the node has grown in, 0 to 1: a label shows only once its node has. */
	reveal: number;
}

export interface LabelMotion {
	key: string;
	place: Placement;
	/** The label's top-left minus its node's spot, as the solver left it. */
	target: Point;
	/** The same, now (gliding toward `target`). */
	offset: Point;
	opacity: number;
	/** False once the solver drops it: it fades out, then goes. */
	kept: boolean;
	/** Where it is drawn now, in px. */
	rect: { x: number; y: number; w: number; h: number };
}

/** Rates per second: a glide covers most of its way in about a fifth of a second. */
export const LABEL_RATE = { glide: 11, fade: 9 } as const;
/** A new label starts this many px nearer its node, and slides out as it fades in. */
const EMERGE = 6;
/** Two labels closer than this, or a label this near another node, crowd each other while zooming, in px. */
const CROWD = 2;

const DIAGONAL = Math.SQRT1_2;
/** The way a label sits off its node, for each side. */
export const SIDE_VECTOR: Record<Side, Point> = {
	right: [1, 0],
	left: [-1, 0],
	above: [0, -1],
	below: [0, 1],
	lower: [0, 1],
	upleft: [-DIAGONAL, -DIAGONAL],
	upright: [DIAGONAL, -DIAGONAL],
	downleft: [-DIAGONAL, DIAGONAL],
	downright: [DIAGONAL, DIAGONAL]
};

/**
 * Takes a new solve. `spots` are the solver's placements, `nodeAt` each node's spot at the solve.
 * A label it keeps glides to its new spot, a new one starts near its node, and one it drops is
 * marked to fade out.
 */
export function solveInto(
	labels: ReadonlyMap<string, LabelMotion>,
	spots: ReadonlyMap<string, Placement | null>,
	nodeAt: (key: string) => Point | null
): Map<string, LabelMotion> {
	const out = new Map<string, LabelMotion>();
	for (const [key, place] of spots) {
		const node = place ? nodeAt(key) : null;
		if (!place || !node) continue;
		const target: Point = [place.x - node[0], place.y - node[1]];
		const known = labels.get(key);
		if (known) {
			out.set(key, { ...known, place, target, kept: true });
			continue;
		}
		const [vx, vy] = SIDE_VECTOR[place.side];
		out.set(key, {
			key,
			place,
			target,
			offset: [target[0] - vx * EMERGE, target[1] - vy * EMERGE],
			opacity: 0,
			kept: true,
			rect: { x: place.x, y: place.y, w: place.w, h: place.h }
		});
	}
	for (const [key, label] of labels) if (!out.has(key)) out.set(key, { ...label, kept: false });
	return out;
}

export interface LabelFrame {
	dt: number;
	/** Where each node is now; a label whose node is gone fades out. */
	anchor: (key: string) => LabelAnchor | null;
	/** The camera is zooming away from the zoom the labels were solved at: crowded labels fade out. */
	zooming: boolean;
	/** Nodes on screen now, which a riding label must not cover. */
	nodes: readonly { key: string; x: number; y: number; r: number }[];
	/** Reduce effects: labels jump and switch instead of gliding and fading. */
	reduced: boolean;
}

const overlaps = (a: LabelMotion['rect'], b: LabelMotion['rect'], margin: number) =>
	a.x < b.x + b.w + margin && b.x < a.x + a.w + margin && a.y < b.y + b.h + margin && b.y < a.y + a.h + margin;

function coversCircle(rect: LabelMotion['rect'], x: number, y: number, r: number): boolean {
	const nx = Math.max(rect.x, Math.min(x, rect.x + rect.w));
	const ny = Math.max(rect.y, Math.min(y, rect.y + rect.h));
	return Math.hypot(x - nx, y - ny) < r;
}

/**
 * Moves every label one frame, in place. Labels are checked in order (the solver's, branches
 * first), so when two crowd each other while zooming the later one gives way. Returns the keys of
 * labels that have finished fading out, and whether any label still moves.
 */
export function stepLabels(labels: Map<string, LabelMotion>, frame: LabelFrame): { gone: string[]; moving: boolean } {
	const glide = frame.reduced ? 1 : 1 - Math.exp(-LABEL_RATE.glide * frame.dt);
	const fade = frame.reduced ? 1 : 1 - Math.exp(-LABEL_RATE.fade * frame.dt);
	const gone: string[] = [];
	const shown: LabelMotion['rect'][] = [];
	let moving = false;
	for (const label of labels.values()) {
		const anchor = frame.anchor(label.key);
		const [tx, ty] = label.target;
		label.offset = [label.offset[0] + (tx - label.offset[0]) * glide, label.offset[1] + (ty - label.offset[1]) * glide];
		if (Math.abs(label.offset[0] - tx) + Math.abs(label.offset[1] - ty) < 0.05) label.offset = [tx, ty];
		else moving = true;

		let goal = label.kept && anchor ? Math.min(1, Math.max(0, anchor.reveal)) : 0;
		if (anchor) {
			// A node drawn larger or smaller than at the solve pushes its label out or pulls it in.
			const [vx, vy] = SIDE_VECTOR[label.place.side];
			const grow = anchor.r - anchor.solvedR;
			label.rect = { x: anchor.x + label.offset[0] + vx * grow, y: anchor.y + label.offset[1] + vy * grow, w: label.place.w, h: label.place.h };
		}
		if (goal > 0 && frame.zooming) {
			const crowded =
				shown.some((other) => overlaps(label.rect, other, CROWD)) ||
				frame.nodes.some((node) => node.key !== label.key && coversCircle(label.rect, node.x, node.y, node.r + CROWD));
			if (crowded) goal = 0;
		}
		if (goal > 0.5) shown.push(label.rect);
		label.opacity += (goal - label.opacity) * fade;
		if (Math.abs(goal - label.opacity) < 0.01) label.opacity = goal;
		else moving = true;
		if (!label.kept && label.opacity === 0) gone.push(label.key);
	}
	for (const key of gone) labels.delete(key);
	return { gone, moving };
}
