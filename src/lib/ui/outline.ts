/**
 * The outline list (List view and search logs, 2026-11-25): branch, path and skill rows in
 * curriculum order, the keyboard and screen-reader alternative to the tree canvas. Pure: it turns
 * the projected tree (`projectCurriculum`) into rows, and rows plus a query into what is visible.
 * Nothing here is stored. Lock, available and passed come from the tree view, which derives them
 * from the attempt log.
 */

import { pathLocked as isPathLocked, type TreeView } from '#lib/domain/mastery.ts';
import { PLANNED_BRANCH } from './treeLayout';
import { checkpointNeeds, checkpointNodeState, examReviewHref, retestSkills, skillLessonHref, skillNodeState } from './nodeStates';

export type OutlineKind = 'branch' | 'path' | 'skill' | 'checkpoint';

export interface OutlineNode {
	/** `kind:id`, so a skill and a path never share a key. */
	key: string;
	kind: OutlineKind;
	id: string;
	title: string;
	branchId: string;
	/** `toggle` expands and collapses, `link` starts a lesson or an exam, `none` is inert (locked or planned). */
	action: 'toggle' | 'link' | 'none';
	/** Where a `link` row goes. */
	href: string | null;
	/** Read after the title by a screen reader. Empty for rows whose expanded state says enough. */
	status: string;
	/** A skill not yet mastered or a checkpoint not yet passed that the learner can act on now. */
	pending: boolean;
	children: readonly OutlineNode[];
}

interface PlannedSource {
	id: string;
	title: string;
	paths: readonly { id: string; title: string }[];
}

/** An inert row for roadmap material with no drills yet. */
function plannedRow(kind: 'branch' | 'path', id: string, title: string, branchId: string): OutlineNode {
	return { key: `${kind}:${id}`, kind, id, title, branchId, action: 'none', href: null, status: 'not written yet', pending: false, children: [] };
}

/**
 * The rows of the whole curriculum, in order. The roadmap's planned material comes last: the whole
 * planned branch while it has no curriculum file, then only the paths that file does not write yet.
 */
export function buildOutline(tree: TreeView, planned: PlannedSource = PLANNED_BRANCH): OutlineNode[] {
	const branches: OutlineNode[] = tree.branches.map((branch) => {
		const paths: OutlineNode[] = branch.paths.map((path) => {
			// A path whose prerequisite paths are not all cleared is locked, and so is everything in it.
			const pathLocked = isPathLocked(path);
			const retest = retestSkills(path);
			const skills = [...path.main, ...path.forks.flatMap((fork) => fork.skills)].map((skill): OutlineNode => {
				const href = skillLessonHref(skill);
				const locked = pathLocked || skill.lockedBy.length > 0;
				const open = !locked && href !== null;
				return {
					key: `skill:${skill.id}`,
					kind: 'skill',
					id: skill.id,
					title: skill.title,
					branchId: branch.id,
					action: open ? 'link' : 'none',
					href: open ? href : null,
					// Missed reads as missed here too, as on the tree and in the path sheet (#207).
					status: skillNodeState(skill, pathLocked, retest) === 'missed' ? 'missed' : locked ? 'locked' : skill.status.toLowerCase(),
					pending: open && skill.state !== 'mastered',
					children: []
				};
			});
			const checkpoints = path.checkpoints.map((checkpoint): OutlineNode => {
				// A checkpoint with no exam item at the learner's level cannot be sat. One failed today
				// leads to its review, since a retake counts only tomorrow (#207).
				const open = !pathLocked && checkpoint.state !== 'locked' && checkpoint.sitting > 0;
				const failed = checkpointNodeState(checkpoint, pathLocked) === 'failed';
				const all = path.main.length + path.forks.reduce((sum, fork) => sum + fork.skills.length, 0);
				// Sealed by skills on an open path: say what it still needs, as the path sheet's row does.
				const needs = !pathLocked && checkpoint.state === 'locked' && checkpoint.sitting > 0 ? checkpointNeeds(checkpoint) : null;
				return {
					key: `checkpoint:${checkpoint.id}`,
					kind: 'checkpoint',
					id: checkpoint.id,
					title: checkpoint.title,
					branchId: branch.id,
					action: open ? 'link' : 'none',
					href: failed ? examReviewHref(checkpoint.id, checkpoint.retest.length === all ? [] : checkpoint.retest) : open ? `/exam/${checkpoint.id}` : null,
					status: failed
						? 'checkpoint, failed, retake tomorrow'
						: `checkpoint, ${checkpoint.skipped && !pathLocked ? 'skipped' : checkpoint.state === 'locked' || !open ? 'locked' : checkpoint.state}${needs ? `, ${needs.toLowerCase()}` : ''}`,
					pending: open && checkpoint.state === 'available' && !failed,
					children: []
				};
			});
			return {
				key: `path:${path.id}`,
				kind: 'path',
				id: path.id,
				title: path.title,
				branchId: branch.id,
				action: pathLocked ? 'none' : 'toggle',
				href: null,
				status: pathLocked ? 'locked' : '',
				pending: false,
				children: [...skills, ...checkpoints]
			};
		});
		const written = new Set(branch.paths.map((path) => path.id));
		const unwritten = branch.id === planned.id ? planned.paths.filter((path) => !written.has(path.id)).map((path) => plannedRow('path', path.id, path.title, branch.id)) : [];
		return { key: `branch:${branch.id}`, kind: 'branch', id: branch.id, title: branch.title, branchId: branch.id, action: 'toggle', href: null, status: '', pending: false, children: [...paths, ...unwritten] };
	});
	if (!tree.branches.some((branch) => branch.id === planned.id)) branches.push(plannedRow('branch', planned.id, planned.title, planned.id));
	return branches;
}

