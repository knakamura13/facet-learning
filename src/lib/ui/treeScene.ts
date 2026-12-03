/**
 * What the tree draws (#206), from the layout and the learner's progress: each node's status glyph,
 * glow, due ring and dimming, each edge's color, and the radar's values. Pure, so the rules are
 * tested here and the canvas only paints what comes back.
 *
 * Rules from the approved home frames (26329, 26649, 37562, 38714) and the Tree home log (text 9737):
 * - At the whole tree, branches and paths are drawn; a path's skills and checkpoint are drawn only
 *   while that path is open.
 * - An edge takes the state of the node it leads to: done 80% branch hue, started or open 45%,
 *   missed Shade at 80%, locked Twilight. A trunk is 2px and lit at 80% once its branch has any
 *   progress; every other edge is 1.5px. The planned branch is dashed 4/5 at 45%.
 * - Branches with progress, and started, done or missed paths and skills, glow in their hue. A skipped
 *   skill, checkpoint or path (#210) is outlined with a check, does not glow, and its edge lights like a
 *   done node's.
 * - A path with review cards due gets a ring in its hue at 55%, 3px outside the node. A missed node
 *   gets none: the '!' already says it is due. Rose is never used for due.
 * - With a path open, everything outside it dims to 30%, with its edges, as the label rules for an
 *   open path assume (#205). The open path's links to its own child paths therefore draw dimmed,
 *   under its skills (Kyle, 2026-11-30; spike #231).
 * - Prerequisites that are not a path's parent are dashed and drawn only for the open or hovered
 *   path, never dimmed: they are the lines the learner asked to see.
 * - The radar has one corner per branch with lessons: the share of its skills mastered.
 * - Peek (Kyle, 2026-12-01): a path the pointer rests on, with no path open, shows a ghost of its
 *   skills and checkpoint at `PEEK_ALPHA`. Ghosts are never labeled.
 */
import { pathLocked, type PathView, type SkillView, type TreeView } from '#lib/domain/mastery.ts';
import { statusLabel, type CheckpointState, type NodeState } from './glyphs';
import { checkpointNodeState, retestSkills, skillNodeState } from './nodeStates';
import { branchColor } from './palette';
import { ROLE } from './tokens';
import type { TreeEdge, TreeLayout, TreeNode } from './treeLayout';

export type SceneState = NodeState | CheckpointState;

export interface SceneNode {
	node: TreeNode;
	state: SceneState;
	/** Review cards due under it: drawn as the due ring on a path. */
	due: number;
	glow: boolean;
	/** Drawn at 30% and never labeled. */
	dimmed: boolean;
	/** The opacity of the layer it is drawn in, when not the home's 30% or full: the result screens' three levels (#220). */
	opacity?: number;
	/** Drawn at least this large, in px: a reviewed skill on the whole tree is drawn at its path's size (frame 42184). */
	minRadius?: number;
	/** The words a screen reader hears: title, status, and cards due. */
	label: string;
}

export interface SceneEdge {
	edge: TreeEdge;
	color: string;
	alpha: number;
	width: number;
	dash: readonly [number, number] | null;
	dimmed: boolean;
	/** As on a node. */
	opacity?: number;
}

export interface RadarAxis {
	branchId: string;
	/** The branch's trunk direction, in radians. */
	angle: number;
	/** Share of the branch's skills mastered, 0 to 1. */
	value: number;
	color: string;
}

export interface TreeScene {
	/** Every drawn node, in layout order. */
	nodes: readonly SceneNode[];
	byKey: ReadonlyMap<string, SceneNode>;
	/** Every drawn edge, in layout order. */
	edges: readonly SceneEdge[];
	radar: readonly RadarAxis[];
	/** The node the open path's highlighted row names, ringed on the tree. */
	ring: string | null;
	/** Trunks run from the radar's center, as on the result screens (#220), instead of its 100% ring. */
	trunkFromCenter?: boolean;
}

