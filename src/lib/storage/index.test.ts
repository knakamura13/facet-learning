import { afterEach, expect, it, vi } from 'vitest';
import { examItems } from 'virtual:exam-items';
import { getRepository } from './index';
import { KEYS, MAX_ATTEMPTS } from './repository';

afterEach(() => vi.unstubAllGlobals());

it('keeps exam answers beyond the cap in the app’s own repository', () => {
	const data = new Map<string, string>();
	vi.stubGlobal('localStorage', {
		getItem: (key: string) => data.get(key) ?? null,
		setItem: (key: string, value: string) => void data.set(key, value),
		removeItem: (key: string) => void data.delete(key)
	});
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
