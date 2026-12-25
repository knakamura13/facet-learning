import type { CurriculumDrill } from '#lib/content/curriculum.ts';
import type { ExamItem } from '#lib/content/examPool.ts';
import { compareAttempts } from '#lib/storage/guards.ts';
import type { Attempt } from '#lib/storage/types.ts';
import { shuffled, type Rng } from './shuffle';
import { cardKey, countedAttempts, countedByQuestion, type CountedLog } from './srs';

/**
 * Sitting a checkpoint.
 *
 * An exam is drawn from the exam drills of the checkpoint's path. Passing is
 * derived from the attempt log, like every other schedule in the app: nothing
 * about a sitting is stored, and every device that holds the same attempts
 * agrees on whether the checkpoint is passed.
 */

/** Items in one sitting, or the whole pool when it is smaller. */
export const EXAM_SIZE = 5;
/** First-try misses a sitting can carry and still pass, when it has more than one item. */
export const EXAM_MAX_MISSES = 1;

/** Items a sitting needs from a pool of `poolSize`: `EXAM_SIZE`, or the whole pool when it is smaller. */
export function sittingSize(poolSize: number): number {
	return Math.min(EXAM_SIZE, poolSize);
}

/** First-try misses a sitting of `size` items can carry and still pass: none when it has one item. */
const allowedMisses = (size: number) => Math.min(EXAM_MAX_MISSES, size - 1);

/** The rule for every checkpoint at once, as the tree's legend states it. A pool can be smaller at some levels. */
export const PASS_RULE = `A sitting is ${EXAM_SIZE} exam items, or every item when a checkpoint has fewer. It passes when at most ${EXAM_MAX_MISSES} is wrong on the first try and every kind of item the checkpoint requires was answered right.`;

/** The rule as a learner reads it before an exam drawn from `poolSize` items that requires the kinds in `mix`. */
export function examRule(poolSize: number, mix: readonly string[]): string {
	const size = sittingSize(poolSize);
	const allowed = allowedMisses(size);
	if (allowed <= 0) return 'Every answer must be right';
	return mix.length > 0 ? `You can miss ${allowed} of ${size}, but not the only question of its kind` : `You can miss ${allowed} of ${size} questions`;
}

/**
 * Which part of the rule a day's sitting fails: too few items answered on that day, too many misses,
 * or a kind the checkpoint requires with no right answer.
 */
export type ExamFailure = 'short' | 'misses' | 'kind';

/** One day's counted answers against the rule. Null when they pass. */
function failureOf(sitting: readonly Attempt[], byKey: ReadonlyMap<string, ExamItem>, mix: readonly string[]): ExamFailure | null {
	const needed = sittingSize(byKey.size);
	if (needed === 0 || sitting.length < needed) return 'short';
	if (sitting.filter((attempt) => !attempt.correct).length > allowedMisses(needed)) return 'misses';
	const right = sitting.filter((attempt) => attempt.correct);
	const covered = new Set(right.flatMap((attempt) => byKey.get(cardKey(attempt.deckId, attempt.questionId))!.covers));
	return mix.every((kind) => covered.has(kind)) ? null : 'kind';
}

const drillsByKey = <T extends ExamItem>(drills: readonly T[]) => new Map(drills.map((drill) => [cardKey(drill.deckId, drill.questionId), drill]));

/**
 * The line on a failed result, for a sitting with `misses` first-try misses. It never names the
 * question or the kind: a kind has no title a learner knows.
 */
export function failureLine(failure: ExamFailure, misses: number, poolSize: number): string {
	if (failure === 'short') return 'An exam must be finished on the day it starts.';
	if (failure === 'kind') return 'You can miss one, but this was the only question of its kind.';
	return `You missed ${misses}, and passing allows ${allowedMisses(sittingSize(poolSize)) || 'none'}.`;
}

/**
 * The items for one sitting. Every kind in `mix` gets at least one item that
 * covers it, so a sitting can never skip a kind the checkpoint requires. The
 * rest is filled from the pool, and the order is shuffled. A sitting is never
 * smaller than `mix` needs, even when that is more than `size`.
 */
export function drawExam<T extends { covers: readonly string[] }>(
	pool: readonly T[],
	mix: readonly string[],
	size: number,
	rng: Rng
): T[] {
	const order = shuffled(pool, rng);
	const chosen: T[] = [];
	const unmet = new Set(mix);
	while (unmet.size > 0) {
		let best: T | null = null;
		let bestCount = 0;
		for (const item of order) {
			if (chosen.includes(item)) continue;
			const count = item.covers.filter((kind) => unmet.has(kind)).length;
			if (count > bestCount) {
				best = item;
				bestCount = count;
			}
		}
		if (!best) break;
		chosen.push(best);
		for (const kind of best.covers) unmet.delete(kind);
	}
	for (const item of order) {
		if (chosen.length >= size) break;
		if (!chosen.includes(item)) chosen.push(item);
	}
	return shuffled(chosen, rng);
}

