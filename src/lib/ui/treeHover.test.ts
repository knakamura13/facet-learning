import { describe, expect, it } from 'vitest';
import { loadCurriculum } from '#lib/content/loadCurriculum.ts';
import { axisKey, edgeKey, hitTest, LIFT, litBy, routes, type HitScene } from './treeHover';
import { layoutTree, withPlanned } from './treeLayout';

const layout = layoutTree(withPlanned(loadCurriculum('content/curriculum', 'content/decks')));
const tree = routes(layout);

const scene: HitScene = {
	nodes: [
		{ key: 'path:big', x: 100, y: 100, r: 20 },
		{ key: 'skill:small', x: 112, y: 100, r: 6 }
	],
	labels: [{ key: 'path:big', x: 130, y: 90, w: 60, h: 16 }],
	edges: [{ key: 'a>b', points: [[0, 300], [400, 300]] }],
	radar: {
		x: 200,
		y: 500,
		r: 80,
		axes: [
			{ branchId: 'up', angle: -Math.PI / 2 },
			{ branchId: 'right', angle: 0 }
		]
	}
};

describe('hitTest', () => {
	it('finds the node the pointer is deepest inside, even under a larger one', () => {
		expect(hitTest(scene, [112, 100])).toEqual({ kind: 'node', key: 'skill:small' });
		expect(hitTest(scene, [90, 100])).toEqual({ kind: 'node', key: 'path:big' });
	});

	it("takes a label for its node, then edges within 5px, then the radar's nearest axis", () => {
		expect(hitTest(scene, [150, 98])).toEqual({ kind: 'node', key: 'path:big' });
		expect(hitTest(scene, [200, 304])).toEqual({ kind: 'edge', key: 'a>b' });
		expect(hitTest(scene, [200, 307])).toBeNull();
		expect(hitTest(scene, [205, 450])).toEqual({ kind: 'radar', branchId: 'up' });
		expect(hitTest(scene, [260, 490])).toEqual({ kind: 'radar', branchId: 'right' });
		expect(hitTest(scene, [200, 600])).toBeNull();
	});

	it('follows a cubic, not its handles', () => {
		const curve: HitScene = { nodes: [], labels: [], radar: null, edges: [{ key: 'c', points: [[0, 0], [0, 100], [100, 100], [100, 0]] }] };
		expect(hitTest(curve, [50, 75])).toEqual({ kind: 'edge', key: 'c' });
		expect(hitTest(curve, [0, 100])).toBeNull();
	});
});

describe('litBy', () => {
	const skill = layout.nodes.find((node) => node.kind === 'skill')!;

	it("lights a node, its whole route to the radar and its branch's axis", () => {
		const lit = litBy({ kind: 'node', key: skill.key }, tree);
		expect(lit.get(skill.key)).toBe(LIFT.target);
		let at = skill.key;
		while (at !== 'radar') {
			const edge = tree.parent.get(at)!;
			expect(lit.get(edgeKey(edge)), edgeKey(edge)).toBe(LIFT.route);
			if (edge.from !== 'radar') expect(lit.get(edge.from)).toBe(LIFT.routeNode);
			at = edge.from;
		}
		expect(lit.get(axisKey(skill.branchId))).toBe(LIFT.route);
	});

	it("lights a node's edges to its children", () => {
		const branch = layout.nodes.find((node) => node.kind === 'branch' && !node.planned)!;
		const lit = litBy({ kind: 'node', key: branch.key }, tree);
		const children = tree.children.get(branch.key)!;
		expect(children.length).toBeGreaterThan(0);
		for (const edge of children) expect(lit.get(edgeKey(edge))).toBe(LIFT.child);
	});

	it('lights an edge and its two ends, and a radar wedge with its trunk and branch', () => {
		const edge = tree.parent.get(skill.key)!;
		const byEdge = litBy({ kind: 'edge', key: edgeKey(edge) }, tree);
		expect([byEdge.get(edgeKey(edge)), byEdge.get(edge.from), byEdge.get(edge.to)]).toEqual([LIFT.target, LIFT.end, LIFT.end]);
		const byRadar = litBy({ kind: 'radar', branchId: skill.branchId }, tree);
		expect(byRadar.get(axisKey(skill.branchId))).toBe(LIFT.target);
		expect(byRadar.get(`radar>branch:${skill.branchId}`)).toBe(LIFT.target);
		expect(byRadar.get(`branch:${skill.branchId}`)).toBe(LIFT.end);
		expect(litBy(null, tree).size).toBe(0);
	});

	it('gives every node one route that ends at the radar', () => {
		for (const node of layout.nodes) {
			let at = node.key;
			for (let steps = 0; at !== 'radar'; steps++) {
				expect(steps, node.key).toBeLessThan(64);
				at = tree.parent.get(at)!.from;
			}
		}
	});
});
