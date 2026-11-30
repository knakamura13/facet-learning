/**
 * Places graph labels so that none overlaps a node, an edge or another label, and none leaves its
 * box. A label's spots are its forms in order (one line, then wrapped narrower and narrower, then
 * the same a size smaller), each on every side in order, then (with `slides`) above and below slid
 * sideways. A label with no clear spot gets `null`: the caller hides it rather than let it overlap. Labels keep `inset` from every side
 * of the box (Kyle: text never bumps against the screen edge), while the drawing itself may run
 * past the box. Everything is in px, in the box's coordinates.
 */

export interface Circle {
	x: number;
	y: number;
	r: number;
}

export interface Size {
	w: number;
	h: number;
}

/**
 * `lower` is below, one row down: neighbors in a row can stagger instead of colliding. The
 * diagonals put the label's near corner off the node at 45 degrees.
 */
export type Side = 'right' | 'left' | 'below' | 'lower' | 'above' | 'upleft' | 'upright' | 'downleft' | 'downright';

/** One way to set a label: its measured size, on one line or wrapped to `wrap` px, at full or smaller size. */
export interface LabelForm extends Size {
	wrap: number | null;
	small: boolean;
}

export interface LabelRequest {
	/** The node the label names. */
	node: Circle;
	/** Forms to try, best first. */
	forms: readonly LabelForm[];
	/** Sides to try, best first, for each form. */
	sides: readonly Side[];
	/** Try every form on the first side before the next side, rather than every side per form. */
	sideFirst?: boolean;
	/** After every side in a form, try above and below (if in `sides`) slid sideways in `SLIDE` steps, up to half the label's width. Not with `sideFirst`. */
	slides?: boolean;
}

export interface Placement extends LabelForm {
	x: number;
	y: number;
	side: Side;
}

interface Rect {
	x: number;
	y: number;
	w: number;
	h: number;
}

export interface PlacementOptions {
	/** Clear space between a label and its own node. */
	gap?: number;
	/** Clear space kept between a label and any other node, edge or label. */
	margin?: number;
	/** Clear space kept between a label and the box's edges. */
	inset?: number;
	/** Clear space kept between two labels; `margin` when not given. */
	labelMargin?: number;
	/**
	 * Every node a reader could take a label for, dimmed ones included. When given, a label's
	 * nearest node must be its own: every other node is at least `NEAREST_FACTOR` times as far from
	 * the label as its own node, and `NEAREST_EXTRA` px farther.
	 */
	nodes?: readonly Circle[];
}

/** Tree home log: the gap to any other node is at least 2x the gap to the label's own node, and 12px more. */
export const NEAREST_FACTOR = 2;
export const NEAREST_EXTRA = 12;
/** The step of a sideways slide, in px. */
export const SLIDE = 4;
/** The obstacle grid's cell size, in px. */
const GRID = 32;
/** How many arrangements the joint search may visit before it keeps the best one found. */
const SEARCH_BUDGET = 20_000;

function hitsCircle(rect: Rect, circle: Circle): boolean {
	const nearestX = Math.max(rect.x, Math.min(circle.x, rect.x + rect.w));
	const nearestY = Math.max(rect.y, Math.min(circle.y, rect.y + rect.h));
	return Math.hypot(circle.x - nearestX, circle.y - nearestY) < circle.r;
}

/** The distance from a rectangle to a circle's rim, 0 when they touch or overlap. */
function gapToCircle(rect: Rect, circle: Circle): number {
	const nearestX = Math.max(rect.x, Math.min(circle.x, rect.x + rect.w));
	const nearestY = Math.max(rect.y, Math.min(circle.y, rect.y + rect.h));
	return Math.max(0, Math.hypot(circle.x - nearestX, circle.y - nearestY) - circle.r);
}

function hitsRect(a: Rect, b: Rect, margin: number): boolean {
	return a.x < b.x + b.w + margin && b.x < a.x + a.w + margin && a.y < b.y + b.h + margin && b.y < a.y + a.h + margin;
}

/** How far a staggered label drops below the row. */
const STAGGER = 24;
/** A diagonal label's near corner sits this share of the reach out along each axis (the lab's 0.72, about 1/sqrt 2). */
const DIAGONAL = 0.72;

function candidate(node: Circle, size: Size, side: Side, gap: number, box: Size, inset: number): Rect {
	const reach = node.r + gap;
	if (side === 'right') return { x: node.x + reach, y: node.y - size.h / 2, ...size };
	if (side === 'left') return { x: node.x - reach - size.w, y: node.y - size.h / 2, ...size };
	// Above or below, the label centers on its node, sliding sideways to stay in the box.
	const x = Math.max(inset, Math.min(box.w - inset - size.w, node.x - size.w / 2));
	if (side === 'below') return { x, y: node.y + reach, ...size };
	if (side === 'lower') return { x, y: node.y + reach + STAGGER, ...size };
	if (side === 'above') return { x, y: node.y - reach - size.h, ...size };
	// The near corner sits on the 45 degree line, as close as the gap allows.
	const d = reach * DIAGONAL;
	const right = side === 'upright' || side === 'downright';
	const up = side === 'upleft' || side === 'upright';
	return { x: right ? node.x + d : node.x - d - size.w, y: up ? node.y - d - size.h : node.y + d, ...size };
}

