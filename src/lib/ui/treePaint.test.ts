import { describe, expect, it } from 'vitest';
import { ROLE } from './tokens';
import { edgeOnScreen, labelGeometry, minimapAlpha } from './treePaint';
import { RADAR_RADIUS, layoutTree, screenRadius, withPlanned } from './treeLayout';
import type { SceneEdge, TreeScene } from './treeScene';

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

describe('label geometry', () => {
	const layout = layoutTree(withPlanned({ branches: [] }));
	const branch = layout.nodes[0]!;
	const at = (kind: 'path' | 'checkpoint', state: string, due = 0) =>
		({ node: { ...branch, key: `${kind}:x`, kind, x: 0, y: 0 }, state, due, glow: false, dimmed: false, label: '' }) as TreeScene['nodes'][number];
	const camera = { x: 0, y: 0, zoom: 1 };
	const box = { w: 200, h: 200 };

	it("keeps labels off a checkpoint's diamond corners and a path's due ring", () => {
		const scene = { nodes: [at('checkpoint', 'available'), at('path', 'practicing', 3), at('path', 'open')], edges: [], radar: [], byKey: new Map(), ring: null } as TreeScene;
		const [checkpoint, due, plain] = labelGeometry(scene, camera, box, []).nodes;
		expect(checkpoint!.r).toBeGreaterThan(screenRadius('checkpoint', 1) * 1.15 * Math.SQRT2);
		expect(due!.r).toBeGreaterThanOrEqual(screenRadius('path', 1) + 4.5);
		expect(plain!.r).toBeLessThan(due!.r);
	});

	it("blocks the radar's outline and corner dots", () => {
		const scene = { nodes: [], edges: [], radar: [], byKey: new Map() } as unknown as TreeScene;
		const corners = [0, (2 * Math.PI) / 3, (4 * Math.PI) / 3].map((angle) => ({ angle, r: 50, color: '#ffffff' }));
		const { edges, blocked } = labelGeometry(scene, camera, box, corners);
		expect(edges).toHaveLength(3);
		expect(edges[0]![0]).toEqual([150, 100]);
		expect(blocked).toHaveLength(3);
		expect(blocked[0]).toMatchObject({ x: 150 - 3.5, y: 100 - 3.5, w: 7, h: 7 });
	});
});
