import { describe, expect, it } from 'vitest';
import { placeLabels, type LabelForm, type LabelRequest } from './labelPlacement';

const box = { w: 300, h: 200 };
const form = (w: number, h: number, wrap: number | null = null, small = false): LabelForm => ({ w, h, wrap, small });
const label = (x: number, y: number, forms: LabelForm[], sides: LabelRequest['sides'] = ['right', 'left', 'below', 'above']): LabelRequest => ({
	node: { x, y, r: 10 },
	forms,
	sides
});

describe('placeLabels', () => {
	it('takes the first side that is clear, beside its node with the gap', () => {
		const [place] = placeLabels([label(50, 100, [form(80, 20)])], [], box);
		expect(place).toMatchObject({ side: 'right', x: 68, y: 90, w: 80, h: 20 });
	});

	it('moves to another side when an obstacle or the box edge is in the way', () => {
		const [blocked] = placeLabels([label(50, 100, [form(80, 20)])], [{ x: 100, y: 100, r: 5 }], box);
		expect(blocked?.side).not.toBe('right');
		const [edge] = placeLabels([label(280, 100, [form(80, 20)])], [], box);
		expect(edge?.side).toBe('left');
	});

	it('falls back to wrapped, then smaller forms, in order', () => {
		// Right of the node, a label has 112 - 38 = 74px before the 8px inset.
		const narrow = { w: 120, h: 60 };
		const [place] = placeLabels([label(20, 30, [form(200, 20), form(90, 40, 96), form(70, 18, null, true)], ['right'])], [], narrow);
		expect(place).toMatchObject({ wrap: null, small: true });
	});

	it('keeps labels off each other', () => {
		const [a, b] = placeLabels([label(50, 100, [form(80, 20)]), label(50, 104, [form(80, 20)], ['right', 'below'])], [], box);
		expect(a?.side).toBe('right');
		expect(b?.side).toBe('below');
	});

	it('wraps a label before it drops a neighbor to the staggered row', () => {
		// Two nodes 100px apart: both wide one-liners cannot sit side by side, but a wrapped first one can.
		const row = (x: number, single: number, wrapped: number): LabelRequest => ({
			node: { x, y: 30, r: 10 },
			forms: [form(single, 16), form(wrapped, 32, 96)],
			sides: ['below', 'lower'],
			sideFirst: true
		});
		const [first, second] = placeLabels([row(60, 130, 70), row(160, 60, 60)], [], { w: 300, h: 160 });
		expect(first).toMatchObject({ side: 'below', wrap: 96 });
		expect(second).toMatchObject({ side: 'below', wrap: null });
	});

	it('keeps every label 8px inside the box', () => {
		const [place] = placeLabels([label(10, 100, [form(80, 20)], ['below'])], [], box);
		expect(place?.x).toBe(8);
		expect(placeLabels([label(100, 5, [form(40, 20)], ['above'])], [], box)).toEqual([null]);
	});

	it('puts a diagonal label off the node at 45 degrees, its near corner the gap from the rim', () => {
		const [place] = placeLabels([label(150, 100, [form(40, 16)], ['upright'])], [], box);
		// Reach is the radius plus the gap (18); the corner sits 0.72 of it out on each axis.
		expect(place).toMatchObject({ side: 'upright', x: 150 + 18 * 0.72, y: 100 - 18 * 0.72 - 16 });
		const corner = Math.hypot(place!.x - 150, place!.y + 16 - 100);
		expect(corner - 10).toBeGreaterThanOrEqual(8 - 0.5);
	});

	it('tries sideways slides only after every side, in 4px steps', () => {
		const request = { ...label(150, 100, [form(60, 16)], ['above']), slides: true };
		// A dot under the centered spot's right end (x 120 to 180) blocks it. Sliding left 4, 8, then
		// 12px moves the label's right edge to 168, the first slide clear of the dot at 170.
		const dot = { x: 170, y: 74, r: 1 };
		expect(placeLabels([request], [dot], box, { margin: 0 })[0]).toMatchObject({ side: 'above', x: 108 });
		// Without slides it has nowhere to go.
		expect(placeLabels([label(150, 100, [form(60, 16)], ['above'])], [dot], box, { margin: 0 })).toEqual([null]);
	});

	it('keeps labels apart by their own margin', () => {
		// Two nodes 40px apart, labels to the right: 20px of space between the two labels.
		const pair = [label(50, 60, [form(60, 20)], ['right']), label(50, 100, [form(60, 20)], ['right'])];
		expect(placeLabels(pair, [], box, { margin: 6 }).every(Boolean)).toBe(true);
		expect(placeLabels(pair, [], box, { margin: 6, labelMargin: 21 }).filter(Boolean)).toHaveLength(1);
	});

	it('keeps a label nearest its own node when given every node', () => {
		// Right of the node, the label would sit 8px from its own node and 12px from a dimmed one,
		// short of the 20px (twice its own gap, and 12px more) that keeps its own node nearest.
		const own = { x: 120, y: 100, r: 10 };
		const dimmed = { x: 230, y: 100, r: 10 };
		const request = label(120, 100, [form(70, 16)], ['right', 'left']);
		expect(placeLabels([request], [dimmed], box, { margin: 4 })[0]?.side).toBe('right');
		expect(placeLabels([request], [dimmed], box, { margin: 4, nodes: [own, dimmed] })[0]?.side).toBe('left');
	});

	it('solves labels that can never meet on their own, so far-apart groups do not affect each other', () => {
		const wide = { w: 900, h: 200 };
		const crowd = (x: number) => [label(x, 60, [form(60, 20)]), label(x, 80, [form(60, 20)]), label(x, 100, [form(60, 20)])];
		const left = placeLabels(crowd(80), [], wide);
		const right = placeLabels(crowd(700), [], wide);
		expect(placeLabels([...crowd(80), ...crowd(700)], [], wide)).toEqual([...left, ...right]);
	});

	it('places the most weight: one heavy label beats two light ones it would crowd out', () => {
		// A's only spot touches both B's and C's; B and C fit together.
		const a = label(50, 100, [form(80, 20)], ['right']);
		const b = label(60, 122, [form(60, 20)], ['right']);
		const c = label(60, 78, [form(60, 20)], ['right']);
		expect(placeLabels([a, b, c], [], box).map(Boolean)).toEqual([false, true, true]);
		expect(placeLabels([{ ...a, weight: 5 }, b, c], [], box).map(Boolean)).toEqual([true, false, false]);
	});

	it('gives up with null rather than overlap', () => {
		const [place] = placeLabels([label(50, 100, [form(400, 20)])], [], box);
		expect(place).toBeNull();
	});
});
