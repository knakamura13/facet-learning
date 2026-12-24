import { examItems } from 'virtual:exam-items';
import type { CurriculumDrill } from '#lib/content/curriculum.ts';
import type { Deck, DeckSummary } from '#lib/content/schema.ts';
import type { LessonEntry } from '#lib/domain/lesson.ts';
import { missedQuestions } from '#lib/domain/mastery.ts';
import { cardKey, countedByQuestion, dueCards, replay } from '#lib/domain/srs.ts';
import type { Attempt, QuestionRef } from '#lib/storage/types.ts';

/** Questions in an exam's targeted review. Review itself runs every saved, due and missed question. */
export const REVIEW_SIZE = 10;

/** What the schedule holds today. */
export interface ScheduleCounts {
	/** Questions due today, missed questions and questions saved with 'Review later'. */
	dueCount: number;
}

export interface ReviewStatus extends ScheduleCounts {
	/** Every question in the sitting. */
	entries: LessonEntry[];
}

/**
 * Exam items are answered only on the exam page (Kyle, 2026-12-01, #218): a sitting begun today is
 * the day's sitting, so an exam item answered in Review would start it. Review and its counts never
 * hold one.
 */
const EXAM_ITEMS = new Set(examItems);

/**
 * Cards for questions that still exist and are not exam items, and what the
 * next sitting holds: the saved questions, the cards due today and the missed
 * questions that are not due yet, each listed once. A missed question is always
 * due (#217: weak spots fold into Review), so a miss comes back the same day.
 * One put right the same day comes back the next, however far off a 'hard' grade
 * scheduled it: the skill stays unmastered until a later day's first answer is right.
 * The lesson shuffles the sitting, so this order only keeps the output stable.
 */
function scheduled(
	decks: readonly DeckSummary[],
	attempts: readonly Attempt[],
	today: string,
	saved: readonly QuestionRef[]
) {
	const known = new Set(
		decks.flatMap((deck) => deck.questions.map((question) => cardKey(deck.id, question.id))).filter((key) => !EXAM_ITEMS.has(key))
	);
	const cards = [...replay(attempts).values()].filter((card) => known.has(cardKey(card.deckId, card.questionId)));
	const queue: QuestionRef[] = [];
	const queued = new Set<string>();
	const missed = missedQuestions(attempts);
	for (const [key, counted] of countedByQuestion(attempts)) {
		const last = counted.at(-1)!;
		if (!last.correct && last.day < today) missed.add(key);
	}
	const missedCards = cards.filter((card) => missed.has(cardKey(card.deckId, card.questionId)));
	for (const ref of [...saved, ...dueCards(cards, today), ...missedCards]) {
		const key = cardKey(ref.deckId, ref.questionId);
		if (!known.has(key) || queued.has(key)) continue;
		queued.add(key);
		queue.push({ deckId: ref.deckId, questionId: ref.questionId });
	}
	// A saved question is the one the learner chose to see again, and a missed one clears only
	// when it is answered right itself: both are asked as themselves, never as a fresh variant.
	const asItself = new Set([...saved.map((ref) => cardKey(ref.deckId, ref.questionId)), ...missed]);
	return { cards, queue, asItself };
}

/**
 * The schedule's counts, from deck and question ids alone. The tree header's
 * Review count uses this, so it never loads question text. `saved` are the
 * questions saved with 'Review later'.
 */
export function scheduleCounts(
	decks: readonly DeckSummary[],
	attempts: readonly Attempt[],
	today: string,
	saved: readonly QuestionRef[] = []
): ScheduleCounts {
	const { queue } = scheduled(decks, attempts, today, saved);
	return { dueCount: queue.length };
}

export interface ReviewOptions {
	/** Card keys to limit the sitting to, such as the drills of one skill. */
	only?: ReadonlySet<string>;
	/** Each skill's drills, so a due card answered right can come back as a fresh variant. */
	bySkill?: ReadonlyMap<string, readonly CurriculumDrill[]>;
	/** Questions saved with 'Review later'. They lead the sitting and are asked as themselves. */
	saved?: readonly QuestionRef[];
}

/**
 * What a review sitting holds today: every saved, due and missed question
 * (#217). Questions whose deck or id no longer exists are skipped: content can
 * be rewritten after attempts were logged.
 */
export function reviewStatus(
	decks: readonly Deck[],
	attempts: readonly Attempt[],
	today: string,
	{ only, bySkill = new Map(), saved = [] }: ReviewOptions = {}
): ReviewStatus {
	const questions = new Map<string, LessonEntry>();
	for (const deck of decks) {
		for (const question of deck.questions) {
			questions.set(cardKey(deck.id, question.id), { deckId: deck.id, heading: deck.heading, question });
		}
	}

	const { cards, queue, asItself } = scheduled(decks, attempts, today, saved);
	const due = only ? queue.filter((card) => only.has(cardKey(card.deckId, card.questionId))) : queue;
	const reserved = new Set(queue.map((card) => cardKey(card.deckId, card.questionId)));
	const lastSeen = new Map(attempts.map((attempt) => [cardKey(attempt.deckId, attempt.questionId), attempt.day]));
	const correct = new Map(cards.map((card) => [cardKey(card.deckId, card.questionId), card.correct]));
	const skillByQuestion = new Map<string, string>();
	const variantsBySkill = new Map<string, string[]>();
	for (const [skill, drills] of bySkill) {
		const variants: string[] = [];
		for (const drill of drills) {
			const key = cardKey(drill.deckId, drill.questionId);
			skillByQuestion.set(key, skill);
			if (drill.variant && questions.has(key)) variants.push(key);
		}
		if (variants.length > 0) variantsBySkill.set(skill, variants);
	}
	for (const keys of variantsBySkill.values()) {
		keys.sort((a, b) => {
			const observedA = lastSeen.get(a) ?? '';
			const observedB = lastSeen.get(b) ?? '';
			return observedA.localeCompare(observedB) || a.localeCompare(b);
		});
	}

	return {
		dueCount: due.length,
		entries: due.map((card) => {
			const key = cardKey(card.deckId, card.questionId);
			const skill = skillByQuestion.get(key);
			const variant = skill && correct.get(key) && !asItself.has(key)
				? variantsBySkill.get(skill)?.find((candidate) => !reserved.has(candidate) && (lastSeen.get(candidate) ?? '') < today)
				: undefined;
			if (!variant) return questions.get(key)!;
			reserved.add(variant);
			return { ...questions.get(variant)!, reviewOf: { deckId: card.deckId, questionId: card.questionId } };
		})
	};
}
