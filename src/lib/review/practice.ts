import type { Curriculum, CurriculumDrill } from '#lib/content/curriculum.ts';
import type { Depth } from '#lib/content/depth.ts';
import type { Deck } from '#lib/content/schema.ts';
import { curriculumAt } from '#lib/domain/depth.ts';
import type { LessonEntry } from '#lib/domain/lesson.ts';
import { projectCurriculum, teachingBySkill } from '#lib/domain/mastery.ts';
import { shuffled, type Rng } from '#lib/domain/shuffle.ts';
import { cardKey } from '#lib/domain/srs.ts';
import { pathTrail, type LessonTrail } from '#lib/domain/trail.ts';
import type { Attempt, LogEntry } from '#lib/storage/types.ts';

/** Questions in one practice sitting. */
export const PRACTICE_SIZE = 10;

/**
 * What a practice sitting covers: one path (the finished path sheet's Practice) or one branch
 * (the branch bar's Practice). The tree home log, 2026-11-26, replaced the old topic picker with these.
 */
export type PracticeScope = { kind: 'path'; id: string } | { kind: 'branch'; id: string };

export interface PracticeSession {
	/** The drills practice can draw, by skill. */
	bySkill: Map<string, CurriculumDrill[]>;
	/** The path's or the branch's title. */
	title: string;
	/** The branch the path is on, or the branch itself: the screen's accent. */
	branchId: string;
}

/**
 * What practice for `scope` draws from at a depth `level` (#155), from the unfiltered curriculum
 * `full`. Only teaching drills count: exam items stay fresh for the exam, retired drills are gone,
 * and a fresh variant is kept for review to swap in for a due drill. Paths, skills and drills
 * deeper than the level are left out. Null when the path or branch does not exist at that level.
 */
export function practiceSession(full: Curriculum, scope: PracticeScope, level: Depth): PracticeSession | null {
	const curriculum = curriculumAt(full, level);
	const branch =
		scope.kind === 'branch'
			? curriculum.branches.find((candidate) => candidate.id === scope.id)
			: curriculum.branches.find((candidate) => candidate.paths.some((path) => path.id === scope.id));
	if (!branch) return null;
	const paths = scope.kind === 'branch' ? branch.paths : branch.paths.filter((path) => path.id === scope.id);
	if (paths.length === 0) return null;
	const bySkill = new Map(
		paths.flatMap((path) =>
			[...teachingBySkill(path, curriculum.drills)].map(([skill, drills]) => [skill, drills.filter((drill) => !drill.variant)] as const)
		)
	);
	return { bySkill, title: scope.kind === 'branch' ? branch.title : paths[0]!.title, branchId: branch.id };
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
export function practiceTrail(full: Curriculum, log: readonly LogEntry[], scope: PracticeScope, level: Depth): LessonTrail | null {
	const branches = projectCurriculum(full, log, level).branches;
	if (scope.kind === 'branch') {
		const branch = branches.find((candidate) => candidate.id === scope.id);
		return branch ? { earlier: [], title: branch.title } : null;
	}
	const branch = branches.find((candidate) => candidate.paths.some((path) => path.id === scope.id));
	return branch ? pathTrail(branch, scope.id) : null;
}
