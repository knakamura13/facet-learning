/**
 * How a skill or checkpoint reads on the tree, in the path sheet and in the list view (#207): one
 * place, so the three never disagree. Derived from the tree view, nothing stored.
 *
 * - Locked when its path waits on a prerequisite, or the skill waits on another path.
 * - Skipped ('I know this', #210) reads as an outlined check on a skill or checkpoint, and counts as
 *   done for gating; an attempt after the skip lets the log decide again (mastery.ts).
 * - Missed (rose '!') when its latest answer was wrong, or a sitting failed today tests it.
 * - A checkpoint failed today reads failed until tomorrow, when a retake can count.
 * - A checkpoint with no exam item at this level cannot be sat and counts as passed.
 */
import type { CheckpointView, PathView, SkillView } from '$lib/domain/mastery';
import type { CheckpointState, NodeState } from './glyphs';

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
