import { describe, expect, it } from 'vitest';
import { loadCurriculum } from '#lib/content/loadCurriculum.ts';
import { projectCurriculum, type BranchView, type CheckpointView, type PathView, type SkillState, type SkillView, type TreeView } from '#lib/domain/mastery.ts';
import { BRANCH_COLORS, ROLE } from './tokens';
import { layoutTree, withPlanned, type TreeSource } from './treeLayout';
import { EDGE_ALPHA, EDGE_WIDTH, PEEK_ALPHA, PLANNED_DASH, TRUNK_WIDTH, treeScene } from './treeScene';

// A small tree: Foundations has a, b (after a) and c (after a, and z from the other branch); the
// other branch has z.
const source: TreeSource = {
	branches: [
		{
			id: 'foundations',
			title: 'Foundations',
			paths: [
				{ id: 'a', title: 'A', after: [], skills: [{ id: 'a1', title: 'A1', line: 'main' }, { id: 'a2', title: 'A2', line: 'main' }], forks: [], checkpoints: [{ id: 'ax', title: 'AX', requires: ['a1', 'a2'] }] },
				{ id: 'b', title: 'B', after: ['a'], skills: [{ id: 'b1', title: 'B1', line: 'main' }], forks: [], checkpoints: [] },
				{ id: 'c', title: 'C', after: ['a', 'z'], skills: [{ id: 'c1', title: 'C1', line: 'main' }], forks: [], checkpoints: [] }
			]
		},
		{
			id: 'data-structures',
			title: 'Data structures',
			paths: [{ id: 'z', title: 'Z', after: [], skills: [{ id: 'z1', title: 'Z1', line: 'main' }], forks: [], checkpoints: [] }]
		}
	]
};
const layout = layoutTree(withPlanned(source));

const skill = (id: string, state: SkillState, due = 0, missed = false, skipped = false) => ({ id, title: id.toUpperCase(), state, due, missed, skipped, lockedBy: [] }) as unknown as SkillView;
const path = (id: string, skills: SkillView[], extra: Partial<PathView> = {}) =>
	({ id, title: id.toUpperCase(), after: [], main: skills, forks: [], checkpoints: [], ...extra }) as unknown as PathView;
const gate = (id: string, state: CheckpointView['state'], skipped = false) => ({ id, title: id.toUpperCase(), state, skipped }) as CheckpointView;
const after = (id: string, cleared: boolean) => ({ id, cleared }) as PathView['after'][number];
const viewOf = (paths: Record<string, PathView[]>): TreeView =>
	({ branches: Object.entries(paths).map(([id, list]) => ({ id, title: id, paths: list }) as unknown as BranchView) }) as unknown as TreeView;

// a done, b started with two cards due, c locked behind z, z untouched.
const view = viewOf({
	foundations: [
		path('a', [skill('a1', 'mastered'), skill('a2', 'mastered')], { checkpoints: [gate('ax', 'passed')] }),
		path('b', [skill('b1', 'practicing', 2)], { after: [after('a', true)] }),
		path('c', [skill('c1', 'unexplored')], { after: [after('a', true), after('z', false)] })
	],
	'data-structures': [path('z', [skill('z1', 'unexplored')])]
});

const teal = BRANCH_COLORS.foundations;

