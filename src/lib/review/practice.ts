import type { Curriculum, CurriculumDrill } from '$lib/content/curriculum';
import type { Depth } from '$lib/content/depth';
import type { Deck } from '$lib/content/schema';
import type { LessonEntry } from '$lib/domain/lesson';
import { projectCurriculum, teachingBySkill } from '$lib/domain/mastery';
import { shuffled, type Rng } from '$lib/domain/shuffle';
import { cardKey } from '$lib/domain/srs';
import { pathTrail, type LessonTrail } from '$lib/domain/trail';
import type { Attempt } from '$lib/storage/types';

/** Questions in one practice sitting. */
export const PRACTICE_SIZE = 10;

/**
 * What a practice sitting covers: one path (the finished path sheet's Practice) or one branch
 * (the branch bar's Practice). The tree home log, 2026-11-26, replaced the old topic picker with these.
 */
export type PracticeScope = { kind: 'path'; id: string } | { kind: 'branch'; id: string };

/**
 * The drills practice can draw, by skill, for every path in `scope`. Only teaching drills count:
 * exam items stay fresh for the exam, retired drills are gone, and a fresh variant is kept for
 * review to swap in for a due drill. Pass the curriculum at the learner's level (#155). Null when
 * the path or branch does not exist at that level.
 */
export function practiceDrills(curriculum: Curriculum, scope: PracticeScope): Map<string, CurriculumDrill[]> | null {
	const paths =
		scope.kind === 'branch'
			? curriculum.branches.find((branch) => branch.id === scope.id)?.paths
			: curriculum.branches.flatMap((branch) => branch.paths).filter((path) => path.id === scope.id);
	if (!paths || paths.length === 0) return null;
	return new Map(
		paths.flatMap((path) =>
			[...teachingBySkill(path, curriculum.drills)].map(([skill, drills]) => [skill, drills.filter((drill) => !drill.variant)] as const)
		)
	);
}

/** Shuffles, then stable-sorts by `day` ascending: the least recent first, ties in random order. */
function stalestFirst<T>(items: readonly T[], day: (item: T) => string, rng: Rng): T[] {
	return shuffled(items, rng).sort((a, b) => day(a).localeCompare(day(b)));
}

/**
 * One practice sitting over `bySkill`, up to `size` questions, none repeated. Nothing needs to be due.
 *
 * - Skills the learner has started (any of their questions answered) are drawn. When none has
 *   started, every skill is, so Practice always has something to offer.
 * - The sitting spreads across skills: one question from each skill in turn, the skill practiced
 *   least recently first, until the sitting is full. Ties are broken at random.
 * - Within a skill, a question never answered comes first, then the one answered least recently,
 *   so practicing again the same day moves on to other questions.
 * - A drill whose question is missing from `decks` (hidden at the learner's level, or rewritten
 *   away) is skipped.
 *
 * The lesson shuffles the order the questions are asked in (`createReviewLesson`).
 */
export function practiceEntries(
	bySkill: ReadonlyMap<string, readonly CurriculumDrill[]>,
	decks: readonly Deck[],
	attempts: readonly Attempt[],
	rng: Rng = Math.random,
	size = PRACTICE_SIZE
): LessonEntry[] {
	const questions = new Map<string, LessonEntry>();
	for (const deck of decks) {
		for (const question of deck.questions) questions.set(cardKey(deck.id, question.id), { deckId: deck.id, heading: deck.heading, question });
	}
	const lastDay = new Map<string, string>();
	for (const attempt of attempts) {
		const key = cardKey(attempt.deckId, attempt.questionId);
		if (attempt.day > (lastDay.get(key) ?? '')) lastDay.set(key, attempt.day);
	}
	const seenOn = (key: string) => lastDay.get(key) ?? '';

	const skills = [...bySkill.values()]
		.map((drills) => [...new Set(drills.map((drill) => cardKey(drill.deckId, drill.questionId)))].filter((key) => questions.has(key)))
		.filter((keys) => keys.length > 0);
	const started = skills.filter((keys) => keys.some((key) => lastDay.has(key)));
	const pool = started.length > 0 ? started : skills;
	const latest = (keys: readonly string[]) => keys.reduce((day, key) => (seenOn(key) > day ? seenOn(key) : day), '');
	const queues = stalestFirst(pool, latest, rng).map((keys) => stalestFirst(keys, seenOn, rng));

	const picked = new Set<string>();
	while (picked.size < size && queues.some((queue) => queue.length > 0)) {
		for (const queue of queues) {
			if (picked.size >= size) break;
			let key = queue.shift();
			while (key !== undefined && picked.has(key)) key = queue.shift();
			if (key !== undefined) picked.add(key);
		}
	}
	return [...picked].map((key) => questions.get(key)!);
}

/**
 * The tree piece on a practice summary. Path practice ends at the path, after the same nodes as
 * that path's lesson. Branch practice is the branch itself, with nothing before it. `full` is the
 * unfiltered curriculum. Null when the path or branch is not visible at `level`.
 */
export function practiceTrail(full: Curriculum, attempts: readonly Attempt[], scope: PracticeScope, level: Depth): LessonTrail | null {
	const branches = projectCurriculum(full, attempts, level).branches;
	if (scope.kind === 'branch') {
		const branch = branches.find((candidate) => candidate.id === scope.id);
		return branch ? { earlier: [], title: branch.title } : null;
	}
	const branch = branches.find((candidate) => candidate.paths.some((path) => path.id === scope.id));
	return branch ? pathTrail(branch, scope.id) : null;
}
