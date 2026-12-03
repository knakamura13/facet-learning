import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Deck } from '#lib/content/schema.ts';
import { createLesson, createReviewLesson } from '#lib/domain/lesson.ts';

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
