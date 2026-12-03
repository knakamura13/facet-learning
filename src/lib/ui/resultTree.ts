/**
 * The tree on the desktop and landscape result screens (#220). Pure: which nodes are drawn, at which
 * brightness, where the camera sits and where the labels go. The canvas paints the scene with the
 * home's painter (`paintTree`), and the labels come from the home's solver.
 *
 * Lesson decisions log, desktop result screens (2026-11-28; frames 42184, 42719, 43181, 43675) and
 * landscape results (frame 47942):
 * - Same orientation as the home, never rotated.
 * - Three brightness levels: the nodes this session touched at full brightness with a glow, the route
 *   from the radar to them at 60% without glow, everything else at 33%. A line takes its fainter end.
 * - Review shows the whole tree, with each reviewed skill moved to the nearest spot that clears every
 *   node by 24px (`spaceAndLabel`), all labeled. Trunks run from the radar's center to every branch.
 *   On a landscape phone the whole tree is unreadable, so the camera zooms onto the reviewed paths,
 *   no further out than the home's branch zoom.
 * - Exams and lessons zoom into the path as the home opens it and prune the tree to the path, its
 *   route and what it opens. The path node is always labeled, at its own brightness.
 * - A passed exam that opened paths shows the tree moment instead, as on a phone (#219; Decisions 1D
 *   and 2B, Kyle 2026-12-01): the path node alone, every opened path fitted, only the moment drawn,
 *   each route the tree's own line from the path node with a dash bent clear (`examTree.ts`).
 * - Lines follow the graph line rules: every line drawn is the layout's own, except a reviewed
 *   skill's, which hangs straight from its path (rule 3).
 */
import type { Curriculum } from '#lib/content/curriculum.ts';
import type { AnsweredQuestion } from '#lib/domain/lesson.ts';
import { examDrills, teachingBySkill, type TreeView } from '#lib/domain/mastery.ts';
import { clearRoutes, examTreeScene } from './examTree';
import type { Placement, Size } from './labelPlacement';
import { BRANCH_MIN_ZOOM, toWorld, treeBounds } from './treeCamera';
import { placeTreeLabels, spaceAndLabel, type TreeCamera, type TreeLabelForm } from './treeLabels';
import { PATH_ZOOM, RADAR_RADIUS, screenRadius, type TreeEdge, type TreeLayout } from './treeLayout';
import { labelGeometry } from './treePaint';
import { radarVertices } from './treeRadar';
import { treeScene, type SceneEdge, type SceneNode, type TreeScene } from './treeScene';

export type Level = 'lit' | 'route' | 'dim';
export const LEVEL_OPACITY: Record<Level, number> = {
	lit: 1,
	route: 0.6,
	dim: 0.33
};
const RANK: Record<Level, number> = { dim: 0, route: 1, lit: 2 };

/**
 * What the tree shows. `whole`: Review. `path`: an exam or a lesson, with the path node lit when the
 * session changed it (an exam passed), and the paths a passed exam opened.
 */
export type ResultFocus =
	| { kind: 'whole' }
	| {
			kind: 'path';
			pathId: string;
			pathLit?: boolean;
			opened?: readonly string[];
	  };

export interface ResultTree {
	focus: ResultFocus;
	/** Every drawn node and line, before the levels are applied. */
	raw: TreeScene;
	levels: ReadonlyMap<string, Level>;
	/** When each lit node lights: the first card that names it, or the card count for one no card names. */
	lightsAt: ReadonlyMap<string, number>;
	/** The nodes to label: the focus path first, then every lit node. */
	labeled: readonly string[];
}

const cardKey = (ref: { deckId: string; questionId: string }) => `${ref.deckId}/${ref.questionId}`;

/**
 * The nodes each answered card lights: a teaching drill's skill, or an exam item's checkpoint and the
 * skills it tests. Empty for a card no path maps.
 */
export function cardNodes(curriculum: Curriculum, answered: readonly AnsweredQuestion[]): string[][] {
	const nodes = new Map<string, string[]>();
	for (const branch of curriculum.branches) {
		for (const path of branch.paths) {
			for (const [skillId, drills] of teachingBySkill(path, curriculum.drills)) {
				for (const drill of drills) nodes.set(cardKey(drill), [`skill:${skillId}`]);
			}
			for (const [checkpointId, drills] of examDrills(path, curriculum.drills)) {
				for (const drill of drills) nodes.set(cardKey(drill), [...(drill.tests ?? []).map((id) => `skill:${id}`), `checkpoint:${checkpointId}`]);
			}
		}
	}
	return answered.map((card) => nodes.get(cardKey(card)) ?? []);
}

