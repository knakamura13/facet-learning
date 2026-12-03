import { describe, expect, it } from 'vitest';
import { loadCurriculum } from '#lib/content/loadCurriculum.ts';
import type { Placement, Size } from './labelPlacement';
import { HOME_ZOOM, PATH_ZOOM, RADAR_RADIUS, layoutTree, withPlanned, type Point, type TreeEdge, type TreeNode } from './treeLayout';
import {
	LABEL_FONT,
	LABEL_GAP,
	LABEL_MARGIN,
	LABEL_SPACING,
	PATH_LABEL_ZOOM,
	SPACING_GAP,
	labelTargets,
	placeTreeLabels,
	screenNodes,
	spaceAndLabel,
	toScreen,
	type ScreenNode,
	type TreeCamera,
	type TreeLabelForm,
	type TreeLabelScene
} from './treeLabels';

// Every label the tree can show, over the real curriculum. The renderer measures real text; here
// widths are estimated on the wide side (0.62em per character, greedy wrapping), as in
// trailLabels.test.ts, so a pass here leaves room for the real font.

const curriculum = loadCurriculum('content/curriculum', 'content/decks');
const tree = layoutTree(withPlanned(curriculum));
const overview = tree.nodes.filter((n) => n.kind === 'branch' || n.kind === 'path');
const branches = tree.nodes.filter((n) => n.kind === 'branch');
const openable = tree.nodes.filter((n) => n.kind === 'path' && !n.planned);

const PHONE = { w: 390, h: 844 };
const LANDSCAPE = { w: 844, h: 390 };
const DESKTOP = { w: 1440, h: 900 };
/** The tree above a half-height path sheet on a phone. */
const PHONE_ABOVE_SHEET = { w: 390, h: 422 };
/** The tree beside the 400px results column, above the 100px footer (desktop result screens). */
const RESULT_TREE = { w: 1000, h: 800 };

function measure(key: string, form: TreeLabelForm): Size {
	const text = tree.byKey.get(key)!.title;
	const size = form.small ? LABEL_FONT.smallSize : LABEL_FONT.size;
	const line = form.small ? LABEL_FONT.smallLine : LABEL_FONT.line;
	const char = size * 0.62;
	if (form.wrap === null) return { w: Math.ceil(text.length * char), h: line };
	const lines: string[] = [];
	for (const word of text.split(' ')) {
		const last = lines.at(-1);
		if (last !== undefined && (last.length + 1 + word.length) * char <= form.wrap) lines[lines.length - 1] = `${last} ${word}`;
		else lines.push(word);
	}
	return { w: Math.ceil(Math.max(...lines.map((one) => one.length * char))), h: lines.length * line };
}

/** The home draws each trunk from the radar's 100% ring; the result screens from its center. */
const fromRing = (edge: TreeEdge): readonly Point[] => {
	if (edge.kind !== 'trunk') return edge.points;
	const [x, y] = edge.points[1]!;
	const share = RADAR_RADIUS / Math.hypot(x, y);
	return [[x * share, y * share], [x, y]];
};

function scene(drawn: readonly TreeNode[], dimmed: ReadonlySet<string>, camera: TreeCamera, box: Size, trunkFromRing = true): TreeLabelScene {
	const keys = new Set(drawn.map((n) => n.key));
	const edges = tree.edges
		.filter((e) => e.kind !== 'prerequisite' && (keys.has(e.from) || e.from === 'radar') && keys.has(e.to))
		.map((e) => (trunkFromRing ? fromRing(e) : e.points).map((p) => toScreen(camera, box, p)));
	return { nodes: screenNodes(drawn, camera, box), edges, targets: labelTargets(drawn, dimmed, camera.zoom), measure, box };
}

/** An opened path: the overview plus its fan, everything but the path dimmed, framed on the fan. */
function openPath(path: TreeNode, box: Size): TreeLabelScene {
	const fan = tree.nodes.filter((n) => n.pathId === path.id);
	const xs = fan.map((n) => n.x);
	const ys = fan.map((n) => n.y);
	const camera = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2, zoom: PATH_ZOOM };
	const drawn = [...overview, ...fan.filter((n) => n.kind !== 'path')];
	return scene(drawn, new Set(drawn.filter((n) => n.pathId !== path.id).map((n) => n.key)), camera, box);
}

interface Rect {
	x: number;
	y: number;
	w: number;
	h: number;
}