/** The first row in curriculum order that the learner can act on and has not finished. */
export function nextStepKey(roots: readonly OutlineNode[]): string | null {
	for (const node of roots) {
		if (node.pending) return node.key;
		const inside = nextStepKey(node.children);
		if (inside) return inside;
	}
	return null;
}

/** The keys from a branch down to `key`, excluding `key`. Empty when it is not found. */
function ancestorsOf(roots: readonly OutlineNode[], key: string, trail: string[] = []): string[] {
	for (const node of roots) {
		if (node.key === key) return trail;
		const found = ancestorsOf(node.children, key, [...trail, node.key]);
		if (found.length > 0) return found;
	}
	return [];
}

export interface OutlineItem {
	node: OutlineNode;
	/** Null for a row that does not expand. */
	expanded: boolean | null;
	/** The row holding the learner's next step, highlighted only while no query is active. */
	next: boolean;
	/** The matched part of the title, as `[start, end)`. */
	match: readonly [number, number] | null;
	children: readonly OutlineItem[];
}

export interface OutlineState {
	query: string;
	nextKey: string | null;
	/** Rows the learner flipped from their default. Clear it when the query changes. */
	toggled: ReadonlySet<string>;
}

/** The query as it matches: trimmed, so a blank query is no query. */
export function searchTerm(query: string): string {
	return query.trim();
}

function matchAt(node: OutlineNode, term: string): readonly [number, number] | null {
	// Branch titles are not searched: a branch shows only as the ancestor of a match.
	if (node.kind === 'branch') return null;
	const start = node.title.toLowerCase().indexOf(term.toLowerCase());
	return start < 0 ? null : [start, start + term.length];
}

/**
 * What the list shows. With no query, only the branch and path holding the next step are open.
 * With a query, the matching rows and their ancestors are kept and every ancestor is open; a
 * matching path with no matching skill is shown closed, and opening it shows its own rows.
 * `toggled` flips a row from its default either way.
 */
export function visibleOutline(roots: readonly OutlineNode[], state: OutlineState): OutlineItem[] {
	const term = searchTerm(state.query);
	const searching = term !== '';
	const openByDefault = new Set(!searching && state.nextKey ? ancestorsOf(roots, state.nextKey) : []);

	function project(node: OutlineNode, matching: boolean): OutlineItem | null {
		const match = matching ? matchAt(node, term) : null;
		const kept = matching ? node.children.map((child) => project(child, true)).filter((item) => item !== null) : [];
		if (matching && !match && kept.length === 0) return null;
		const expandable = node.action === 'toggle';
		const byDefault = matching ? kept.length > 0 : openByDefault.has(node.key);
		const expanded = expandable ? byDefault !== state.toggled.has(node.key) : null;
		// A locked path is no control, but a search shows its matching rows under it, as it does under any ancestor.
		const shown = expandable ? expanded : kept.length > 0;
		const children = !shown ? [] : kept.length > 0 ? kept : node.children.map((child) => project(child, false)!);
		return { node, expanded, next: !searching && node.key === state.nextKey, match, children };
	}

	return roots.map((node) => project(node, searching)).filter((item) => item !== null);
}

/** Every match in the result, for the no-match line and the count a screen reader hears. */
export function matchCount(items: readonly OutlineItem[]): number {
	return items.reduce((sum, item) => sum + (item.match ? 1 : 0) + matchCount(item.children), 0);
}
