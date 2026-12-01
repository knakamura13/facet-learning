import type { CurriculumDrill } from '$lib/content/curriculum';
import type { Deck, DeckSummary } from '$lib/content/schema';
import type { LessonEntry } from '$lib/domain/lesson';
import { cardKey, daysUntilNextDue, dueCards, replay } from '$lib/domain/srs';
import type { Attempt, QuestionRef } from '$lib/storage/types';

/** Questions in one review sitting. */
export const REVIEW_SIZE = 10;

/** What the schedule holds today. */
export interface ScheduleCounts {
	/** Questions due today plus questions saved with 'Review later', before the sitting limit. */
	dueCount: number;
	/** Days until the next question is due when none is due now. Null when nothing is scheduled. */
	nextInDays: number | null;
}

export interface ReviewStatus extends ScheduleCounts {
	/** The most overdue questions, up to the sitting limit. */
	entries: LessonEntry[];
}

/**
 * Cards for questions that still exist, and what the next sitting holds: the
 * saved questions first, in the order they were saved, then the cards due
 * today, most overdue first. A saved question that is also due is listed once.
 */
function scheduled(
	decks: readonly DeckSummary[],
	attempts: readonly Attempt[],
	today: string,
	saved: readonly QuestionRef[]
) {
	const known = new Set(decks.flatMap((deck) => deck.questions.map((question) => cardKey(deck.id, question.id))));
	const cards = [...replay(attempts).values()].filter((card) => known.has(cardKey(card.deckId, card.questionId)));
	const queue: QuestionRef[] = [];
	const queued = new Set<string>();
	for (const ref of [...saved, ...dueCards(cards, today)]) {
		const key = cardKey(ref.deckId, ref.questionId);
		if (!known.has(key) || queued.has(key)) continue;
		queued.add(key);
		queue.push({ deckId: ref.deckId, questionId: ref.questionId });
	}
	return { cards, queue, saved: new Set(saved.map((ref) => cardKey(ref.deckId, ref.questionId))) };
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
	/** Questions in the sitting. */
	limit?: number;
	/** Card keys to limit the sitting to, such as the drills of one skill. */
	only?: ReadonlySet<string>;
	/** Each skill's drills, so a due card answered right can come back as a fresh variant. */
	bySkill?: ReadonlyMap<string, readonly CurriculumDrill[]>;
	/** Questions saved with 'Review later'. They lead the sitting and are asked as themselves. */
	saved?: readonly QuestionRef[];
	/** With `only`: cards to offer even before they are due, after the rest (a missed skill, #207). */
	early?: ReadonlySet<string>;
}

/**
 * What a review sitting would contain today. Questions whose deck or id no
 * longer exists are skipped: content can be rewritten after attempts were logged.
 */
export function reviewStatus(
	decks: readonly Deck[],
	attempts: readonly Attempt[],
	today: string,
	{ limit = REVIEW_SIZE, only, bySkill = new Map(), saved = [], early = new Set() }: ReviewOptions = {}
): ReviewStatus {
	const questions = new Map<string, LessonEntry>();
	for (const deck of decks) {
		for (const question of deck.questions) {
			questions.set(cardKey(deck.id, question.id), { deckId: deck.id, heading: deck.heading, question });
		}
	}

	const { cards, queue, saved: savedKeys } = scheduled(decks, attempts, today, saved);
	const limited = only ? queue.filter((card) => only.has(cardKey(card.deckId, card.questionId))) : queue;
	const listed = new Set(limited.map((card) => cardKey(card.deckId, card.questionId)));
	const notDue = only ? cards.filter((card) => only.has(cardKey(card.deckId, card.questionId)) && early.has(cardKey(card.deckId, card.questionId)) && !listed.has(cardKey(card.deckId, card.questionId))) : [];
	const due = [...limited, ...notDue.map((card) => ({ deckId: card.deckId, questionId: card.questionId }))];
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
		entries: due.slice(0, limit).map((card) => {
			const key = cardKey(card.deckId, card.questionId);
			const skill = skillByQuestion.get(key);
			// A saved question is asked as itself: it is the one the learner chose to see again.
			const variant = skill && correct.get(key) && !savedKeys.has(key)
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
