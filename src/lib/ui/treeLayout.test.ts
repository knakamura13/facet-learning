import { describe, expect, it } from 'vitest';
import { loadCurriculum } from '#lib/content/loadCurriculum.ts';
import {
	BRANCH_DISTANCE,
	HOME_ZOOM,
	LINE_CLEARANCE,
	LINK_HANDLE,
	PATH_ZOOM,
	NODE_RADIUS,
	PLANNED_BRANCH,
	PREREQUISITE_BOW,
	RADAR_GAP_PX,
	RADAR_RADIUS,
	layoutTree,
	screenRadius,
	withPlanned,
	type Point,
	type TreeEdge,
	type TreeNode,
	type TreeSource
} from './treeLayout';

const curriculum = loadCurriculum('content/curriculum', 'content/decks');
const tree = layoutTree(withPlanned(curriculum));
const node = (key: string) => tree.byKey.get(key)!;
const paths = curriculum.branches.flatMap((branch) => branch.paths);
const overview = tree.nodes.filter((n) => n.kind === 'branch' || n.kind === 'path');
const edgesOf = (kind: TreeEdge['kind']) => tree.edges.filter((e) => e.kind === kind);

/** Phone and desktop whole-tree zooms, the zoom past which paths are labeled, and the path zooms. */
const ZOOMS = [HOME_ZOOM, 0.38, 0.525, 1, 1.6, 2.4];

function at(points: readonly Point[], t: number): Point {
	if (points.length === 2) return [points[0][0] + (points[1][0] - points[0][0]) * t, points[0][1] + (points[1][1] - points[0][1]) * t];
	const u = 1 - t;
	const f = (i: 0 | 1) => u * u * u * points[0][i] + 3 * u * u * t * points[1][i] + 3 * u * t * t * points[2][i] + t * t * t * points[3][i];
	return [f(0), f(1)];
}

/** Signed distance of a point from the line through a and b (positive on the left of a to b). */
function offLine([px, py]: Point, [ax, ay]: Point, [bx, by]: Point): number {
	return ((bx - ax) * (py - ay) - (by - ay) * (px - ax)) / Math.hypot(bx - ax, by - ay);
}

function closest(edge: TreeEdge, n: TreeNode): number {
	let min = Infinity;
	for (let i = 0; i <= 400; i++) {
		const [x, y] = at(edge.points, i / 400);
		min = Math.min(min, Math.hypot(x - n.x, y - n.y));
	}
	return min;
}

/** A node's drawn radius in world units at a zoom, never less than its size at zoom 1. */
const drawn = (n: TreeNode, zoom: number) => Math.max(NODE_RADIUS[n.kind], screenRadius(n.kind, zoom) / zoom);

function crossings(edges: readonly TreeEdge[], nodes: readonly TreeNode[], zoom: number): string[] {
	const out: string[] = [];
	for (const edge of edges) {
		for (const n of nodes) {
			if (n.key === edge.from || n.key === edge.to) continue;
			const d = closest(edge, n);
			if (d < drawn(n, zoom)) out.push(`${edge.from} -> ${edge.to} crosses ${n.key} (${d.toFixed(1)})`);
		}
	}
	return out;
}

function overlaps(nodes: readonly TreeNode[], zoom: number): string[] {
	const out: string[] = [];
	for (const [i, a] of nodes.entries()) {
		for (const b of nodes.slice(i + 1)) {
			if (Math.hypot(a.x - b.x, a.y - b.y) < drawn(a, zoom) + drawn(b, zoom)) out.push(`${a.key} and ${b.key}`);
		}
	}
	return out;
}

/**
 * What the dashes cross, and the nodes they pass through, summed over every open path. Measured on
 * 2026-12-01 (#231). Re-measured on 2026-12-09 when Practical Python added two dashes from Sequences
 * and search across Foundations (71 to 76). Re-measure only when new content adds dashes, never for a
 * layout change.
 */
const DASH_CROSSINGS = 76;
const DASH_NODE_PASSES = 32;