/**
 * Whether the checkpoint is passed: on some day, the counted first attempts on
 * its exam drills reach a full sitting, with few enough misses, and every kind
 * in `mix` answered right at least once. A drill answered more than once a day
 * counts once, so a retake is a later day, and a sitting begun today is the
 * day's only one (`begunToday`). Only days `counts` accepts are looked at.
 */
export function examPassed(
	drills: readonly ExamItem[],
	mix: readonly string[],
	attempts: readonly Attempt[] | CountedLog,
	counts: (day: string) => boolean = () => true
): boolean {
	const byKey = drillsByKey(drills);
	const counted = countedByQuestion(attempts);
	const days = new Map<string, Attempt[]>();
	for (const attempt of [...byKey.keys()].flatMap((key) => counted.get(key) ?? [])) {
		const sitting = days.get(attempt.day) ?? [];
		sitting.push(attempt);
		days.set(attempt.day, sitting);
	}

	return [...days].some(([day, sitting]) => counts(day) && failureOf(sitting, byKey, mix) === null);
}

/**
 * Whether today's sitting has begun: an item of the checkpoint was answered today (#218). A sitting
 * begun today is the day's sitting, and leaving it partway ends it (Kyle, 2026-12-01): only the
 * first answer to an item each day counts, so a fresh sitting the same day would mix with it. The
 * exam page sends the learner back to the tree, whose path sheet says when to retake (#207, State 3).
 */
export function begunToday(drills: readonly CurriculumDrill[], attempts: readonly Attempt[], today: string): boolean {
	const keys = new Set(drills.map((drill) => cardKey(drill.deckId, drill.questionId)));
	return attempts.some((attempt) => attempt.day === today && keys.has(cardKey(attempt.deckId, attempt.questionId)));
}

/**
 * How the sitting just finished failed, or null when it passed (#218): the counted answers on the day
 * of its last answer, against the rule. That day's are this sitting's, since a second sitting the same day is never
 * started (`begunToday`). A sitting that runs past midnight splits across two days and does not pass,
 * as `examPassed` reads it everywhere else.
 */
export function sittingFailure(drills: readonly ExamItem[], mix: readonly string[], attempts: readonly Attempt[]): ExamFailure | null {
	return failureOf(countedAttempts(lastSitting(drills, attempts)), drillsByKey(drills), mix);
}

/** The answers on the checkpoint's items on the day of the last one, in order. */
export function lastSitting(drills: readonly ExamItem[], attempts: readonly Attempt[]): Attempt[] {
	const byKey = drillsByKey(drills);
	const own = attempts.filter((attempt) => byKey.has(cardKey(attempt.deckId, attempt.questionId))).sort(compareAttempts);
	return own.filter((attempt) => attempt.day === own.at(-1)!.day);
}

/**
 * Today's sitting, when it began and did not pass: the drills it missed on the first try (the path
 * sheet's 'Retake tomorrow' state, #207). A sitting left partway counts, since it is the day's
 * sitting (`begunToday`); it may have no misses. Null when nothing was sat today, or today's sitting
 * passed. A retake today cannot pass, because a drill counts once a day.
 */
export function failedToday(
	drills: readonly CurriculumDrill[],
	mix: readonly string[],
	attempts: readonly Attempt[],
	today: string
): CurriculumDrill[] | null {
	const needed = sittingSize(drills.length);
	if (needed === 0) return null;
	const byKey = drillsByKey(drills);
	const todays = attempts.filter((attempt) => attempt.day === today && byKey.has(cardKey(attempt.deckId, attempt.questionId)));
	const sitting = countedAttempts(todays.sort(compareAttempts));
	if (sitting.length === 0 || examPassed(drills, mix, sitting)) return null;
	return sitting.filter((attempt) => !attempt.correct).map((attempt) => byKey.get(cardKey(attempt.deckId, attempt.questionId))!);
}

/**
 * Puts the drills a learner most needs first: ones whose latest counted attempt
 * was a miss, then ones never answered, then the rest with the longest-ago
 * answer first. A stable order, so a review sitting is the same for the same log.
 */
export function orderForReview<T extends { deckId: string; questionId: string }>(drills: readonly T[], attempts: readonly Attempt[]): T[] {
	const latest = new Map<string, Attempt>();
	for (const attempt of countedAttempts([...attempts].sort(compareAttempts))) {
		latest.set(cardKey(attempt.deckId, attempt.questionId), attempt);
	}
	const rank = (drill: T): [number, string] => {
		const last = latest.get(cardKey(drill.deckId, drill.questionId));
		if (!last) return [1, ''];
		return last.correct ? [2, last.day] : [0, last.day];
	};
	return drills
		.map((drill, index) => ({ drill, index, key: rank(drill) }))
		.sort((a, b) => a.key[0] - b.key[0] || (a.key[1] < b.key[1] ? -1 : a.key[1] > b.key[1] ? 1 : 0) || a.index - b.index)
		.map((item) => item.drill);
}
