import { describe, expect, it } from 'vitest';
import { DEPTHS } from '#lib/content/depth.ts';
import { loadCurriculum } from '#lib/content/loadCurriculum.ts';
import { loadDecks } from '#lib/content/loadDecks.ts';
import type { Flag } from '#lib/storage/types.ts';
import { DEPTH_LEVELS, depthTitle } from './depthLevels';
import { flagEntries, pathOfQuestion, questionTitle } from './flagEntries';

const curriculum = loadCurriculum('content/curriculum', 'content/decks');
const decks = new Map(loadDecks('content/decks').map((deck) => [deck.id, deck]));

const drill = curriculum.drills.find((candidate) => decks.get(candidate.deckId)?.questions.some((q) => q.id === candidate.questionId))!;
const deck = decks.get(drill.deckId)!;

const flag = (id: string, at: string, questionId = drill.questionId): Flag => ({
	id,
	at,
	deckId: drill.deckId,
	questionId,
	stage: 'question',
	note: ''
});

describe('DEPTH_LEVELS', () => {
	it('names every level once, in the order of DEPTHS', () => {
		expect(DEPTH_LEVELS.map((level) => level.id)).toEqual([...DEPTHS]);
		for (const level of DEPTH_LEVELS) {
			expect(level.title).not.toBe('');
			expect(level.description).not.toBe('');
			expect(depthTitle(level.id)).toBe(level.title);
		}
	});
});

describe('questionTitle', () => {
	it('uses the question heading, else its prompt as one line', () => {
		const question = deck.questions.find((candidate) => candidate.id === drill.questionId)!;
		const title = questionTitle(deck, drill.questionId);
		expect(title).not.toBe('');
		expect(title).not.toContain('\n');
		if (question.heading) expect(title).toBe(question.heading);
	});

	it('shows a heading that holds code without its backticks', () => {
		const review = decks.get('arrays-and-strings-review')!;
		expect(review.questions.find((candidate) => candidate.id === 'empty-input-review')!.heading).toBe('Which call raises `IndexError`?');
		expect(questionTitle(review, 'empty-input-review')).toBe('Which call raises IndexError?');
	});

	it('falls back to the question id while the deck has not loaded or no longer has it', () => {
		expect(questionTitle(undefined, 'gone')).toBe('gone');
		expect(questionTitle(deck, 'gone')).toBe('gone');
	});
});

describe('pathOfQuestion', () => {
	it('finds the path and branch of a mapped question', () => {
		const found = pathOfQuestion(curriculum, drill.questionId)!;
		const branch = curriculum.branches.find((candidate) => candidate.id === found.branchId)!;
		expect(branch.paths.find((path) => path.id === drill.pathId)?.title).toBe(found.pathTitle);
	});

	it('is null for a question the curriculum does not map', () => {
		expect(pathOfQuestion(curriculum, 'gone')).toBeNull();
	});
});

describe('flagEntries', () => {
	it('lists the newest flag first and carries the title and path', () => {
		const entries = flagEntries([flag('a', '2026-01-01T00:00:00.000Z'), flag('b', '2026-02-01T00:00:00.000Z')], curriculum, decks);
		expect(entries.map((entry) => entry.flag.id)).toEqual(['b', 'a']);
		expect(entries[0]).toMatchObject({ title: questionTitle(deck, drill.questionId), pathTitle: pathOfQuestion(curriculum, drill.questionId)!.pathTitle });
	});

	it('keeps a flag whose question the curriculum no longer maps, without a path', () => {
		const [entry] = flagEntries([flag('a', '2026-01-01T00:00:00.000Z', 'gone')], curriculum, new Map());
		expect(entry).toMatchObject({ title: 'gone', pathTitle: null, branchId: null });
	});
});
