import { describe, expect, it } from 'vitest';
import type { Curriculum, CurriculumDrill, CurriculumPath } from '#lib/content/curriculum.ts';
import { seededRng } from '#lib/domain/shuffle.ts';
import { attempt, deck } from '#lib/testing/fixtures.ts';
import type { Depth } from '#lib/content/depth.ts';
import { PRACTICE_SIZE, practiceEntries, practiceSession, practiceTrail, type PracticeScope } from './practice';

function path(id: string, branchId: string, skillIds: string[], depth: Depth = 'interview'): CurriculumPath {
	return {
		id,
		title: id.toUpperCase(),
		summary: 's',
		branchId,
		after: [],
		depth,
		skills: skillIds.map((skill, index) => ({
			kind: 'skill',
			id: skill,
			title: skill,
			pathId: id,
			branchId,
			line: 'main',
			after: index === 0 ? [] : [skillIds[index - 1]!],
			depth
		})),
		forks: [],
		checkpoints: [{ kind: 'checkpoint', id: `${id}-exam`, title: 'Exam', summary: 's', pathId: id, branchId, requires: skillIds, mix: [] }]
	};
}

function drill(questionId: string, pathId: string, skillId: string | undefined, extra: Partial<CurriculumDrill> = {}): CurriculumDrill {
	return { questionId, deckId: 'd', disposition: 'keep', pathId, skillId, covers: [], depth: 'interview', note: 'n', ...extra };
}

// Branch one: alpha (a1, a2) then gamma (g1). Branch two: beta (b1), then delta (d1), a Deep path.
const curriculum: Curriculum = {
	branches: [
		{ id: 'one', title: 'One', summary: 's', order: 1, paths: [path('alpha', 'one', ['a1', 'a2']), path('gamma', 'one', ['g1'])] },
		{ id: 'two', title: 'Two', summary: 's', order: 2, paths: [path('beta', 'two', ['b1']), path('delta', 'two', ['d1', 'd2'], 'deep')] }
	],
	drills: [
		drill('a1-x', 'alpha', 'a1'),
		drill('a1-y', 'alpha', 'a1', { disposition: 'rewrite' }),
		drill('a1-z', 'alpha', 'a1'),
		drill('a1-variant', 'alpha', 'a1', { variant: true }),
		drill('a2-x', 'alpha', 'a2'),
		drill('a2-y', 'alpha', 'a2'),
		drill('alpha-exam-q', 'alpha', undefined, { disposition: 'exam' }),
		drill('alpha-retired', 'alpha', undefined, { disposition: 'retire' }),
		drill('g1-x', 'gamma', 'g1'),
		drill('g1-y', 'gamma', 'g1'),
		drill('b1-x', 'beta', 'b1'),
		drill('d1-x', 'delta', 'd1', { depth: 'deep' }),
		drill('d2-x', 'delta', 'd2', { depth: 'deep' })
	],
	followUps: []
};

const decks = [deck('d', curriculum.drills.map((item) => ({ id: item.questionId })))];
const ids = (entries: { question: { id: string } }[]) => entries.map((entry) => entry.question.id);

const drillsOf = (scope: PracticeScope, level: Depth = 'deep') => practiceSession(curriculum, scope, level)?.bySkill;

