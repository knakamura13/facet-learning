import { describe, expect, it } from 'vitest';
import type { Curriculum, CurriculumDrill } from '#lib/content/curriculum.ts';
import { recordExams, withExamRecord } from '#lib/content/examRecord.ts';
import { loadCurriculum } from '#lib/content/loadCurriculum.ts';
import type { Attempt, Flag, LogEntry } from '#lib/storage/types.ts';
import { pilotReport, readExport, renderReport } from './report';

const curriculum = loadCurriculum('content/curriculum', 'content/decks');
const PATH = 'arrays-and-strings';
const path = curriculum.branches.flatMap((branch) => branch.paths).find((candidate) => candidate.id === PATH)!;
const lessons = curriculum.drills.filter((drill) => drill.pathId === PATH && drill.disposition === 'keep');
const teaching = lessons.filter((drill) => !drill.variant);
const variants = lessons.filter((drill) => drill.variant);
const exam = curriculum.drills.filter((drill) => drill.pathId === PATH && drill.disposition === 'exam');

let serial = 0;
function answer(drill: CurriculumDrill, day: string, correct: boolean, extra: Partial<Attempt> = {}): Attempt {
	serial++;
	return {
		id: `a${String(serial).padStart(4, '0')}`,
		at: `${day}T12:${String(Math.floor(serial / 60) % 60).padStart(2, '0')}:${String(serial % 60).padStart(2, '0')}.000Z`,
		day,
		deckId: drill.deckId,
		questionId: drill.questionId,
		pickedId: correct ? 'right' : 'wrong',
		correct,
		...(correct ? {} : { followUp: { pickedId: 'x', correct: true } }),
		...extra
	};
}

/** Noon on `day` on this computer's clock, which dates a skip, so the tests hold in every time zone. */
const localNoon = (day: string) => {
	const [year, month, date] = day.split('-').map(Number);
	return new Date(year!, month! - 1, date!, 12).toISOString();
};

const flag = (id: string, at: string, note: string, removed = false): Flag => ({
	id,
	at,
	deckId: teaching[1]!.deckId,
	questionId: teaching[1]!.questionId,
	stage: 'question',
	note,
	...(removed ? { removed: true as const } : {})
});

// Day 1: the lesson, missing the first card, which is answered again the same day (not counted).
// Day 2: the miss answered right, and every variant in Review: every skill mastered, the exam opens.
// Day 4: a sitting with two misses. Day 5: a sitting that passes. Day 6: a lesson card missed and left
// before its follow-up.
const [first, ...rest] = teaching;
const lapsed = teaching.find((drill) => drill.skillId !== first!.skillId)!;
const log: LogEntry[] = [
	answer(first!, '2026-12-01', false),
	...rest.map((drill) => answer(drill, '2026-12-01', true)),
	answer(first!, '2026-12-01', true),
	answer(first!, '2026-12-02', true),
	...variants.map((drill) => answer(drill, '2026-12-02', true, { reviewOf: { deckId: first!.deckId, questionId: first!.questionId } })),
	...exam.map((drill, index) => answer(drill, '2026-12-04', index > 1)),
	...exam.map((drill) => answer(drill, '2026-12-05', true)),
	answer(lapsed, '2026-12-06', false, { followUp: undefined }),
	{ id: 's1', at: localNoon('2026-12-06'), skip: { kind: 'path', id: 'growth-rates' } }
];

describe('readExport', () => {
	it('reads the snippet export as the app reads storage: one copy of each entry, open flags only, and the depth level', () => {
		const exported = readExport({
			attempts: [...log, log[0], { id: 'broken' }],
			flags: [flag('f1', '2026-12-02T10:00:00.000Z', 'a note'), flag('f2', '2026-12-02T10:00:00.000Z', '', true), { id: 'x' }],
			preferences: { depth: 'deep', sound: true }
		});
		expect(exported.log).toHaveLength(log.length);
		expect(exported.flags.map((one) => one.note)).toEqual(['a note']);
		expect(exported.level).toBe('deep');
		expect(exported.dropped).toBe(2);
	});

	it('takes a bare attempt array at the default level, and refuses anything without an attempt log', () => {
		const exported = readExport(log);
		expect(exported.level).toBe('interview');
		expect(exported.flags).toEqual([]);
		expect(() => readExport({ flags: [] })).toThrow(/attempt log/);
		expect(() => readExport(null)).toThrow(/attempt log/);
	});
});