const gapTo = (rect: Rect, [x, y]: Point) => Math.hypot(x - Math.max(rect.x, Math.min(x, rect.x + rect.w)), y - Math.max(rect.y, Math.min(y, rect.y + rect.h)));

/** 401 points along a line or cubic: under 4px apart on the longest lines drawn here. */
function fine(points: readonly Point[]): Point[] {
	const out: Point[] = [];
	for (let i = 0; i <= 400; i += 1) {
		const t = i / 400;
		const u = 1 - t;
		if (points.length === 2) out.push([points[0]![0] + (points[1]![0] - points[0]![0]) * t, points[0]![1] + (points[1]![1] - points[0]![1]) * t]);
		else {
			const [p0, p1, p2, p3] = points as readonly [Point, Point, Point, Point];
			const [a, b, c, d] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
			out.push([a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]]);
		}
	}
	return out;
}

/**
 * Checks every placed label against the rules on its own, without the solver: inside the box by 8px,
 * clear of its own node by the gap, of every other node by the margin and of every line (traced in
 * small steps), its own node nearest, and every other label more than 1.5x the gap plus 4px away.
 */
function broken(placed: Map<string, Placement | null>, drawn: TreeLabelScene): string[] {
	const out: string[] = [];
	const byKey = new Map(drawn.nodes.map((n) => [n.key, n]));
	const lines = drawn.edges.map(fine);
	const rects = [...placed].filter((entry): entry is [string, Placement] => entry[1] !== null);
	for (const [key, rect] of rects) {
		const own = byKey.get(key)!;
		const name = tree.byKey.get(key)!.title;
		if (rect.x < 8 || rect.y < 8 || rect.x + rect.w > drawn.box.w - 8 || rect.y + rect.h > drawn.box.h - 8) out.push(`${name} leaves the box`);
		const ownGap = gapTo(rect, [own.x, own.y]) - own.r;
		if (ownGap < LABEL_GAP - 0.5) out.push(`${name} crowds its node`);
		for (const other of drawn.nodes) {
			if (other === own) continue;
			const gap = gapTo(rect, [other.x, other.y]) - other.r;
			if (gap < LABEL_MARGIN) out.push(`${name} touches ${other.key}`);
			if (gap < Math.max(2 * ownGap, ownGap + 12)) out.push(`${name} is nearer ${other.key} than its own node`);
		}
		// Lines are 2px wide: a label keeps at least a pixel off each one, traced every px.
		if (lines.some((line) => line.some((point) => gapTo(rect, point) < 2))) out.push(`${name} touches a line`);
		for (const [otherKey, other] of rects) {
			if (otherKey <= key) continue;
			const dx = Math.max(other.x - (rect.x + rect.w), rect.x - (other.x + other.w));
			const dy = Math.max(other.y - (rect.y + rect.h), rect.y - (other.y + other.h));
			if (Math.max(dx, dy) < LABEL_SPACING) out.push(`${name} is within ${LABEL_SPACING}px of ${tree.byKey.get(otherKey)!.title}`);
		}
	}
	return [...new Set(out)];
}

const placedShare = (placed: Map<string, Placement | null>[]) => {
	const all = placed.flatMap((one) => [...one.values()]);
	return all.filter(Boolean).length / all.length;
};

describe('which nodes get a label', () => {
	it('labels branches at every zoom, paths only past 0.525, and never a dimmed node', () => {
		const at = (zoom: number) => new Set(labelTargets(overview, new Set(), zoom));
		expect([...at(HOME_ZOOM)].sort()).toEqual(branches.map((n) => n.key).sort());
		expect([...at(PATH_LABEL_ZOOM)].sort()).toEqual(branches.map((n) => n.key).sort());
		expect([...at(0.53)].sort()).toEqual(overview.map((n) => n.key).sort());
		const dimmed = new Set(overview.filter((n) => n.branchId !== 'foundations').map((n) => n.key));
		expect(labelTargets(overview, dimmed, 1).every((key) => tree.byKey.get(key)!.branchId === 'foundations')).toBe(true);
	});

	it('gives a target off the screen no label', () => {
		const camera = { x: 0, y: 0, zoom: 1 };
		const drawn = scene(overview, new Set(), camera, PHONE);
		const placed = placeTreeLabels(drawn);
		const off = drawn.nodes.filter((n) => n.x < 0 || n.x > PHONE.w || n.y < 0 || n.y > PHONE.h);
		expect(off.length).toBeGreaterThan(0);
		for (const node of off) if (placed.has(node.key)) expect(placed.get(node.key), node.key).toBeNull();
	});
});