/**
 * The one path a lesson's cards come from, in `shown` (the curriculum at the learner's depth), or null
 * when they come from several or none: the lesson summary's trail shows only the branch then, and the
 * split result the whole tree.
 */
export function lessonPath(shown: Curriculum, answered: readonly AnsweredQuestion[]): string | null {
	const pathOf = new Map(shown.drills.map((drill) => [cardKey(drill), drill.pathId]));
	const paths = new Set(answered.map((card) => pathOf.get(cardKey(card))).filter((id) => id !== undefined));
	return paths.size === 1 ? [...paths][0]! : null;
}

/** Each node's parent by the tree's own lines (trunk, link, in-path); a branch's is the radar. */
function parents(edges: readonly TreeEdge[]): Map<string, string> {
	return new Map(edges.filter((edge) => edge.kind !== 'prerequisite').map((edge) => [edge.to, edge.from]));
}

/**
 * The result's tree. `cards` lists the nodes each card lights, in card order (`cardNodes`).
 *
 * The path zoom keeps only the path's route from the radar, the path and its skills and checkpoints.
 * A passed exam that opened paths draws the tree moment instead (`isMoment`).
 */
export function resultTree(layout: TreeLayout, view: TreeView, focus: ResultFocus, cards: readonly (readonly string[])[]): ResultTree {
	const lightsAt = new Map<string, number>();
	cards.forEach((keys, index) => {
		for (const key of keys) if (layout.byKey.has(key) && !lightsAt.has(key)) lightsAt.set(key, index);
	});

	let raw: TreeScene;
	if (focus.kind === 'whole') {
		// The reviewed skills hang straight from their paths; no other skill is drawn.
		const touched = [...lightsAt.keys()].map((key) => layout.byKey.get(key)!).filter((node) => node.kind === 'skill' || node.kind === 'checkpoint');
		const hangs: TreeEdge[] = touched.map((node) => {
			const path = layout.byKey.get(`path:${node.pathId}`)!;
			return {
				kind: 'inPath',
				from: path.key,
				to: node.key,
				points: [
					[path.x, path.y],
					[node.x, node.y]
				]
			};
		});
		raw = treeScene(
			{
				...layout,
				edges: [...layout.edges.filter((edge) => edge.kind !== 'inPath'), ...hangs]
			},
			view,
			null,
			null,
			{
				show: new Set(touched.map((node) => node.key))
			}
		);
	} else if (isMoment(focus)) {
		raw = examTreeScene(layout, view, focus.pathId, focus.opened);
		lightsAt.set(`path:${focus.pathId}`, cards.length);
		for (const id of focus.opened) lightsAt.set(`path:${id}`, cards.length);
	} else {
		const pathKey = `path:${focus.pathId}`;
		const parent = parents(layout.edges);
		const kept = new Set<string>(layout.nodes.filter((node) => node.pathId === focus.pathId).map((node) => node.key));
		for (let key = parent.get(pathKey); key && key !== 'radar'; key = parent.get(key)) kept.add(key);
		if (focus.pathLit) lightsAt.set(pathKey, lightsAt.get(pathKey) ?? cards.length);
		const pruned: TreeLayout = {
			nodes: layout.nodes.filter((node) => kept.has(node.key)),
			edges: layout.edges.filter((edge) => kept.has(edge.to) && (edge.kind === 'trunk' || kept.has(edge.from))),
			byKey: layout.byKey
		};
		raw = treeScene(pruned, view, focus.pathId);
	}
	raw = { ...raw, trunkFromCenter: true };

	// The route: every node between the radar and a lit one.
	const drawn = new Set(raw.nodes.map((node) => node.node.key));
	for (const key of [...lightsAt.keys()]) if (!drawn.has(key)) lightsAt.delete(key);
	const parent = parents(raw.edges.map((edge) => edge.edge));
	const levels = new Map<string, Level>(raw.nodes.map((node) => [node.node.key, lightsAt.has(node.node.key) ? 'lit' : 'dim']));
	for (const key of lightsAt.keys()) {
		for (let up = parent.get(key); up && levels.has(up); up = parent.get(up)) if (levels.get(up) === 'dim') levels.set(up, 'route');
	}

	// The focus path is on the route even when no card lit its skills: it is labeled at 60%.
	if (focus.kind === 'path' && levels.get(`path:${focus.pathId}`) === 'dim') levels.set(`path:${focus.pathId}`, 'route');
	const lit = raw.nodes.map((node) => node.node.key).filter((key) => lightsAt.has(key));
	const labeled = focus.kind === 'path' ? [`path:${focus.pathId}`, ...lit.filter((key) => key !== `path:${focus.pathId}`)] : lit;
	return { focus, raw, levels, lightsAt, labeled };
}

