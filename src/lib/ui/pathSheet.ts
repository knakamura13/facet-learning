/**
 * What the path sheet (phone) and card (desktop, landscape) show for an open path (#207, Tree home
 * log text 9737): one row per skill and checkpoint, which row is highlighted (the tree's selection
 * ring marks the same item), and the one primary button, which is never disabled. Pure and tested.
 *
 * In order, the first that applies:
 * - Locked path (E): rows dimmed with locks, nothing highlighted, one 'Needs <path>' line, and
 *   Continue opens the prerequisite's next step. The tree opens the prerequisite instead.
 * - Checkpoint failed today (state 3), including a sitting left partway (#218): the x diamond with
 *   'Retake tomorrow'; the skills its missed drills test show '!', the first highlighted; Review.
 * - Missed skill (state 1): '!' on the row, the first missed row highlighted; Review.
 * - Checkpoint ready (state 2): the flag diamond highlighted; Take exam.
 * - Otherwise the next skill not yet mastered is highlighted: Start when the path has no progress,
 *   Continue after. A skippable primer (`skill.skippable`, open) offers 'I know this' beside Start, and
 *   so does an unstarted path the curriculum marks skippable as a whole (#152, #210, Tree home log
 *   text 9737).
 * - Path finished (state 4), skipped paths included: nothing highlighted; Practice opens mixed
 *   practice for the path.
 * - Nothing left on the path but an exam sealed by skills (often on another path): nothing
 *   highlighted; the first remaining skill's Review when it is missed, else Continue to its lesson.
 *
 * A checkpoint sealed by skills reads 'Needs N more: <first remaining skill>', in requirement order.
 *
 * Tapping a row selects it instead: it is highlighted, the ring moves to it, and the button acts
 * on it. Locked rows are not selectable. A skipped row stays selectable, and Start opens its lesson:
 * that is the whole undo, since an attempt after the skip lets the log decide (mastery.ts).
 */
import type { CheckpointView, PathView, SkillView, TreeView } from '$lib/domain/mastery';
import type { SkipTarget } from '$lib/storage/types';
import type { CheckpointState, NodeState } from './glyphs';
import { checkpointNodeState, examReviewHref, retestSkills, skillLessonHref, skillNodeState } from './nodeStates';

export type PrimaryLabel = 'Start' | 'Continue' | 'Review' | 'Take exam' | 'Practice';

export interface SheetRow {
	kind: 'skill' | 'checkpoint';
	id: string;
	/** `skill:<id>` or `checkpoint:<id>`, as on the tree. */
	key: string;
	title: string;
	state: NodeState | CheckpointState;
	/** A blocked row's one line, such as 'Needs Hash lookups'; 'Retake tomorrow' on a failed checkpoint. */
	line: string | null;
	highlighted: boolean;
	/** Whether tapping the row selects it. */
	selectable: boolean;
}

export interface PathSheet {
	pathId: string;
	branchId: string;
	title: string;
	/** The prerequisite a locked path waits on, named in its branch hue. */
	needs: { pathId: string; title: string; branchId: string } | null;
	/**
	 * The path the tree opens: this one, or for a locked path the first unlocked path down its chain
	 * of prerequisites (a locked path never opens on the tree).
	 */
	opens: string;
	rows: SheetRow[];
	primary: { label: PrimaryLabel; href: string };
	/** The tree's selection ring, by node key; `null` on a finished path. */
	ring: string | null;
	/**
	 * What 'I know this' skips (#210): the primer skill the primary button starts, or the whole path.
	 * Null when the footer keeps its one button.
	 */
	skip: SkipTarget | null;
}

const skillsOf = (path: PathView): SkillView[] => [...path.main, ...path.forks.flatMap((fork) => fork.skills)];