/** The roadmap's planned material the home tree adds: the whole branch until its file exists, then its unwritten paths. */
const plannedBranchShown = !curriculum.branches.some((branch) => branch.id === PLANNED_BRANCH.id);
const unwritten = PLANNED_BRANCH.paths.filter((p) => !paths.some((one) => one.id === p.id));
const plannedKeys = [...(plannedBranchShown ? [`branch:${PLANNED_BRANCH.id}`] : []), ...unwritten.map((p) => `path:${p.id}`)];

const branchOf = (pathId: string) => curriculum.branches.find((branch) => branch.paths.some((p) => p.id === pathId))?.id;

describe('nodes', () => {
	it('has one node for every branch, path, skill and checkpoint, plus the planned material', () => {
		const expected = [
			...curriculum.branches.map((b) => `branch:${b.id}`),
			...paths.map((p) => `path:${p.id}`),
			...paths.flatMap((p) => p.skills.map((s) => `skill:${s.id}`)),
			...paths.flatMap((p) => p.checkpoints.map((c) => `checkpoint:${c.id}`)),
			...plannedKeys
		];
		expect(tree.nodes.map((n) => n.key).sort()).toEqual(expected.sort());
		expect(tree.byKey.size).toBe(tree.nodes.length);
	});

	it("titles every node with its curriculum title, and the planned branch with the roadmap's", () => {
		const titles = new Map<string, string>([
			...(plannedBranchShown ? [[`branch:${PLANNED_BRANCH.id}`, PLANNED_BRANCH.title] as [string, string]] : []),
			...unwritten.map((p) => [`path:${p.id}`, p.title] as [string, string])
		]);
		for (const branch of curriculum.branches) {
			titles.set(`branch:${branch.id}`, branch.title);
			for (const path of branch.paths) {
				titles.set(`path:${path.id}`, path.title);
				for (const skill of path.skills) titles.set(`skill:${skill.id}`, skill.title);
				for (const checkpoint of path.checkpoints) titles.set(`checkpoint:${checkpoint.id}`, checkpoint.title);
			}
		}
		expect(new Map(tree.nodes.map((n) => [n.key, n.title]))).toEqual(titles);
	});

	it('marks only the planned material as planned', () => {
		const planned = tree.nodes.filter((n) => n.planned).map((n) => n.key);
		expect(planned.sort()).toEqual([...plannedKeys].sort());
	});

	it('puts the first branch at the top and the rest clockwise in curriculum order', () => {
		const branches = tree.nodes.filter((n) => n.kind === 'branch');
		expect(branches[0].x).toBeCloseTo(0, 6);
		expect(branches[0].y).toBeLessThan(0);
		const turns = branches.map((b) => (b.dir + Math.PI / 2 + 4 * Math.PI) % (2 * Math.PI));
		expect(turns).toEqual([...turns].sort((a, b) => a - b));
	});

	it('points branches and paths straight out from the radar, and skills and checkpoints away from their path', () => {
		for (const n of overview) expect(Math.cos(n.dir) * n.x + Math.sin(n.dir) * n.y, n.key).toBeGreaterThan(0);
		for (const n of overview) expect(Math.cos(n.dir) * n.y - Math.sin(n.dir) * n.x, n.key).toBeCloseTo(0, 6);
		for (const n of tree.nodes.filter((one) => one.kind === 'skill' || one.kind === 'checkpoint')) {
			const path = node(`path:${n.pathId}`);
			expect(Math.cos(n.dir) * (n.y - path.y) - Math.sin(n.dir) * (n.x - path.x), n.key).toBeCloseTo(0, 6);
			expect(Math.cos(n.dir) * (n.x - path.x) + Math.sin(n.dir) * (n.y - path.y), n.key).toBeGreaterThan(0);
		}
	});

	it('keeps branch and path nodes apart at every zoom', () => {
		for (const zoom of ZOOMS) expect(overlaps(overview, zoom), `zoom ${zoom}`).toEqual([]);
	});

	it("keeps an open path's skills and checkpoints off each other and off every branch and path", () => {
		for (const path of paths) {
			const visible = [...overview, ...tree.nodes.filter((n) => n.pathId === path.id && n.kind !== 'path')];
			for (const zoom of [1.6, 2.4]) expect(overlaps(visible, zoom), `${path.id} at ${zoom}`).toEqual([]);
		}
	});
});

