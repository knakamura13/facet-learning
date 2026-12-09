/**
 * The radial mastery tree, laid out from the curriculum (Tree home log, text 9737). Pure: it takes
 * the branches and returns every node's position and outward direction and every edge's geometry,
 * in world units with the radar at the origin. The renderer draws them through its camera.
 *
 * The arrangement is the approved mock's (`.reference/mastery-tree-mock.html`): each branch owns a
 * sector sized by its path count, centered on its trunk; paths subdivide their parent's sector by
 * the number of leaves under them and step outward one ring per depth, odd siblings a little
 * further; skills and checkpoints fan around their path. Only the trunk length differs: the radar
 * gap decision moves every branch out until 24px separate the radar's 100% ring from the branch
 * node at the whole-tree zoom.
 *
 * Graph line rules (approved 2026-11-28): every node has an outward direction, pointing away from
 * the radar. The trunk is straight. Branch to path and path to path is a cubic that leaves along
 * the parent's direction and arrives along the child's, handles at 0.42 of the distance, so it is
 * straight when the child lies straight out. Siblings share one outgoing handle, the nearest one's,
 * so two links from one parent never cross. Lines inside a path are straight. Every other
 * prerequisite (from another branch, or a second one in the same branch) is dashed, with one gentle
 * bow toward the center. Never curve a line for looks.
 *
 * No crossings (spike #231): a path with child paths opens its fan around a corridor on its
 * direction, where its links to those children leave, so they never cross its skills. Dashed
 * prerequisites are the one kind that may still cross a line (measured in the layout tests).
 */

export type Point = readonly [number, number];

export type TreeNodeKind = 'branch' | 'path' | 'skill' | 'checkpoint';

export interface TreeNode {
	/** `kind:sourceId`, so a skill and a path can never share a key. */
	key: string;
	kind: TreeNodeKind;
	/** The curriculum id. */
	id: string;
	/** What its label says. */
	title: string;
	branchId: string;
	/** The path a skill or checkpoint belongs to, and a path's own id. */
	pathId: string | null;
	x: number;
	y: number;
	/** Outward direction in radians (0 is +x, y points down), away from the radar. */
	dir: number;
	planned: boolean;
}

/**
 * `trunk` radar to branch, `link` branch or path to path, `inPath` inside a path, `prerequisite` a
 * path's prerequisite that is not its parent (drawn dashed). Points run from `from` to `to`, node center
 * to node center: two for a straight line, four for a cubic. Nodes are drawn over the ends.
 */
export interface TreeEdge {
	kind: 'trunk' | 'link' | 'inPath' | 'prerequisite';
	from: string;
	to: string;
	points: readonly Point[];
}

export interface TreeLayout {
	nodes: readonly TreeNode[];
	edges: readonly TreeEdge[];
	byKey: ReadonlyMap<string, TreeNode>;
}

/** The structure the layout reads; `Curriculum` fits it. */
export interface TreeSource {
	branches: readonly SourceBranch[];
}

interface SourceBranch {
	id: string;
	title: string;
	planned?: boolean;
	paths: readonly SourcePath[];
}

interface SourcePath {
	id: string;
	/** A roadmap path with no drills yet, drawn but inert inside a written branch. */
	planned?: boolean;
	title: string;
	after: readonly string[];
	skills: readonly { id: string; title: string; line: string }[];
	forks: readonly { id: string; after: string | null; skillIds: readonly string[] }[];
	checkpoints: readonly { id: string; title: string; requires: readonly string[] }[];
}

/**
 * The roadmap's Role-specific branch (Phase 3 in `content/ROADMAP.md`). Until its curriculum file
 * exists it takes its sector as a whole planned branch, so the tree keeps its approved shape. Once the
 * file exists, `withPlanned` keeps only the paths it does not write yet, drawn but inert.
 */
export const PLANNED_BRANCH: SourceBranch = {
	id: 'role-specific',
	title: 'Role-specific topics',
	planned: true,
	paths: [
		['practical-python', 'Practical Python'],
		['statistics', 'Statistics'],
		['ai-engineering', 'AI engineering']
	].map(([id, title]) => ({ id: id!, title: title!, after: [], skills: [], forks: [], checkpoints: [] }))
};

