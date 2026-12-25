import { describe, expect, it } from 'vitest';
import { loadCurriculum } from '#lib/content/loadCurriculum.ts';
import type { AnsweredQuestion } from '#lib/domain/lesson.ts';
import { examDrills, openedPaths, pathsAwaiting, projectCurriculum, teachingBySkill, type BranchView, type PathView, type SkillView, type TreeView } from '#lib/domain/mastery.ts';
import type { Placement } from './labelPlacement';
import { cardNodes, drawsRadar, LEVEL_OPACITY, lessonPath, placeResult, resultCamera, resultTree, sceneAt } from './resultTree';
import { BRANCH_MIN_ZOOM } from './treeCamera';
import { toScreen } from './treeLabels';
import { nodeRadius } from './treePaint';
import { layoutTree, PATH_ZOOM, screenRadius, withPlanned, type TreeSource } from './treeLayout';

// Foundations has a (two skills and a checkpoint), b after a, and c after b; the other branch has z.
const source: TreeSource = {
	branches: [
		{
			id: 'foundations',
			title: 'Foundations',
			paths: [
				{
					id: 'a',
					title: 'A',
					after: [],
					skills: [
						{ id: 'a1', title: 'A1', line: 'main' },
						{ id: 'a2', title: 'A2', line: 'main' }
					],
					forks: [],
					checkpoints: [{ id: 'ax', title: 'AX', requires: ['a1', 'a2'] }]
				},
				{
					id: 'b',
					title: 'B',
					after: ['a'],
					skills: [{ id: 'b1', title: 'B1', line: 'main' }],
					forks: [],
					checkpoints: []
				},
				{
					id: 'c',
					title: 'C',
					after: ['b'],
					skills: [{ id: 'c1', title: 'C1', line: 'main' }],
					forks: [],
					checkpoints: []
				}
			]
		},
		{
			id: 'data-structures',
			title: 'Data structures',
			paths: [
				{
					id: 'z',
					title: 'Z',
					after: [],
					skills: [{ id: 'z1', title: 'Z1', line: 'main' }],
					forks: [],
					checkpoints: []
				}
			]
		}
	]
};
const layout = layoutTree(withPlanned(source));
const skill = (id: string) =>
	({
		id,
		title: id,
		state: 'practicing',
		due: 0,
		missed: false,
		owed: false,
		reviewIn: null,
		skipped: false,
		lockedBy: []
	}) as unknown as SkillView;
const path = (id: string, skills: string[], after: { id: string; cleared: boolean }[] = []) =>
	({
		id,
		title: id,
		after,
		main: skills.map(skill),
		forks: [],
		checkpoints: []
	}) as unknown as PathView;
const view = {
	branches: [
		{
			id: 'foundations',
			title: 'Foundations',
			paths: [path('a', ['a1', 'a2']), path('b', ['b1'], [{ id: 'a', cleared: true }]), path('c', ['c1'], [{ id: 'b', cleared: false }])]
		},
		{
			id: 'data-structures',
			title: 'Data structures',
			paths: [path('z', ['z1'])]
		}
	] as unknown as BranchView[]
} as unknown as TreeView;

const opacity = (scene: ReturnType<typeof sceneAt>, key: string) => scene.byKey.get(key)?.opacity;
const edgeOpacity = (scene: ReturnType<typeof sceneAt>, from: string, to: string) => scene.edges.find((edge) => edge.edge.from === from && edge.edge.to === to)?.opacity;

