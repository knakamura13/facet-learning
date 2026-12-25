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
 * - Otherwise the next skill whose lesson still has a question to answer is highlighted: Start when the
 *   path has no progress, Continue after, also when some of its cards are due, and Review when it owes
 *   a miss put right on the day it was made (`owedQuestions`). A skippable primer (`skill.skippable`, open) offers 'I know this' beside Start, and so does an
 *   unstarted path the curriculum marks skippable as a whole (#152, #210, Tree home log text 9737).
 * - Every lesson on the path finished, yet a skill not mastered: the first with cards due, and Review.
 *   With nothing due, nothing is highlighted, the path says 'More in Review tomorrow' (or the day it
 *   is), and the button is Practice.
 * - Path finished (state 4), skipped paths included: nothing highlighted; Practice opens mixed
 *   practice for the path.
 * - Nothing left on the path but an exam sealed by skills (often on another path): nothing
 *   highlighted; the Review or lesson of the first remaining skill that does not only wait for a later
 *   day's Review.
 *
 * A checkpoint sealed by skills reads 'Needs N more: <first remaining skill>', in requirement order, or
 * 'More in Review tomorrow' once each of them only waits for that. A waiting skill no such checkpoint
 * speaks for says it on its own row. A ready checkpoint states what passing takes.
 *
 * Tapping a row selects it instead: it is highlighted, the ring moves to it, and the button acts
 * on it. Locked rows are not selectable. A skipped row stays selectable, and Start opens its lesson:
 * that is the whole undo, since an attempt after the skip lets the log decide (mastery.ts).
 */
import type { CheckpointView, PathView, SkillView, TreeView } from '#lib/domain/mastery.ts';
import type { SkipTarget } from '#lib/storage/types.ts';
import type { CheckpointState, NodeState } from './glyphs';
import { checkpointNeeds, checkpointNodeState, practiceHref, retestHref, retestSkills, reviewLine, skillNodeState, skillStep, skillsOf, waitsForReview } from './nodeStates';

export type PrimaryLabel = 'Start' | 'Continue' | 'Review' | 'Take exam' | 'Practice';

export interface Primary {
	label: PrimaryLabel;
	href: string;
	/** What passing takes, when the button opens an exam on another path: no row here says it. */
	rule?: string;
}

export interface SheetRow {
	kind: 'skill' | 'checkpoint';
	id: string;
	/** `skill:<id>` or `checkpoint:<id>`, as on the tree. */
	key: string;
	title: string;
	state: NodeState | CheckpointState;
	/** The row's one line: what blocks it, such as 'Needs Hash lookups', or when it goes on, such as 'Retake tomorrow'. */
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
	primary: Primary;
	/** The tree's selection ring, by node key; `null` when no row is highlighted. */
	ring: string | null;
	/**
	 * What 'I know this' skips (#210): the primer skill the primary button starts, or the whole path.
	 * Null when the footer keeps its one button.
	 */
	skip: SkipTarget | null;
}

const examHref = (checkpoint: CheckpointView) => `/exam/${checkpoint.id}`;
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

/** What the button of another path's sheet opens, with the rule its exam row states there. */
function primaryOf(sheet: PathSheet): Primary {
	const rule = sheet.primary.label === 'Take exam' ? sheet.rows.find((row) => row.highlighted)?.line : null;
	return rule ? { ...sheet.primary, rule } : sheet.primary;
}

/**
 * Where a sealed exam's remaining skill is worked, wherever it lives: whatever that skill's own
 * path sheet offers with the skill selected (Review, a retest after a failed sitting, Start or
 * Continue, or Continue toward a prerequisite when its path is locked). Null when that sheet has
 * nothing but Practice. The nested sheet does not follow its own sealed exams, so two paths whose
 * exams wait on each other cannot recurse.
 */
function remainingAction(view: TreeView, skillId: string): Primary | null {
	const owner = view.branches.flatMap((branch) => branch.paths).find((path) => skillsOf(path).some((skill) => skill.id === skillId));
	if (!owner) return null;
	const sheet = pathSheet(view, owner.id, `skill:${skillId}`, false);
	return sheet && sheet.primary.label !== 'Practice' ? primaryOf(sheet) : null;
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
	if (row.state === 'locked') return null;
	const step = skillStep(skill, path, row.state === 'missed');
	if (step?.kind === 'review') return { label: 'Review', href: step.href };
	if (step?.kind === 'practice') return { label: 'Practice', href: step.href };
	// A skipped skill was never started, so its lesson starts it, whatever the path has done.
	return step && { label: started && row.state !== 'skipped' ? 'Continue' : 'Start', href: step.href };
}

/**
 * The sheet for `pathId`, or null when the view has no such path. `selected` is a row the learner
 * tapped (a node key); it wins over the default highlight when it can act.
 */
export function pathSheet(view: TreeView, pathId: string, selected: string | null = null, followSealed = true): PathSheet | null {
	const found = findPath(view, pathId);
	if (!found) return null;
	const { path, branchId } = found;
	const skills = skillsOf(path);
	const blocker = path.after.find((prerequisite) => !prerequisite.cleared) ?? null;
	const locked = blocker !== null;
	const retest = retestSkills(path);
	// Progress is a started skill or a passed exam; a checkpoint that cannot be sat is not progress.
	const started = skills.some((skill) => skill.state !== 'unexplored') || path.checkpoints.some((checkpoint) => checkpoint.state === 'passed');

	// The waiting skills an exam's own line speaks for, so the path says it once.
	const spokenFor = new Set(
		path.checkpoints
			.filter((checkpoint) => checkpointNodeState(checkpoint, locked) === 'sealed' && checkpoint.remaining.every(waitsForReview))
			.flatMap((checkpoint) => checkpoint.remaining.map((skill) => skill.id))
	);

	const rows: SheetRow[] = [
		...skills.map((skill): SheetRow => {
			const state = skillNodeState(skill, locked, retest);
			const blockedBy = !locked && skill.lockedBy[0] ? `Needs ${skill.lockedBy[0].title}` : null;
			const waits = state === 'practicing' && waitsForReview(skill) && !spokenFor.has(skill.id) ? reviewLine(skill.reviewIn!) : null;
			return { kind: 'skill', id: skill.id, key: `skill:${skill.id}`, title: skill.title, state, line: blockedBy ?? waits, highlighted: false, selectable: state !== 'locked' };
		}),
		...path.checkpoints.map((checkpoint): SheetRow => {
			const state = checkpointNodeState(checkpoint, locked);
			return {
				kind: 'checkpoint',
				id: checkpoint.id,
				key: `checkpoint:${checkpoint.id}`,
				title: checkpoint.title,
				state,
				line: state === 'failed' ? 'Retake tomorrow' : state === 'sealed' ? checkpointNeeds(checkpoint) : state === 'available' ? checkpoint.rule : null,
				highlighted: false,
				selectable: state === 'available' || state === 'failed' || (state === 'skipped' && checkpoint.sitting > 0)
			};
		})
	];

	if (locked) {
		const prerequisite = pathSheet(view, blocker.id);
		const onward = prerequisite ? primaryOf(prerequisite) : { label: 'Practice' as const, href: practiceHref(blocker.id) };
		const branch = findPath(view, blocker.id)?.branchId ?? branchId;
		return {
			pathId,
			branchId,
			title: path.title,
			needs: { pathId: blocker.id, title: blocker.title, branchId: branch },
			opens: prerequisite?.opens ?? blocker.id,
			rows,
			// Continue opens the prerequisite's next step; the tree rings it there. Practice is no step on, so it keeps its name.
			primary: { ...onward, label: onward.label === 'Practice' ? 'Practice' : 'Continue' },
			ring: prerequisite?.ring ?? null,
			skip: null
		};
	}

	const failedRow = rows.find((row) => row.kind === 'checkpoint' && row.state === 'failed');
	const skillOf = (row: SheetRow) => skills.find((skill) => skill.id === row.id)!;
	const next = rows.filter((row) => row.kind === 'skill' && (row.state === 'open' || row.state === 'practicing'));
	const pick = (row: SheetRow | undefined) => (row && actionFor(row, path, started) ? row : undefined);
	const chosen =
		pick(rows.find((row) => row.key === selected && row.selectable)) ??
		pick(failedRow && (rows.find((row) => row.state === 'missed' && retest.has(row.id)) ?? failedRow)) ??
		pick(rows.find((row) => row.kind === 'skill' && row.state === 'missed')) ??
		pick(rows.find((row) => row.kind === 'checkpoint' && row.state === 'available')) ??
		pick(next.find((row) => skillOf(row).reviewIn === null || skillOf(row).owed)) ??
		pick(next.find((row) => skillOf(row).reviewIn === 0));

	if (!chosen) {
		// Nothing left to do on this path, but its exam still waits on a skill (often on another path):
		// lead there instead of to Practice.
		const sealed = followSealed ? path.checkpoints.find((checkpoint) => checkpointNodeState(checkpoint, false) === 'sealed' && checkpoint.remaining.length > 0) : undefined;
		const remaining = sealed?.remaining.find((skill) => !waitsForReview(skill));
		const primary = (remaining && remainingAction(view, remaining.id)) ?? { label: 'Practice' as const, href: practiceHref(pathId) };
		return { pathId, branchId, title: path.title, needs: null, opens: pathId, rows, primary, ring: null, skip: null };
	}
	chosen.highlighted = true;
	const primary = actionFor(chosen, path, started)!;
	// A skipped exam says what passing takes only once its row is the one the button opens.
	if (primary.label === 'Take exam') chosen.line = path.checkpoints.find((checkpoint) => checkpoint.id === chosen.id)!.rule;
	const chosenSkill = chosen.kind === 'skill' ? skillOf(chosen) : undefined;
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
