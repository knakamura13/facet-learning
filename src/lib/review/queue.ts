import { examItems } from 'virtual:exam-items';
import type { CurriculumDrill } from '$lib/content/curriculum';
import type { Deck, DeckSummary } from '$lib/content/schema';
import type { LessonEntry } from '$lib/domain/lesson';
import { missedQuestions } from '$lib/domain/mastery';
import { cardKey, daysUntilNextDue, dueCards, replay } from '$lib/domain/srs';
import type { Attempt, QuestionRef } from '$lib/storage/types';

/** Questions in an exam's targeted review. Review itself runs every saved, due and missed question. */
export const REVIEW_SIZE = 10;

/** What the schedule holds today. */
export interface ScheduleCounts {
	/** Questions due today, missed questions and questions saved with 'Review later'. */
	dueCount: number;
	/** Days until the next question is due when none is due now. Null when nothing is scheduled. */
	nextInDays: number | null;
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
 * The schedule's counts, from deck and question ids alone. The menu, the home
 * screen, and the summary use this, so they never load question text.
 * `saved` are the questions saved with 'Review later'.
 */
export function scheduleCounts(
	decks: readonly DeckSummary[],
	attempts: readonly Attempt[],
	today: string,
	saved: readonly QuestionRef[] = []
): ScheduleCounts {
	const { cards, queue } = scheduled(decks, attempts, today, saved);
	return { dueCount: queue.length, nextInDays: queue.length > 0 ? 0 : daysUntilNextDue(cards, today) };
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
		}),
		nextInDays: due.length > 0 ? 0 : daysUntilNextDue(cards, today)
	};
}

export interface DeckProgress {
	/** Questions answered at least once. */
	seen: number;
	/** Questions answered well enough to be scheduled 3 or more days out. */
	learned: number;
	/** Questions due today. */
	due: number;
}

/** How far along each deck is, keyed by deck id. */
export function deckProgress(
	decks: readonly DeckSummary[],
	attempts: readonly Attempt[],
	today: string
): Map<string, DeckProgress> {
	const cards = replay(attempts);
	return new Map(
		decks.map((deck) => {
			const progress: DeckProgress = { seen: 0, learned: 0, due: 0 };
			for (const question of deck.questions) {
				const card = cards.get(`${deck.id}/${question.id}`);
				if (!card) continue;
				progress.seen += 1;
				if (card.interval >= 3) progress.learned += 1;
				if (card.due <= today) progress.due += 1;
			}
			return [deck.id, progress];
		})
	);
}