describe('resultTree, the path zoom', () => {
	it('prunes the tree to the path and its route, and lights the cards’ nodes over a 60% route and a 33% rest', () => {
		const tree = resultTree(layout, view, { kind: 'path', pathId: 'a' }, [['skill:a2']]);
		const scene = sceneAt(tree);
		expect(scene.nodes.map((node) => node.node.key).sort()).toEqual(['branch:foundations', 'checkpoint:ax', 'path:a', 'skill:a1', 'skill:a2']);
		expect(opacity(scene, 'skill:a2')).toBe(LEVEL_OPACITY.lit);
		expect(scene.byKey.get('skill:a2')!.glow).toBe(true);
		// The route from the radar: the branch, the path, and the skill before a2 on its line.
		for (const key of ['branch:foundations', 'path:a', 'skill:a1']) {
			expect(opacity(scene, key)).toBe(LEVEL_OPACITY.route);
			expect(scene.byKey.get(key)!.glow).toBe(false);
		}
		expect(opacity(scene, 'checkpoint:ax')).toBe(LEVEL_OPACITY.dim);
		// A line takes its fainter end; the trunk runs from the radar's center.
		expect(edgeOpacity(scene, 'radar', 'branch:foundations')).toBe(LEVEL_OPACITY.route);
		expect(edgeOpacity(scene, 'skill:a1', 'skill:a2')).toBe(LEVEL_OPACITY.route);
		expect(edgeOpacity(scene, 'skill:a2', 'checkpoint:ax')).toBe(LEVEL_OPACITY.dim);
		expect(scene.trunkFromCenter).toBe(true);
		// The path is labeled first, then what lit.
		expect(tree.labeled).toEqual(['path:a', 'skill:a2']);
	});

	// The tree moment (#219, Decisions 1D and 2B): the passed path's node alone and the paths it opened,
	// joined by the tree's own lines, all lit once the last card has risen.
	it('draws a passed exam that opened paths as the tree moment: the path node, what it opened, nothing else', () => {
		const tree = resultTree(layout, view, { kind: 'path', pathId: 'a', pathLit: true, opened: ['b'] }, [['skill:a1', 'checkpoint:ax'], ['skill:a2']]);
		const scene = sceneAt(tree);
		expect(scene.nodes.map((node) => node.node.key).sort()).toEqual(['path:a', 'path:b']);
		expect(opacity(scene, 'path:a')).toBe(LEVEL_OPACITY.lit);
		expect(opacity(scene, 'path:b')).toBe(LEVEL_OPACITY.lit);
		expect(edgeOpacity(scene, 'path:a', 'path:b')).toBe(LEVEL_OPACITY.lit);
		// The link is the layout's own (rule 2), untouched.
		expect(scene.edges.map((edge) => edge.edge)).toEqual([layout.edges.find((edge) => edge.to === 'path:b')]);
		expect([...tree.lightsAt]).toEqual([
			['path:a', 2],
			['path:b', 2]
		]);
		expect(tree.labeled).toEqual(['path:a', 'path:b']);
	});

	it('routes an opened path in another branch by a dash from the path node, and bends it clear only where it must', () => {
		const across = layoutTree(withPlanned({ branches: source.branches.map((branch) => ({ ...branch, paths: branch.paths.map((one) => (one.id === 'z' ? { ...one, after: ['a'] } : one)) })) }));
		const tree = resultTree(across, view, { kind: 'path', pathId: 'a', pathLit: true, opened: ['b', 'z'] }, [['skill:a1']]);
		const dash = tree.raw.edges.find((edge) => edge.edge.to === 'path:z')!;
		expect(dash.edge.kind).toBe('prerequisite');
		expect(dash.dash).not.toBeNull();
		const placed = placeResult(tree, across, { w: 1000, h: 800 }, { w: 1000, h: 800 }, 'desktop', () => ({ w: 40, h: 16 }));
		// Nothing stands in its way here, so it keeps the tree's own bow, and both ends stay put.
		expect(placed.tree.raw.edges.find((edge) => edge.edge.to === 'path:z')!.edge).toEqual(dash.edge);
		expect(placed.labels.get('path:z')).not.toBeNull();
	});

	it('draws no radar on the tree moment, and the radar everywhere else', () => {
		expect(drawsRadar(resultTree(layout, view, { kind: 'path', pathId: 'a', pathLit: true, opened: ['b'] }, []))).toBe(false);
		expect(drawsRadar(resultTree(layout, view, { kind: 'path', pathId: 'a', pathLit: true, opened: [] }, []))).toBe(true);
		expect(drawsRadar(resultTree(layout, view, { kind: 'whole' }, []))).toBe(true);
	});

	it('keeps the zoomed path for a pass that opened nothing, a failed sitting and a lesson', () => {
		for (const focus of [
			{ kind: 'path', pathId: 'a', pathLit: true, opened: [] },
			{ kind: 'path', pathId: 'a', pathLit: false, opened: [] },
			{ kind: 'path', pathId: 'a' }
		] as const) {
			const tree = resultTree(layout, view, focus, [['skill:a1']]);
			expect(tree.raw.byKey.has('skill:a1')).toBe(true);
			expect(tree.raw.byKey.has('path:b')).toBe(false);
		}
	});

	it('keeps the path at the route’s 60% when no card lights anything in it', () => {
		const tree = resultTree(layout, view, { kind: 'path', pathId: 'a' }, [[]]);
		expect(opacity(sceneAt(tree), 'path:a')).toBe(LEVEL_OPACITY.route);
	});

	it('gives a path missing from the layout a camera that still draws', () => {
		const tree = resultTree(layout, view, { kind: 'path', pathId: 'nowhere' }, [[]]);
		const camera = resultCamera(tree, layout, { w: 1000, h: 800 }, 'desktop');
		expect([camera.x, camera.y, camera.zoom].every(Number.isFinite)).toBe(true);
	});

	it('draws a lit node at the route’s 60% until its card lights it', () => {
		const tree = resultTree(layout, view, { kind: 'path', pathId: 'a' }, [['skill:a2']]);
		const before = sceneAt(tree, () => false);
		expect(opacity(before, 'skill:a2')).toBe(LEVEL_OPACITY.route);
		expect(before.byKey.get('skill:a2')!.glow).toBe(false);
	});
});