describe('whole-tree zoom', () => {
	for (const [name, box] of [['phone', PHONE], ['landscape', LANDSCAPE], ['desktop', DESKTOP]] as const) {
		it(`labels every branch, Role-specific included, clear of everything (${name})`, () => {
			const drawn = scene(overview, new Set(), { x: 0, y: 0, zoom: HOME_ZOOM }, box);
			const placed = placeTreeLabels(drawn);
			expect([...placed.keys()].sort()).toEqual(branches.map((n) => n.key).sort());
			expect([...placed.values()].every(Boolean)).toBe(true);
			// 11px only where nothing else fits.
			expect([...placed.values()].filter((p) => p!.small).length).toBeLessThanOrEqual(1);
			expect(broken(placed, drawn)).toEqual([]);
		});
	}
});

describe('path labels past 0.525', () => {
	for (const zoom of [0.6, 1]) {
		it(`never overlap anything, and most fit (zoom ${zoom}, framed on each branch, every screen)`, () => {
			const placements: Map<string, Placement | null>[] = [];
			for (const box of [PHONE, LANDSCAPE, DESKTOP]) {
				for (const branch of branches) {
					const drawn = scene(overview, new Set(), { x: branch.x, y: branch.y, zoom }, box);
					const placed = placeTreeLabels(drawn);
					const onScreen = new Map([...placed].filter(([key]) => drawn.nodes.some((n) => n.key === key && n.x - n.r >= 0 && n.x + n.r <= box.w && n.y - n.r >= 0 && n.y + n.r <= box.h)));
					placements.push(onScreen);
					expect(broken(placed, drawn), `${branch.id} ${box.w}x${box.h}`).toEqual([]);
					// Branches keep their labels as paths gain theirs.
					for (const [key, place] of onScreen) if (key.startsWith('branch:')) expect(place, `${key} ${box.w}x${box.h}`).not.toBeNull();
				}
			}
			// Kyle, 2026-11-30: labels appear as soon as they fit; the crowded ones hide until a closer zoom.
			expect(placedShare(placements)).toBeGreaterThan(zoom < 1 ? 0.9 : 0.98);
		});
	}
});

describe('an opened path', () => {
	for (const [name, box, share] of [
		['phone, above the sheet', PHONE_ABOVE_SHEET, 0.97],
		['landscape', LANDSCAPE, 0.99],
		['desktop', DESKTOP, 0.99]
	] as const) {
		it(`labels its node and nearly every skill and checkpoint at zoom ${PATH_ZOOM}, clear of everything (${name})`, () => {
			const placements: Map<string, Placement | null>[] = [];
			for (const path of openable) {
				const drawn = openPath(path, box);
				const placed = placeTreeLabels(drawn);
				expect([...placed.keys()].every((key) => tree.byKey.get(key)!.pathId === path.id), path.id).toBe(true);
				expect(placed.get(path.key), path.id).not.toBeNull();
				expect(broken(placed, drawn), path.id).toEqual([]);
				placements.push(placed);
			}
			// Kyle, 2026-11-30: a path opens at 2.4 and the few labels that still do not fit are hidden.
			expect(placedShare(placements)).toBeGreaterThan(share);
		});
	}
});