const reviewSkillHref = (skill: SkillView) => `/review?skill=${skill.id}`;
const examHref = (checkpoint: CheckpointView) => `/exam/${checkpoint.id}`;
/** The failed sitting's review, without a skill list when it retests the whole path (as the exam's result screen links it). */
const retestHref = (checkpoint: CheckpointView, path: PathView) =>
	examReviewHref(checkpoint.id, checkpoint.retest.length === skillsOf(path).length ? [] : checkpoint.retest);
/** Mixed practice for a path (#216). */
export const practiceHref = (pathId: string) => `/practice?path=${pathId}`;
/** Practice across a branch's skills (#216), from the branch bar or card (#208). */
export const branchPracticeHref = (branchId: string) => `/practice?branch=${branchId}`;

/** A checkpoint that cannot be sat at this level counts as passed (mastery.ts). */
const passed = (checkpoint: CheckpointView) => checkpoint.state === 'passed' || checkpoint.sitting === 0;

function findPath(view: TreeView, pathId: string): { path: PathView; branchId: string } | null {
	for (const branch of view.branches) {
		const path = branch.paths.find((one) => one.id === pathId);
		if (path) return { path, branchId: branch.id };
	}
	return null;
}

/** A checkpoint sealed by skills says what it still needs: the first in requirement order. */
function needsLine(checkpoint: CheckpointView): string | null {
	const first = checkpoint.remaining[0];
	return first ? `Needs ${checkpoint.remaining.length} more: ${first.title}` : null;
}

/**
 * Where a sealed exam's first remaining skill is worked, wherever it lives: Review when it is
 * missed, else Continue to its lesson. Null when that skill is locked or has no lesson.
 */
function remainingAction(view: TreeView, skillId: string): { label: PrimaryLabel; href: string } | null {
	for (const branch of view.branches) {
		for (const path of branch.paths) {
			const skill = skillsOf(path).find((one) => one.id === skillId);
			if (!skill) continue;
			const pathLocked = path.after.some((prerequisite) => !prerequisite.cleared);
			const state = skillNodeState(skill, pathLocked, retestSkills(path));
			if (state === 'locked') return null;
			if (state === 'missed') return { label: 'Review', href: reviewSkillHref(skill) };
			const href = skillLessonHref(skill);
			return href ? { label: 'Continue', href } : null;
		}
	}
	return null;
}

/** What the primary button does for a row. */
function actionFor(row: SheetRow, path: PathView, started: boolean): { label: PrimaryLabel; href: string } | null {
	if (row.kind === 'checkpoint') {
		const checkpoint = path.checkpoints.find((one) => one.id === row.id)!;
		if (row.state === 'failed') return { label: 'Review', href: retestHref(checkpoint, path) };
		// A skipped checkpoint with no exam item at this level cannot be sat, so there is nothing to start.
		if (row.state === 'available' || (row.state === 'skipped' && checkpoint.sitting > 0)) return { label: 'Take exam', href: examHref(checkpoint) };
		return null;
	}
	const skill = skillsOf(path).find((one) => one.id === row.id)!;
	if (row.state === 'missed') {
		const failed = path.checkpoints.find((one) => one.failedToday && one.retest.includes(skill.id));
		return { label: 'Review', href: failed ? retestHref(failed, path) : reviewSkillHref(skill) };
	}
	const href = skillLessonHref(skill);
	if (!href || row.state === 'locked') return null;
	// A skipped skill was never started, so its lesson starts it, whatever the path has done.
	return { label: started && row.state !== 'skipped' ? 'Continue' : 'Start', href };
}

/**
 * The sheet for `pathId`, or null when the view has no such path. `selected` is a row the learner
 * tapped (a node key); it wins over the default highlight when it can act.
 */