describe('resultTree, the whole tree', () => {
	it('draws branches and paths, and hangs each reviewed skill straight from its path', () => {
		const tree = resultTree(layout, view, { kind: 'whole' }, [['skill:a2'], ['skill:z1']]);
		const scene = sceneAt(tree);
		const skills = scene.nodes.filter((node) => node.node.kind === 'skill').map((node) => node.node.key);
		expect(skills.sort()).toEqual(['skill:a2', 'skill:z1']);
		const hang = scene.edges.find((edge) => edge.edge.to === 'skill:a2')!;
		expect(hang.edge.from).toBe('path:a');
		expect(hang.edge.points).toHaveLength(2);
		expect(scene.edges.some((edge) => edge.edge.kind === 'inPath' && edge.edge.from.startsWith('skill:'))).toBe(false);
		expect(opacity(scene, 'path:a')).toBe(LEVEL_OPACITY.route);
		expect(opacity(scene, 'branch:data-structures')).toBe(LEVEL_OPACITY.route);
		expect(opacity(scene, 'path:b')).toBe(LEVEL_OPACITY.dim);
		expect(opacity(scene, 'branch:role-specific')).toBe(LEVEL_OPACITY.dim);
		expect(tree.labeled).toEqual(['skill:a2', 'skill:z1']);
	});
});

describe('opened paths', () => {
	const cleared = (id: string) => [{ id, cleared: true }];
	const withC = (after: { id: string; cleared: boolean }[]) =>
		({ branches: [{ ...view.branches[0]!, paths: [view.branches[0]!.paths[0]!, view.branches[0]!.paths[1]!, path('c', ['c1'], after)] }, view.branches[1]!] }) as unknown as TreeView;

	it('are the paths awaiting the passed one before the sitting that are open now', () => {
		const awaiting = new Set(pathsAwaiting(view, 'b'));
		expect([...awaiting]).toEqual(['c']);
		expect(openedPaths(awaiting, withC(cleared('b')))).toEqual(['c']);
		expect(openedPaths(awaiting, view)).toEqual([]);
	});

	it('are none when the path was already cleared, or for a path nothing waits on', () => {
		// A path opening after that was opened by something else, such as a sync.
		// c still waits on z, but b was cleared before: a sync clearing z would open c, not this sitting.
		expect(pathsAwaiting(withC([{ id: 'b', cleared: true }, { id: 'z', cleared: false }]), 'b')).toEqual([]);
		expect(pathsAwaiting(view, 'z')).toEqual([]);
	});
});

const curriculum = loadCurriculum('content/curriculum', 'content/decks');
const answered = (drill: { deckId: string; questionId: string }): AnsweredQuestion => ({ ...drill, heading: null, prompt: '' });

describe('cards and the curriculum', () => {
	it('lights a teaching drill’s skill, and an exam item’s checkpoint with the skills it tests', () => {
		const pathOf = curriculum.branches.flatMap((branch) => branch.paths).find((one) => one.id === 'arrays-and-strings')!;
		const [skillId, teachings] = [...teachingBySkill(pathOf, curriculum.drills)].find(([, drills]) => drills.length > 0)!;
		const [checkpointId, exams] = [...examDrills(pathOf, curriculum.drills)][0]!;
		const [teaching, exam] = [teachings[0]!, exams[0]!];
		const nodes = cardNodes(curriculum, [answered(teaching), answered(exam), { deckId: 'nowhere', questionId: 'none', heading: null, prompt: '' }]);
		expect(nodes[0]).toEqual([`skill:${skillId}`]);
		expect(nodes[1]).toEqual([...(exam.tests ?? []).map((id) => `skill:${id}`), `checkpoint:${checkpointId}`]);
		expect(nodes[2]).toEqual([]);
		expect(lessonPath(curriculum, [answered(teaching), answered(teaching)])).toBe('arrays-and-strings');
		expect(lessonPath(curriculum, [])).toBeNull();
		// Cards from two paths: no one path, so the split shows the whole tree, as the trail shows the branch.
		const other = curriculum.drills.find((drill) => drill.pathId !== 'arrays-and-strings')!;
		expect(lessonPath(curriculum, [answered(teaching), answered(other)])).toBeNull();
		// A card the learner's depth hides does not count.
		const hidden = { ...curriculum, drills: curriculum.drills.filter((drill) => drill !== other) };
		expect(lessonPath(hidden, [answered(teaching), answered(other)])).toBe('arrays-and-strings');
	});
});