describe('the spacing pass on a small scene', () => {
	const box = { w: 400, h: 400 };
	const path = { x: 200, y: 200, r: 10 };
	const skill = { key: 'skill', at: { x: 230, y: 200, r: 5 }, path };
	const size = { w: 60, h: 16 };
	const base = { nodes: [{ key: 'path', ...path }], targets: [], measure: () => size, box };

	it('moves a skill to the nearest spot around its path that clears every node by 24px', () => {
		const { positions, unspaced } = spaceAndLabel([skill], { ...base, edges: [] });
		expect(unspaced).toEqual([]);
		// The nearest ring is 56px out, and straight out along the layout's direction is nearest of all.
		expect(positions.get('skill')).toEqual([256, 200]);
	});

	it('tries farther spots when the nearest leaves its label no room, and keeps the first that labels it', () => {
		// Lines fill the right side, where the nearest spots are; a node may sit among them, a label not.
		const lines: Point[][] = Array.from({ length: 21 }, (_, i) => [
			[232, 100 + i * 10],
			[392, 100 + i * 10]
		]);
		const { positions, labels } = spaceAndLabel([skill], { ...base, edges: lines });
		expect(labels.get('skill')).not.toBeNull();
		expect(positions.get('skill')).not.toEqual([256, 200]);
		const placed = labels.get('skill')!;
		for (const line of lines) expect(placed.y + placed.h < line[0]![1] || placed.y > line[0]![1] || placed.x + placed.w < 232).toBe(true);
	});

	it("never draws a skill's line from its path through another node", () => {
		// A small node sits on the way to the nearest spot (256, 200), 30px short of it: far enough
		// for the 24px gap, but the line from the path would cross it.
		const blocker = { key: 'blocker', x: 220, y: 200, r: 3 };
		const { positions } = spaceAndLabel([skill], { ...base, nodes: [...base.nodes, blocker], edges: [] });
		const [x, y] = positions.get('skill')!;
		expect([x, y]).not.toEqual([256, 200]);
		const near = Math.min(...fine([[path.x, path.y], [x, y]]).map(([px, py]) => Math.hypot(px - blocker.x, py - blocker.y)));
		expect(near - blocker.r).toBeGreaterThanOrEqual(6 - 0.5);
	});

	it("never puts a skill on another highlighted skill's line", () => {
		const first = { key: 'first', at: { x: 256, y: 200, r: 5 }, path };
		// The second skill's nearest spot, (298, 200), puts the first one on its line. Labels are tiny
		// so the label retry never runs: the line rule alone must keep the two apart.
		const second = { key: 'second', at: { x: 300, y: 200, r: 5 }, path };
		// Both orders: the far one placed first, then the near one, which would land on its line.
		for (const order of [[first, second], [second, first]]) {
			const { positions } = spaceAndLabel(order, { ...base, measure: () => ({ w: 4, h: 4 }), edges: [] });
			const [a, b] = [positions.get('first')!, positions.get('second')!];
			const nearSecond = Math.min(...fine([[path.x, path.y], a]).map(([px, py]) => Math.hypot(px - b[0], py - b[1])));
			const nearFirst = Math.min(...fine([[path.x, path.y], b]).map(([px, py]) => Math.hypot(px - a[0], py - a[1])));
			expect(nearSecond - 5, order[0]!.key).toBeGreaterThanOrEqual(6 - 0.5);
			expect(nearFirst - 5, order[0]!.key).toBeGreaterThanOrEqual(6 - 0.5);
		}
	});

	it('never takes a spot that labels the moved skill by costing a label already placed', () => {
		// Found by a randomized search. Before any retry, the path is labeled and h1 is not. The
		// nearest spot that labels h1 also frees room for n2 but takes the path's label: two gained,
		// one lost. The retry must pass over it for a spot that keeps every placed label.
		const center = { key: 'path0', x: 120, y: 188, r: 10 };
		const others = [
			{ key: 'n0', x: 189, y: 9, r: 7.3 },
			{ key: 'n1', x: 10, y: 30, r: 8.5 },
			{ key: 'n2', x: 28, y: 186, r: 5.9 },
			{ key: 'n3', x: 95, y: 37, r: 9.1 }
		];
		const skills = [
			{ key: 'h0', at: { x: 160, y: 180, r: 5 }, path: center },
			{ key: 'h1', at: { x: 105, y: 225, r: 5 }, path: center },
			{ key: 'h2', at: { x: 82, y: 179, r: 5 }, path: center }
		];
		const widths: Record<string, number> = { path0: 112, n0: 48, n1: 44, n2: 58, n3: 53, h0: 36, h1: 57, h2: 37 };
		const nodes = [center, ...others];
		const { labels } = spaceAndLabel(skills, { nodes, edges: [], targets: nodes.map((n) => n.key), measure: (key) => ({ w: widths[key]!, h: 16 }), box: { w: 300, h: 240 } });
		expect(labels.get('h1')).not.toBeNull();
		expect(labels.get('path0')).not.toBeNull();
	});

	it('reports a skill with no clear spot and leaves it where the layout put it', () => {
		// Every ring is at least 56px out, but nothing more than 37px from the center of this box keeps a node inside it.
		const center = { x: 50, y: 50, r: 10 };
		const cramped = { key: 'skill', at: { x: 70, y: 50, r: 5 }, path: center };
		const tight = spaceAndLabel([cramped], { ...base, nodes: [{ key: 'path', ...center }], edges: [], box: { w: 100, h: 100 } });
		expect(tight.unspaced).toEqual(['skill']);
		expect(tight.positions.get('skill')).toEqual([70, 50]);
	});
});