describe('practiceSession', () => {
	it('draws a path from its own teaching drills, by skill, leaving out exam items, retired drills and fresh variants', () => {
		const bySkill = drillsOf({ kind: 'path', id: 'alpha' })!;
		expect([...bySkill.keys()]).toEqual(['a1', 'a2']);
		expect(bySkill.get('a1')!.map((item) => item.questionId)).toEqual(['a1-x', 'a1-y', 'a1-z']);
		expect(bySkill.get('a2')!.map((item) => item.questionId)).toEqual(['a2-x', 'a2-y']);
	});

	it('draws a branch from every path on it, and no other branch', () => {
		expect([...drillsOf({ kind: 'branch', id: 'one' })!.keys()]).toEqual(['a1', 'a2', 'g1']);
		expect([...drillsOf({ kind: 'branch', id: 'two' })!.keys()]).toEqual(['b1', 'd1', 'd2']);
	});

	it('names the path or branch and the branch whose accent the screen takes', () => {
		expect(practiceSession(curriculum, { kind: 'path', id: 'gamma' }, 'deep')).toMatchObject({ title: 'GAMMA', branchId: 'one' });
		expect(practiceSession(curriculum, { kind: 'branch', id: 'two' }, 'deep')).toMatchObject({ title: 'Two', branchId: 'two' });
	});

	it('leaves out what is deeper than the level (#155): a hidden path does not exist, and a branch loses it', () => {
		expect(drillsOf({ kind: 'path', id: 'delta' }, 'interview')).toBeUndefined();
		expect([...drillsOf({ kind: 'branch', id: 'two' }, 'interview')!.keys()]).toEqual(['b1']);
		expect(drillsOf({ kind: 'path', id: 'delta' }, 'deep')).toBeDefined();
	});

	it('is null for a path or branch that does not exist, and never mixes the two kinds of id', () => {
		expect(practiceSession(curriculum, { kind: 'path', id: 'nope' }, 'deep')).toBeNull();
		expect(practiceSession(curriculum, { kind: 'branch', id: 'nope' }, 'deep')).toBeNull();
		expect(practiceSession(curriculum, { kind: 'path', id: 'one' }, 'deep')).toBeNull();
		expect(practiceSession(curriculum, { kind: 'branch', id: 'alpha' }, 'deep')).toBeNull();
	});
});