/** Lit, partly lit, and the planned branch's dashed edges (frame 26329). */
export const EDGE_ALPHA = { done: 0.8, started: 0.45, missed: 0.8 } as const;
export const TRUNK_WIDTH = 2;
export const EDGE_WIDTH = 1.5;
export const PLANNED_DASH = [4, 5] as const;
export const DIM_ALPHA = 0.3;
/** A peeked path's ghost fan. */
export const PEEK_ALPHA = 0.65;

const DONE = new Set<SceneState>(['mastered', 'passed', 'skipped']);
const STARTED = new Set<SceneState>(['practicing', 'open', 'available']);
const MISSED = new Set<SceneState>(['missed', 'failed']);
const GLOWS = new Set<SceneState>(['practicing', 'mastered', 'missed', 'failed', 'passed']);

const pathSkills = (path: PathView): SkillView[] => [...path.main, ...path.forks.flatMap((fork) => fork.skills)];

/** A path stays locked until every checkpoint of each path in its `after` list is passed. */
function pathState(path: PathView): NodeState {
	if (pathLocked(path)) return 'locked';
	const skills = pathSkills(path);
	// Needs attention: a sitting failed today, or a missed skill (the sheet's states 3 and 1).
	if (path.checkpoints.some((checkpoint) => checkpoint.failedToday)) return 'failed';
	if (skills.some((skill) => skill.missed)) return 'missed';
	// Everything skipped (#210): the node is outlined with a check and does not glow.
	if (path.skipped) return 'skipped';
	// A checkpoint with no exam drill at this level cannot be sat, so it counts as passed (as in mastery.ts).
	const passed = path.checkpoints.every((checkpoint) => checkpoint.state === 'passed' || checkpoint.sitting === 0);
	if (skills.length > 0 && skills.every((skill) => skill.state === 'mastered') && passed) {
		return 'mastered';
	}
	if (skills.some((skill) => skill.state !== 'unexplored') || path.checkpoints.some((checkpoint) => checkpoint.state === 'passed')) return 'practicing';
	return 'open';
}

function edgeStyle(edge: TreeEdge, to: SceneNode, from: SceneNode | undefined, branchStarted: boolean): Omit<SceneEdge, 'edge' | 'dimmed'> {
	const width = edge.kind === 'trunk' ? TRUNK_WIDTH : EDGE_WIDTH;
	const hue = branchColor(to.node.branchId);
	if (to.node.planned) return { color: hue, alpha: EDGE_ALPHA.started, width, dash: PLANNED_DASH };
	if (edge.kind === 'prerequisite') return { color: branchColor(from?.node.branchId ?? to.node.branchId), alpha: EDGE_ALPHA.done, width, dash: PLANNED_DASH };
	if (edge.kind === 'trunk') return { color: hue, alpha: branchStarted ? EDGE_ALPHA.done : EDGE_ALPHA.started, width, dash: null };
	if (DONE.has(to.state)) return { color: hue, alpha: EDGE_ALPHA.done, width, dash: null };
	if (MISSED.has(to.state)) return { color: ROLE['border-strong'], alpha: EDGE_ALPHA.missed, width, dash: null };
	if (STARTED.has(to.state)) return { color: hue, alpha: EDGE_ALPHA.started, width, dash: null };
	return { color: ROLE['border-default'], alpha: 1, width, dash: null };
}

function describe(node: TreeNode, state: SceneState, due: number): string {
	const parts = [node.title, statusLabel(node.kind, state)];
	if (due > 0) parts.push(`${due} to review`);
	return parts.join(', ');
}

/**
 * The scene for a layout and the learner's tree. `open` is the open path's id, `hover` a path the
 * pointer rests on (desktop), whose prerequisites show as well. `focus.show` names skills and
 * checkpoints drawn besides the open path's, as a whole-tree result screen draws the ones a session touched.
 * `focus.peek` is a path whose skills and checkpoints are drawn as a ghost (no path open).
 */
