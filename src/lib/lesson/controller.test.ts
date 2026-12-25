import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Deck } from '#lib/content/schema.ts';
import { createLesson, createReviewLesson } from '#lib/domain/lesson.ts';
import { gradeOf } from '#lib/domain/srs.ts';

const deck: Deck = {
	id: 'deck',
	title: 'Deck',
	description: 'd',
	questions: ['q1', 'q2'].map((id) => ({
		id,
		prompt: 'p',
		options: [
			{ id: 'right', text: 'Right', explanation: 'e' },
			{ id: 'wrong', text: 'Wrong', explanation: 'e' }
		],
		correct: 'right',
		followUps: {
			wrong: {
				prompt: 'f',
				options: [
					{ id: 'x', text: 'X' },
					{ id: 'y', text: 'Y' }
				],
				correct: 'x',
				explanation: 'e'
			}
		}
	}))
};
const entries = deck.questions.map((question) => ({ deckId: deck.id, question }));
const q1 = { deckId: 'deck', questionId: 'q1' };

function memoryStorage() {
	const items = new Map<string, string>();
	return {
		getItem: (key: string) => items.get(key) ?? null,
		setItem: (key: string, value: string) => void items.set(key, value),
		removeItem: (key: string) => void items.delete(key)
	};
}

// The repository and the sync store are module singletons, so each test loads fresh copies.
async function load() {
	vi.resetModules();
	const { account } = await import('#lib/sync/store.svelte.ts');
	// Signed out, nothing tries to reach the server.
	account.status = 'signedOut';
	const { createLessonController } = await import('./controller.svelte');
	const { getRepository } = await import('#lib/storage/index.ts');
	return { createLessonController, repository: getRepository() };
}

describe('Review later in the lesson controller', () => {
	beforeEach(() => vi.stubGlobal('localStorage', memoryStorage()));
	afterEach(() => vi.unstubAllGlobals());

	it('saves the question on screen, and removes it again', async () => {
		const { createLessonController, repository } = await load();
		// Questions come in file order, so q1 is on screen first.
		const lesson = createLessonController({ create: () => createLesson(deck) }, () => 0);
		expect(lesson.saved).toBe(false);
		lesson.saveForReview();
		expect(lesson.saved).toBe(true);
		expect(repository.saves()).toMatchObject([q1]);
		lesson.removeFromReview();
		expect(lesson.saved).toBe(false);
		expect(repository.saves()).toEqual([]);
	});

	it('keeps the save when the question is answered outside Review', async () => {
		const { createLessonController, repository } = await load();
		const lesson = createLessonController({ create: () => createLesson(deck) }, () => 0);
		lesson.saveForReview();
		lesson.select('right', true);
		lesson.advance();
		expect(repository.attempts()).toHaveLength(1);
		expect(repository.saves()).toMatchObject([q1]);
	});

	it('clears the save when the question is answered in Review, and only that one', async () => {
		const { createLessonController, repository } = await load();
		repository.save(q1);
		repository.save({ deckId: 'deck', questionId: 'q2' });
		const lesson = createLessonController({ create: (rng) => createReviewLesson(entries, rng), clearsSaves: true }, () => 0);
		expect(lesson.saved).toBe(true);
		lesson.select('right', true);
		lesson.advance();
		const [answered] = repository.attempts();
		expect(repository.saves().map((save) => save.questionId)).toEqual(['q1', 'q2'].filter((id) => id !== answered.questionId));
		expect(repository.allSaves().find((save) => save.questionId === answered.questionId)).toMatchObject({ removed: true });
		// The next question is still saved until it is answered too.
		expect(lesson.saved).toBe(true);
	});
});