describe('treeScene, whole tree', () => {
	const scene = treeScene(layout, view);
	const node = (key: string) => scene.byKey.get(key)!;
	const edgeTo = (key: string) => scene.edges.find((edge) => edge.edge.to === key)!;

	it('draws branches and paths only, with the planned branch as planned', () => {
		expect(new Set(scene.nodes.map((one) => one.node.kind))).toEqual(new Set(['branch', 'path']));
		expect(node('branch:role-specific').state).toBe('planned');
		expect(node('path:statistics').state).toBe('planned');
	});

	it('rolls each path up from its skills, checkpoints and prerequisites', () => {
		expect(node('path:a').state).toBe('mastered');
		expect(node('path:b').state).toBe('practicing');
		expect(node('path:c').state).toBe('locked');
		expect(node('path:z').state).toBe('open');
	});

	it('colors an edge by the node it leads to: done 80%, started or open 45%, locked Twilight', () => {
		expect(edgeTo('path:a')).toMatchObject({ color: teal, alpha: EDGE_ALPHA.done, width: EDGE_WIDTH, dash: null });
		expect(edgeTo('path:b')).toMatchObject({ color: teal, alpha: EDGE_ALPHA.started });
		expect(edgeTo('path:z')).toMatchObject({ color: BRANCH_COLORS['data-structures'], alpha: EDGE_ALPHA.started });
		expect(edgeTo('path:c')).toMatchObject({ color: ROLE['border-default'], alpha: 1 });
	});

	it('lights a trunk once its branch has progress, at 2px', () => {
		expect(edgeTo('branch:foundations')).toMatchObject({ alpha: EDGE_ALPHA.done, width: TRUNK_WIDTH });
		expect(edgeTo('branch:data-structures')).toMatchObject({ alpha: EDGE_ALPHA.started, width: TRUNK_WIDTH });
	});

	it('dashes the planned branch at 45%', () => {
		expect(edgeTo('branch:role-specific')).toMatchObject({ dash: PLANNED_DASH, alpha: EDGE_ALPHA.started });
		expect(edgeTo('path:statistics')).toMatchObject({ dash: PLANNED_DASH });
	});

	it('glows started and done nodes and branches with progress, never open, locked or planned ones', () => {
		expect([node('path:a'), node('path:b'), node('branch:foundations')].every((one) => one.glow)).toBe(true);
		expect([node('path:c'), node('path:z'), node('branch:data-structures'), node('branch:role-specific')].some((one) => one.glow)).toBe(false);
	});

	it('counts due cards on a path and says so', () => {
		expect(node('path:b').due).toBe(2);
		expect(node('path:b').label).toBe('B, Started, 2 to review');
		expect(node('path:a').label).toBe('A, Done');
	});

	it('draws no prerequisite and dims nothing', () => {
		expect(scene.edges.some((edge) => edge.edge.kind === 'prerequisite')).toBe(false);
		expect(scene.nodes.some((one) => one.dimmed)).toBe(false);
	});

	it('gives the radar one corner per branch with lessons, at the share of its skills mastered', () => {
		expect(scene.radar.map((axis) => [axis.branchId, axis.value])).toEqual([
			['foundations', 0.5],
			['data-structures', 0]
		]);
		expect(scene.radar[0]!.angle).toBe(layout.byKey.get('branch:foundations')!.dir);
	});
});

describe('treeScene, a path open', () => {
	it("draws the open path's skills and checkpoint, and dims everything else with its edges", () => {
		const scene = treeScene(layout, view, 'a');
		expect(scene.nodes.filter((one) => one.node.pathId === 'a' && one.node.kind !== 'path').map((one) => one.node.key)).toEqual(['skill:a1', 'skill:a2', 'checkpoint:ax']);
		expect(scene.byKey.get('checkpoint:ax')!.state).toBe('passed');
		expect(scene.nodes.filter((one) => one.dimmed).map((one) => one.node.key)).not.toContain('path:a');
		expect(scene.byKey.get('path:b')!.dimmed).toBe(true);
		expect(scene.byKey.get('branch:foundations')!.dimmed).toBe(true);
		// An edge with either end dimmed is dimmed: here only its start is.
		expect(scene.edges.find((edge) => edge.edge.to === 'path:a')!.dimmed).toBe(true);
		// The open path's links to its own child paths draw dimmed, under its skills (spike #231).
		expect(scene.edges.find((edge) => edge.edge.to === 'path:b')!.dimmed).toBe(true);
		expect(scene.edges.filter((edge) => edge.edge.kind === 'inPath').every((edge) => !edge.dimmed)).toBe(true);
	});

	it("shows a path's prerequisites from other branches, dashed in their own hue, while it is open or hovered", () => {
		for (const scene of [treeScene(layout, view, 'c'), treeScene(layout, view, null, 'c')]) {
			const dashes = scene.edges.filter((edge) => edge.edge.kind === 'prerequisite');
			expect(dashes.map((edge) => [edge.edge.from, edge.edge.to])).toEqual([['path:z', 'path:c']]);
			// Drawn bright even though the other path is dimmed: it is the line the learner asked to see.
			expect(dashes[0]).toMatchObject({ color: BRANCH_COLORS['data-structures'], alpha: EDGE_ALPHA.done, dash: PLANNED_DASH, dimmed: false });
		}
	});

	it("locks a locked path's skills and checkpoints", () => {
		const locked = viewOf({
			foundations: [path('a', [skill('a1', 'unexplored'), skill('a2', 'unexplored')], { after: [after('z', false)], checkpoints: [gate('ax', 'locked')] })]
		});
		const scene = treeScene(layout, locked, 'a');
		expect(['skill:a1', 'checkpoint:ax'].map((key) => scene.byKey.get(key)!.state)).toEqual(['locked', 'locked']);
	});

	it('seals a checkpoint whose skills are not all mastered yet on an open path', () => {
		const scene = treeScene(layout, viewOf({ foundations: [path('a', [skill('a1', 'mastered')], { checkpoints: [gate('ax', 'locked')] })] }), 'a');
		expect(scene.byKey.get('checkpoint:ax')!.state).toBe('sealed');
	});
});