// The graph rules on the real curriculum: labels never overlap, stay 8px inside the box, and every
// reviewed skill clears every other node by 24px.
const real = layoutTree(withPlanned(curriculum));
const realView = projectCurriculum(curriculum, [], 'deep');
const measure = (key: string, form: { wrap: number | null; small: boolean }) => {
	const title = real.byKey.get(key)?.title ?? '';
	const width = title.length * (form.small ? 5.6 : 6.2);
	const lines = form.wrap === null ? 1 : Math.ceil(width / form.wrap);
	return {
		w: Math.min(width, form.wrap ?? width),
		h: lines * (form.small ? 15 : 16)
	};
};
const overlap = (a: Placement, b: Placement) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

function expectLabelRules(labels: Map<string, Placement | null>, box: { w: number; h: number }) {
	const placed = [...labels.values()].filter((one): one is Placement => one !== null);
	for (const one of placed) {
		expect(one.x).toBeGreaterThanOrEqual(8 - 1e-6);
		expect(one.y).toBeGreaterThanOrEqual(8 - 1e-6);
		expect(one.x + one.w).toBeLessThanOrEqual(box.w - 8 + 1e-6);
		expect(one.y + one.h).toBeLessThanOrEqual(box.h - 8 + 1e-6);
	}
	for (const [index, one] of placed.entries()) for (const other of placed.slice(index + 1)) expect(overlap(one, other)).toBe(false);
}

describe('placeResult on the real curriculum', () => {
	const box = { w: 1000, h: 800 };

	it('spaces a Review’s skills across branches 24px clear of every node, and labels each one', () => {
		const skills = curriculum.branches.slice(0, 4).map((branch) => `skill:${branch.paths[0]!.skills[0]!.id}`);
		const tree = resultTree(
			real,
			realView,
			{ kind: 'whole' },
			skills.map((key) => [key])
		);
		const placed = placeResult(tree, real, box, box, 'desktop', measure);
		expectLabelRules(placed.labels, box);
		for (const key of skills) expect(placed.labels.get(key)).not.toBeNull();
		const scene = sceneAt(placed.tree);
		const at = (key: string) => toScreen(placed.camera, box, [scene.byKey.get(key)!.node.x, scene.byKey.get(key)!.node.y]);
		for (const key of skills) {
			// Drawn at its path's size (frame 42184).
			expect(nodeRadius(scene.byKey.get(key)!, placed.camera.zoom)).toBeCloseTo(screenRadius('path', placed.camera.zoom), 6);
			const [x, y] = at(key);
			for (const other of scene.nodes) {
				if (other.node.key === key) continue;
				const [ox, oy] = at(other.node.key);
				const gap = Math.hypot(ox - x, oy - y) - nodeRadius(other, placed.camera.zoom) - nodeRadius(scene.byKey.get(key)!, placed.camera.zoom);
				expect(gap).toBeGreaterThanOrEqual(24 - 1e-6);
			}
		}
	});

	it('on a landscape phone, centers a Review spread across branches on the path most cards reviewed, labeled', () => {
		const [first, second] = [curriculum.branches[0]!, curriculum.branches[3]!].map((branch) => branch.paths[0]!);
		const keys = [first!.skills[0]!.id, first!.skills[1]!.id, second!.skills[0]!.id].map((id) => `skill:${id}`);
		const tree = resultTree(real, realView, { kind: 'whole' }, keys.map((key) => [key]));
		const size = { w: 440, h: 390 };
		const labelBox = { w: 404, h: 390 };
		const placed = placeResult(tree, real, size, labelBox, 'landscape', measure);
		const path = real.byKey.get(`path:${first!.id}`)!;
		expect(placed.camera).toEqual({ x: path.x, y: path.y, zoom: BRANCH_MIN_ZOOM });
		expectLabelRules(placed.labels, labelBox);
		for (const key of keys.slice(0, 2)) expect(placed.labels.get(key)).not.toBeNull();
	});

	it('zooms on each path no closer than the home opens it, with its labels inside the box and apart', () => {
		for (const path of curriculum.branches.flatMap((branch) => branch.paths)) {
			const cards = path.skills.map((one) => [`skill:${one.id}`]);
			for (const [screen, size] of [
				['desktop', box],
				['landscape', { w: 440, h: 390 }]
			] as const) {
				const tree = resultTree(real, realView, { kind: 'path', pathId: path.id }, cards);
				const labelBox = screen === 'landscape' ? { w: size.w - 36, h: size.h } : size;
				const placed = placeResult(tree, real, size, labelBox, screen, measure);
				expect(placed.camera.zoom).toBeLessThanOrEqual(PATH_ZOOM);
				expectLabelRules(placed.labels, labelBox);
			}
		}
	});
});
