import { describe, expect, it } from 'vitest';
import type { CurriculumDrill, CurriculumPath, CurriculumSkill } from '#lib/content/curriculum.ts';
import { decksAt } from '#lib/domain/depth.ts';
import { advance, check, createReviewLesson, select } from '#lib/domain/lesson.ts';
import { teachingBySkill } from '#lib/domain/mastery.ts';
import { replay } from '#lib/domain/srs.ts';
import type { Deck } from '#lib/content/schema.ts';
import type { Attempt } from '#lib/storage/types.ts';
import { examItems } from 'virtual:exam-items';
import { reviewStatus, scheduleCounts } from './queue';

function deck(id: string, questionIds: string[], heading?: string): Deck {
	return {
		id,
		title: id,
		description: 'd',
		heading,
		questions: questionIds.map((qid) => ({
			id: qid,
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
}

let n = 0;
function attempt(deckId: string, questionId: string, day: string, correct = true): Attempt {
	n += 1;
	return {
		id: `id${String(n).padStart(6, '0')}`,
		at: `${day}T12:00:00.000Z`,
		day,
		deckId,
		questionId,
		pickedId: correct ? 'right' : 'wrong',
		correct,
		...(correct ? {} : { followUp: { pickedId: 'y', correct: false } })
	};
}

describe('reviewStatus', () => {
	const decks = [deck('alpha', ['a1', 'a2']), deck('beta', ['b1'])];

	it('has nothing scheduled before any attempt', () => {
		expect(reviewStatus(decks, [], '2026-10-10')).toEqual({ dueCount: 0, entries: [] });
	});

	it('holds a missed question the day it was missed, in the count too, until it is answered right (#217)', () => {
		const missed = [attempt('alpha', 'a1', '2026-10-10', false)];
		expect(reviewStatus(decks, missed, '2026-10-10').entries.map((entry) => entry.question.id)).toEqual(['a1']);
		expect(scheduleCounts(decks, missed, '2026-10-10')).toEqual({ dueCount: 1 });
		// A skill's Review holds it as well (#207), and another skill's does not.
		expect(reviewStatus(decks, missed, '2026-10-10', { only: new Set(['alpha/a1', 'alpha/a2']) }).dueCount).toBe(1);
		expect(reviewStatus(decks, missed, '2026-10-10', { only: new Set(['beta/b1']) }).dueCount).toBe(0);
		// A same-day retry answered right clears the miss; the schedule still counts the day's first answer.
		const retried = [...missed, attempt('alpha', 'a1', '2026-10-10')];
		expect(reviewStatus(decks, retried, '2026-10-10')).toMatchObject({ dueCount: 0, entries: [] });
		expect(scheduleCounts(decks, retried, '2026-10-10')).toEqual({ dueCount: 0 });
	});

	it('holds a question missed on a later same-day retry, after the due cards', () => {
		const log = [
			attempt('beta', 'b1', '2026-10-01'),
			attempt('alpha', 'a1', '2026-10-10'),
			attempt('alpha', 'a1', '2026-10-10', false)
		];
		expect(reviewStatus(decks, log, '2026-10-10').entries.map((entry) => entry.question.id)).toEqual(['b1', 'a1']);
	});

	it('is not due on the day of the attempt', () => {
		const status = reviewStatus(decks, [attempt('alpha', 'a1', '2026-10-10')], '2026-10-10');
		expect(status).toMatchObject({ dueCount: 0, entries: [] });
	});

	it('collects due questions from every deck, most overdue first', () => {
		const attempts = [
			attempt('beta', 'b1', '2026-10-05'),
			attempt('alpha', 'a1', '2026-10-01'),
			attempt('alpha', 'a2', '2026-10-09')
		];
		const status = reviewStatus(decks, attempts, '2026-10-10');
		expect(status.dueCount).toBe(3);
		expect(status.entries.map((e) => `${e.deckId}/${e.question.id}`)).toEqual(['alpha/a1', 'beta/b1', 'alpha/a2']);
	});

	it('brings back a missed question the next day', () => {
		const status = reviewStatus(decks, [attempt('alpha', 'a1', '2026-10-10', false)], '2026-10-11');
		expect(status.entries.map((e) => e.question.id)).toEqual(['a1']);
	});

	it('brings back a miss put right the same day, however far off the hard grade scheduled it', () => {
		const hard = { ...attempt('alpha', 'a1', '2026-10-13', false), followUp: { pickedId: 'x', correct: true } };
		const log = [
			...['2026-10-01', '2026-10-02', '2026-10-05'].map((day) => attempt('alpha', 'a1', day)),
			hard,
			attempt('alpha', 'a1', '2026-10-13')
		];
		expect(replay(log).get('alpha/a1')!.due > '2026-10-20').toBe(true);
		expect(scheduleCounts(decks, log, '2026-10-13').dueCount).toBe(0);
		expect(scheduleCounts(decks, log, '2026-10-14').dueCount).toBe(1);
		expect(reviewStatus(decks, log, '2026-10-14').entries.map((entry) => entry.question.id)).toEqual(['a1']);
		// Right on a later day is what mastery counts, so the card goes back to its schedule.
		expect(scheduleCounts(decks, [...log, attempt('alpha', 'a1', '2026-10-14')], '2026-10-15').dueCount).toBe(0);
	});

	it('runs every due question, most overdue first, with no sitting limit (#217)', () => {
		const many = deck('many', Array.from({ length: 14 }, (_, i) => `m${String(i).padStart(2, '0')}`));
		const attempts = many.questions.map((q, i) => attempt('many', q.id, `2026-09-${String(i + 1).padStart(2, '0')}`));
		const status = reviewStatus([many], attempts, '2026-10-10');
		expect(status.dueCount).toBe(14);
		expect(status.entries).toHaveLength(14);
		expect(status.entries[0].question.id).toBe('m00');
	});

	it('skips questions whose deck or id no longer exists', () => {
		const attempts = [attempt('gone', 'x', '2026-10-01'), attempt('alpha', 'removed', '2026-10-01'), attempt('alpha', 'a1', '2026-10-01')];
		const status = reviewStatus(decks, attempts, '2026-10-10');
		expect(status.entries.map((e) => e.question.id)).toEqual(['a1']);
		expect(status.dueCount).toBe(1);
	});
});

describe('reviewStatus limited to some questions', () => {
	const decks = [deck('d', ['a', 'b', 'c'])];
	const log = [attempt('d', 'a', '2026-01-01'), attempt('d', 'b', '2026-01-01'), attempt('d', 'c', '2026-01-01')];

	it('keeps only the named cards, and counts only those as due', () => {
		const everything = reviewStatus(decks, log, '2026-02-01');
		expect(everything.dueCount).toBe(3);
		const some = reviewStatus(decks, log, '2026-02-01', { only: new Set(['d/a', 'd/c']) });
		expect(some.dueCount).toBe(2);
		expect(some.entries.map((entry) => entry.question.id).sort()).toEqual(['a', 'c']);
	});

	it('is empty when none of the named cards is due', () => {
		expect(reviewStatus(decks, log, '2026-02-01', { only: new Set(['d/zzz']) }).entries).toEqual([]);
	});
});

describe('scheduleCounts', () => {
	const decks = [deck('alpha', ['a1', 'a2']), deck('beta', ['b1'])];

	it('agrees with reviewStatus on what is due', () => {
		const attempts = [
			attempt('beta', 'b1', '2026-10-05'),
			attempt('alpha', 'a1', '2026-10-01'),
			attempt('alpha', 'a2', '2026-10-09')
		];
		for (const today of ['2026-10-03', '2026-10-10']) {
			const full = reviewStatus(decks, attempts, today);
			expect(scheduleCounts(decks, attempts, today)).toEqual({ dueCount: full.dueCount });
		}
	});

	it('ignores attempts on questions that no longer exist', () => {
		expect(scheduleCounts(decks, [attempt('gone', 'x', '2026-10-01')], '2026-10-10')).toEqual({ dueCount: 0 });
	});
});

describe('questions saved with Review later', () => {
	const decks = [deck('alpha', ['a1', 'a2', 'a3']), deck('beta', ['b1'])];
	const ref = (deckId: string, questionId: string) => ({ deckId, questionId });
	const ids = (status: ReturnType<typeof reviewStatus>) => status.entries.map((e) => `${e.deckId}/${e.question.id}`);

	it('joins the next sitting and the count even when nothing is due, or it was never answered', () => {
		const attempts = [attempt('alpha', 'a1', '2026-10-10')];
		const saved = [ref('alpha', 'a1'), ref('beta', 'b1')];
		const status = reviewStatus(decks, attempts, '2026-10-10', { saved });
		expect(ids(status)).toEqual(['alpha/a1', 'beta/b1']);
		expect(status).toMatchObject({ dueCount: 2 });
		expect(scheduleCounts(decks, attempts, '2026-10-10', saved)).toEqual({ dueCount: 2 });
	});

	it('leads the sitting in the order saved, ahead of due cards, and counts a due one once', () => {
		const attempts = [attempt('alpha', 'a1', '2026-10-01'), attempt('alpha', 'a2', '2026-10-02')];
		const status = reviewStatus(decks, attempts, '2026-10-10', { saved: [ref('beta', 'b1'), ref('alpha', 'a2')] });
		expect(ids(status)).toEqual(['beta/b1', 'alpha/a2', 'alpha/a1']);
		expect(status.dueCount).toBe(3);
	});

	it('skips a saved question that no longer exists or is outside the sitting', () => {
		const saved = [ref('gone', 'x'), ref('alpha', 'zzz'), ref('beta', 'b1')];
		expect(scheduleCounts(decks, [], '2026-10-10', saved).dueCount).toBe(1);
		expect(reviewStatus(decks, [], '2026-10-10', { saved, only: new Set(['alpha/a1']) })).toMatchObject({
			dueCount: 0,
			entries: []
		});
	});

	it('appears in Review while saved and leaves once the save is cleared', () => {
		const saved = [ref('alpha', 'a3')];
		const attempts = [attempt('alpha', 'a1', '2026-10-01')];
		expect(ids(reviewStatus(decks, attempts, '2026-10-10', { saved }))).toEqual(['alpha/a3', 'alpha/a1']);
		const answered = [...attempts, attempt('alpha', 'a3', '2026-10-10')];
		expect(ids(reviewStatus(decks, answered, '2026-10-10', { saved: [] }))).toEqual(['alpha/a1']);
		expect(scheduleCounts(decks, answered, '2026-10-10', [])).toEqual({ dueCount: 1 });
	});
});

// Kyle, 2026-12-01 (#218): exam items are answered only on the exam page. A sitting begun today is
// the day's sitting, so Review must never ask one, or count one.
describe('exam items', () => {
	const [exam] = examItems;
	const [examDeck, examQuestion] = exam!.split('/') as [string, string];
	const decks = [deck(examDeck, [examQuestion, 'not-an-exam-item'])];
	const keys = (status: ReturnType<typeof reviewStatus>) => status.entries.map((e) => `${e.deckId}/${e.question.id}`);

	it('never joins Review or its count, missed, due or saved', () => {
		const missed = [attempt(examDeck, examQuestion, '2026-10-10', false), attempt(examDeck, 'not-an-exam-item', '2026-10-10', false)];
		expect(keys(reviewStatus(decks, missed, '2026-10-10'))).toEqual([`${examDeck}/not-an-exam-item`]);
		expect(scheduleCounts(decks, missed, '2026-10-10').dueCount).toBe(1);

		const due = [attempt(examDeck, examQuestion, '2026-10-01')];
		expect(reviewStatus(decks, due, '2026-10-10')).toEqual({ dueCount: 0, entries: [] });
		const saved = [{ deckId: examDeck, questionId: examQuestion }];
		expect(scheduleCounts(decks, [], '2026-10-10', saved)).toEqual({ dueCount: 0 });
	});

	it('so a Review sitting never begins the day\'s exam sitting', () => {
		const pool = examItems.map((key) => {
			const [deckId, questionId] = key.split('/') as [string, string];
			return { deckId, questionId };
		});
		const missedYesterday = pool.slice(0, 5).map((ref) => attempt(ref.deckId, ref.questionId, '2026-10-09', false));
		const sittingDecks = [...new Set(pool.map((ref) => ref.deckId))].map((id) => deck(id, pool.filter((ref) => ref.deckId === id).map((ref) => ref.questionId)));
		expect(reviewStatus(sittingDecks, missedYesterday, '2026-10-10').entries).toEqual([]);
	});
});

describe('fresh review variants', () => {
	const decks = [deck('alpha', ['a1', 'a2', 'a3']), deck('beta', ['original', 'fresh', 'older', 'other-skill'])];
	const mapping = (deckId: string, questionId: string, skillId: string, variant?: true): CurriculumDrill => ({
		deckId, questionId, skillId, variant, disposition: 'keep', pathId: 'path', covers: [], depth: 'interview', note: 'drill'
	});
	const drills = [
		...['a1', 'a2', 'a3'].map((id) => mapping('alpha', id, 'same')),
		mapping('beta', 'original', 'same'),
		mapping('beta', 'fresh', 'same', true),
		mapping('beta', 'older', 'same', true),
		mapping('beta', 'other-skill', 'different', true)
	];

	const bySkill = new Map([
		['same', drills.filter((drill) => drill.skillId === 'same')],
		['different', drills.filter((drill) => drill.skillId === 'different')]
	]);

	it('uses the tree’s positional assignment for a legacy drill', () => {
		const skill = (id: string): CurriculumSkill => ({
			kind: 'skill', id, title: id, pathId: 'legacy', branchId: 'branch', line: 'main', after: [], depth: 'interview'
		});
		const path: CurriculumPath = {
			id: 'legacy', title: 'Legacy', summary: 's', branchId: 'branch', after: [], depth: 'interview',
			skills: [skill('first'), skill('second')], forks: [], checkpoints: []
		};
		const older = (questionId: string, disposition: CurriculumDrill['disposition']): CurriculumDrill => ({
			deckId: 'older-deck', questionId, disposition, pathId: 'legacy', covers: [], depth: 'interview', note: 'drill'
		});
		const fresh = (questionId: string, skillId: string): CurriculumDrill => ({
			...older(questionId, 'keep'), deckId: 'legacy-review', skillId, variant: true
		});
		// Skill-less drills pair with skills in order, and a retired one takes no place.
		const resolved = teachingBySkill(path, [
			older('retired', 'retire'),
			older('legacy', 'rewrite'),
			older('later', 'rewrite'),
			fresh('first-variant', 'first'),
			fresh('second-variant', 'second')
		]);
		const legacyDecks = [deck('older-deck', ['retired', 'legacy', 'later']), deck('legacy-review', ['first-variant', 'second-variant'])];
		const original = attempt('older-deck', 'legacy', '2026-10-09');
		const status = reviewStatus(legacyDecks, [original], '2026-10-10', { bySkill: resolved });
		expect(status.entries[0]).toMatchObject({
			deckId: 'legacy-review',
			question: { id: 'first-variant' },
			reviewOf: { deckId: original.deckId, questionId: original.questionId }
		});
	});

	it('uses distinct fresh siblings without displacing due misses or using unmarked drills', () => {
		const log = [
			attempt('beta', 'older', '2026-10-07'),
			attempt('beta', 'older', '2026-10-08'),
			attempt('alpha', 'a1', '2026-10-08'),
			attempt('alpha', 'a2', '2026-10-09'),
			attempt('alpha', 'a3', '2026-10-09', false)
		];
		const status = reviewStatus(decks, log, '2026-10-10', { bySkill: bySkill });
		expect(status.dueCount).toBe(3);
		expect(status.entries.map((entry) => entry.question.id)).toEqual(['fresh', 'older', 'a3']);
	});

	it('reserves due siblings and advances the original card from the saved variant attempt', () => {
		const log = [
			attempt('alpha', 'a1', '2026-10-08'),
			attempt('beta', 'older', '2026-10-09', false)
		];
		const status = reviewStatus(decks, log, '2026-10-10', { only: new Set(['alpha/a1']), bySkill: bySkill });
		expect(status.entries.map((entry) => entry.question.id)).toEqual(['fresh']);
		const lesson = createReviewLesson(status.entries);
		const [completed] = advance(check(select(lesson, 'right'))).completed;
		expect(completed).toMatchObject({
			deckId: 'beta', questionId: 'fresh', reviewOf: { deckId: 'alpha', questionId: 'a1' }
		});
		const reviewed = [...log, { ...attempt('beta', 'fresh', '2026-10-10'), ...completed }];
		expect(scheduleCounts(decks, reviewed, '2026-10-10').dueCount).toBe(1);
		expect(replay(reviewed).get('alpha/a1')?.due).toBe('2026-10-13');
		expect(replay(reviewed).get('beta/fresh')?.due).toBe('2026-10-11');
	});

	it('asks a saved question as itself, and never uses it as another card’s variant', () => {
		const log = [attempt('alpha', 'a1', '2026-10-08')];
		const saved = [{ deckId: 'alpha', questionId: 'a1' }, { deckId: 'beta', questionId: 'fresh' }];
		const status = reviewStatus(decks, log, '2026-10-10', { bySkill, saved });
		expect(status.entries.map((entry) => entry.question.id)).toEqual(['a1', 'fresh']);
		expect(status.entries.every((entry) => !entry.reviewOf)).toBe(true);
	});

	it('asks a missed question as itself, so answering it right is what clears the miss', () => {
		// The day's first answer was right, so the card reads correct, but a retry missed it.
		const log = [attempt('alpha', 'a1', '2026-10-08'), attempt('alpha', 'a1', '2026-10-10'), attempt('alpha', 'a1', '2026-10-10', false)];
		const status = reviewStatus(decks, log, '2026-10-10', { bySkill });
		expect(status.entries.map((entry) => entry.question.id)).toEqual(['a1']);
		expect(status.entries[0]!.reviewOf).toBeUndefined();
	});

	it('asks a miss put right the same day as itself, even when a variant had already moved its card that day', () => {
		const log = [
			attempt('alpha', 'a1', '2026-10-08'),
			{ ...attempt('beta', 'fresh', '2026-10-10'), reviewOf: { deckId: 'alpha', questionId: 'a1' } },
			attempt('alpha', 'a1', '2026-10-10', false),
			attempt('alpha', 'a1', '2026-10-10')
		];
		expect(replay(log).get('alpha/a1')).toMatchObject({ correct: true, due: '2026-10-13' });
		const { entries } = reviewStatus(decks, log, '2026-10-13', { only: new Set(['alpha/a1']), bySkill });
		expect(entries.map((entry) => entry.question.id)).toEqual(['a1']);
		expect(entries[0]!.reviewOf).toBeUndefined();
	});

	it('falls back when siblings are due or have already been seen today', () => {
		const log = [
			attempt('beta', 'older', '2026-10-07', false),
			attempt('alpha', 'a1', '2026-10-08'),
			attempt('beta', 'fresh', '2026-10-10')
		];
		const status = reviewStatus(decks, log, '2026-10-10', { bySkill: bySkill });
		expect(status.entries.map((entry) => entry.question.id)).toEqual(['older', 'a1']);
		expect(status.entries.every((entry) => !entry.reviewOf)).toBe(true);
	});

	it('offers no deeper card, due or fresh, once the decks are filtered to a level (#155)', () => {
		const depths = { a2: 'deep', fresh: 'deep' } as const;
		const log = [attempt('alpha', 'a1', '2026-10-08'), attempt('alpha', 'a2', '2026-10-08')];
		expect(reviewStatus(decks, log, '2026-10-10', { bySkill: bySkill }).dueCount).toBe(2);
		const shown = decksAt(decks, 'interview', depths);
		const status = reviewStatus(shown, log, '2026-10-10', { bySkill: bySkill });
		// a2 is due but deep, and the deep sibling `fresh` would have been a1's variant.
		expect(status.dueCount).toBe(1);
		expect(status.entries.map((entry) => entry.question.id)).toEqual(['older']);
		expect(scheduleCounts(shown, log, '2026-10-10').dueCount).toBe(1);
	});
});