describe('treeScene, path and branch rollups', () => {
	const one = (list: PathView[]) => treeScene(layout, viewOf({ foundations: list }));

	it('counts a path done only once its checkpoint is passed too, or cannot be sat at this level', () => {
		const skills = () => [skill('a1', 'mastered'), skill('a2', 'mastered')];
		expect(one([path('a', skills(), { checkpoints: [gate('ax', 'available')] })]).byKey.get('path:a')!.state).toBe('practicing');
		const unsittable = { ...gate('ax', 'available'), sitting: 0 } as CheckpointView;
		expect(one([path('a', skills(), { checkpoints: [unsittable] })]).byKey.get('path:a')!.state).toBe('mastered');
		expect(treeScene(layout, viewOf({ foundations: [path('a', skills(), { checkpoints: [unsittable] })] }), 'a').byKey.get('checkpoint:ax')!.state).toBe('passed');
	});

	it('counts a passed checkpoint alone as a started path', () => {
		const scene = one([path('a', [skill('a1', 'unexplored')], { checkpoints: [gate('ax', 'passed')] })]);
		expect(scene.byKey.get('path:a')!.state).toBe('practicing');
	});

	it('marks a branch done only when every path is', () => {
		const done = (id: string) => path(id, [skill(`${id}1`, 'mastered')]);
		expect(one([done('a'), done('b')]).byKey.get('branch:foundations')!.label).toBe('Foundations, Done');
		expect(one([done('a'), path('b', [skill('b1', 'unexplored')])]).byKey.get('branch:foundations')!.label).toBe('Foundations, Started');
	});

	it('counts fork skills in the radar', () => {
		const forked = { ...path('a', [skill('a1', 'mastered')]), forks: [{ id: 'f', title: 'F', skills: [skill('a2', 'unexplored')] }] } as PathView;
		expect(one([forked]).radar[0]!.value).toBe(0.5);
	});

	it('leaves a branch with no skills out of the radar', () => {
		const scene = treeScene(layout, viewOf({ foundations: [path('a', [skill('a1', 'mastered')])], 'data-structures': [path('z', [])] }));
		expect(scene.radar.map((axis) => axis.branchId)).toEqual(['foundations']);
	});
});

describe('treeScene, needs attention (#207)', () => {
	it('shows a missed skill and its path with the rose mark, no due ring, and a Shade edge', () => {
		const scene = treeScene(layout, viewOf({ foundations: [path('a', [skill('a1', 'practicing', 2, true), skill('a2', 'mastered')])] }), 'a');
		expect(scene.byKey.get('skill:a1')!.state).toBe('missed');
		expect(scene.byKey.get('path:a')).toMatchObject({ state: 'missed', due: 0 });
		expect(scene.edges.find((edge) => edge.edge.to === 'path:a')!.color).toBe(ROLE['border-strong']);
	});

	it('fails a checkpoint failed today, marks the skills it retests, and fails its path', () => {
		const failed = { ...gate('ax', 'available'), failedToday: true, retest: ['a2'] } as CheckpointView;
		const scene = treeScene(layout, viewOf({ foundations: [path('a', [skill('a1', 'mastered'), skill('a2', 'mastered')], { checkpoints: [failed] })] }), 'a');
		expect(['skill:a1', 'skill:a2', 'checkpoint:ax', 'path:a'].map((key) => scene.byKey.get(key)!.state)).toEqual(['mastered', 'missed', 'failed', 'failed']);
	});

	it('keeps a locked path bright beside its open prerequisite, joined by an undimmed route', () => {
		const scene = treeScene(layout, view, 'a', null, { also: 'c', ring: 'skill:a1' });
		expect(scene.byKey.get('path:c')!.dimmed).toBe(false);
		expect(scene.byKey.get('path:b')!.dimmed).toBe(true);
		expect(scene.edges.find((edge) => edge.edge.from === 'path:a' && edge.edge.to === 'path:c')!.dimmed).toBe(false);
		expect(scene.ring).toBe('skill:a1');
		expect(treeScene(layout, view, 'a', null, { ring: 'skill:z1' }).ring).toBeNull();
	});
});

describe('treeScene, the real curriculum', () => {
	const curriculum = loadCurriculum('content/curriculum', 'content/decks');
	const real = treeScene(layoutTree(withPlanned(curriculum)), projectCurriculum(curriculum, [], 'deep'));

	it('starts every path open or locked, with nothing glowing and the radar at zero', () => {
		const states = new Set(real.nodes.filter((one) => one.node.kind === 'path' && !one.node.planned).map((one) => one.state));
		expect([...states].every((state) => state === 'open' || state === 'locked')).toBe(true);
		expect(real.nodes.some((one) => one.glow)).toBe(false);
		expect(real.radar.every((axis) => axis.value === 0)).toBe(true);
		// Only a written branch has a corner: a planned one has no skills to count.
		expect(real.radar.every((axis) => curriculum.branches.some((branch) => branch.id === axis.branchId))).toBe(true);
	});
});

