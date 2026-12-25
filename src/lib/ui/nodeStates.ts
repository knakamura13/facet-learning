/**
 * How a skill or checkpoint reads on the tree, in the path sheet and in the list view (#207): one
 * place, so the three never disagree. Derived from the tree view, nothing stored.
 *
 * - Locked when its path waits on a prerequisite, or the skill waits on another path.
 * - Skipped ('I know this', #210) reads as an outlined check on a skill or checkpoint, and counts as
 *   done for gating; an attempt after the skip lets the log decide again (mastery.ts).
 * - Missed (rose '!') when its latest answer was wrong, or a sitting failed today tests it.
 * - A checkpoint failed today, or left partway today (#218), reads failed until tomorrow, when a
 *   retake can count.
 * - A checkpoint with no exam item at this level cannot be sat and counts as passed.
 */
import type { CheckpointView, PathView, SkillView } from '#lib/domain/mastery.ts';
import type { CheckpointState, NodeState } from './glyphs';

/** Every skill of a path: the main line, then each fork. */
export const skillsOf = (path: PathView): SkillView[] => [...path.main, ...path.forks.flatMap((fork) => fork.skills)];

/** The skills a sitting failed today tests, across the path's checkpoints. */
export function retestSkills(path: PathView): Set<string> {
	return new Set(path.checkpoints.flatMap((checkpoint) => (checkpoint.failedToday ? checkpoint.retest : [])));
}

export function skillNodeState(skill: SkillView, pathLocked: boolean, retest: ReadonlySet<string>): NodeState {
	if (pathLocked || skill.lockedBy.length > 0) return 'locked';
	// A sitting failed today names the skills to review, skipped or not, so '!' comes first.
	if (skill.missed || retest.has(skill.id)) return 'missed';
	if (skill.skipped) return 'skipped';
	if (skill.state === 'mastered') return 'mastered';
	return skill.state === 'practicing' ? 'practicing' : 'open';
}

/**
 * Where a skill's lesson is, or null when its path has no deck for it. A skipped skill's Start
 * carries `?skill=`, so the lesson keeps its own questions in order instead of saving them for last:
 * starting it is the undo (#210).
 */
export function skillLessonHref(skill: SkillView): string | null {
	const deck = skill.decks[0];
	if (!deck) return null;
	return skill.skipped ? `/play/${deck.deckId}?skill=${skill.id}` : `/play/${deck.deckId}`;
}

export function checkpointNodeState(checkpoint: CheckpointView, pathLocked: boolean): CheckpointState {
	if (pathLocked) return 'locked';
	if (checkpoint.skipped) return 'skipped';
	if (checkpoint.failedToday) return 'failed';
	if (checkpoint.state === 'passed' || checkpoint.sitting === 0) return 'passed';
	return checkpoint.state === 'available' ? 'available' : 'sealed';
}

/**
 * The review a failed sitting leads to, as the exam's result screen links it: the skills its
 * misses test, or the whole path when they name none (an empty list).
 */
export function examReviewHref(checkpointId: string, skills: readonly string[]): string {
	return `/exam/${checkpointId}/review${skills.length > 0 ? `?skills=${skills.join(',')}` : ''}`;
}

/** The failed sitting's review, without a skill list when it retests the whole path (as the exam's result screen links it). */
export function retestHref(checkpoint: CheckpointView, path: PathView): string {
	return examReviewHref(checkpoint.id, checkpoint.retest.length === skillsOf(path).length ? [] : checkpoint.retest);
}

/**
 * Where a missed or owed skill is put right: the review of the sitting failed today that tests it,
 * else its own Review. Never its lesson, which may not hold the question.
 */
export function missedSkillHref(skill: SkillView, path: PathView): string {
	const failed = path.checkpoints.find((one) => one.failedToday && one.retest.includes(skill.id));
	return failed ? retestHref(failed, path) : `/review?skill=${skill.id}`;
}

/**
 * What a checkpoint sealed by unmastered skills still needs, in one line: their count and the first
 * in requirement order. The path sheet's row and the list view both say it, so they never differ.
 */
export function checkpointNeeds(checkpoint: CheckpointView): string | null {
	const first = checkpoint.remaining[0];
	return first ? `Needs ${checkpoint.remaining.length} more: ${first.title}` : null;
}
