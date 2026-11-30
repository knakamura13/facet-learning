import { describe, expect, it } from 'vitest';
import { ROLE } from './tokens';
import { edgeOnScreen, minimapAlpha } from './treePaint';
import { RADAR_RADIUS } from './treeLayout';
import type { SceneEdge } from './treeScene';

const edge = (kind: SceneEdge['edge']['kind'], extra: Partial<SceneEdge> = {}): SceneEdge => ({
	edge: { kind, from: 'radar', to: 'branch:x', points: [[0, 0], [0, -500]] },
	color: '#54DDCE',
	alpha: 0.8,
	width: 2,
	dash: null,
	dimmed: false,
	...extra
});

describe('tree painting', () => {
	it("starts a trunk at the radar's 100% ring, not its center", () => {
		const [start, end] = edgeOnScreen(edge('trunk'), { x: 0, y: 0, zoom: 0.5 }, { w: 400, h: 400 });
		expect(start).toEqual([200, 200 - RADAR_RADIUS * 0.5]);
		expect(end).toEqual([200, 200 - 250]);
	});

	it('draws other edges node center to node center', () => {
		const [start] = edgeOnScreen(edge('link'), { x: 0, y: 0, zoom: 0.5 }, { w: 400, h: 400 });
		expect(start).toEqual([200, 200]);
	});

	it('strengthens lit minimap lines a little: 90% and 55%, planned 50%, missed and locked as drawn', () => {
		expect(minimapAlpha(edge('link'))).toBe(0.9);
		expect(minimapAlpha(edge('link', { alpha: 0.45 }))).toBe(0.55);
		expect(minimapAlpha(edge('link', { dash: [4, 5], alpha: 0.45 }))).toBe(0.5);
		expect(minimapAlpha(edge('link', { color: ROLE['border-strong'] }))).toBe(0.8);
		expect(minimapAlpha(edge('link', { color: ROLE['border-default'], alpha: 1 }))).toBe(1);
	});
});