/** Whether the focus is a passed exam's tree moment: the path lit, with paths it opened. */
export function isMoment(focus: ResultFocus): focus is Extract<ResultFocus, { kind: 'path' }> & { opened: readonly string[] } {
	return focus.kind === 'path' && focus.pathLit === true && (focus.opened?.length ?? 0) > 0;
}

/** Whether the radar and its rings are drawn: everywhere but the tree moment, which draws only itself. */
export function drawsRadar(tree: ResultTree): boolean {
	return !isMoment(tree.focus);
}

/** The scene with the nodes `lit` names at full brightness, and every other lit node still at the route's. */
export function sceneAt(tree: ResultTree, lit: (key: string) => boolean = () => true): TreeScene {
	const level = (key: string): Level => {
		if (key === 'radar') return 'lit';
		const own = tree.levels.get(key) ?? 'dim';
		return own === 'lit' && !lit(key) ? 'route' : own;
	};
	const nodes: SceneNode[] = tree.raw.nodes.map((node) => {
		const at = level(node.node.key);
		return {
			...node,
			dimmed: false,
			glow: at === 'lit',
			opacity: LEVEL_OPACITY[at]
		};
	});
	const edges: SceneEdge[] = tree.raw.edges.map((edge) => {
		const [a, b] = [level(edge.edge.from), level(edge.edge.to)];
		return {
			...edge,
			dimmed: false,
			opacity: LEVEL_OPACITY[RANK[a] < RANK[b] ? a : b]
		};
	});
	return {
		...tree.raw,
		nodes,
		edges,
		byKey: new Map(nodes.map((node) => [node.node.key, node]))
	};
}

/** Room kept around the fitted nodes, in px: labels sit beside them. */
const FIT_PADDING = { x: 96, y: 48 } as const;