describe('leaving a lesson partway', () => {
	beforeEach(() => vi.stubGlobal('localStorage', memoryStorage()));
	afterEach(() => vi.unstubAllGlobals());

	async function open() {
		const { createLessonController, repository } = await load();
		return { repository, lesson: createLessonController({ create: () => createLesson(deck) }, () => 0) };
	}

	it('saves nothing until an answer is marked', async () => {
		const { lesson, repository } = await open();
		lesson.leave();
		lesson.select('wrong', false);
		lesson.leave();
		expect(repository.attempts()).toEqual([]);
	});

	it('saves a marked miss, before or during its follow-up, as one attempt graded again', async () => {
		for (const intoFollowUp of [false, true]) {
			vi.stubGlobal('localStorage', memoryStorage());
			const { lesson, repository } = await open();
			lesson.select('wrong', true);
			if (intoFollowUp) {
				lesson.advance();
				lesson.select('x', false);
			}
			lesson.leave();
			lesson.leave();
			const [attempt, ...more] = repository.attempts();
			expect(more).toEqual([]);
			expect(attempt).toMatchObject({ ...q1, pickedId: 'wrong', correct: false });
			expect(attempt).not.toHaveProperty('followUp');
			expect(gradeOf(attempt!)).toBe('again');
		}
	});

	it('saves an answer that only waits for Continue in full', async () => {
		const { lesson, repository } = await open();
		lesson.select('wrong', true);
		lesson.advance();
		lesson.select('x', true);
		lesson.leave();
		expect(repository.attempts()).toMatchObject([{ ...q1, correct: false, followUp: { pickedId: 'x', correct: true } }]);
	});

	it('goes on after the browser brings the page back, without saving that answer twice', async () => {
		const { lesson, repository } = await open();
		lesson.select('wrong', true);
		lesson.leave();
		lesson.advance();
		lesson.select('x', true);
		lesson.advance();
		expect(repository.attempts()).toHaveLength(1);
		// The next question, and the same one after Retry, are answers of their own.
		lesson.select('right', true);
		lesson.advance();
		expect(repository.attempts()).toHaveLength(2);
		lesson.restart();
		lesson.select('right', true);
		lesson.leave();
		expect(repository.attempts().map((attempt) => attempt.questionId).sort()).toEqual(['q1', 'q1', 'q2']);
	});

	it('saves the answer again after Retry of a one-question lesson', async () => {
		const { createLessonController, repository } = await load();
		const lesson = createLessonController({ create: (rng) => createReviewLesson([entries[0]!], rng) }, () => 0);
		for (let round = 1; round <= 2; round++) {
			lesson.select('right', true);
			lesson.advance();
			expect(repository.attempts()).toHaveLength(round);
			lesson.restart();
		}
	});

	it('dates an answer by when it was marked, not when the learner left or moved on', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		try {
			for (const go of ['leave', 'advance'] as const) {
				vi.stubGlobal('localStorage', memoryStorage());
				vi.setSystemTime(new Date(2026, 11, 24, 21));
				const { lesson, repository } = await open();
				lesson.select('right', false);
				lesson.check();
				const markedAt = new Date().toISOString();
				vi.setSystemTime(new Date(2026, 11, 25, 9));
				lesson.select('wrong', true);
				lesson.check();
				lesson[go]();
				expect(repository.attempts()).toMatchObject([{ correct: true, at: markedAt, day: '2026-12-24' }]);
			}
		} finally {
			vi.useRealTimers();
		}
	});

	it('dates a miss by its own mark, not by a follow-up answered after midnight', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		try {
			for (const go of ['leave', 'advance'] as const) {
				vi.stubGlobal('localStorage', memoryStorage());
				vi.setSystemTime(new Date(2026, 11, 24, 23, 58));
				const { lesson, repository } = await open();
				lesson.select('wrong', true);
				const markedAt = new Date().toISOString();
				lesson.advance();
				vi.setSystemTime(new Date(2026, 11, 25, 8));
				lesson.select('x', true);
				lesson[go]();
				expect(repository.attempts()).toMatchObject([{ correct: false, followUp: { pickedId: 'x', correct: true }, at: markedAt, day: '2026-12-24' }]);
				if (go === 'leave') lesson.advance();
				// The next question is an answer of the new day.
				lesson.select('right', true);
				lesson.advance();
				expect(repository.attempts().map((attempt) => attempt.day).sort()).toEqual(['2026-12-24', '2026-12-25']);
			}
		} finally {
			vi.useRealTimers();
		}
	});

	it('clears a save in Review once the saved question has a marked answer', async () => {
		const { createLessonController, repository } = await load();
		repository.save(q1);
		const lesson = createLessonController({ create: (rng) => createReviewLesson([entries[0]!], rng), clearsSaves: true }, () => 0);
		lesson.select('wrong', true);
		lesson.leave();
		expect(repository.saves()).toEqual([]);
	});
});

it('names a follow-up by the pick that opened it, without the backticks of its code', async () => {
	vi.stubGlobal('localStorage', memoryStorage());
	const { createLessonController } = await load();
	const [question] = deck.questions;
	const options = [{ id: 'right', text: 'Right', explanation: 'e' }, { id: 'wrong', text: '`nums[-1]`', explanation: 'e' }];
	const coded = { ...deck, questions: [{ ...question!, options }] } as Deck;
	const lesson = createLessonController({ create: () => createLesson(coded) }, () => 0);
	lesson.select('wrong', true);
	lesson.advance();
	expect(lesson.flagLabel).toBe('The follow-up shown after picking "nums[-1]"');
	vi.unstubAllGlobals();
});

it('saves a flag on a follow-up with the wrong option that opened it', async () => {
	vi.stubGlobal('localStorage', memoryStorage());
	const { createLessonController } = await load();
	const lesson = createLessonController({ create: () => createLesson(deck) }, () => 0);
	lesson.select('wrong', true);
	lesson.advance();
	expect(lesson.flag('note')).toMatchObject({ ...q1, stage: 'followUp', optionId: 'wrong' });
	vi.unstubAllGlobals();
});