/** Drawn node radii at zoom 1, in world units. */
export const NODE_RADIUS: Record<TreeNodeKind, number> = { branch: 27, path: 17, skill: 7.5, checkpoint: 9.5 };
/** Below these on-screen radii a node stops shrinking with the zoom. */
const MIN_SCREEN_RADIUS: Record<TreeNodeKind, number> = { branch: 17, path: 6, skill: 3, checkpoint: 3 };

/**
 * A node's on-screen radius at a zoom: it shrinks slower than the tree (by the zoom to the 0.55),
 * down to a floor, so nodes stay tappable when the whole tree is in view.
 */
export function screenRadius(kind: TreeNodeKind, zoom: number): number {
	return Math.max(MIN_SCREEN_RADIUS[kind], NODE_RADIUS[kind] * Math.pow(zoom, 0.55));
}

/** The radar's 100% ring. */
export const RADAR_RADIUS = 273;
/** The smallest whole-tree zoom (the phone frame). The radar gap is set here and grows above it. */
export const HOME_ZOOM = 0.36;
/**
 * The zoom a path opens at (Kyle, 2026-11-30, #205). At the logged 1.6 the fan is too tight for
 * every skill label to clear the label rules; at 2.4 nearly all fit and the label solver hides the rest.
 */
export const PATH_ZOOM = 2.4;
/** On screen at the whole-tree zoom, between the radar's 100% ring and the nearest point of a branch node. */
export const RADAR_GAP_PX = 24;
/** Trunk length: the radar gap at the whole-tree zoom, converted to world units. */
export const BRANCH_DISTANCE = RADAR_RADIUS + (RADAR_GAP_PX + screenRadius('branch', HOME_ZOOM)) / HOME_ZOOM;

/** One ring per path depth; odd siblings sit a fifth of a ring further out. */
const RING = 150;
const STAGGER = 0.2;
/** Between two branch sectors, and inside a sector's edges, in radians. */
const SECTOR_GAP = 0.07;
const SECTOR_MARGIN = 0.03;
/** A branch with fewer paths still gets this many paths' width, so three sibling fans clear each other. */
const MIN_SECTOR_WEIGHT = 4;
/** Skills and checkpoints sit on a circle this far from their path, spread by up to 0.44 rad. */
const FAN_RADIUS = 66;
const FAN_MAX_STEP = 0.44;
const FAN_SPREAD = 2.9;
/** A line keeps this far from every node it does not end at (#218's "near"), in world units. */
export const LINE_CLEARANCE = 6;
/** Handles of a path link, as a share of the distance between its nodes. */
export const LINK_HANDLE = 0.42;
/** How far the middle of a prerequisite sits off its straight line, toward the center, as a share of its length. */
export const PREREQUISITE_BOW = 0.06;

const polar = (angle: number, radius: number): Point => [Math.cos(angle) * radius, Math.sin(angle) * radius];
const keyOf = (kind: TreeNodeKind, id: string) => `${kind}:${id}`;

/**
 * The source with the roadmap's planned paths added, for the home tree. With no written Role-specific
 * branch the whole planned branch is added. With one, its unwritten paths join it as planned paths.
 */
export function withPlanned(source: TreeSource): TreeSource {
	const written = source.branches.find((branch) => branch.id === PLANNED_BRANCH.id);
	if (!written) return { branches: [...source.branches, PLANNED_BRANCH] };
	const ids = new Set(written.paths.map((path) => path.id));
	const rest = PLANNED_BRANCH.paths.filter((path) => !ids.has(path.id)).map((path) => ({ ...path, planned: true }));
	return { branches: source.branches.map((branch) => (branch === written ? { ...branch, paths: [...branch.paths, ...rest] } : branch)) };
}