describe('practiceEntries', () => {
	const branchOne = drillsOf({ kind: 'branch', id: 'one' })!;
	const alpha = drillsOf({ kind: 'path', id: 'alpha' })!;

	it('draws only skills the learner has started', () => {
		const attempts = [attempt('d', 'a1-x', '2026-01-01'), attempt('d', 'g1-x', '2026-01-01')];
		const entries = practiceEntries(branchOne, decks, attempts, seededRng(1));
		expect(ids(entries).sort()).toEqual(['a1-x', 'a1-y', 'a1-z', 'g1-x', 'g1-y']);
	});

	it('draws every skill in scope when none has started, so Practice always has questions', () => {
		const entries = practiceEntries(branchOne, decks, [attempt('d', 'b1-x', '2026-01-01')], seededRng(1));
		expect(ids(entries).sort()).toEqual(['a1-x', 'a1-y', 'a1-z', 'a2-x', 'a2-y', 'g1-x', 'g1-y']);
	});

	it('takes one question from each skill in turn, the skill practiced least recently first', () => {
		const attempts = [attempt('d', 'a1-x', '2026-01-03'), attempt('d', 'a2-x', '2026-01-01'), attempt('d', 'g1-x', '2026-01-02')];
		for (const seed of [1, 2, 3, 4]) {
			const entries = practiceEntries(branchOne, decks, attempts, seededRng(seed), 4);
			// a2 is stalest, then g1, then a1; the fourth question goes back to a2.
			expect(ids(entries).map((id) => id.slice(0, 2))).toEqual(['a2', 'g1', 'a1', 'a2']);
		}
	});

	it('asks a question never answered first, then the one answered least recently', () => {
		const attempts = [attempt('d', 'a1-x', '2026-01-02'), attempt('d', 'a1-y', '2026-01-01'), attempt('d', 'a1-y', '2026-01-05')];
		const onlyA1 = new Map([['a1', alpha.get('a1')!]]);
		for (const seed of [1, 2, 3]) {
			expect(ids(practiceEntries(onlyA1, decks, attempts, seededRng(seed)))).toEqual(['a1-z', 'a1-x', 'a1-y']);
		}
	});

	it('practicing again the same day moves on to other questions', () => {
		const before = [attempt('d', 'a1-x', '2026-01-01'), attempt('d', 'a2-x', '2026-01-01')];
		for (const seed of [1, 2, 3, 4, 5]) {
			const first = practiceEntries(alpha, decks, before, seededRng(seed), 2);
			const answered = ids(first).map((id) => attempt('d', id, '2026-01-02'));
			const again = practiceEntries(alpha, decks, [...before, ...answered], seededRng(seed), 2);
			expect(ids(again).some((id) => ids(first).includes(id))).toBe(false);
		}
	});

	it('an answer to an exam item or a retired drill starts no skill', () => {
		const attempts = [attempt('d', 'alpha-exam-q', '2026-01-01'), attempt('d', 'alpha-retired', '2026-01-01'), attempt('d', 'g1-x', '2026-01-01')];
		expect(ids(practiceEntries(branchOne, decks, attempts, seededRng(1))).sort()).toEqual(['g1-x', 'g1-y']);
	});

	it('asks a question shared by two skills once, and the second skill still gets its turn', () => {
		const shared = new Map([
			['s1', [drill('both', 'p', 's1'), drill('s1-a', 'p', 's1')]],
			['s2', [drill('both', 'p', 's2'), drill('s2-a', 'p', 's2')]],
			['s3', [drill('s3-a', 'p', 's3')]]
		]);
		const shown = [deck('d', [{ id: 'both' }, { id: 's1-a' }, { id: 's2-a' }, { id: 's3-a' }])];
		// s1 is stalest, then s2, then s3. "both" was never answered, so it leads s1 and s2.
		const attempts = [attempt('d', 's1-a', '2026-01-01'), attempt('d', 's2-a', '2026-01-02'), attempt('d', 's3-a', '2026-01-03')];
		for (const seed of [1, 2, 3, 4]) {
			expect(ids(practiceEntries(shared, shown, attempts, seededRng(seed), 3))).toEqual(['both', 's2-a', 's3-a']);
		}
	});

	it('draws nothing for a sitting of size 0', () => {
		expect(practiceEntries(alpha, decks, [], seededRng(1), 0)).toEqual([]);
	});

	it(`caps a sitting at ${PRACTICE_SIZE} questions and never repeats one`, () => {
		const many = new Map([
			['s1', Array.from({ length: 8 }, (_, index) => drill(`s1-${index}`, 'p', 's1'))],
			['s2', Array.from({ length: 8 }, (_, index) => drill(`s2-${index}`, 'p', 's2'))]
		]);
		const big = [deck('d', [...many.values()].flat().map((item) => ({ id: item.questionId })))];
		const entries = practiceEntries(many, big, [], seededRng(3));
		expect(entries).toHaveLength(PRACTICE_SIZE);
		expect(new Set(ids(entries)).size).toBe(PRACTICE_SIZE);
		expect(ids(entries).filter((id) => id.startsWith('s1'))).toHaveLength(5);
	});

	it('keeps drawing from the skills that have questions left once a skill runs out', () => {
		const entries = practiceEntries(branchOne, decks, [], seededRng(7));
		expect(entries).toHaveLength(7);
	});

	it('skips a drill whose question the decks no longer show, such as one deeper than the level', () => {
		const shown = [deck('d', [{ id: 'a1-x' }, { id: 'a2-y' }])];
		expect(ids(practiceEntries(alpha, shown, [], seededRng(2))).sort()).toEqual(['a1-x', 'a2-y']);
		// A started skill keeps only the questions still shown; one whose answered question is hidden is not started.
		expect(ids(practiceEntries(alpha, shown, [attempt('d', 'a2-x', '2026-01-01')], seededRng(2)))).toEqual(['a1-x', 'a2-y']);
		expect(ids(practiceEntries(alpha, shown, [attempt('d', 'a1-x', '2026-01-01')], seededRng(2)))).toEqual(['a1-x']);
		expect(practiceEntries(alpha, [deck('d', [{ id: 'other' }])], [], seededRng(2))).toEqual([]);
	});

	it('is reproducible for a seed and carries the deck and its heading', () => {
		const headed = [deck('d', curriculum.drills.map((item) => ({ id: item.questionId })), 'Which line?')];
		const first = practiceEntries(branchOne, headed, [], seededRng(9));
		expect(ids(practiceEntries(branchOne, headed, [], seededRng(9)))).toEqual(ids(first));
		expect(first[0]).toMatchObject({ deckId: 'd', heading: 'Which line?' });
	});
});

describe('practiceTrail', () => {
	it('ends path practice at the path, after its branch and earlier paths', () => {
		expect(practiceTrail(curriculum, [], { kind: 'path', id: 'gamma' }, 'deep')).toEqual({
			earlier: [
				{ kind: 'branch', id: 'one', title: 'One', mastered: false },
				{ kind: 'lesson', id: 'alpha', title: 'ALPHA', mastered: false }
			],
			title: 'GAMMA'
		});
	});

	it('is the branch alone for branch practice, and null for an unknown id', () => {
		expect(practiceTrail(curriculum, [], { kind: 'branch', id: 'two' }, 'deep')).toEqual({ earlier: [], title: 'Two' });
		expect(practiceTrail(curriculum, [], { kind: 'path', id: 'nope' }, 'deep')).toBeNull();
	});
});
