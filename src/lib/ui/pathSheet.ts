/**
 * What the path sheet (phone) and card (desktop, landscape) show for an open path (#207, Tree home
 * log text 9737): one row per skill and checkpoint, which row is highlighted (the tree's selection
 * ring marks the same item), and the one primary button, which is never disabled. Pure and tested.
 *
 * In order, the first that applies:
 * - Locked path (E): rows dimmed with locks, nothing highlighted, one 'Needs <path>' line, and
 *   Continue opens the prerequisite's next step. The tree opens the prerequisite instead.
 * - Checkpoint failed today (state 3): the x diamond with 'Retake tomorrow'; the skills its missed
 *   drills test show '!', the first highlighted; Review.
 * - Missed skill (state 1): '!' on the row, the first missed row highlighted; Review.
 * - Checkpoint ready (state 2): the flag diamond highlighted; Take exam.
 * - Otherwise the next skill not yet mastered is highlighted: Start when the path has no progress,
 *   Continue after. A primer skill offers 'I know this' beside Start (#152).
 * - Path finished (state 4): nothing highlighted; Practice opens mixed practice for the path.
 *
 * Tapping a row selects it instead: it is highlighted, the ring moves to it, and the button acts
 * on it. Locked rows are not selectable.
 */
import type { CheckpointView, PathView, SkillView, TreeView } from '$lib/domain/mastery';
import type { CheckpointState, NodeState } from './glyphs';

/** Approved primer skills (#152, Kyle 2026-11-25): the first skill of a path that teaches reading. */
export const PRIMER_SKILLS: ReadonlySet<string> = new Set(['read-binary', 'read-set-or-dictionary', 'push-pop-recent', 'name-tree-parts']);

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
	rows: SheetRow[];
	primary: { label: PrimaryLabel; href: string };
	/** The tree's selection ring, by node key; `null` on a finished path. */
	ring: string | null;
	/** A primer skill the primary button starts, which 'I know this' would skip (#210). */
	skip: string | null;
}

const skillsOf = (path: PathView): SkillView[] => [...path.main, ...path.forks.flatMap((fork) => fork.skills)];

const lessonHref = (skill: SkillView) => (skill.decks[0] ? `/play/${skill.decks[0].deckId}` : null);
const reviewSkillHref = (skill: SkillView) => `/review?skill=${skill.id}`;
const examHref = (checkpoint: CheckpointView) => `/exam/${checkpoint.id}`;
const retestHref = (checkpoint: CheckpointView) => `/exam/${checkpoint.id}/review?skills=${checkpoint.retest.join(',')}`;
/** Mixed practice for a path (#216). */
export const practiceHref = (pathId: string) => `/practice?path=${pathId}`;

/** A checkpoint that cannot be sat at this level counts as passed (mastery.ts). */
const passed = (checkpoint: CheckpointView) => checkpoint.state === 'passed' || checkpoint.sitting === 0;

function findPath(view: TreeView, pathId: string): { path: PathView; branchId: string } | null {
	for (const branch of view.branches) {
		const path = branch.paths.find((one) => one.id === pathId);
		if (path) return { path, branchId: branch.id };
	}
	return null;
}

function skillState(skill: SkillView, locked: boolean, retest: ReadonlySet<string>): NodeState {
	if (locked || skill.lockedBy.length > 0) return 'locked';
	if (skill.missed || retest.has(skill.id)) return 'missed';
	if (skill.state === 'mastered') return 'mastered';
	return skill.state === 'practicing' ? 'practicing' : 'open';
}

function checkpointState(checkpoint: CheckpointView, locked: boolean): CheckpointState {
	if (locked) return 'locked';
	if (checkpoint.failedToday) return 'failed';
	if (passed(checkpoint)) return 'passed';
	return checkpoint.state === 'available' ? 'available' : 'sealed';
}

/** What the primary button does for a row. */
function actionFor(row: SheetRow, path: PathView, started: boolean): { label: PrimaryLabel; href: string } | null {
	if (row.kind === 'checkpoint') {
		const checkpoint = path.checkpoints.find((one) => one.id === row.id)!;
		if (row.state === 'failed') return { label: 'Review', href: retestHref(checkpoint) };
		if (row.state === 'available') return { label: 'Take exam', href: examHref(checkpoint) };
		return null;
	}
	const skill = skillsOf(path).find((one) => one.id === row.id)!;
	if (row.state === 'missed') {
		const failed = path.checkpoints.find((one) => one.failedToday && one.retest.includes(skill.id));
		return { label: 'Review', href: failed ? retestHref(failed) : reviewSkillHref(skill) };
	}
	const href = lessonHref(skill);
	if (!href || row.state === 'locked') return null;
	return { label: started ? 'Continue' : 'Start', href };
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
	const retest = new Set(path.checkpoints.flatMap((checkpoint) => (checkpoint.failedToday ? checkpoint.retest : [])));
	const started = skills.some((skill) => skill.state !== 'unexplored') || path.checkpoints.some(passed);

	const rows: SheetRow[] = [
		...skills.map((skill): SheetRow => {
			const state = skillState(skill, locked, retest);
			const blockedBy = !locked && skill.lockedBy[0] ? `Needs ${skill.lockedBy[0].title}` : null;
			return { kind: 'skill', id: skill.id, key: `skill:${skill.id}`, title: skill.title, state, line: blockedBy, highlighted: false, selectable: state !== 'locked' };
		}),
		...path.checkpoints.map((checkpoint): SheetRow => {
			const state = checkpointState(checkpoint, locked);
			return {
				kind: 'checkpoint',
				id: checkpoint.id,
				key: `checkpoint:${checkpoint.id}`,
				title: checkpoint.title,
				state,
				line: state === 'failed' ? 'Retake tomorrow' : null,
				highlighted: false,
				selectable: state === 'available' || state === 'failed'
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
		return { pathId, branchId, title: path.title, needs: null, rows, primary: { label: 'Practice', href: practiceHref(pathId) }, ring: null, skip: null };
	}
	chosen.highlighted = true;
	const primary = actionFor(chosen, path, started)!;
	return {
		pathId,
		branchId,
		title: path.title,
		needs: null,
		rows,
		primary,
		ring: chosen.key,
		skip: primary.label === 'Start' && PRIMER_SKILLS.has(chosen.id) ? chosen.id : null
	};
}
