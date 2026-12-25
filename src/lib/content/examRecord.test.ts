import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'yaml';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { curriculum as shipped } from 'virtual:curriculum';
import { addDays } from '#lib/domain/days.ts';
import { checkpointPassed, curriculumAt, failedSitting, FORMER_EXAM_DAYS } from '#lib/domain/depth.ts';
import { drawExam, EXAM_SIZE } from '#lib/domain/exam.ts';
import { projectCurriculum } from '#lib/domain/mastery.ts';
import { seededRng } from '#lib/domain/shuffle.ts';
import { countedByQuestion } from '#lib/domain/srs.ts';
import type { Attempt } from '#lib/storage/types.ts';
import { examItemKeys, type Curriculum, type CurriculumCheckpoint, type CurriculumDrill } from './curriculum.ts';
import { DEPTHS } from './depth.ts';
import { examDrills } from './examPool.ts';
import { examRecordSchema, examRecordYaml, recordExams, withExamRecord, type ExamRecord } from './examRecord.ts';
import { mainExamRecord } from './loadCurriculum.ts';

const CHANGED = '2026-06-01';
const allPaths = (from: Curriculum) => from.branches.flatMap((branch) => branch.paths);
/** The curriculum with every exam as it is now and no memory of how it was. */
const forget = (from: Curriculum) => allPaths(from).flatMap((path) => path.checkpoints).reduce((kept, one) => editCheckpoint(kept, one.id, () => ({ since: undefined, former: undefined })), from);
// Changes recorded for the shipped exams would mix with the ones made here, so these tests start without them.
const curriculum = forget(shipped);
const checkpoints = allPaths(curriculum).flatMap((path) => path.checkpoints);
const first = recordExams(curriculum, {}, CHANGED);

type Rng = () => number;
const pick = <T>(items: readonly T[], rng: Rng): T => items[Math.floor(rng() * items.length)]!;
const editDrill = (from: Curriculum, id: string, change: Partial<CurriculumDrill>): Curriculum => ({
	...from,
	drills: from.drills.map((drill) => (drill.questionId === id ? { ...drill, ...change } : drill))
});
function editCheckpoint(from: Curriculum, id: string, change: (checkpoint: CurriculumCheckpoint) => Partial<CurriculumCheckpoint>): Curriculum {
	const paths = (branch: Curriculum['branches'][number]) =>
		branch.paths.map((path) => ({ ...path, checkpoints: path.checkpoints.map((one) => (one.id === id ? { ...one, ...change(one) } : one)) }));
	return { ...from, branches: from.branches.map((branch) => ({ ...branch, paths: paths(branch) })) };
}

let added = 0;
/** The edits an exam can go through, each on one question of the checkpoint's pool. */
const EDITS: Record<string, (from: Curriculum, checkpoint: CurriculumCheckpoint, item: CurriculumDrill, rng: Rng) => Curriculum> = {
	'retire a question': (from, _, item) => editDrill(from, item.questionId, { disposition: 'retire', covers: [], tests: undefined, checkpointId: undefined }),
	'move a question to another deck': (from, _, item) => editDrill(from, item.questionId, { deckId: 'another-deck' }),
	'move a question to another exam': (from, checkpoint, item, rng) => {
		const to = pick(checkpoints.filter((one) => one.id !== checkpoint.id), rng);
		return editDrill(from, item.questionId, { pathId: to.pathId, checkpointId: to.id, covers: [], tests: undefined });
	},
	'add a question to the pool': (from, checkpoint, item) => ({
		...from,
		drills: [...from.drills, { ...item, questionId: `added-${added++}`, checkpointId: checkpoint.id }]
	}),
	'add a kind to the mix': (from, checkpoint, item) =>
		editDrill(editCheckpoint(from, checkpoint.id, (one) => ({ mix: [...one.mix, 'new-kind'] })), item.questionId, { covers: [...item.covers, 'new-kind'] }),
	'take a kind off a question': (from, _, item) => editDrill(from, item.questionId, { covers: [] })
};

const poolOf = (from: Curriculum, checkpointId: string) => {
	const path = allPaths(from).find((one) => one.checkpoints.some((checkpoint) => checkpoint.id === checkpointId))!;
	return examDrills(path, from.drills).get(checkpointId)!;
};