describe('treeScene, skipped (#210)', () => {
	// a is skipped whole (Growth rates' case), b waits on it and is open, and c skips only a primer.
	const skippedView = viewOf({
		foundations: [
			path('a', [skill('a1', 'mastered', 0, false, true), skill('a2', 'mastered', 0, false, true)], { skipped: true, checkpoints: [gate('ax', 'passed', true)] }),
			path('b', [skill('b1', 'unexplored')], { after: [after('a', true)] }),
			path('c', [skill('c1', 'mastered', 0, false, true), skill('c2', 'unexplored')], { after: [after('a', true)] })
		]
	});

	it('draws the skipped path, its skills and its checkpoint outlined, and none of them glowing', () => {
		const scene = treeScene(layout, skippedView, 'a');
		expect(['path:a', 'skill:a1', 'skill:a2', 'checkpoint:ax'].map((key) => scene.byKey.get(key)!.state)).toEqual(['skipped', 'skipped', 'skipped', 'skipped']);
		expect(['path:a', 'skill:a1', 'skill:a2', 'checkpoint:ax'].some((key) => scene.byKey.get(key)!.glow)).toBe(false);
		expect(scene.byKey.get('path:a')!.label).toBe('A, Skipped');
		expect(scene.byKey.get('checkpoint:ax')!.label).toBe('AX, Skipped');
	});

	it('lights the edge into a skipped node like a done one, and the path after it counts as open and started', () => {
		const scene = treeScene(layout, skippedView);
		expect(scene.edges.find((edge) => edge.edge.to === 'path:a')).toMatchObject({ color: teal, alpha: EDGE_ALPHA.done });
		expect(scene.byKey.get('path:b')!.state).toBe('open');
		// Skipping only a primer starts the path: it is practicing, not outlined as skipped.
		expect(scene.byKey.get('path:c')!.state).toBe('practicing');
		expect(scene.byKey.get('path:c')!.glow).toBe(true);
	});

	it('reads a branch whose paths are all mastered or skipped as done, as the radar counts it', () => {
		const done = viewOf({
			foundations: [
				path('a', [skill('a1', 'mastered')], { checkpoints: [gate('ax', 'passed')] }),
				path('b', [skill('b1', 'mastered', 0, false, true)], { skipped: true, after: [after('a', true)] })
			]
		});
		const scene = treeScene(layout, done);
		expect(scene.byKey.get('path:b')!.state).toBe('skipped');
		expect(scene.byKey.get('branch:foundations')!.state).toBe('mastered');
		expect(scene.radar.find((axis) => axis.branchId === 'foundations')!.value).toBe(1);
	});

	it('lets a path that is no longer wholly skipped fall back to the rules for its skills', () => {
		const partly = viewOf({
			foundations: [path('a', [skill('a1', 'practicing'), skill('a2', 'mastered', 0, false, true)], { skipped: false, checkpoints: [gate('ax', 'passed', true)] })]
		});
		const scene = treeScene(layout, partly, 'a');
		expect(['path:a', 'skill:a1', 'skill:a2', 'checkpoint:ax'].map((key) => scene.byKey.get(key)!.state)).toEqual(['practicing', 'practicing', 'skipped', 'skipped']);
	});
});

describe('treeScene, peek (2026-12-01)', () => {
	it("draws a peeked path's skills and checkpoint as a ghost, with their lines", () => {
		const scene = treeScene(layout, view, null, 'a', { peek: 'a' });
		const ghosts = scene.nodes.filter((one) => one.node.pathId === 'a' && one.node.kind !== 'path');
		expect(ghosts.map((one) => one.node.key).sort()).toEqual(['checkpoint:ax', 'skill:a1', 'skill:a2']);
		expect(ghosts.every((one) => one.opacity === PEEK_ALPHA)).toBe(true);
		const lines = scene.edges.filter((edge) => edge.edge.kind === 'inPath');
		expect(lines.length).toBeGreaterThan(0);
		expect(lines.every((edge) => edge.opacity === PEEK_ALPHA)).toBe(true);
		// The path itself stays as it is.
		expect(scene.byKey.get('path:a')!.opacity).toBeUndefined();
	});

	it('shows no ghost while a path is open', () => {
		const scene = treeScene(layout, view, 'b', null, { peek: 'a' });
		expect(scene.nodes.some((one) => one.node.pathId === 'a' && one.node.kind !== 'path')).toBe(false);
	});
});