function fit(points: readonly { x: number; y: number }[], box: Size, most: number): TreeCamera {
	if (points.length === 0) return { x: 0, y: 0, zoom: most };
	const xs = points.map((point) => point.x);
	const ys = points.map((point) => point.y);
	const [w, h] = [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
	const zoom = Math.min(most, (box.w - 2 * FIT_PADDING.x) / Math.max(w, 1), (box.h - 2 * FIT_PADDING.y) / Math.max(h, 1));
	return {
		x: (Math.min(...xs) + Math.max(...xs)) / 2,
		y: (Math.min(...ys) + Math.max(...ys)) / 2,
		zoom
	};
}

/**
 * Where the camera sits. The whole tree is fitted to the box on desktop. On a landscape phone, and for
 * an exam or a lesson, the lit nodes and their paths are fitted (the path's skills and the paths it
 * opened too), at most at the home's open-path zoom.
 */
export function resultCamera(tree: ResultTree, layout: TreeLayout, box: Size, screen: 'desktop' | 'landscape'): TreeCamera {
	if (tree.focus.kind === 'whole') {
		const bounds = treeBounds(layout);
		const whole = Math.min(box.w / (bounds.maxX - bounds.minX), box.h / (bounds.maxY - bounds.minY));
		const center = {
			x: (bounds.minX + bounds.maxX) / 2,
			y: (bounds.minY + bounds.maxY) / 2,
			zoom: whole
		};
		const lit = tree.raw.nodes.filter((node) => tree.lightsAt.has(node.node.key)).map((node) => node.node);
		if (screen === 'desktop' || lit.length === 0) return center;
		// A landscape phone: the reviewed paths fitted, never below the zoom where the home labels every
		// path. When they spread wider, the path the most cards reviewed is centered at that zoom.
		const paths = lit.map((node) => layout.byKey.get(`path:${node.pathId}`)!);
		const camera = fit([...lit, ...paths], box, PATH_ZOOM);
		if (camera.zoom >= BRANCH_MIN_ZOOM) return camera;
		const most = paths.reduce((best, path) => (paths.filter((one) => one === path).length > paths.filter((one) => one === best).length ? path : best), paths[0]!);
		return { x: most.x, y: most.y, zoom: BRANCH_MIN_ZOOM };
	}
	const { pathId } = tree.focus;
	const items = tree.raw.nodes.filter((node) => node.node.pathId === pathId || tree.lightsAt.has(node.node.key)).map((node) => node.node);
	return fit(items, box, PATH_ZOOM);
}

export interface PlacedResult {
	tree: ResultTree;
	camera: TreeCamera;
	labels: Map<string, Placement | null>;
}

/**
 * The camera, the spacing pass on the whole tree, and the labels. `box` is the tree's box; labels keep
 * 8px inside `labelBox`, which shares its top-left corner (narrower on a landscape phone, where the
 * tree's right edge fades out under nothing).
 */
export function placeResult(
	tree: ResultTree,
	layout: TreeLayout,
	box: Size,
	labelBox: Size,
	screen: 'desktop' | 'landscape',
	measure: (key: string, form: TreeLabelForm) => Size
): PlacedResult {
	const camera = resultCamera(tree, layout, box, screen);
	// The tree moment's dashes bend clear at the camera they are drawn at (Decision 2B).
	if (isMoment(tree.focus)) tree = { ...tree, raw: clearRoutes(tree.raw, camera, box) };
	const scene = sceneAt(tree);
	const radar = radarVertices(
		scene.radar,
		scene.radar.map((axis) => axis.value),
		RADAR_RADIUS * camera.zoom
	);
	if (tree.focus.kind === 'path') {
		const geometry = labelGeometry(scene, camera, box, radar);
		const labels = placeTreeLabels({
			...geometry,
			targets: tree.labeled,
			first: tree.labeled.slice(0, 1),
			measure,
			box: labelBox
		});
		return { tree, camera, labels };
	}

	// The whole tree: each lit skill is drawn at its path's size (frame 42184), spaced around its path,
	// then moved there.
	const hung = new Set(tree.raw.nodes.filter((node) => tree.lightsAt.has(node.node.key) && node.node.kind !== 'path').map((node) => node.node.key));
	const minRadius = screenRadius('path', camera.zoom);
	const sized = (nodes: readonly SceneNode[]) => nodes.map((node) => (hung.has(node.node.key) ? { ...node, minRadius } : node));
	const rest: TreeScene = {
		...scene,
		nodes: scene.nodes.filter((node) => !hung.has(node.node.key)),
		edges: scene.edges.filter((edge) => !hung.has(edge.edge.to))
	};
	const geometry = labelGeometry(rest, camera, box, radar);
	const reach = new Map(labelGeometry({ ...scene, nodes: sized(scene.nodes) }, camera, box, radar).nodes.map((node) => [node.key, node]));
	const highlighted = [...hung].map((key) => ({ key, at: reach.get(key)!, path: reach.get(`path:${tree.raw.byKey.get(key)!.node.pathId}`)! }));
	const spaced = spaceAndLabel(highlighted, { ...geometry, targets: [], measure, box: labelBox });
	const moved = new Map([...spaced.positions].map(([key, point]) => [key, toWorld(camera, box, point)]));
	const nodes = sized(tree.raw.nodes).map((node) => {
		const at = moved.get(node.node.key);
		return at ? { ...node, node: { ...node.node, x: at[0], y: at[1] } } : node;
	});
	const byKey = new Map(nodes.map((node) => [node.node.key, node]));
	const edges = tree.raw.edges.map((edge) => {
		const at = moved.get(edge.edge.to);
		return at ? { ...edge, edge: { ...edge.edge, points: [edge.edge.points[0]!, at] } } : edge;
	});
	return { tree: { ...tree, raw: { ...tree.raw, nodes, edges, byKey } }, camera, labels: spaced.labels };
}