describe('pilotReport', () => {
	const report = pilotReport(curriculum, { log, flags: [flag('f1', '2026-12-02T10:00:00.000Z', 'Two answers | both right?')], level: 'interview', dropped: 0 });

	it('lists each day with its gap, counting only the first try of each question that day', () => {
		expect(report.from).toBe('2026-12-01');
		expect(report.to).toBe('2026-12-06');
		expect(report.answers).toBe(log.length - 1);
		expect(report.skips).toBe(1);
		expect(report.days.map((day) => [day.day, day.gap])).toEqual([
			['2026-12-01', null],
			['2026-12-02', 1],
			['2026-12-04', 2],
			['2026-12-05', 1],
			['2026-12-06', 1]
		]);
		const [one, two, four] = report.days;
		expect(one).toMatchObject({ answers: teaching.length + 1, firstTries: teaching.length, firstTriesRight: teaching.length - 1, newQuestions: teaching.length, variants: 0, examItems: 0 });
		expect(two).toMatchObject({ firstTries: variants.length + 1, newQuestions: variants.length, variants: variants.length });
		expect(four).toMatchObject({ examItems: exam.length, firstTriesRight: exam.length - 2 });
	});

	it('gives each skill its misses, the day it was first mastered and its lapses', () => {
		const titleOf = (id: string) => path.skills.find((skill) => skill.id === id)!.title;
		const missedSkill = report.skills.find((row) => row.skill === titleOf(first!.skillId!))!;
		expect(missedSkill).toMatchObject({ path: path.title, firstSeen: '2026-12-01', masteredOn: '2026-12-02', daysToMaster: 1, slips: 0, misses: 1, followUpsRight: 1, followUps: 1 });
		expect(missedSkill.answered).toBe(missedSkill.drills);
		const lapsedSkill = report.skills.find((row) => row.skill === titleOf(lapsed.skillId!))!;
		expect(lapsedSkill).toMatchObject({ masteredOn: '2026-12-02', slips: 1, state: 'Practicing', misses: 1, followUpsRight: 0, followUps: 0 });
		// Growth rates was skipped, so it is listed though nothing on it was answered.
		expect(report.skills.filter((row) => row.path === 'Growth rates').every((row) => row.state === 'Skipped' && row.firstTries === 0)).toBe(true);
	});

	it('gives each exam the day it opened, every sitting and the day it passed', () => {
		const row = report.exams.find((candidate) => candidate.path === path.title)!;
		expect(row).toMatchObject({ checkpoint: path.checkpoints[0]!.title, openedOn: '2026-12-02', passedOn: '2026-12-05', daysOpenToPass: 3, state: 'Passed' });
		expect(row.sittings).toEqual([
			{ day: '2026-12-04', items: exam.length, misses: 2, passed: false },
			{ day: '2026-12-05', items: exam.length, misses: 0, passed: true }
		]);
	});

	it('never counts a skip as mastery or a slip, and counts a missed skill as slipped even when a skip follows', () => {
		const hash = curriculum.branches.flatMap((branch) => branch.paths).find((candidate) => candidate.id === 'hash-lookups')!;
		const primer = hash.skills.find((skill) => skill.skippable)!;
		const drills = curriculum.drills.filter((candidate) => candidate.pathId === hash.id && candidate.skillId === primer.id && candidate.disposition === 'keep');
		const skip = (day: string) => ({ id: `skip-${day}`, at: localNoon(day), skip: { kind: 'skill' as const, id: primer.id } });
		const row = (entries: LogEntry[]) =>
			pilotReport(curriculum, { log: entries, flags: [], level: 'interview', dropped: 0 }).skills.find((candidate) => candidate.skill === primer.title)!;

		// Missed on 12-01, skipped on 12-05 (no answers that day), missed again on 12-09: never mastered.
		expect(row([answer(drills[0]!, '2026-12-01', false), skip('2026-12-05'), answer(drills[0]!, '2026-12-09', false)])).toMatchObject({
			masteredOn: null,
			daysToMaster: null,
			slips: 0,
			state: 'Practicing'
		});
		// Mastered by answers on 12-01, missed on 12-02, then skipped the same evening: one slip.
		const missed = { ...answer(drills[0]!, '2026-12-02', false), at: localNoon('2026-12-02') };
		const later = { ...skip('2026-12-02'), at: new Date(Date.parse(localNoon('2026-12-02')) + 3_600_000).toISOString() };
		expect(row([...drills.map((drill) => answer(drill, '2026-12-01', true)), missed, later])).toMatchObject({ masteredOn: '2026-12-01', slips: 1, state: 'Skipped' });

		// Growth rates was skipped as a whole in the main log: its exam reads passed, but it was never offered.
		expect(report.exams.find((candidate) => candidate.path === 'Growth rates')).toBeUndefined();
	});

	it('opens an exam on the day a skipped primer opened it, a day with no answers and no row of its own', () => {
		const hash = curriculum.branches.flatMap((branch) => branch.paths).find((candidate) => candidate.id === 'hash-lookups')!;
		const primer = hash.skills.find((skill) => skill.skippable)!;
		const others = curriculum.drills.filter((candidate) => candidate.pathId === hash.id && candidate.disposition === 'keep' && candidate.skillId !== primer.id);
		const opened = pilotReport(curriculum, {
			log: [...others.map((drill) => answer(drill, '2026-12-01', true)), { id: 'skip-primer', at: localNoon('2026-12-03'), skip: { kind: 'skill', id: primer.id } }],
			flags: [],
			level: 'interview',
			dropped: 0
		});
		expect(opened.days.map((day) => day.day)).toEqual(['2026-12-01']);
		expect(opened.exams.find((candidate) => candidate.path === hash.title)).toMatchObject({ openedOn: '2026-12-03', sittings: [], state: 'Available' });
	});

	it('takes the earliest day as first seen, whatever order the times put the answers in', () => {
		// A time-zone change: the later answer carries the earlier day.
		const moved = pilotReport(curriculum, {
			log: [answer(first!, '2026-12-02', true, { at: '2026-12-02T01:00:00.000Z' }), answer(rest[0]!, '2026-12-01', true, { at: '2026-12-02T02:00:00.000Z' })],
			flags: [],
			level: 'interview',
			dropped: 0
		});
		expect(rest[0]!.skillId).toBe(first!.skillId);
		const skill = path.skills.find((one) => one.id === first!.skillId)!;
		expect(moved.skills.find((row) => row.skill === skill.title)).toMatchObject({ answered: 2, firstSeen: '2026-12-01' });
	});

	it('reads a sitting from the whole exam pool, as the app decides a pass at any level', () => {
		// Weighted paths has deep exam items that the Interview level hides; a sitting holding them still counts.
		const pool = curriculum.drills.filter((drill) => drill.pathId === 'weighted-paths' && drill.disposition === 'exam');
		const sat = pilotReport(curriculum, { log: pool.map((drill) => answer(drill, '2026-12-03', true)), flags: [], level: 'interview', dropped: 0 });
		expect(sat.days[0]!.examItems).toBe(pool.length);
		const row = sat.exams.find((candidate) => candidate.path === 'Weighted paths')!;
		expect(row.sittings).toEqual([{ day: '2026-12-03', items: pool.length, misses: 0, passed: true }]);
		expect(row.state).toBe('Passed');
	});

	describe('after an exam was edited', () => {
		const other = curriculum.branches.flatMap((branch) => branch.paths).find((candidate) => candidate.id === 'growth-rates')!;
		const otherExam = curriculum.drills.filter((drill) => drill.pathId === other.id && drill.disposition === 'exam');
		const edit = (id: string, change: Partial<CurriculumDrill>): Curriculum => {
			const edited = { ...curriculum, drills: curriculum.drills.map((drill) => (drill.questionId === id ? { ...drill, ...change } : drill)) };
			return withExamRecord(edited, recordExams(edited, recordExams(curriculum, {}, '2026-12-10'), '2026-12-10'));
		};
		const toOther = { pathId: other.id, checkpointId: other.checkpoints[0]!.id, covers: [], tests: undefined };
		const toFirst = { pathId: PATH, checkpointId: path.checkpoints[0]!.id, covers: [], tests: undefined };
		const reportOf = (full: Curriculum, entries: LogEntry[]) => pilotReport(full, { log: entries, flags: [], level: 'interview', dropped: 0 });
		const examOf = (from: ReturnType<typeof pilotReport>, title: string) => from.exams.find((candidate) => candidate.path === title);

		it('reads an earlier sitting as it was, with a question retired since', () => {
			const after = reportOf(edit(exam[0]!.questionId, { disposition: 'retire' }), log);
			const before = reportOf(curriculum, log);
			expect(after.exams).toEqual(before.exams);
			expect(after.days).toEqual(before.days);
			expect(after.missed).toEqual(before.missed);
		});

		it('gives a question that moved to the exam it was sat in', () => {
			const full = edit(exam[0]!.questionId, toOther);
			// Both the days around the change and long after it.
			const later = ['2026-12-11', '2027-03-01'].flatMap((day) => [exam[0]!, ...otherExam].map((drill) => answer(drill, day, true)));
			const after = reportOf(full, [...log, ...later]);
			expect(examOf(after, path.title)!.sittings.map((sitting) => [sitting.day, sitting.items])).toEqual([['2026-12-04', exam.length], ['2026-12-05', exam.length]]);
			expect(examOf(after, other.title)!.sittings.map((sitting) => [sitting.day, sitting.items])).toEqual([['2026-12-11', otherExam.length + 1], ['2027-03-01', otherExam.length + 1]]);
		});

		it('lists a missed question that moved under the exam that holds it now', () => {
			for (const [drill, change, where] of [
				[exam[0]!, toOther, other],
				[otherExam[0]!, toFirst, path]
			] as const) {
				const { missed } = reportOf(edit(drill.questionId, change), [answer(drill, '2026-12-04', false)]);
				expect(missed[0]!.where).toBe(`${where.checkpoints[0]!.title} (exam)`);
			}
		});
	});

	it('ranks the most-missed questions by their counted misses', () => {
		// Each missed once in two counted tries; the same-day retry of the first card does not count.
		expect(new Set(report.missed.map((row) => row.questionId))).toEqual(new Set([exam[0]!.questionId, exam[1]!.questionId, first!.questionId, lapsed.questionId]));
		expect(report.missed.every((row) => row.misses === 1 && row.firstTries === 2)).toBe(true);
		expect(report.missed.find((row) => row.questionId === exam[0]!.questionId)!.where).toBe(`${path.checkpoints[0]!.title} (exam)`);
	});

	it('renders Markdown with escaped cells, and shows skips, flags and unreadable records before the first answer', () => {
		const markdown = renderReport(report);
		expect(markdown).toContain('## Exams');
		expect(markdown).toContain(`2026-12-04: ${exam.length - 2}/${exam.length} fail; 2026-12-05: ${exam.length}/${exam.length} pass`);
		expect(markdown).toContain('Two answers \\| both right?');
		// No answers yet, but a skip, a flag and an unreadable record still show.
		const early = renderReport(
			pilotReport(curriculum, {
				log: [{ id: 'early-skip', at: localNoon('2026-12-01'), skip: { kind: 'path', id: 'growth-rates' } }],
				flags: [flag('f1', '2026-12-01T18:00:00.000Z', 'Confusing wording')],
				level: 'interview',
				dropped: 1
			})
		);
		expect(early).toContain('No answers yet, at the Interview level. 1 skips.');
		expect(early).toContain('1 records were unreadable and left out.');
		expect(early).toMatch(/\| Growth rates \| .+ \| Skipped \|/);
		expect(early).toContain('Confusing wording');
	});
});