export function layoutTree(source: TreeSource): TreeLayout {
	const nodes: TreeNode[] = [];
	const edges: TreeEdge[] = [];
	const byKey = new Map<string, TreeNode>();
	const add = (node: TreeNode) => {
		nodes.push(node);
		byKey.set(node.key, node);
		return node;
	};

	const weightOf = (branch: SourceBranch) => Math.max(branch.paths.length, MIN_SECTOR_WEIGHT);
	const totalWeight = source.branches.reduce((sum, branch) => sum + weightOf(branch), 0);
	const available = 2 * Math.PI - SECTOR_GAP * source.branches.length;
	const first = source.branches[0];
	// The first branch is centered at the top.
	let cursor = first ? -Math.PI / 2 - ((weightOf(first) / totalWeight) * available) / 2 : 0;
	const branchOfPath = new Map<string, string>();
	for (const branch of source.branches) for (const path of branch.paths) branchOfPath.set(path.id, branch.id);

	for (const branch of source.branches) {
		const span = (weightOf(branch) / totalWeight) * available;
		const start = cursor;
		cursor += span + SECTOR_GAP;
		const dir = start + span / 2;
		const planned = branch.planned === true;
		const [bx, by] = polar(dir, BRANCH_DISTANCE);
		const branchNode = add({ key: keyOf('branch', branch.id), kind: 'branch', id: branch.id, title: branch.title, branchId: branch.id, pathId: null, x: bx, y: by, dir, planned });
		edges.push({ kind: 'trunk', from: 'radar', to: branchNode.key, points: [[0, 0], [bx, by]] });

		// Each path hangs from its first prerequisite in the same branch, or from the branch.
		const inBranch = new Set(branch.paths.map((path) => path.id));
		const children = new Map<string, SourcePath[]>([[branchNode.key, []]]);
		for (const path of branch.paths) children.set(keyOf('path', path.id), []);
		for (const path of branch.paths) {
			const parent = path.after.find((id) => inBranch.has(id));
			children.get(parent ? keyOf('path', parent) : branchNode.key)!.push(path);
		}
		const leaves = (key: string): number => {
			const kids = children.get(key)!;
			return kids.length ? kids.reduce((sum, kid) => sum + leaves(keyOf('path', kid.id)), 0) : 1;
		};
		const place = (parentKey: string, low: number, high: number, depth: number) => {
			const kids = children.get(parentKey)!;
			const total = kids.reduce((sum, kid) => sum + leaves(keyOf('path', kid.id)), 0);
			const parent = byKey.get(parentKey)!;
			// Every sibling leaves with the handle of the nearest one: unstaggered, one ring out.
			const shared = (BRANCH_DISTANCE + depth * RING - Math.hypot(parent.x, parent.y)) * LINK_HANDLE;
			let at = low;
			kids.forEach((path, index) => {
				const width = (leaves(keyOf('path', path.id)) / total) * (high - low);
				const angle = at + width / 2;
				const radius = BRANCH_DISTANCE + depth * RING + (kids.length > 1 && index % 2 ? RING * STAGGER : 0);
				const [x, y] = polar(angle, radius);
				const node = add({ key: keyOf('path', path.id), kind: 'path', id: path.id, title: path.title, branchId: branch.id, pathId: path.id, x, y, dir: angle, planned: planned || path.planned === true });
				edges.push(link(parent, node, shared));
				place(node.key, at, at + width, depth + 1);
				at += width;
			});
		};
		place(branchNode.key, start + SECTOR_MARGIN, start + span - SECTOR_MARGIN, 1);
		for (const path of branch.paths) {
			const pathNode = byKey.get(keyOf('path', path.id))!;
			fanOut(path, pathNode, add, edges, edges.filter((edge) => edge.kind === 'link' && edge.from === pathNode.key));
		}
	}

	// Every prerequisite that is not the path's parent, after every node exists.
	for (const branch of source.branches) {
		for (const path of branch.paths) {
			const parent = path.after.find((id) => branchOfPath.get(id) === branch.id);
			for (const id of path.after) {
				if (id === parent || !branchOfPath.has(id)) continue;
				edges.push(prerequisite(byKey.get(keyOf('path', id))!, byKey.get(keyOf('path', path.id))!));
			}
		}
	}

	return { nodes, edges, byKey };
}

/**
 * Rule 2: leave along the parent's direction, arrive along the child's. The outgoing handle is the
 * one the siblings share, or shorter when this child is nearer.
 */
function link(parent: TreeNode, child: TreeNode, shared: number): TreeEdge {
	const handle = Math.hypot(child.x - parent.x, child.y - parent.y) * LINK_HANDLE;
	const out = Math.min(handle, shared);
	return {
		kind: 'link',
		from: parent.key,
		to: child.key,
		points: [
			[parent.x, parent.y],
			[parent.x + Math.cos(parent.dir) * out, parent.y + Math.sin(parent.dir) * out],
			[child.x - Math.cos(child.dir) * handle, child.y - Math.sin(child.dir) * handle],
			[child.x, child.y]
		]
	};
}