describe('radar gap', () => {
	// On screen: the radar's 100% ring is RADAR_RADIUS * zoom; a node's nearest point is its
	// distance * zoom minus its drawn radius.
	const gap = (n: TreeNode, zoom: number) => Math.hypot(n.x, n.y) * zoom - screenRadius(n.kind, zoom) - RADAR_RADIUS * zoom;

	it('is 24px between the radar and every branch at the whole-tree zoom', () => {
		for (const n of tree.nodes.filter((n) => n.kind === 'branch')) expect(gap(n, HOME_ZOOM), n.key).toBeCloseTo(RADAR_GAP_PX, 6);
		expect(Math.hypot(node('branch:foundations').x, node('branch:foundations').y)).toBeCloseTo(BRANCH_DISTANCE, 6);
	});

	it('holds for every node at every larger zoom', () => {
		for (const zoom of ZOOMS) {
			for (const n of tree.nodes) expect(gap(n, zoom), `${n.key} at ${zoom}`).toBeGreaterThanOrEqual(RADAR_GAP_PX - 1e-9);
		}
	});
});

describe('edges', () => {
	it('runs every edge from node center to node center', () => {
		for (const edge of tree.edges) {
			const [from, to] = [edge.from === 'radar' ? { x: 0, y: 0 } : node(edge.from), node(edge.to)];
			expect(edge.points[0][0]).toBeCloseTo(from.x, 9);
			expect(edge.points[0][1]).toBeCloseTo(from.y, 9);
			expect(edge.points.at(-1)![0]).toBeCloseTo(to.x, 9);
			expect(edge.points.at(-1)![1]).toBeCloseTo(to.y, 9);
		}
	});

	it('draws one straight trunk from the radar to each branch', () => {
		const trunks = edgesOf('trunk');
		expect(trunks.map((e) => e.to)).toEqual(tree.nodes.filter((n) => n.kind === 'branch').map((n) => n.key));
		for (const trunk of trunks) {
			expect(trunk.from).toBe('radar');
			expect(trunk.points).toHaveLength(2);
		}
	});

	it('links each path to its first prerequisite in its branch, or to its branch', () => {
		const all = [...paths, ...PLANNED_BRANCH.paths.map((p) => ({ ...p, branchId: PLANNED_BRANCH.id }))];
		for (const path of all) {
			const inBranch = path.after.find((id) => branchOf(id) === path.branchId);
			const links = edgesOf('link').filter((e) => e.to === `path:${path.id}`);
			expect(links.map((e) => e.from), path.id).toEqual([inBranch ? `path:${inBranch}` : `branch:${path.branchId}`]);
		}
	});

	it('leaves along the parent and arrives along the child, handles at 0.42 of the distance, siblings leaving with one handle', () => {
		const leaving = new Map<string, number[]>();
		for (const link of edgesOf('link')) {
			expect(link.points).toHaveLength(4);
			const [p0, p1, p2, p3] = link.points;
			const [from, to] = [node(link.from), node(link.to)];
			const handle = Math.hypot(p3[0] - p0[0], p3[1] - p0[1]) * LINK_HANDLE;
			const out = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
			expect(p1[0] - p0[0]).toBeCloseTo(Math.cos(from.dir) * out, 9);
			expect(p1[1] - p0[1]).toBeCloseTo(Math.sin(from.dir) * out, 9);
			expect(out).toBeLessThanOrEqual(handle + 1e-9);
			expect(p3[0] - p2[0]).toBeCloseTo(Math.cos(to.dir) * handle, 9);
			expect(p3[1] - p2[1]).toBeCloseTo(Math.sin(to.dir) * handle, 9);
			leaving.set(link.from, [...(leaving.get(link.from) ?? []), out]);
		}
		// Siblings share the outgoing handle, unless a child is too near for it.
		for (const [from, handles] of leaving) {
			const shared = Math.max(...handles);
			const links = edgesOf('link').filter((link) => link.from === from);
			for (const [index, link] of links.entries()) {
				const [p0, , , p3] = link.points;
				expect(handles[index], `${from} -> ${link.to}`).toBeCloseTo(Math.min(shared, Math.hypot(p3[0] - p0[0], p3[1] - p0[1]) * LINK_HANDLE), 9);
			}
		}
	});

	it('is straight whenever the child lies straight out from its parent', () => {
		const straightOut = edgesOf('link').filter((link) => {
			const [from, to] = [node(link.from), node(link.to)];
			return Math.abs(Math.cos(from.dir) * (to.y - from.y) - Math.sin(from.dir) * (to.x - from.x)) < 1e-6;
		});
		expect(straightOut.length).toBeGreaterThan(0);
		for (const link of straightOut) {
			const [p0, , , p3] = link.points;
			for (const p of link.points) expect(offLine(p, p0, p3), `${link.from} -> ${link.to}`).toBeCloseTo(0, 6);
		}
	});

	it('draws the lines inside each path straight: main line, forks, then checkpoints', () => {
		for (const path of paths) {
			const lines = edgesOf('inPath').filter((e) => node(e.to).pathId === path.id);
			for (const line of lines) expect(line.points).toHaveLength(2);
			const into = (id: string) => lines.filter((e) => e.to.endsWith(`:${id}`)).map((e) => e.from);
			const main = path.skills.filter((s) => s.line === 'main');
			main.forEach((skill, i) => expect(into(skill.id)).toEqual([i ? `skill:${main[i - 1].id}` : `path:${path.id}`]));
			for (const fork of path.forks) {
				fork.skillIds.forEach((id, i) => expect(into(id)).toEqual([i ? `skill:${fork.skillIds[i - 1]}` : fork.after ? `skill:${fork.after}` : `path:${path.id}`]));
			}
			for (const checkpoint of path.checkpoints) {
				const own = checkpoint.requires.filter((id) => path.skills.some((s) => s.id === id));
				expect(
					own.map((id) => `skill:${id}`),
					checkpoint.id
				).toContain(into(checkpoint.id)[0]);
			}
			expect(lines).toHaveLength(path.skills.length + path.checkpoints.length);
		}
	});

	it('draws a dashed line for every prerequisite but the parent, with one gentle bow toward the center', () => {
		const parentOf = (path: (typeof paths)[number]) => path.after.find((id) => branchOf(id) === path.branchId);
		const expected = paths.flatMap((path) => path.after.filter((id) => id !== parentOf(path)).map((id) => `path:${id} -> path:${path.id}`));
		// A second prerequisite in the same branch gets a line too, e.g. Interval merging into Event sweeps.
		expect(expected).toContain('path:interval-merging -> path:event-sweeps');
		const prerequisites = edgesOf('prerequisite');
		expect(prerequisites.map((e) => `${e.from} -> ${e.to}`).sort()).toEqual(expected.sort());
		for (const edge of prerequisites) {
			expect(edge.points).toHaveLength(4);
			const [p0, , , p3] = edge.points;
			const length = Math.hypot(p3[0] - p0[0], p3[1] - p0[1]);
			const middle = at(edge.points, 0.5);
			const bow = offLine(middle, p0, p3);
			const center = offLine([0, 0], p0, p3);
			const name = `${edge.from} -> ${edge.to}`;
			// The middle sits off the line by the bow, on the center's side, and right across from the chord's midpoint.
			expect(Math.abs(bow), name).toBeCloseTo(PREREQUISITE_BOW * length, 6);
			if (Math.abs(center) > 1e-6) expect(Math.sign(bow), name).toBe(Math.sign(center));
			const along = ((middle[0] - p0[0]) * (p3[0] - p0[0]) + (middle[1] - p0[1]) * (p3[1] - p0[1])) / (length * length);
			expect(along, name).toBeCloseTo(0.5, 6);
		}
	});
});

