/**
 * Where the path card sits on desktop and landscape (#207; Tree home log, 'Desktop home and path'
 * and 'Landscape path'): beside the path node, inside the screen, never over a bright node, and
 * over a dimmed node completely or not at all. Labels are placed after the card and keep out of it,
 * so the card never covers one either. Pure: every input and output is in screen px.
 */
import type { Circle, Size } from './labelPlacement';
import type { Rect } from './treeLabels';

export interface CardScene {
	box: Size;
	/** Space kept clear at each screen edge (16px, plus the safe area). */
	edge: { top: number; right: number; bottom: number; left: number };
	card: Size;
	/** The open path's node. The card sits beside it. */
	anchor: Circle;
	/** Bright nodes at their drawn reach: the card never covers one. */
	bright: readonly Circle[];
	/** Dimmed nodes: covered completely or not at all. */
	dimmed: readonly Circle[];
	/**
	 * The open path's fan with room for its labels. A spot clear of it is taken first, so the card
	 * does not crowd out labels; without one, only the node rules apply.
	 */
	keepClear?: Rect;
}

/** Clear space between the card and its path node, and around every bright node. */
export const CARD_GAP = 16;
const STEP = 8;

const overlaps = (rect: Rect, { x, y, r }: Circle, margin = 0) => {
	const dx = x - Math.max(rect.x, Math.min(x, rect.x + rect.w));
	const dy = y - Math.max(rect.y, Math.min(y, rect.y + rect.h));
	return Math.hypot(dx, dy) < r + margin;
};
const contains = (rect: Rect, { x, y, r }: Circle) => x - r >= rect.x && x + r <= rect.x + rect.w && y - r >= rect.y && y + r <= rect.y + rect.h;

/** Whether a card at `rect` keeps every rule; with `dimmed` false, all but the dimmed-node rule. */
export function cardFits(rect: Rect, scene: CardScene, dimmed = true): boolean {
	const { box, edge } = scene;
	if (rect.x < edge.left || rect.y < edge.top || rect.x + rect.w > box.w - edge.right || rect.y + rect.h > box.h - edge.bottom) return false;
	if (overlaps(rect, scene.anchor, CARD_GAP)) return false;
	if (scene.bright.some((node) => overlaps(rect, node, CARD_GAP))) return false;
	return !dimmed || scene.dimmed.every((node) => !overlaps(rect, node) || contains(rect, node));
}

/**
 * The card's spot: right of the node first, then left, below and above, each slid along the side in
 * 8px steps out from the centered spot. With no spot that keeps every rule, the card goes to whichever
 * side has the most room, clamped to the screen, and the caller's camera framing is the fix.
 */
export function placeCard(scene: CardScene): Rect {
	const { box, edge, card, anchor } = scene;
	const reach = anchor.r + CARD_GAP;
	const clampX = (x: number) => Math.min(box.w - edge.right - card.w, Math.max(edge.left, x));
	const clampY = (y: number) => Math.min(box.h - edge.bottom - card.h, Math.max(edge.top, y));
	// The centered spot first, then 8px steps out from it both ways, kept on screen.
	const along = (from: number, to: number, center: number) => {
		const start = Math.min(to, Math.max(from, center));
		const out = [start];
		for (let step = STEP; start - step >= from || start + step <= to; step += STEP) {
			if (start - step >= from) out.push(start - step);
			if (start + step <= to) out.push(start + step);
		}
		return out;
	};
	const ys = along(edge.top, box.h - edge.bottom - card.h, anchor.y - card.h / 2);
	const xs = along(edge.left, box.w - edge.right - card.w, anchor.x - card.w / 2);
	const sides: Rect[][] = [
		ys.map((y) => ({ x: anchor.x + reach, y, w: card.w, h: card.h })),
		ys.map((y) => ({ x: anchor.x - reach - card.w, y, w: card.w, h: card.h })),
		xs.map((x) => ({ x, y: anchor.y + reach, w: card.w, h: card.h })),
		xs.map((x) => ({ x, y: anchor.y - reach - card.h, w: card.w, h: card.h }))
	];
	// Sides in order: the camera frames the path so the right has room.
	const clear = (rect: Rect) => {
		const area = scene.keepClear;
		return !area || rect.x >= area.x + area.w || rect.x + rect.w <= area.x || rect.y >= area.y + area.h || rect.y + rect.h <= area.y;
	};
	const gapTo = (rect: Rect) => Math.hypot(anchor.x - Math.max(rect.x, Math.min(anchor.x, rect.x + rect.w)), anchor.y - Math.max(rect.y, Math.min(anchor.y, rect.y + rect.h)));
	const grid = xs.flatMap((x) => ys.map((y) => ({ x, y, w: card.w, h: card.h })));
	const nearest = (rects: Rect[], ok: (rect: Rect) => boolean) => rects.filter(ok).sort((a, b) => gapTo(a) - gapTo(b))[0];
	// Rules give way in order of importance: first the fan's label room, then the dimmed-node rule.
	// A bright node is never covered while any spot avoids it.
	const passes: (() => Rect | undefined)[] = [
		() => sides.map((side) => side.find((rect) => cardFits(rect, scene) && clear(rect))).find(Boolean),
		() => nearest(grid, (rect) => cardFits(rect, scene) && clear(rect)),
		() => sides.map((side) => side.find((rect) => cardFits(rect, scene))).find(Boolean),
		() => nearest(grid, (rect) => cardFits(rect, scene)),
		() => nearest(grid, (rect) => cardFits(rect, scene, false) && clear(rect)),
		() => nearest(grid, (rect) => cardFits(rect, scene, false))
	];
	for (const pass of passes) {
		const found = pass();
		if (found) return found;
	}
	const room = [box.w - edge.right - (anchor.x + reach), anchor.x - reach - edge.left];
	const x = room[0]! >= room[1]! ? anchor.x + reach : anchor.x - reach - card.w;
	return { x: clampX(x), y: clampY(anchor.y - card.h / 2), w: card.w, h: card.h };
}

/**
 * Where the branch card sits on desktop and landscape (#208; Tree home log, 'Desktop branch tap'):
 * at branch zoom every node is bright, so the card takes the screen corner nearest the branch node
 * that covers no node (with CARD_GAP around each). With no clear corner, the one covering fewest.
 */
export function cornerCard({ box, edge, card, anchor, nodes }: { box: Size; edge: CardScene['edge']; card: Size; anchor: Circle; nodes: readonly Circle[] }): Rect {
	const left = edge.left;
	const right = box.w - edge.right - card.w;
	const top = edge.top;
	const bottom = box.h - edge.bottom - card.h;
	const corners: Rect[] = [
		{ x: left, y: bottom, w: card.w, h: card.h },
		{ x: right, y: bottom, w: card.w, h: card.h },
		{ x: left, y: top, w: card.w, h: card.h },
		{ x: right, y: top, w: card.w, h: card.h }
	];
	const covered = (rect: Rect) => nodes.filter((node) => overlaps(rect, node, CARD_GAP)).length;
	const distance = (rect: Rect) => Math.hypot(rect.x + rect.w / 2 - anchor.x, rect.y + rect.h / 2 - anchor.y);
	return corners.map((rect) => ({ rect, covered: covered(rect), distance: distance(rect) })).sort((a, b) => a.covered - b.covered || a.distance - b.distance)[0]!.rect;
}
