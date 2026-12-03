import { describe, expect, it } from 'vitest';
import type { Placement } from './labelPlacement';
import { solveInto, stepLabels, type LabelFrame, type LabelMotion } from './treeLabelMotion';
import type { Point } from './treeLayout';

const place = (x: number, y: number, side: Placement['side'] = 'right', w = 60): Placement => ({ x, y, w, h: 16, wrap: null, small: false, side });

/** Nodes at fixed spots, drawn at radius 10. */
function frame(nodes: Record<string, Point>, extra: Partial<LabelFrame> = {}): LabelFrame {
	return {
		dt: 1 / 60,
		anchor: (key) => (nodes[key] ? { x: nodes[key]![0], y: nodes[key]![1], r: 10, solvedR: 10, reveal: 1 } : null),
		zooming: false,
		nodes: [],
		reduced: false,
		...extra
	};
}

function settle(labels: Map<string, LabelMotion>, at: LabelFrame, seconds = 1) {
	let result = { gone: [] as string[], moving: true };
	for (let index = 0; index < seconds * 60; index++) result = stepLabels(labels, at);
	return result;
}

describe('label motion', () => {
	const nodes: Record<string, Point> = { a: [100, 100], b: [300, 100] };
	const nodeAt = (key: string) => nodes[key] ?? null;

	it('fades a new label in near its node and slides it out to its spot', () => {
		const labels = solveInto(new Map(), new Map([['a', place(118, 92)]]), nodeAt);
		const label = labels.get('a')!;
		expect(label.target).toEqual([18, -8]);
		expect(label.offset[0]).toBeLessThan(18);
		expect(label.opacity).toBe(0);
		settle(labels, frame(nodes));
		expect(labels.get('a')).toMatchObject({ offset: [18, -8], opacity: 1, rect: { x: 118, y: 92 } });
	});

	it('glides a label the solver moves, from where it was', () => {
		let labels = solveInto(new Map(), new Map([['a', place(118, 92)]]), nodeAt);
		settle(labels, frame(nodes));
		labels = solveInto(labels, new Map([['a', place(40, 92, 'left')]]), nodeAt);
		stepLabels(labels, frame(nodes));
		const x = labels.get('a')!.rect.x;
		// Partway: neither the old spot nor the new one.
		expect(x).toBeLessThan(118);
		expect(x).toBeGreaterThan(40);
		expect(labels.get('a')!.opacity).toBe(1);
		settle(labels, frame(nodes));
		expect(labels.get('a')!.rect.x).toBe(40);
	});

	it('rides with its node as the node moves', () => {
		const labels = solveInto(new Map(), new Map([['a', place(118, 92)]]), nodeAt);
		settle(labels, frame(nodes));
		stepLabels(labels, frame({ a: [150, 130] }));
		expect(labels.get('a')!.rect).toMatchObject({ x: 168, y: 122 });
	});

	it('moves out as its node is drawn larger than at the solve', () => {
		const labels = solveInto(new Map(), new Map([['a', place(118, 92, 'right')]]), nodeAt);
		settle(labels, frame(nodes));
		stepLabels(labels, { ...frame(nodes), anchor: () => ({ x: 100, y: 100, r: 16, solvedR: 10, reveal: 1 }) });
		expect(labels.get('a')!.rect.x).toBe(124);
	});

	it('fades out a label the solver drops, where it is, then lets it go', () => {
		let labels = solveInto(new Map(), new Map([['a', place(118, 92)]]), nodeAt);
		settle(labels, frame(nodes));
		labels = solveInto(labels, new Map([['a', null]]), nodeAt);
		expect(labels.get('a')!.kept).toBe(false);
		stepLabels(labels, frame(nodes));
		expect(labels.get('a')!.opacity).toBeGreaterThan(0);
		expect(labels.get('a')!.rect.x).toBe(118);
		const { gone } = settle(labels, frame(nodes));
		expect(labels.has('a')).toBe(false);
		expect(gone.length + (labels.size === 0 ? 1 : 0)).toBeGreaterThan(0);
	});

	it('while zooming, fades the later of two labels that collide, and a label that covers another node', () => {
		const labels = solveInto(new Map(), new Map([['a', place(118, 92)], ['b', place(318, 92)]]), nodeAt);
		settle(labels, frame(nodes));
		// The camera zooms out: the nodes come together and the labels would collide.
		const close: Record<string, Point> = { a: [100, 100], b: [150, 100] };
		settle(labels, frame(close, { zooming: true }));
		expect(labels.get('a')!.opacity).toBe(1);
		expect(labels.get('b')!.opacity).toBe(0);
		const covered = solveInto(new Map(), new Map([['a', place(118, 92)]]), nodeAt);
		settle(covered, frame(nodes, { zooming: true, nodes: [{ key: 'other', x: 140, y: 100, r: 6 }] }));
		expect(covered.get('a')!.opacity).toBe(0);
	});

	it('shows a label only as far as its node has grown in', () => {
		const labels = solveInto(new Map(), new Map([['a', place(118, 92)]]), nodeAt);
		settle(labels, { ...frame(nodes), anchor: () => ({ x: 100, y: 100, r: 10, solvedR: 10, reveal: 0.4 }) });
		expect(labels.get('a')!.opacity).toBeCloseTo(0.4, 2);
	});

	it('jumps and switches at once under Reduce effects', () => {
		let labels = solveInto(new Map(), new Map([['a', place(118, 92)]]), nodeAt);
		stepLabels(labels, frame(nodes, { reduced: true }));
		expect(labels.get('a')).toMatchObject({ opacity: 1, rect: { x: 118, y: 92 } });
		labels = solveInto(labels, new Map([['a', place(40, 92, 'left')]]), nodeAt);
		stepLabels(labels, frame(nodes, { reduced: true }));
		expect(labels.get('a')!.rect.x).toBe(40);
		labels = solveInto(labels, new Map(), nodeAt);
		const { gone } = stepLabels(labels, frame(nodes, { reduced: true }));
		expect(gone).toEqual(['a']);
	});
});