describe('no edge passes through a node', () => {
	it('on the whole tree: trunks and path links clear every branch and path, at every zoom', () => {
		const edges = tree.edges.filter((e) => e.kind === 'trunk' || e.kind === 'link');
		for (const zoom of ZOOMS) expect(crossings(edges, overview, zoom), `zoom ${zoom}`).toEqual([]);
	});

	it("on an open path: its lines clear everything in view, and no other path's links cross its skills", () => {
		for (const path of paths) {
			const fan = tree.nodes.filter((n) => n.pathId === path.id && n.kind !== 'path');
			const visible = [...overview, ...fan];
			const inside = tree.edges.filter((e) => e.kind === 'inPath' && fan.some((n) => n.key === e.to));
			const others = tree.edges.filter((e) => e.kind === 'trunk' || e.kind === 'link');
			for (const zoom of [1.6, 2.4]) {
				expect(crossings(inside, visible, zoom), `${path.id} at ${zoom}`).toEqual([]);
				expect(crossings(others, fan, zoom), `${path.id} at ${zoom}`).toEqual([]);
			}
		}
	});
});

describe('no crossings (#231), over the whole curriculum', () => {
	/** The drawn part of an edge: outside the nodes at its ends, and the radar for a trunk. */
	function shown(edge: TreeEdge, zoom: number): Point[] {
		const ends = [edge.from, edge.to].map((key) => (key === 'radar' ? { x: 0, y: 0, r: RADAR_RADIUS } : { x: node(key).x, y: node(key).y, r: drawn(node(key), zoom) }));
		return Array.from({ length: 97 }, (_, i) => at(edge.points, i / 96)).filter(([x, y]) => ends.every((end) => Math.hypot(x - end.x, y - end.y) > end.r + 0.5));
	}
	const side = (p: Point, q: Point, r: Point) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
	function cross(a: Point[], b: Point[]): boolean {
		const box = (line: Point[]) => [Math.min(...line.map((p) => p[0])), Math.max(...line.map((p) => p[0])), Math.min(...line.map((p) => p[1])), Math.max(...line.map((p) => p[1]))];
		const [p, q] = [box(a), box(b)];
		if (p[1] < q[0] || q[1] < p[0] || p[3] < q[2] || q[3] < p[2]) return false;
		for (let i = 1; i < a.length; i++) {
			for (let j = 1; j < b.length; j++) {
				if (side(a[i - 1], a[i], b[j - 1]) * side(a[i - 1], a[i], b[j]) < 0 && side(b[j - 1], b[j], a[i - 1]) * side(b[j - 1], b[j], a[i]) < 0) return true;
			}
		}
		return false;
	}
	/** Pairs that cross: within `edges`, and between `edges` and `against`. */
	function pairs(edges: readonly TreeEdge[], zoom: number, against: readonly TreeEdge[] = []): string[] {
		const lines = edges.map((e) => shown(e, zoom));
		const others = against.map((e) => shown(e, zoom));
		const out: string[] = [];
		const name = (e: TreeEdge) => `${e.from} -> ${e.to}`;
		for (let i = 0; i < edges.length; i++) {
			for (let j = i + 1; j < edges.length; j++) if (cross(lines[i], lines[j])) out.push(`${name(edges[i])} x ${name(edges[j])}`);
			for (let j = 0; j < against.length; j++) if (cross(lines[i], others[j])) out.push(`${name(edges[i])} x ${name(against[j])}`);
		}
		return out;
	}
	/** Lines that pass a node they do not end at closer than `clearance` to its edge. */
	function near(edges: readonly TreeEdge[], nodes: readonly TreeNode[], zoom: number, clearance = LINE_CLEARANCE): string[] {
		const out: string[] = [];
		for (const edge of edges) {
			const line = shown(edge, zoom);
			for (const n of nodes) {
				if (n.key === edge.from || n.key === edge.to) continue;
				const gap = Math.min(...line.map(([x, y]) => Math.hypot(x - n.x, y - n.y))) - drawn(n, zoom);
				if (gap < clearance) out.push(`${edge.from} -> ${edge.to} near ${n.key} (${gap.toFixed(1)})`);
			}
		}
		return out;
	}
	const structure = tree.edges.filter((e) => e.kind === 'trunk' || e.kind === 'link');
	const fanOf = (id: string) => tree.nodes.filter((n) => n.pathId === id && n.kind !== 'path');
	const inPathOf = (id: string) => tree.edges.filter((e) => e.kind === 'inPath' && node(e.to).pathId === id);

	it('on the whole tree: no two trunks or path links cross, at every zoom', () => {
		for (const zoom of ZOOMS) expect(pairs(structure, zoom), `zoom ${zoom}`).toEqual([]);
	});

	it('on an open path: no line crosses another, and none passes near its skills or checkpoints', () => {
		for (const path of paths) {
			const fan = fanOf(path.id);
			const inside = inPathOf(path.id);
			// Trunks and links against each other are the test above, at the path zoom among others.
			expect(pairs(inside, PATH_ZOOM, structure), path.id).toEqual([]);
			expect(near([...structure, ...inside], fan, PATH_ZOOM), path.id).toEqual([]);
			// Its own lines and its links to the paths after it keep clear of everything in view.
			const own = [...inside, ...structure.filter((e) => e.from === `path:${path.id}`)];
			expect(near(own, [...overview, ...fan], PATH_ZOOM), path.id).toEqual([]);
		}
	});

	it('counts what the dashed prerequisites still cross while their path is open, so the count can only fall', () => {
		// A dash keeps one gentle bow toward the center, so some must cross the dimmed tree (#231).
		let crossings = 0;
		let passes = 0;
		for (const path of paths) {
			const dashes = tree.edges.filter((e) => e.kind === 'prerequisite' && e.to === `path:${path.id}`);
			if (!dashes.length) continue;
			const rest = [...structure, ...inPathOf(path.id)].map((e) => shown(e, PATH_ZOOM));
			const lines = dashes.map((e) => shown(e, PATH_ZOOM));
			for (const [i, line] of lines.entries()) {
				crossings += rest.filter((other) => cross(line, other)).length + lines.slice(i + 1).filter((other) => cross(line, other)).length;
			}
			passes += near(dashes, [...overview, ...fanOf(path.id)], PATH_ZOOM, 0).length;
		}
		expect(crossings).toBeLessThanOrEqual(DASH_CROSSINGS);
		expect(passes).toBeLessThanOrEqual(DASH_NODE_PASSES);
	});
});