/** Sittings of every exam before the change: whole and cut short, with zero to two misses, at either level. */
function sittings(seed: number, last = addDays(CHANGED, -2)): Attempt[] {
	const rng = seededRng(seed);
	const log: Attempt[] = [];
	for (const level of DEPTHS) {
		const shown = curriculumAt(curriculum, level);
		for (const path of allPaths(shown)) {
			for (const checkpoint of path.checkpoints) {
				const drawn = drawExam(examDrills(path, shown.drills).get(checkpoint.id)!, checkpoint.mix, EXAM_SIZE, rng);
				const day = addDays(last, -Math.floor(rng() * 20));
				const misses = Math.floor(rng() * 3);
				const answered = rng() < 0.2 ? drawn.slice(0, 4) : drawn;
				answered.forEach((item, index) =>
					log.push({ id: `${seed}-${log.length}`, at: `${day}T10:${String(index).padStart(2, '0')}:00.000Z`, day, deckId: item.deckId, questionId: item.questionId, pickedId: 'x', correct: index >= misses })
				);
			}
		}
	}
	return log;
}

const passes = (from: Curriculum, log: readonly Attempt[]) => {
	const counted = countedByQuestion(log);
	return checkpoints.filter((checkpoint) => checkpointPassed(from, checkpoint.id, counted)).map((one) => one.id);
};

/** Every exam edited `kinds` in turn, a week apart, each change recorded. */
function edited(kinds: readonly string[], seed: number): Curriculum {
	const rng = seededRng(seed);
	let current: Curriculum = curriculum;
	let record: ExamRecord = first;
	kinds.forEach((kind, step) => {
		for (const checkpoint of checkpoints) {
			const pool = poolOf(current, checkpoint.id);
			if (pool.length > 0) current = EDITS[kind]!(current, allPaths(current).flatMap((path) => path.checkpoints).find((one) => one.id === checkpoint.id)!, pick(pool, rng), rng);
		}
		record = recordExams(current, record, addDays(CHANGED, step * 7));
	});
	return withExamRecord(current, record);
}

