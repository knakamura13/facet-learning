import { describe, expect, it } from 'vitest';
import { loadCurriculum } from '#lib/content/loadCurriculum.ts';
import { curriculumAt } from '#lib/domain/depth.ts';
import { projectCurriculum, type TreeView } from '#lib/domain/mastery.ts';
import { placeResult, resultTree } from './resultTree';
import { clearRoutes, examTreeCamera, examTreeScene, routeFaults, ROUTE_WIDTH } from './examTree';
import { EDGE_ALPHA, PLANNED_DASH, type TreeScene } from './treeScene';
import { toScreen, type TreeCamera } from './treeLabels';
import { layoutTree, PATH_ZOOM, withPlanned, type TreeLayout } from './treeLayout';

const curriculum = loadCurriculum('content/curriculum', 'content/decks');
const layout = layoutTree(withPlanned(curriculum));
const view = projectCurriculum(curriculum, [], 'deep');
const paths = curriculum.branches.flatMap((branch) => branch.paths);
const byId = new Map(paths.map((path) => [path.id, path]));

/** Whether `id` waits on `target`, directly or through the paths it waits on. */
function waitsOn(id: string, target: string, seen = new Set<string>()): boolean {
	if (id === target) return true;
	if (seen.has(id)) return false;
	seen.add(id);
	return (byId.get(id)?.after ?? []).some((next) => waitsOn(next, target, seen));
}

/**
 * Every path a passed sitting of `pathId` can open: those that wait on it, where no other path
 * they wait on itself waits on it (that one would still be locked). All of them at once is the
 * most crowded moment a sitting can draw.
 */
const canOpen = (pathId: string) =>
	paths.filter((path) => path.after.includes(pathId) && !path.after.some((other) => other !== pathId && waitsOn(other, pathId))).map((path) => path.id);

/** The phone's tree area on the passed screen, between the score ring and the misses card. */
const BOX = { w: 390, h: 320 };
const PAD = 56;

describe('the passed exam tree', () => {
	it('draws only the passed path and the paths it opened, joined by lit tree lines', () => {
		const scene = examTreeScene(layout, view, 'tree-walks', ['bst-order', 'tries']);
		expect(scene.nodes.map((one) => one.node.key).sort()).toEqual(['path:bst-order', 'path:tree-walks', 'path:tries']);
		expect(scene.nodes.every((one) => !one.dimmed && one.due === 0)).toBe(true);
		expect(scene.edges.map((one) => `${one.edge.from}>${one.edge.to}`).sort()).toEqual(['path:tree-walks>path:bst-order', 'path:tree-walks>path:tries']);
		expect(scene.edges.every((one) => one.alpha === EDGE_ALPHA.done && one.width === ROUTE_WIDTH && !one.dimmed)).toBe(true);
		expect(scene.radar).toEqual([]);
	});

	it('dashes a route to a path in another branch, as the tree draws a prerequisite', () => {
		const scene = examTreeScene(layout, view, 'arrays-and-strings', ['exact-search', 'names-and-objects']);
		const dash = (to: string) => scene.edges.find((one) => one.edge.to === `path:${to}`)!.dash;
		expect(dash('exact-search')).toEqual(PLANNED_DASH);
		expect(dash('names-and-objects')).toBeNull();
	});

	it('fits every node in the box and never zooms past the path zoom', () => {
		const lone = examTreeCamera(examTreeScene(layout, view, 'tree-walks', []), BOX, PAD);
		expect(lone.zoom).toBe(PATH_ZOOM);
		for (const path of paths) {
			const scene = examTreeScene(layout, view, path.id, canOpen(path.id));
			const camera = examTreeCamera(scene, BOX, PAD);
			for (const one of scene.nodes) {
				const [x, y] = toScreen(camera, BOX, [one.node.x, one.node.y]);
				expect(x >= PAD - 1 && x <= BOX.w - PAD + 1 && y >= PAD - 1 && y <= BOX.h - PAD + 1, `${path.id}: ${one.node.key}`).toBe(true);
			}
		}
	});

	// The Lesson log's fix before build: route edges must not cross other edges or pass near
	// unrelated nodes. Checked for every path, with everything it can open drawn at once.
	it('keeps every route clear of the other routes and of every node it does not join', () => {
		const faults: string[] = [];
		for (const path of paths) {
			const drawn = examTreeScene(layout, view, path.id, canOpen(path.id));
			const camera = examTreeCamera(drawn, BOX, PAD);
			const scene = clearRoutes(drawn, camera, BOX);
			for (const route of scene.edges) faults.push(...routeFaults(route.edge, scene, camera, BOX).map((fault) => `${path.id} -> ${route.edge.to} ${fault}`));
		}
		// The one fault left under Decision 2B (#219): passing Arrays and strings can open ten paths across
		// four branches (eight at Interview), which fit only at about the whole-tree zoom, where Pointer
		// scans sits almost straight behind Exact search. The widest bow tried clears it, not by 8px.
		expect(faults).toEqual(['arrays-and-strings -> path:pointer-scans passes path:exact-search at 3.2px']);
	});

	it('bows a dashed route away only where the tree\'s own bow is not clear', () => {
		const drawn = examTreeScene(layout, view, 'sort-order', ['greedy-choices', 'enumerating-choices']);
		const camera = examTreeCamera(drawn, BOX, PAD);
		const before = drawn.edges.map((route) => routeFaults(route.edge, drawn, camera, BOX));
		expect(before.flat()).not.toEqual([]);
		const after = clearRoutes(drawn, camera, BOX);
		// The ends never move.
		after.edges.forEach((route, index) => {
			expect(route.edge.points[0]).toEqual(drawn.edges[index]!.edge.points[0]);
			expect(route.edge.points[3]).toEqual(drawn.edges[index]!.edge.points[3]);
		});
		const lone = examTreeScene(layout, view, 'tree-walks', ['bst-order']);
		expect(clearRoutes(lone, examTreeCamera(lone, BOX, PAD), BOX).edges).toEqual(lone.edges);
	});
});