/**
 * Rule 4: one gentle bow, on the side of the line the center is on. The bow is perpendicular to the
 * line, so a line that passes near the center still bows by the same share of its length.
 */
function prerequisite(from: TreeNode, to: TreeNode): TreeEdge {
	const [dx, dy] = [to.x - from.x, to.y - from.y];
	const length = Math.hypot(dx, dy);
	// Unit normal toward the center: the side the origin is on (left of the line when on it).
	const side = Math.sign(dx * -from.y - dy * -from.x) || 1;
	const [nx, ny] = [(-dy / length) * side, (dx / length) * side];
	// The quadratic's control point sits twice as far off the line as the curve's middle.
	const cx = (from.x + to.x) / 2 + nx * 2 * PREREQUISITE_BOW * length;
	const cy = (from.y + to.y) / 2 + ny * 2 * PREREQUISITE_BOW * length;
	// A cubic with handles two thirds of the way to that control point is the quadratic exactly.
	return {
		kind: 'prerequisite',
		from: from.key,
		to: to.key,
		points: [
			[from.x, from.y],
			[from.x + ((cx - from.x) * 2) / 3, from.y + ((cy - from.y) * 2) / 3],
			[to.x + ((cx - to.x) * 2) / 3, to.y + ((cy - to.y) * 2) / 3],
			[to.x, to.y]
		]
	};
}

/**
 * Skills and checkpoints fan around their path. Rule 3: every line inside is straight, from the
 * path (or the skill a fork splits from) through each line's skills, and from the last skill a
 * checkpoint requires, in teaching order (the main line, the checkpoints it gates, then each fork
 * and the checkpoints left), to the checkpoint.
 *
 * Those lines form a tree from the path node, and the fan lays it out in depth-first order, each
 * child in teaching order, so every line's items sit together and no line crosses another (#231).
 * A path with no child paths centers its fan on its direction. A path with child paths leaves a
 * corridor there for its links to them and puts its items either side, split where no line inside
 * would cross the corridor, as far round as the fan must reach on the side nearest the corridor.
 * When no split and step clears every rule in teaching order, the children are tried in other orders.
 */