describe('a pass after its exam is edited', () => {
	const LOGS = 3;

	it.each(Object.keys(EDITS))('%s: every pass stays and no failed sitting becomes one', (kind) => {
		let lost = 0;
		for (let seed = 1; seed <= LOGS; seed++) {
			const log = sittings(seed);
			const before = passes(curriculum, log);
			expect(before.length).toBeGreaterThan(0);
			expect(before.length).toBeLessThan(checkpoints.length);
			const after = edited([kind], seed);
			expect(passes(after, log), `seed ${seed}`).toEqual(before);
			// Without the record, the same edit judges the old sittings by the new exam.
			const bare = passes(forget(after), log);
			lost += before.filter((id) => !bare.includes(id)).length;
		}
		if (kind !== 'add a question to the pool') expect(lost).toBeGreaterThan(0);
	});

	it('holds through several edits in a row', () => {
		for (let seed = 1; seed <= LOGS; seed++) {
			const rng = seededRng(seed * 101);
			const kinds = Array.from({ length: 4 }, () => pick(Object.keys(EDITS), rng));
			const log = sittings(seed);
			expect(passes(edited(kinds, seed), log), kinds.join(', ')).toEqual(passes(curriculum, log));
		}
	});

	it('counts a sitting of the old exam until the change has reached everyone, and the new exam from the start', () => {
		const checkpoint = checkpoints.find((one) => one.mix.length > 0)!;
		const pool = poolOf(curriculum, checkpoint.id);
		const [missed, ...rest] = [...drawExam(pool, checkpoint.mix, EXAM_SIZE, seededRng(3))].sort((a, b) => rankOf(b) - rankOf(a));
		function rankOf(item: CurriculumDrill) {
			return pool.filter((one) => one !== item && one.covers.some((kind) => item.covers.includes(kind))).length;
		}
		const on = (day: string): Attempt[] =>
			[missed!, ...rest].map((item) => ({ id: item.questionId, at: `${day}T10:00:00.000Z`, day, deckId: item.deckId, questionId: item.questionId, pickedId: 'x', correct: item !== missed }));
		expect(checkpointPassed(curriculum, checkpoint.id, on(CHANGED))).toBe(true);
		// The missed question becomes the only one of a new kind, so the new exam fails this sitting.
		const changed = editDrill(editCheckpoint(curriculum, checkpoint.id, (one) => ({ mix: [...one.mix, 'new-kind'] })), missed!.questionId, { covers: [...missed!.covers, 'new-kind'] });
		const after = withExamRecord(changed, recordExams(changed, first, CHANGED));
		expect(checkpointPassed(after, checkpoint.id, on(addDays(CHANGED, FORMER_EXAM_DAYS)))).toBe(true);
		expect(checkpointPassed(after, checkpoint.id, on(addDays(CHANGED, FORMER_EXAM_DAYS + 1)))).toBe(false);
		const all = pool.map((item) => ({ ...on(CHANGED)[0]!, id: item.questionId, deckId: item.deckId, questionId: item.questionId, correct: true }));
		for (const day of [addDays(CHANGED, -1), addDays(CHANGED, 400)]) expect(checkpointPassed(after, checkpoint.id, all.map((one) => ({ ...one, day })))).toBe(true);
		// The result says what the tree says, on each side of the last day.
		const result = (day: string) => failedSitting(after, checkpoint.id, poolOf(after, checkpoint.id), [...checkpoint.mix, 'new-kind'], on(day));
		expect(result(addDays(CHANGED, FORMER_EXAM_DAYS))).toBeUndefined();
		expect(result(addDays(CHANGED, FORMER_EXAM_DAYS + 1))).toBe('You can miss one, but this was the only question of its kind.');
	});

	it('counts a sitting that only the new exam passes from the day before the change, and no earlier', () => {
		const checkpoint = checkpoints.find((one) => one.mix.length === 0 && poolOf(curriculum, one.id).length >= EXAM_SIZE)!;
		const pool = poolOf(curriculum, checkpoint.id);
		// Two misses fail the old exam. The new one no longer asks the first.
		const changed = editDrill(curriculum, pool[0]!.questionId, { disposition: 'retire' });
		const after = withExamRecord(changed, recordExams(changed, first, CHANGED));
		const on = (day: string) => pool.map((item, index): Attempt => ({ id: item.questionId, at: `${day}T10:00:00.000Z`, day, deckId: item.deckId, questionId: item.questionId, pickedId: 'x', correct: index > 1 }));
		expect(checkpointPassed(after, checkpoint.id, on(addDays(CHANGED, -1)))).toBe(true);
		expect(checkpointPassed(after, checkpoint.id, on(addDays(CHANGED, -2)))).toBe(false);
	});

	it('says how many misses count, when another device answered the sitting first that day', () => {
		const checkpoint = checkpoints.find((one) => one.mix.length === 0 && poolOf(curriculum, one.id).length >= EXAM_SIZE)!;
		const pool = poolOf(curriculum, checkpoint.id).slice(0, EXAM_SIZE);
		const sat = (hour: string, wrong: number) =>
			pool.map((item, index): Attempt => ({ id: `${hour}-${index}`, at: `${CHANGED}T${hour}:00:00.000Z`, day: CHANGED, deckId: item.deckId, questionId: item.questionId, pickedId: 'x', correct: index >= wrong }));
		const result = (log: Attempt[]) => failedSitting(curriculum, checkpoint.id, poolOf(curriculum, checkpoint.id), checkpoint.mix, log);
		for (const missedHere of [0, 1]) expect(result([...sat('12', missedHere), ...sat('10', 2)])).toBe('You missed 2, and passing allows 1.');
		expect(result(sat('12', 1))).toBeUndefined();
	});

	it('keeps the paths after it open, and its answers out of Review and safe from trimming', () => {
		const path = allPaths(curriculum).find((one) => one.id === 'arrays-and-strings')!;
		const pool = poolOf(curriculum, path.checkpoints[0]!.id);
		const day = '2026-01-05';
		const log = pool.map((item, index): Attempt => ({ id: `p${index}`, at: `${day}T10:00:00.000Z`, day, deckId: item.deckId, questionId: item.questionId, pickedId: 'x', correct: true }));
		const [retired, moved] = pool as [CurriculumDrill, CurriculumDrill];
		const changed = editDrill(editDrill(curriculum, retired.questionId, { disposition: 'retire' }), moved.questionId, { deckId: 'another-deck' });
		const after = withExamRecord(changed, recordExams(changed, first, CHANGED));
		const view = projectCurriculum(after, log, 'interview', new Map(), '2026-12-01').branches.flatMap((branch) => branch.paths);
		expect(view.find((one) => one.id === path.id)!.checkpoints[0]!.state).toBe('passed');
		expect(view.find((one) => one.id === 'pointer-scans')!.main[0]!.lockedBy).toEqual([]);
		const keys = examItemKeys(after);
		for (const key of [`${retired.deckId}/${retired.questionId}`, `${moved.deckId}/${moved.questionId}`, `another-deck/${moved.questionId}`]) expect(keys).toContain(key);
		expect(new Set(keys).size).toBe(keys.length);
	});
});

