import { describe, expect, it } from 'vitest';
import { CARD_GAP, cardFits, cornerCard, placeCard, type CardScene } from './cardPlacement';

const base: CardScene = {
	box: { w: 1440, h: 900 },
	edge: { top: 16, right: 16, bottom: 16, left: 16 },
	card: { w: 362, h: 400 },
	anchor: { x: 500, y: 450, r: 30 },
	bright: [],
	dimmed: []
};

describe('placeCard', () => {
	it('sits right of the path node, centered on it, the gap away', () => {
		expect(placeCard(base)).toEqual({ x: 500 + 30 + CARD_GAP, y: 250, w: 362, h: 400 });
	});

	it('moves to the left when the right side has no room', () => {
		const rect = placeCard({ ...base, anchor: { x: 1200, y: 450, r: 30 } });
		expect(rect.x + rect.w).toBe(1200 - 30 - CARD_GAP);
	});

	it('slides along the side to clear a bright node', () => {
		const scene = { ...base, card: { w: 362, h: 300 }, bright: [{ x: 700, y: 450, r: 20 }] };
		const rect = placeCard(scene);
		expect(cardFits(rect, scene)).toBe(true);
		expect(rect.x).toBe(546);
		// The nearest slide that clears the node and its 16px gap: above it.
		expect(rect.y + rect.h).toBeLessThanOrEqual(450 - 20 - CARD_GAP);
		expect(rect.y + rect.h).toBeGreaterThan(450 - 20 - CARD_GAP - 8);
	});

	it('covers a dimmed node completely or not at all', () => {
		// A dimmed node on the card's left edge would be cut in half at the centered spot.
		const dimmed = [{ x: 546, y: 450, r: 12 }];
		const scene = { ...base, dimmed };
		expect(cardFits({ x: 546, y: 250, w: 362, h: 400 }, scene)).toBe(false);
		const rect = placeCard(scene);
		expect(cardFits(rect, scene)).toBe(true);
	});

	it("keeps clear of the open fan's label room when it can, and only then falls back to the node rules", () => {
		const keepClear = { x: 300, y: 300, w: 500, h: 300 };
		const rect = placeCard({ ...base, keepClear });
		expect(rect.x >= 800 || rect.x + rect.w <= 300 || rect.y >= 600 || rect.y + rect.h <= 300).toBe(true);
		const everywhere = { x: 0, y: 0, w: 1440, h: 900 };
		expect(placeCard({ ...base, keepClear: everywhere })).toEqual(placeCard(base));
	});

	it('gives up the dimmed-node rule before it covers a bright node', () => {
		// A full-height card, and dimmed nodes edge to edge across the screen: every spot cuts one in
		// half. A bright node sits right of the path; the roomier right side would cover it.
		const dimmed = Array.from({ length: 72 }, (_, index) => ({ x: 10 + index * 20, y: 450, r: 10 }));
		const scene = { ...base, card: { w: 362, h: 868 }, dimmed, bright: [{ x: 900, y: 450, r: 20 }] };
		const rect = placeCard(scene);
		expect(cardFits(rect, scene, false)).toBe(true);
		expect(rect.x + rect.w).toBeLessThanOrEqual(500 - 30 - CARD_GAP);
	});

	it('stays inside the screen edges, landscape included', () => {
		const landscape: CardScene = { ...base, box: { w: 844, h: 390 }, edge: { top: 16, right: 16, bottom: 16, left: 60 }, card: { w: 362, h: 358 }, anchor: { x: 250, y: 195, r: 30 } };
		const rect = placeCard(landscape);
		expect(rect.y).toBe(16);
		expect(rect.y + rect.h).toBe(374);
		expect(rect.x + rect.w).toBeLessThanOrEqual(828);
	});

	it('falls back to the roomier side inside the screen when nothing keeps every rule', () => {
		const crowded = { ...base, bright: [{ x: 720, y: 450, r: 500 }] };
		const rect = placeCard(crowded);
		expect(rect.x).toBeGreaterThanOrEqual(16);
		expect(rect.x + rect.w).toBeLessThanOrEqual(1424);
	});
});

describe('cornerCard (#208)', () => {
	const box = { w: 1440, h: 900 };
	const edge = { top: 40, right: 40, bottom: 40, left: 40 };
	const card = { w: 362, h: 138 };

	it('takes the empty corner nearest the branch node, 40 from the edges', () => {
		const anchor = { x: 300, y: 600, r: 16 };
		expect(cornerCard({ box, edge, card, anchor, nodes: [anchor] })).toEqual({ x: 40, y: 722, w: 362, h: 138 });
	});

	it('skips a corner holding a node, with the gap around it', () => {
		const anchor = { x: 300, y: 600, r: 16 };
		const inCorner = { x: 100, y: 800, r: 12 };
		const rect = cornerCard({ box, edge, card, anchor, nodes: [anchor, inCorner] });
		expect(rect).toEqual({ x: 40, y: 40, w: 362, h: 138 });
	});

	it('with no clear corner, takes the one covering fewest nodes', () => {
		const anchor = { x: 720, y: 450, r: 16 };
		const nodes = [anchor, { x: 100, y: 800, r: 12 }, { x: 200, y: 800, r: 12 }, { x: 1300, y: 800, r: 12 }, { x: 1200, y: 800, r: 12 }, { x: 100, y: 100, r: 12 }, { x: 200, y: 100, r: 12 }, { x: 1300, y: 100, r: 12 }];
		expect(cornerCard({ box, edge, card, anchor, nodes })).toEqual({ x: 1038, y: 40, w: 362, h: 138 });
	});
});