/** Above and below (those of `sides`), slid sideways from centered: SLIDE px each way, then twice that, up to half the width. */
function slid(node: Circle, size: Size, gap: number, sides: readonly Side[]): { side: Side; rect: Rect }[] {
	const out: { side: Side; rect: Rect }[] = [];
	const reach = node.r + gap;
	const vertical = (['above', 'below'] as const).filter((side) => sides.includes(side));
	for (let shift = SLIDE; shift <= size.w / 2; shift += SLIDE) {
		for (const side of vertical) {
			const y = side === 'above' ? node.y - reach - size.h : node.y + reach;
			for (const sign of [-1, 1]) out.push({ side, rect: { x: node.x - size.w / 2 + sign * shift, y, ...size } });
		}
	}
	return out;
}

/**
 * `obstacles` are everything a label must clear: every node and points along every edge, each with
 * its radius. The search is joint: it weighs whole arrangements, so one label's best spot never
 * crowds out another label.
 */
export function placeLabels(labels: readonly LabelRequest[], obstacles: readonly Circle[], box: Size, options: PlacementOptions = {}): (Placement | null)[] {
	const gap = options.gap ?? 8;
	const margin = options.margin ?? 6;
	const inset = options.inset ?? 8;
	const labelMargin = options.labelMargin ?? margin;
	const inBox = (rect: Rect) => rect.x >= inset && rect.y >= inset && rect.x + rect.w <= box.w - inset && rect.y + rect.h <= box.h - inset;
	const padded = obstacles.map((obstacle) => ({ ...obstacle, r: obstacle.r + margin }));
	// A grid over the obstacles, so each spot checks only the ones near it.
	const reachOf = Math.max(0, ...padded.map((obstacle) => obstacle.r));
	const cells = new Map<string, Circle[]>();
	const cellOf = (value: number) => Math.floor(value / GRID);
	for (const obstacle of padded) {
		const key = `${cellOf(obstacle.x)},${cellOf(obstacle.y)}`;
		const list = cells.get(key);
		if (list) list.push(obstacle);
		else cells.set(key, [obstacle]);
	}
	const nearRect = (rect: Rect) => {
		const out: Circle[] = [];
		for (let cx = cellOf(rect.x - reachOf); cx <= cellOf(rect.x + rect.w + reachOf); cx += 1) {
			for (let cy = cellOf(rect.y - reachOf); cy <= cellOf(rect.y + rect.h + reachOf); cy += 1) out.push(...(cells.get(`${cx},${cy}`) ?? []));
		}
		return out;
	};
	const isOwn = (label: LabelRequest, circle: Circle) => circle.x === label.node.x && circle.y === label.node.y;
	const nearestIsOwn = (label: LabelRequest, rect: Rect) => {
		if (!options.nodes) return true;
		const own = gapToCircle(rect, label.node);
		const needed = Math.max(NEAREST_FACTOR * own, own + NEAREST_EXTRA);
		return options.nodes.every((other) => isOwn(label, other) || gapToCircle(rect, other) >= needed);
	};

	// Every spot each label could take on its own, best first.
	const options_ = labels.map((label) => {
		const at = (form: LabelForm, side: Side) => ({ form, side, rect: candidate(label.node, form, side, gap, box, inset) });
		const attempts = label.sideFirst
			? label.sides.flatMap((side) => label.forms.map((form) => at(form, side)))
			: label.forms.flatMap((form) => [
					...label.sides.map((side) => at(form, side)),
					...(label.slides ? slid(label.node, form, gap, label.sides).map((one) => ({ form, ...one })) : [])
				]);
		const spots: Placement[] = [];
		for (const { form, side, rect } of attempts) {
			if (form.w <= 0 || form.h <= 0) continue;
			// Its own node is cleared by the gap; every other obstacle needs the margin.
			const clear =
				inBox(rect) &&
				!hitsCircle(rect, { ...label.node, r: label.node.r + gap - 0.5 }) &&
				nearRect(rect).every((obstacle) => isOwn(label, obstacle) || !hitsCircle(rect, obstacle)) &&
				nearestIsOwn(label, rect);
			if (clear) spots.push({ ...form, ...rect, side });
		}
		return spots;
	});

	// The best arrangement places the most labels; among those, the lowest cost, where a label's
	// cost is how far down its own list of spots it had to go. So wrapping one label (a step or two
	// down) beats dropping its neighbor to a staggered row (past all its spots under the node).
	// The search's first arrangement is each label's first spot clear of the ones before it. Taking it
	// up front bounds the search from the start, so a budget cut still keeps a good arrangement.
	let best: (Placement | null)[] = [];
	let bestCount = 0;
	let bestCost = 0;
	options_.forEach((spots) => {
		const rank = spots.findIndex((spot) => best.every((other) => !other || !hitsRect(spot, other, labelMargin)));
		best.push(rank < 0 ? null : spots[rank]!);
		if (rank >= 0) {
			bestCount += 1;
			bestCost += rank;
		}
	});
	let budget = SEARCH_BUDGET;
	const chosen: (Placement | null)[] = [];
	const search = (index: number, count: number, cost: number): void => {
		budget -= 1;
		if (budget < 0) return;
		const reachable = count + (labels.length - index);
		if (reachable < bestCount || (reachable === bestCount && cost >= bestCost)) return;
		if (index === labels.length) {
			best = [...chosen];
			bestCount = count;
			bestCost = cost;
			return;
		}
		options_[index]!.forEach((spot, rank) => {
			if (chosen.some((other) => other && hitsRect(spot, other, labelMargin))) return;
			chosen.push(spot);
			search(index + 1, count + 1, cost + rank);
			chosen.pop();
		});
		chosen.push(null);
		search(index + 1, count, cost);
		chosen.pop();
	};
	search(0, 0, 0);
	return best;
}