describe('the exam record', () => {
	const [checkpoint] = checkpoints;
	const [item] = poolOf(curriculum, checkpoint!.id);
	const without = { ...curriculum, drills: curriculum.drills.filter((drill) => drill !== item) };

	it('fails the build when an exam question is deleted or renamed, and will not record it', () => {
		const message = `exam question "${item!.questionId}" is in content/exams.yaml but no longer in content/decks. If it never reached main, run \`pnpm exams\`. If it did, keep it under its id and set its mapping to retire`;
		for (const gone of [without, editDrill(curriculum, item!.questionId, { questionId: 'a-new-name' })]) {
			expect(() => withExamRecord(gone, first)).toThrow(message);
			expect(() => recordExams(gone, first, CHANGED)).toThrow(message);
		}
	});

	it('still guards a question the exam dropped long ago', () => {
		const retired = editDrill(curriculum, item!.questionId, { disposition: 'retire' });
		const record = recordExams(retired, first, CHANGED);
		expect(() => withExamRecord(retired, record)).not.toThrow();
		expect(() => withExamRecord(without, record)).toThrow(/no longer in content\/decks/);
	});

	it('fails when an exam question turns into a teaching drill or a recorded checkpoint is gone', () => {
		expect(() => withExamRecord(editDrill(curriculum, item!.questionId, { disposition: 'keep' }), first)).toThrow(/can only be retired/);
		expect(() => withExamRecord(editCheckpoint(curriculum, checkpoint!.id, () => ({ id: 'renamed' })), first)).toThrow(`checkpoint "${checkpoint!.id}" is in content/exams.yaml but no longer on the tree`);
	});

	it('fails until a change is recorded, and not for a reordered list', () => {
		const grown = { ...curriculum, drills: [...curriculum.drills, { ...item!, questionId: 'brand-new' }] };
		expect(() => withExamRecord(grown, first)).toThrow(/Run `pnpm exams`/);
		expect(() => withExamRecord(grown, recordExams(grown, first, CHANGED))).not.toThrow();
		expect(() => withExamRecord(curriculum, {})).toThrow(/Run `pnpm exams`/);
		const reordered = { ...curriculum, drills: curriculum.drills.filter((drill) => drill.checkpointId || drill.disposition !== 'exam').concat(curriculum.drills.filter((drill) => !drill.checkpointId && drill.disposition === 'exam').reverse()) };
		const single = new Set(allPaths(curriculum).filter((path) => path.checkpoints.length === 1).map((path) => path.checkpoints[0]!.id));
		const again = recordExams(reordered, first, CHANGED);
		for (const id of single) expect(again[id], id).toBe(first[id]);
	});

	it('records an exam that lost its last question, so its passes stay', () => {
		const empty = poolOf(curriculum, checkpoint!.id).reduce((from, one) => editDrill(from, one.questionId, { disposition: 'retire' }), curriculum as Curriculum);
		const after = withExamRecord(empty, recordExams(empty, first, CHANGED));
		const log = sittings(1);
		expect(checkpointPassed(after, checkpoint!.id, log)).toBe(checkpointPassed(curriculum, checkpoint!.id, log));
	});

	it('reads back as it was written', () => {
		const changed = edited(['retire a question', 'add a kind to the mix'], 1);
		const record = recordExams(changed, recordExams(changed, first, '2026-07-01'), '2026-08-01');
		// The last version of an exam that lost every question has none.
		const [id, versions] = Object.entries(record)[0]!;
		const emptied = { ...record, [id]: [...versions, { ...versions.at(-1)!, from: '2999-01-01', mix: [], items: [] }] };
		for (const one of [first, record, emptied]) expect(examRecordSchema.parse(parse(examRecordYaml(one)))).toEqual(one);
	});

	it('rejects versions out of order', () => {
		const [only] = first[checkpoint!.id]!;
		const parsed = (...froms: (string | undefined)[]) => examRecordSchema.safeParse({ x: froms.map((from) => ({ ...only, ...(from ? { from } : {}) })) }).success;
		expect(parsed(undefined, '2026-01-01', '2026-02-01')).toBe(true);
		expect(parsed(undefined, '2026-02-01', '2026-01-01')).toBe(false);
		expect(parsed(undefined, undefined)).toBe(false);
		expect(parsed('2026-01-01')).toBe(false);
	});
});

