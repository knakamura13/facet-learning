import { describe, expect, it } from 'vitest';
import { branchOfDeck, pathOfQuestion } from './curriculum.ts';
import { loadCurriculum } from './loadCurriculum.ts';

const curriculum = loadCurriculum('content/curriculum', 'content/decks');

describe('branchOfDeck', () => {
	it('finds the branch through the path a deck drills', () => {
		expect(branchOfDeck(curriculum, 'boundary-search')).toBe('sequences-and-search');
		expect(branchOfDeck(curriculum, 'exact-search')).toBe('sequences-and-search');
	});

	it('is null for a deck no drill maps', () => {
		expect(branchOfDeck(curriculum, 'no-such-deck')).toBeNull();
	});

	it('maps every drilled deck to a branch that exists', () => {
		const branches = new Set(curriculum.branches.map((branch) => branch.id));
		for (const deckId of new Set(curriculum.drills.map((drill) => drill.deckId))) {
			expect(branches.has(branchOfDeck(curriculum, deckId) ?? '')).toBe(true);
		}
	});
});

describe('pathOfQuestion', () => {
	it("finds every drilled question's own path and branch, as a Review names a miss (#217)", () => {
		for (const drill of curriculum.drills) {
			const found = pathOfQuestion(curriculum, drill.deckId, drill.questionId);
			expect(found?.path.id).toBe(drill.pathId);
			expect(curriculum.branches.find((branch) => branch.id === found?.branchId)?.paths).toContain(found?.path);
		}
	});

	it('is null for a question no drill maps', () => {
		expect(pathOfQuestion(curriculum, 'exact-search', 'no-such-question')).toBeNull();
		expect(pathOfQuestion(curriculum, 'no-such-deck', 'q')).toBeNull();
	});
});