export function pathSheet(view: TreeView, pathId: string, selected: string | null = null): PathSheet | null {
	const found = findPath(view, pathId);
	if (!found) return null;
	const { path, branchId } = found;
	const skills = skillsOf(path);
	const blocker = path.after.find((prerequisite) => !prerequisite.cleared) ?? null;
	const locked = blocker !== null;
	const retest = retestSkills(path);
	// Progress is a started skill or a passed exam; a checkpoint that cannot be sat is not progress.
	const started = skills.some((skill) => skill.state !== 'unexplored') || path.checkpoints.some((checkpoint) => checkpoint.state === 'passed');

	const rows: SheetRow[] = [
		...skills.map((skill): SheetRow => {
			const state = skillNodeState(skill, locked, retest);
			const blockedBy = !locked && skill.lockedBy[0] ? `Needs ${skill.lockedBy[0].title}` : null;
			return { kind: 'skill', id: skill.id, key: `skill:${skill.id}`, title: skill.title, state, line: blockedBy, highlighted: false, selectable: state !== 'locked' };
		}),
		...path.checkpoints.map((checkpoint): SheetRow => {
			const state = checkpointNodeState(checkpoint, locked);
			return {
				kind: 'checkpoint',
				id: checkpoint.id,
				key: `checkpoint:${checkpoint.id}`,
				title: checkpoint.title,
				state,
				line: state === 'failed' ? 'Retake tomorrow' : state === 'sealed' ? needsLine(checkpoint) : null,
				highlighted: false,
				selectable: state === 'available' || state === 'failed' || (state === 'skipped' && checkpoint.sitting > 0)
			};
		})
	];

	if (locked) {
		const prerequisite = pathSheet(view, blocker.id);
		const branch = findPath(view, blocker.id)?.branchId ?? branchId;
		return {
			pathId,
			branchId,
			title: path.title,
			needs: { pathId: blocker.id, title: blocker.title, branchId: branch },
			opens: prerequisite?.opens ?? blocker.id,
			rows,
			// Continue opens the prerequisite's next step; the tree rings it there.
			primary: { label: 'Continue', href: prerequisite?.primary.href ?? practiceHref(blocker.id) },
			ring: prerequisite?.ring ?? null,
			skip: null
		};
	}

	const failedRow = rows.find((row) => row.kind === 'checkpoint' && row.state === 'failed');
	const pick = (row: SheetRow | undefined) => (row && actionFor(row, path, started) ? row : undefined);
	const chosen =
		pick(rows.find((row) => row.key === selected && row.selectable)) ??
		pick(failedRow && (rows.find((row) => row.state === 'missed' && retest.has(row.id)) ?? failedRow)) ??
		pick(rows.find((row) => row.kind === 'skill' && row.state === 'missed')) ??
		pick(rows.find((row) => row.kind === 'checkpoint' && row.state === 'available')) ??
		pick(rows.find((row) => row.kind === 'skill' && (row.state === 'open' || row.state === 'practicing')));

	if (!chosen) {
		// Nothing left to do on this path, but its exam still waits on a skill (often on another path):
		// lead there instead of to Practice.
		const sealed = path.checkpoints.find((checkpoint) => checkpointNodeState(checkpoint, false) === 'sealed' && checkpoint.remaining.length > 0);
		const primary = (sealed && remainingAction(view, sealed.remaining[0]!.id)) ?? { label: 'Practice' as const, href: practiceHref(pathId) };
		return { pathId, branchId, title: path.title, needs: null, opens: pathId, rows, primary, ring: null, skip: null };
	}
	chosen.highlighted = true;
	const primary = actionFor(chosen, path, started)!;
	const chosenSkill = chosen.kind === 'skill' ? skills.find((skill) => skill.id === chosen.id) : undefined;
	const skip: SkipTarget | null =
		chosenSkill?.skippable && chosen.state === 'open'
			? { kind: 'skill', id: chosenSkill.id }
			: path.skippable && !started && primary.label === 'Start'
				? { kind: 'path', id: path.id }
				: null;
	return {
		pathId,
		branchId,
		title: path.title,
		needs: null,
		opens: pathId,
		rows,
		primary,
		ring: chosen.key,
		skip
	};
}