describe('fan spacing', () => {
	it('spreads a fan until a fork line clears the items it skips', () => {
		// A fork split from the middle of three main skills skips the last one (monotonic stack's shape).
		const source = {
			branches: [
				{
					id: 'b',
					title: 'B',
					paths: [
						{
							id: 'p',
							title: 'P',
							after: [],
							skills: [
								{ id: 's1', title: 'S1', line: 'main' },
								{ id: 's2', title: 'S2', line: 'main' },
								{ id: 's3', title: 'S3', line: 'main' },
								{ id: 'f1', title: 'F1', line: 'f' }
							],
							forks: [{ id: 'f', after: 's2', skillIds: ['f1'] }],
							checkpoints: [{ id: 'c', title: 'C', requires: ['s1', 's2', 's3', 'f1'] }]
						}
					]
				}
			]
		};
		const small = layoutTree(source);
		const fork = small.edges.find((e) => e.to === 'skill:f1')!;
		for (const key of ['skill:s3']) {
			const n = small.byKey.get(key)!;
			expect(closest(fork, n), key).toBeGreaterThanOrEqual(NODE_RADIUS[n.kind] + 1);
		}
	});

	it('spreads a large fan until neighbors clear each other', () => {
		// The largest schema-valid path: four main skills, two four-skill forks, two checkpoints. The
		// forks split at the path entrance, so no line skips an item and only neighbors set the step.
		const skill = (id: string, line: string) => ({ id, title: id, line });
		const main = ['m1', 'm2', 'm3', 'm4'];
		const [a, b] = [['a1', 'a2', 'a3', 'a4'], ['b1', 'b2', 'b3', 'b4']];
		const source = {
			branches: [
				{
					id: 'b',
					title: 'B',
					paths: [
						{
							id: 'p',
							title: 'P',
							after: [],
							skills: [...main.map((id) => skill(id, 'main')), ...a.map((id) => skill(id, 'a')), ...b.map((id) => skill(id, 'b'))],
							forks: [
								{ id: 'a', after: null, skillIds: a },
								{ id: 'b', after: null, skillIds: b }
							],
							checkpoints: [
								{ id: 'c1', title: 'C1', requires: main },
								{ id: 'c2', title: 'C2', requires: [...main, ...a, ...b] }
							]
						}
					]
				}
			]
		};
		const fan = layoutTree(source).nodes.filter((n) => n.pathId === 'p' && n.kind !== 'path');
		expect(fan).toHaveLength(14);
		const tooClose: string[] = [];
		for (const [i, p] of fan.entries()) {
			for (const q of fan.slice(i + 1)) {
				const d = Math.hypot(p.x - q.x, p.y - q.y);
				if (d < NODE_RADIUS[p.kind] + NODE_RADIUS[q.kind] + 1) tooClose.push(`${p.key} and ${q.key} (${d.toFixed(1)})`);
			}
		}
		expect(tooClose).toEqual([]);
	});

	const skill = (id: string, line: string) => ({ id, title: id, line });
	/** A branch holding path `p`, and with `child` a path after it, so `p` opens its fan round a corridor. */
	const withPath = (p: TreeSource['branches'][number]['paths'][number], child: boolean): TreeSource => ({
		branches: [
			{
				id: 'b',
				title: 'B',
				paths: [
					p,
					...(child ? [{ id: 'q', title: 'Q', after: ['p'], skills: [skill('q1', 'main'), skill('q2', 'main')], forks: [], checkpoints: [{ id: 'qc', title: 'QC', requires: ['q1', 'q2'] }] }] : [])
				]
			}
		]
	});
	/** Every rule a fan keeps, as the gap left over (negative when broken): neighbors clear by 1, lines by the line clearance. */
	function fanGaps(source: TreeSource): string[] {
		const small = layoutTree(source);
		const fan = small.nodes.filter((n) => n.pathId === 'p' && n.kind !== 'path');
		const pathNode = small.byKey.get('path:p')!;
		const lines = small.edges.filter((e) => (e.kind === 'inPath' && fan.some((n) => n.key === e.to)) || (e.kind === 'link' && e.from === 'path:p'));
		const gaps: string[] = [];
		for (const [i, a] of fan.entries()) {
			for (const b of fan.slice(i + 1)) gaps.push(`${a.key} and ${b.key}: ${(Math.hypot(a.x - b.x, a.y - b.y) - NODE_RADIUS[a.kind] - NODE_RADIUS[b.kind] - 1).toFixed(2)}`);
		}
		for (const line of lines) {
			for (const n of line.kind === 'link' ? fan : [...fan, pathNode]) {
				if (n.key !== line.from && n.key !== line.to) gaps.push(`${line.from} -> ${line.to} past ${n.key}: ${(closest(line, n) - NODE_RADIUS[n.kind] - LINE_CLEARANCE).toFixed(2)}`);
			}
		}
		return gaps;
	}
	const broken = (gaps: readonly string[]) => gaps.filter((gap) => Number(gap.split(': ')[1]) < 0);

	it('reorders a fan when no split or step clears it in teaching order', () => {
		// Four main skills, and a 3-skill and a 4-skill fork both after the third (Codex on PR 247):
		// in teaching order the line from m3 to the first fork skips m4 one step away, and no step
		// short of a full turn clears it, so the forks go before m4.
		const [main, a, b] = [['m1', 'm2', 'm3', 'm4'], ['a1', 'a2', 'a3'], ['b1', 'b2', 'b3', 'b4']];
		const p = {
			id: 'p',
			title: 'P',
			after: [],
			skills: [...main.map((id) => skill(id, 'main')), ...a.map((id) => skill(id, 'a')), ...b.map((id) => skill(id, 'b'))],
			forks: [
				{ id: 'a', after: 'm3', skillIds: a },
				{ id: 'b', after: 'm3', skillIds: b }
			],
			checkpoints: [{ id: 'c', title: 'C', requires: [...main, ...a, ...b] }]
		};
		for (const child of [false, true]) expect(broken(fanGaps(withPath(p, child))), child ? 'with a child path' : 'alone').toEqual([]);
	});

	it('draws the fan whose tightest rule fails by least when no arrangement is clear', () => {
		// A fork of two after m1, and a second checkpoint gating only m2. In any order one line from
		// m1 skips three items, so it passes the path node too close unless the step reaches a full turn.
		const p = {
			id: 'p',
			title: 'P',
			after: [],
			skills: [skill('m1', 'main'), skill('m2', 'main'), skill('m3', 'main'), skill('f1', 'f'), skill('f2', 'f')],
			forks: [{ id: 'f', after: 'm1', skillIds: ['f1', 'f2'] }],
			checkpoints: [
				{ id: 'c1', title: 'C1', requires: ['m1', 'm3', 'f1', 'f2'] },
				{ id: 'c2', title: 'C2', requires: ['m2'] }
			]
		};
		for (const child of [false, true]) {
			const name = child ? 'with a child path' : 'alone';
			expect(layoutTree(withPath(p, child)).nodes.filter((n) => n.pathId === 'p'), name).toHaveLength(8);
			// Nodes stay apart and no line touches a node; two lines pass closer than the line
			// clearance, the worst by 1.43 (4.57 from m3's edge). A search that finds a clear fan
			// here should make this list empty.
			expect(broken(fanGaps(withPath(p, child))), name).toEqual(['skill:m1 -> skill:m2 past path:p: -0.85', 'skill:m2 -> checkpoint:c2 past skill:m3: -1.43']);
		}
	});
});