function fanOut(path: SourcePath, pathNode: TreeNode, add: (node: TreeNode) => TreeNode, edges: TreeEdge[], childLinks: readonly TreeEdge[]) {
	const main = path.skills.filter((skill) => skill.line === 'main');
	const mainIds = new Set(main.map((skill) => skill.id));
	const gatedByMain = path.checkpoints.filter((checkpoint) => checkpoint.requires.every((id) => mainIds.has(id)));
	const skillTitle = new Map(path.skills.map((skill) => [skill.id, skill.title]));
	type Item = { kind: 'skill' | 'checkpoint'; id: string; title: string };
	const teaching: Item[] = [
		...main.map((skill) => ({ kind: 'skill' as const, id: skill.id, title: skill.title })),
		...gatedByMain.map((checkpoint) => ({ kind: 'checkpoint' as const, id: checkpoint.id, title: checkpoint.title })),
		...path.forks.flatMap((fork) => fork.skillIds.map((id) => ({ kind: 'skill' as const, id, title: skillTitle.get(id)! }))),
		...path.checkpoints
			.filter((checkpoint) => !gatedByMain.includes(checkpoint))
			.map((checkpoint) => ({ kind: 'checkpoint' as const, id: checkpoint.id, title: checkpoint.title }))
	];
	const lines = inPathLines(path, new Map(teaching.map((item, index) => [item.id, index])));
	const byId = new Map(teaching.map((item) => [item.id, item]));
	const teachingChildren = new Map<string | null, string[]>();
	for (const [from, to] of lines) teachingChildren.set(from, [...(teachingChildren.get(from) ?? []), to]);
	const n = teaching.length;

	// The corridor: the angles, from the path's direction, at which its child links cross the band
	// the fan sits in, widened so every item clears them by the line clearance.
	const reach = Math.max(0, ...teaching.map((item) => NODE_RADIUS[item.kind])) + LINE_CLEARANCE;
	const seen = childLinks.flatMap((edge) => anglesInBand(edge, pathNode, FAN_RADIUS - reach, FAN_RADIUS + reach));
	const widen = Math.asin(Math.min(1, reach / FAN_RADIUS));
	const corridor = childLinks.length > 0 ? ([Math.min(0, ...seen) - widen, Math.max(0, ...seen) + widen] as const) : null;

	type Fan = { items: Item[]; angles: number[]; slack: number; width: number };
	/** Every fan one depth-first order allows: one per split that no line inside crosses. */
	const fansFor = (children: ReadonlyMap<string | null, readonly string[]>): Fan[] => {
		const items: Item[] = [];
		const walk = (id: string | null) => {
			for (const child of children.get(id) ?? []) {
				items.push(byId.get(child)!);
				walk(child);
			}
		};
		walk(null);
		const rank = new Map(items.map((item, index) => [item.id, index]));
		// The path node is -1: at the fan's center, with its own radius.
		const ranked = lines.map(([from, to]) => [from === null ? -1 : rank.get(from)!, rank.get(to)!] as const);
		const radius = (k: number) => (k < 0 ? NODE_RADIUS.path : NODE_RADIUS[items[k].kind]);

		// Items before `split` run anticlockwise from the corridor, the rest clockwise. Without a
		// corridor the fan is centered.
		const anglesFor = (step: number, split: number) =>
			items.map((_, index) => {
				if (corridor === null) return (index - (n - 1) / 2) * step;
				return index < split ? corridor[0] - (split - 1 - index) * step : corridor[1] + (index - split) * step;
			});
		// How far the tightest rule is from failing, in world units (negative when one fails):
		// neighbors clear each other by 1, every line inside clears every node it does not end at
		// (the path node too) by the line clearance, and no item wraps round into the corridor.
		const slack = (angles: readonly number[]) => {
			const at = angles.map((angle) => polar(angle, FAN_RADIUS));
			const point = (k: number): Point => (k < 0 ? [0, 0] : at[k]);
			let worst = Infinity;
			for (let i = 0; i < n; i++) {
				for (let j = i + 1; j < n; j++) worst = Math.min(worst, Math.hypot(at[i][0] - at[j][0], at[i][1] - at[j][1]) - radius(i) - radius(j) - 1);
			}
			for (const [from, to] of ranked) {
				for (let k = -1; k < n; k++) {
					if (k !== from && k !== to) worst = Math.min(worst, distanceToSegment(point(k), point(from), point(to)) - radius(k) - LINE_CLEARANCE);
				}
			}
			if (corridor !== null) {
				const span = corridor[1] - corridor[0];
				for (const angle of angles) {
					const into = (((angle - corridor[0]) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
					if (into > 1e-9 && into < span - 1e-9) worst = Math.min(worst, -Math.min(into, span - into) * FAN_RADIUS);
				}
			}
			return worst;
		};
		// Spread the fan until every rule holds, or until it would go all the way round; then keep
		// the step that came closest.
		const spread = (split: number): Fan => {
			let best: Fan | null = null;
			for (let step = Math.min(FAN_MAX_STEP, FAN_SPREAD / Math.max(n, 1)); ; step += 0.01) {
				const angles = anglesFor(step, split);
				const fan = { items, angles, slack: slack(angles), width: Math.max(0, ...angles.map(Math.abs)) };
				if (best === null || fan.slack > best.slack) best = fan;
				if (fan.slack >= 0 || step * n >= 2 * Math.PI) return fan.slack >= 0 ? fan : best;
			}
		};
		// A split is open where no line inside joins an item before it to one after it.
		const open = (split: number) => ranked.every(([from, to]) => from < 0 || (from < split) === (to < split));
		if (corridor === null) return [spread(0)];
		return Array.from({ length: n + 1 }, (_, split) => split).filter(open).map(spread);
	};

	// The first depth-first order with a clear fan wins, each item's children in teaching order
	// first, and in it the fan that reaches least far round. If no order has a clear fan, the one
	// whose tightest rule fails by least is drawn, so the layout never throws.
	const better = (fan: Fan, than: Fan | null) => {
		if (than === null) return true;
		if ((fan.slack >= 0) !== (than.slack >= 0)) return fan.slack >= 0;
		return fan.slack >= 0 ? fan.width < than.width : fan.slack > than.slack;
	};
	let chosen: Fan | null = null;
	for (const children of siblingOrders(teachingChildren)) {
		for (const fan of fansFor(children)) if (better(fan, chosen)) chosen = fan;
		if (chosen!.slack >= 0) break;
	}
	const { items, angles } = chosen!;

	const keys = new Map<string | null, TreeNode>([[null, pathNode]]);
	angles.forEach((angle, index) => {
		const { kind, id, title } = items[index];
		const dir = pathNode.dir + angle;
		const [dx, dy] = polar(dir, FAN_RADIUS);
		const node = add({ key: keyOf(kind, id), kind, id, title, branchId: pathNode.branchId, pathId: path.id, x: pathNode.x + dx, y: pathNode.y + dy, dir, planned: pathNode.planned });
		keys.set(id, node);
	});
	for (const [fromId, toId] of lines) {
		const [a, b] = [keys.get(fromId)!, keys.get(toId)!];
		edges.push({ kind: 'inPath', from: a.key, to: b.key, points: [[a.x, a.y], [b.x, b.y]] });
	}
}

/**
 * The lines inside a path, as [from, to] ids (`null` is the path node): along the main line from
 * the path, along each fork from the skill it splits from (or the path), and from the last of the
 * path's own skills a checkpoint requires to the checkpoint.
 */
function inPathLines(path: SourcePath, rank: ReadonlyMap<string, number>): [string | null, string][] {
	const lines: [string | null, string][] = [];
	const chain = (ids: readonly string[], start: string | null) => {
		ids.reduce<string | null>((previous, id) => {
			lines.push([previous, id]);
			return id;
		}, start);
	};
	chain(
		path.skills.filter((skill) => skill.line === 'main').map((skill) => skill.id),
		null
	);
	for (const fork of path.forks) chain(fork.skillIds, fork.after);
	for (const checkpoint of path.checkpoints) {
		// `requires` also lists skills from prerequisite paths; only this path's are drawn here.
		const own = checkpoint.requires.filter((id) => rank.has(id));
		lines.push([own.sort((a, b) => rank.get(a)! - rank.get(b)!).at(-1) ?? null, checkpoint.id]);
	}
	return lines;
}

/**
 * Every way to order each item's children in a fan's depth-first walk, the teaching order first.
 * A path holds at most a handful of lines, so there are few.
 */
function* siblingOrders(children: ReadonlyMap<string | null, readonly string[]>): Generator<ReadonlyMap<string | null, readonly string[]>> {
	const parents = [...children.keys()].filter((id) => children.get(id)!.length > 1);
	const order = new Map(children);
	function* from(index: number): Generator<ReadonlyMap<string | null, readonly string[]>> {
		if (index === parents.length) {
			yield new Map(order);
			return;
		}
		for (const kids of permutations(children.get(parents[index])!)) {
			order.set(parents[index], kids);
			yield* from(index + 1);
		}
	}
	yield* from(0);
}

/** Every order of a list, the list as given first. */
function* permutations<T>(list: readonly T[]): Generator<T[]> {
	if (list.length <= 1) {
		yield [...list];
		return;
	}
	for (const [index, first] of list.entries()) {
		for (const rest of permutations([...list.slice(0, index), ...list.slice(index + 1)])) yield [first, ...rest];
	}
}

/** Where a cubic runs between two distances of a node, as angles from the node's direction. */
function anglesInBand(edge: TreeEdge, at: TreeNode, inner: number, outer: number): number[] {
	const [p0, p1, p2, p3] = edge.points as readonly [Point, Point, Point, Point];
	const out: number[] = [];
	for (let i = 0; i <= 200; i++) {
		const t = i / 200;
		const u = 1 - t;
		const [a, b, c, d] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
		const [x, y] = [a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0] - at.x, a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1] - at.y];
		const distance = Math.hypot(x, y);
		if (distance >= inner && distance <= outer) out.push(Math.atan2(Math.sin(Math.atan2(y, x) - at.dir), Math.cos(Math.atan2(y, x) - at.dir)));
	}
	return out;
}

function distanceToSegment([px, py]: Point, [ax, ay]: Point, [bx, by]: Point): number {
	const [dx, dy] = [bx - ax, by - ay];
	const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
	return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}