describe('the record a branch builds on', () => {
	let root: string;
	const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: root, encoding: 'utf8', stdio: 'pipe' });
	const commit = (record: ExamRecord) => {
		writeFileSync(join(root, 'content/exams.yaml'), examRecordYaml(record));
		git('add', '.');
		git('commit', '-qm', 'exams');
	};
	/** What `pnpm exams` writes, committed. */
	const run = (edit: Curriculum, day: string) => {
		const record = recordExams(edit, mainExamRecord(root), day);
		commit(record);
		return record;
	};
	const shippedToMain = () => git('update-ref', 'refs/remotes/origin/main', 'main');

	beforeEach(() => {
		root = mkdtempSync(join(tmpdir(), 'exams-'));
		mkdirSync(join(root, 'content'));
		git('init', '-qb', 'main');
		commit(first);
		shippedToMain();
		git('switch', '-qc', 'edit');
	});
	afterEach(() => rmSync(root, { recursive: true, force: true }));

	const checkpoint = checkpoints.find((one) => one.mix.length === 0 && poolOf(curriculum, one.id).length === EXAM_SIZE)!;
	const [one, two, ...others] = poolOf(curriculum, checkpoint.id) as [CurriculumDrill, CurriculumDrill, ...CurriculumDrill[]];
	const draft = editDrill(curriculum, one.questionId, { disposition: 'retire' });
	const withNew = (questionId: string): Curriculum => ({ ...draft, drills: [...draft.drills, { ...one, questionId, checkpointId: checkpoint.id }] });

	it('keeps no draft, so an exam no learner could sit judges nothing', () => {
		run(draft, CHANGED);
		const done = withNew('replacement');
		const record = run(done, addDays(CHANGED, 1));
		expect(record[checkpoint.id]!.map((version) => [version.from, version.items.length])).toEqual([[undefined, EXAM_SIZE], [addDays(CHANGED, 1), EXAM_SIZE]]);
		// Two misses, one of them on the question the draft did not hold yet.
		const sat = [two, ...others, { ...one, questionId: 'replacement' }].map((item, index): Attempt => ({ id: `d${index}`, at: `${CHANGED}T10:00:00.000Z`, day: addDays(CHANGED, 2), deckId: item.deckId, questionId: item.questionId, pickedId: 'x', correct: item !== two && item.questionId !== 'replacement' }));
		expect(checkpointPassed(withExamRecord(done, record), checkpoint.id, sat)).toBe(false);
	});

	it('leaves the file as main has it once an edit is undone, and lets a draft question change its name', () => {
		run(withNew('first-name'), CHANGED);
		expect(run(withNew('second-name'), CHANGED)[checkpoint.id]!.at(-1)!.items.map((item) => item.id)).toContain('second-name');
		expect(run(curriculum, CHANGED)).toEqual(first);
	});

	it('takes the versions main has shipped since, also while the merge that brings them waits for its commit', () => {
		const shippedSince = recordExams(draft, first, CHANGED);
		git('switch', '-q', 'main');
		commit(shippedSince);
		shippedToMain();
		git('switch', '-q', 'edit');
		// Not on this branch yet: its curriculum does not hold that change either.
		expect(mainExamRecord(root)).toEqual(first);
		git('merge', '-q', '--no-ff', '--no-commit', 'main');
		expect(mainExamRecord(root)).toEqual(shippedSince);
	});
});