describe('whole-tree result screens', () => {
	const paths = curriculum.branches.flatMap((branch) => branch.paths);
	const sets: [string, string[]][] = [
		...curriculum.branches.map((branch) => [`four paths in ${branch.id}`, branch.paths.slice(0, 4).map((p) => `skill:${p.skills[0]!.id}`)] as [string, string[]]),
		['eight across the tree', paths.filter((_, i) => i % 6 === 0).slice(0, 8).map((p) => `skill:${p.skills[0]!.id}`)],
		['three in one path, three elsewhere', [...paths[3]!.skills.slice(0, 3), ...[paths[10]!, paths[20]!, paths[30]!].map((p) => p.skills[1]!)].map((s) => `skill:${s.id}`)],
		['ten last skills', paths.filter((_, i) => i % 4 === 1).slice(0, 10).map((p) => `skill:${p.skills.at(-1)!.id}`)]
	];

	for (const [name, keys] of sets) {
		it(`moves each reviewed skill 24px clear of every node and labels all of them (${name})`, () => {
			const camera = { x: 0, y: 0, zoom: 0.48 };
			const lit = keys.map((key) => tree.byKey.get(key)!);
			const drawn = [...overview, ...lit];
			const nodes = new Map(screenNodes(drawn, camera, RESULT_TREE).map((n) => [n.key, n]));
			const highlighted = lit.map((n) => {
				const [at, path] = [nodes.get(n.key)!, nodes.get(`path:${n.pathId}`)!];
				return { key: n.key, at: { x: at.x, y: at.y, r: at.r }, path: { x: path.x, y: path.y, r: path.r } };
			});
			// The rest of the drawing: the overview, all dimmed, with trunks from the radar center.
			const rest = { ...scene(overview, new Set(overview.map((n) => n.key)), camera, RESULT_TREE, false), targets: [] };
			const { positions, labels, unspaced } = spaceAndLabel(highlighted, rest);

			expect(unspaced).toEqual([]);
			expect(keys.filter((key) => !labels.get(key)).map((key) => tree.byKey.get(key)!.title)).toEqual([]);
			const moved: ScreenNode[] = highlighted.map((one) => ({ key: one.key, x: positions.get(one.key)![0], y: positions.get(one.key)![1], r: one.at.r }));
			const all = [...rest.nodes, ...moved];
			const lines = highlighted.map((one, index) => ({ from: one.path, to: moved[index]!, points: [[one.path.x, one.path.y], positions.get(one.key)!] as const }));
			for (const one of moved) {
				for (const other of all) {
					if (other === one) continue;
					expect(Math.hypot(other.x - one.x, other.y - one.y) - other.r - one.r, `${one.key} to ${other.key}`).toBeGreaterThanOrEqual(SPACING_GAP);
				}
			}
			// Each moved node's line from its path clears every node but its two ends by 6px.
			for (const line of lines) {
				for (const node of all) {
					if (node === line.to || (node.x === line.from.x && node.y === line.from.y)) continue;
					const near = Math.min(...fine(line.points).map(([x, y]) => Math.hypot(x - node.x, y - node.y)));
					expect(near - node.r, `${line.to.key} line past ${node.key}`).toBeGreaterThanOrEqual(6 - 0.5);
				}
			}
			expect(broken(labels, { ...rest, nodes: all, edges: [...rest.edges, ...lines.map((line) => line.points)] })).toEqual([]);
		});
	}
});

describe('placeTreeLabels, labels placed first (#207)', () => {
	it("places an open path's own label ahead of skills that crowd it out", () => {
		// Two nodes, room for one label: the target listed first wins, unless the other is `first`.
		const nodes = [
			{ key: 'skill:s', x: 50, y: 30, r: 6 },
			{ key: 'path:p', x: 150, y: 30, r: 6 }
		];
		const scene = { nodes, edges: [], targets: ['skill:s', 'path:p'], measure: () => ({ w: 60, h: 16 }), box: { w: 200, h: 60 } };
		const plain = placeTreeLabels(scene);
		expect([plain.get('skill:s') !== null, plain.get('path:p') !== null]).toEqual([true, false]);
		const first = placeTreeLabels({ ...scene, first: ['path:p'] });
		expect(first.get('path:p')).not.toBeNull();
	});
});
