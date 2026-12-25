import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { examItems } from 'virtual:exam-items';
import { skipOf } from 'virtual:skip-of';
import { getRepository } from './index';
import { KEYS, MAX_ATTEMPTS } from './repository';

const data = new Map<string, string>();
beforeEach(() => {
	data.clear();
	vi.stubGlobal('localStorage', {
		getItem: (key: string) => data.get(key) ?? null,
		setItem: (key: string, value: string) => void data.set(key, value),
		removeItem: (key: string) => void data.delete(key)
	});
});
afterEach(() => vi.unstubAllGlobals());

it('keeps exam answers beyond the cap in the app’s own repository', () => {
	const [deckId, questionId] = examItems[0]!.split('/') as [string, string];
	const at = (i: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, 0, i)).toISOString();
	const rest = { day: '2026-01-01', pickedId: 'a', correct: true };
	const exam = { id: 'exam', at: at(0), deckId, questionId, ...rest };
	const others = Array.from({ length: MAX_ATTEMPTS }, (_, i) => ({ id: `r${i}`, at: at(i + 1), deckId: 'deck', questionId: 'q', ...rest }));
	data.set(KEYS.attempts, JSON.stringify([exam, ...others]));
	getRepository().recordAttempt({ deckId: 'deck', questionId: 'new', pickedId: 'a', correct: true });
	expect(getRepository().attempts()[0]).toEqual(exam);
	expect(getRepository().attempts()).toHaveLength(MAX_ATTEMPTS + 1);
});

it('dates an answer after the skip it undoes in the app’s own repository', () => {
	const [key, covers] = Object.entries(skipOf)[0]!;
	const [deckId, questionId] = key.split('/') as [string, string];
	const [kind, id] = covers.split(':');
	const skip = { id: 'skip', at: '2100-01-01T00:00:00.000Z', skip: { kind, id } };
	data.set(KEYS.attempts, JSON.stringify([skip]));
	expect(getRepository().recordAttempt({ deckId, questionId, pickedId: 'a', correct: true }).at).toBe('2100-01-01T00:00:00.001Z');
	expect(getRepository().recordAttempt({ deckId: 'deck', questionId: 'other', pickedId: 'a', correct: true }).at < skip.at).toBe(true);
});