describe('the tree moment on every screen', () => {
	/** Every route's faults for every path's most crowded pass, with `place` choosing the camera and the bends. */
	function sweep(curriculumNow: typeof curriculum, place: (layoutNow: TreeLayout, viewNow: TreeView, pathId: string, opened: string[]) => { scene: TreeScene; camera: TreeCamera; box: { w: number; h: number } }) {
		const layoutNow = layoutTree(withPlanned(curriculumNow));
		const viewNow = projectCurriculum(curriculumNow, [], 'deep');
		const ids = new Set(curriculumNow.branches.flatMap((branch) => branch.paths.map((path) => path.id)));
		const faults: string[] = [];
		for (const id of ids) {
			const opened = canOpen(id).filter((one) => ids.has(one));
			if (opened.length === 0) continue;
			const { scene, camera, box } = place(layoutNow, viewNow, id, opened);
			for (const route of scene.edges) faults.push(...routeFaults(route.edge, scene, camera, box).map((fault) => `${id} -> ${route.edge.to} ${fault}`));
		}
		return faults;
	}

	const phone = (layoutNow: TreeLayout, viewNow: TreeView, pathId: string, opened: string[]) => {
		const drawn = examTreeScene(layoutNow, viewNow, pathId, opened);
		const camera = examTreeCamera(drawn, BOX, PAD);
		return { scene: clearRoutes(drawn, camera, BOX), camera, box: BOX };
	};

	// The one fault left under Decision 2B, as at the Deep level above.
	it('keeps every route clear on a phone at the Interview level too, but for Pointer scans', () => {
		expect(sweep(curriculumAt(curriculum, 'interview'), phone)).toEqual(['arrays-and-strings -> path:pointer-scans passes path:exact-search at 4.4px']);
	});

	// The passed path is always labeled (resultTree.ts) on the desktop split result, at both levels:
	// Arrays and strings opens nine paths, and its one clear spot sits between two of their routes.
	it('labels the passed path in every desktop split result', () => {
		const box = { w: 1000, h: 800 };
		const missing: string[] = [];
		for (const level of ['interview', 'deep'] as const) {
			const now = curriculumAt(curriculum, level);
			const layoutNow = layoutTree(withPlanned(now));
			const viewNow = projectCurriculum(now, [], level);
			const ids = new Set(now.branches.flatMap((branch) => branch.paths.map((path) => path.id)));
			const measure = (key: string, form: { wrap: number | null; small: boolean }) => {
				const width = (layoutNow.byKey.get(key)?.title ?? '').length * (form.small ? 5.6 : 6.2);
				return { w: Math.min(width, form.wrap ?? width), h: (form.wrap === null ? 1 : Math.ceil(width / form.wrap)) * (form.small ? 15 : 16) };
			};
			for (const id of ids) {
				const opened = canOpen(id).filter((one) => ids.has(one));
				if (opened.length === 0) continue;
				const tree = resultTree(layoutNow, viewNow, { kind: 'path', pathId: id, pathLit: true, opened }, []);
				if (placeResult(tree, layoutNow, box, box, 'desktop', measure).labels.get(`path:${id}`) === null) missing.push(`${level} ${id}`);
			}
		}
		expect(missing).toEqual([]);
	});

	// The split result's tree box: the left of a 1440x900 screen, and the clipped left of a landscape phone.
	for (const [name, box, screen, left] of [
		['desktop', { w: 1000, h: 800 }, 'desktop', []],
		['landscape', { w: 440, h: 390 }, 'landscape', ['arrays-and-strings -> path:pointer-scans passes path:exact-search at 5.7px']]
	] as const) {
		it(`keeps every route clear in the ${name} split result${left.length > 0 ? ', but for Pointer scans' : ''}`, () => {
			const faults = sweep(curriculum, (layoutNow, viewNow, pathId, opened) => {
				const tree = resultTree(layoutNow, viewNow, { kind: 'path', pathId, pathLit: true, opened }, []);
				const placed = placeResult(tree, layoutNow, box, box, screen, () => ({ w: 60, h: 16 }));
				return { scene: placed.tree.raw, camera: placed.camera, box };
			});
			expect(faults).toEqual(left);
		});
	}
});