export function treeScene(
	layout: TreeLayout,
	view: TreeView,
	open: string | null = null,
	hover: string | null = null,
	focus: { also?: string | null; ring?: string | null; show?: ReadonlySet<string>; peek?: string | null } = {}
): TreeScene {
	const peek = open === null ? (focus.peek ?? null) : null;
	const ghost = (node: TreeNode | undefined) => peek !== null && node !== undefined && node.pathId === peek && node.kind !== 'path';
	// A locked path opens its prerequisite instead (E): the locked path stays one bright node,
	// joined to the prerequisite by its route edge, and everything else dims.
	const also = focus.also ? `path:${focus.also}` : null;
	const started = new Set<string>();
	const states = new Map<string, { state: SceneState; due: number }>();

	for (const branch of view.branches) {
		for (const path of branch.paths) {
			const state = pathState(path);
			const locked = state === 'locked';
			const skills = pathSkills(path);
			if (state !== 'open' && state !== 'locked') started.add(branch.id);
			states.set(`path:${path.id}`, { state, due: skills.reduce((sum, skill) => sum + skill.due, 0) });
			const retest = retestSkills(path);
			for (const skill of skills) states.set(`skill:${skill.id}`, { state: skillNodeState(skill, locked, retest), due: skill.due });
			for (const checkpoint of path.checkpoints) states.set(`checkpoint:${checkpoint.id}`, { state: checkpointNodeState(checkpoint, locked), due: 0 });
		}
		const all = branch.paths.map((path) => states.get(`path:${path.id}`)!.state);
		states.set(`branch:${branch.id}`, {
			state: all.length > 0 && all.every((state) => state === 'mastered' || state === 'skipped') ? 'mastered' : started.has(branch.id) ? 'practicing' : 'open',
			due: 0
		});
	}

	const shown = (node: TreeNode) =>
		node.kind === 'branch' || node.kind === 'path' || (open !== null && node.pathId === open) || (focus.show?.has(node.key) ?? false) || ghost(node);
	const nodes: SceneNode[] = [];
	for (const node of layout.nodes) {
		if (!shown(node)) continue;
		const known = states.get(node.key);
		const state: SceneState = node.planned ? 'planned' : (known?.state ?? 'open');
		const due = known?.due ?? 0;
		const dimmed = open !== null && node.pathId !== open && node.key !== also;
		const glow = node.kind === 'branch' ? started.has(node.id) : GLOWS.has(state);
		nodes.push({ node, state, due: MISSED.has(state) ? 0 : due, glow, dimmed, label: describe(node, state, due), ...(ghost(node) ? { opacity: PEEK_ALPHA } : {}) });
	}
	const byKey = new Map(nodes.map((node) => [node.node.key, node]));

	const highlighted = new Set([open, hover].filter((id): id is string => id !== null).map((id) => `path:${id}`));
	const edges: SceneEdge[] = [];
	for (const edge of layout.edges) {
		const to = byKey.get(edge.to);
		const from = byKey.get(edge.from);
		if (!to || (edge.kind !== 'trunk' && !from)) continue;
		if (edge.kind === 'prerequisite' && !highlighted.has(edge.to)) continue;
		const style = edgeStyle(edge, to, from, started.has(to.node.branchId));
		const route = also !== null && open !== null && [edge.from, edge.to].includes(also) && [edge.from, edge.to].includes(`path:${open}`);
		const dimmed = !route && edge.kind !== 'prerequisite' && (to.dimmed || (from?.dimmed ?? false));
		edges.push({ edge, ...style, dimmed, ...(ghost(to.node) ? { opacity: PEEK_ALPHA } : {}) });
	}

	// Branches with no lessons yet are left out of the radar.
	const radar: RadarAxis[] = view.branches.flatMap((branch) => {
		const skills = branch.paths.flatMap(pathSkills);
		const node = layout.byKey.get(`branch:${branch.id}`);
		if (skills.length === 0 || !node) return [];
		return [{ branchId: branch.id, angle: node.dir, value: skills.filter((skill) => skill.state === 'mastered').length / skills.length, color: branchColor(branch.id) }];
	});

	const ring = focus.ring && byKey.has(focus.ring) ? focus.ring : null;
	return { nodes, byKey, edges, radar, ring };
}