describe('withPlanned', () => {
	const pathOf = (id: string) => ({ id, title: id, after: [], skills: [{ id: `${id}-skill`, title: 'Skill', line: 'main' }], forks: [], checkpoints: [] });
	const base: TreeSource = { branches: [{ id: 'foundations', title: 'Foundations', paths: [pathOf('arrays')] }] };

	it('adds the whole planned branch while no branch file writes it', () => {
		const source = withPlanned(base);
		expect(source.branches.map((branch) => branch.id)).toEqual(['foundations', PLANNED_BRANCH.id]);
		const layout = layoutTree(source);
		expect(layout.byKey.get(`branch:${PLANNED_BRANCH.id}`)!.planned).toBe(true);
		expect(PLANNED_BRANCH.paths.every((p) => layout.byKey.get(`path:${p.id}`)!.planned)).toBe(true);
	});

	it('keeps a written branch real and adds only the paths it does not write, as planned paths', () => {
		const written: TreeSource = { branches: [...base.branches, { id: PLANNED_BRANCH.id, title: 'Role-specific topics', paths: [pathOf('statistics')] }] };
		const source = withPlanned(written);
		expect(source.branches.map((branch) => branch.id)).toEqual(['foundations', PLANNED_BRANCH.id]);
		const layout = layoutTree(source);
		expect(layout.byKey.get(`branch:${PLANNED_BRANCH.id}`)!.planned).toBe(false);
		expect(layout.byKey.get('path:statistics')!.planned).toBe(false);
		expect(layout.byKey.get('skill:statistics-skill')!.planned).toBe(false);
		const added = PLANNED_BRANCH.paths.filter((p) => p.id !== 'statistics');
		expect(added.length).toBe(PLANNED_BRANCH.paths.length - 1);
		for (const p of added) expect(layout.byKey.get(`path:${p.id}`)).toMatchObject({ planned: true, branchId: PLANNED_BRANCH.id });
		expect(layout.nodes.filter((n) => n.key === 'path:statistics')).toHaveLength(1);
	});

	it('keeps the planned branch in the last sector either way', () => {
		const written: TreeSource = { branches: [...base.branches, { id: PLANNED_BRANCH.id, title: 'Role-specific topics', paths: [pathOf('statistics')] }] };
		for (const source of [withPlanned(base), withPlanned(written)]) {
			const branches = layoutTree(source).nodes.filter((n) => n.kind === 'branch');
			expect(branches.at(-1)!.id).toBe(PLANNED_BRANCH.id);
		}
	});
});
