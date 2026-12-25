import { describe, expect, it } from 'vitest';
import type { Curriculum, CurriculumDrill, Disposition } from '#lib/content/curriculum.ts';
import { compareAttempts } from '#lib/storage/guards.ts';
import type { Attempt, Skip, SkipTarget } from '#lib/storage/types.ts';
import { curriculum as realCurriculum } from 'virtual:curriculum';
import { checkpointPassed } from './depth';
import {
	dispositionLabel,
	drillsOfSkill,
	drillsToReview,
	examDrills,
	examGate,
	pairInOrder,
	projectCurriculum,
	rollup,
	skillState,
	skillsChecked
} from './mastery.ts';
import { seededRng } from './shuffle';
import { countedAttempts } from './srs';

function attempt(questionId: string, correct: boolean, day = '2026-01-01', id = questionId): Attempt {
	return {
		id,
		at: `${day}T12:00:00.000Z`,
		day,
		deckId: 'deck',
		questionId,
		pickedId: correct ? 'yes' : 'no',
		correct
	};
}

describe('examGate', () => {
	const requires = ['alpha', 'beta', 'gamma'];

	it('stays locked while any required skill is unmastered and names those skills in order', () => {
		expect(examGate(requires, new Set(), false)).toEqual({ state: 'locked', remaining: requires });
		expect(examGate(requires, new Set(['alpha', 'gamma']), false)).toEqual({ state: 'locked', remaining: ['beta'] });
	});

	it('unlocks as soon as the last required skill is mastered', () => {
		expect(examGate(requires, new Set(requires), false)).toEqual({ state: 'available', remaining: [] });
	});

	it('ignores skills that do not lead into the exam', () => {
		expect(examGate(requires, new Set(['other']), false).remaining).toEqual(requires);
	});

	it('keeps a passed exam passed even when a required skill is no longer mastered', () => {
		expect(examGate(requires, new Set(['alpha']), true)).toEqual({ state: 'passed', remaining: [] });
		expect(examGate(requires, new Set(requires), true)).toEqual({ state: 'passed', remaining: [] });
	});

	it('is available when nothing is required and the exam was not passed', () => {
		expect(examGate([], new Set(), false)).toEqual({ state: 'available', remaining: [] });
	});
});

describe('placeholder skill state', () => {
	it('pairs teaching drills in order and piles extras on the last skill', () => {
		const paired = pairInOrder(['one', 'two'], ['a', 'b', 'c']);
		expect(paired.get('one')).toEqual(['a']);
		expect(paired.get('two')).toEqual(['b', 'c']);
		expect([...pairInOrder([], ['a']).keys()]).toEqual([]);
	});

	it('stays not started with no drills or no attempts', () => {
		expect(skillState([], [attempt('q', true)])).toBe('unexplored');
		expect(skillState([{ deckId: 'deck', questionId: 'q' }], [])).toBe('unexplored');
	});

	it('is practicing after a miss, and mastered only when every paired drill was right first', () => {
		const drills = [
			{ deckId: 'deck', questionId: 'a' },
			{ deckId: 'deck', questionId: 'b' }
		];
		expect(skillState(drills, [attempt('a', false)])).toBe('practicing');
		expect(skillState(drills, [attempt('a', true)])).toBe('practicing');
		expect(skillState(drills, [attempt('a', true), attempt('b', true, '2026-01-02', 'b')])).toBe('mastered');
	});

	it('does not treat a same-day retake as the counted attempt', () => {
		const drills = [{ deckId: 'deck', questionId: 'a' }];
		const wrong = attempt('a', false, '2026-01-01', 'first');
		const retake = attempt('a', true, '2026-01-01', 'second');
		expect(skillState(drills, [wrong, retake])).toBe('practicing');
		expect(skillState(drills, [wrong, attempt('a', true, '2026-01-02', 'next')])).toBe('mastered');
	});
});

describe('mastery decay', () => {
	const drills = [
		{ deckId: 'deck', questionId: 'a' },
		{ deckId: 'deck', questionId: 'b' }
	];
	const mastered = [attempt('a', true, '2026-01-01', 'a1'), attempt('b', true, '2026-01-01', 'b1')];

	it('drops a mastered skill back to practicing after a later miss, and restores it after a later right answer', () => {
		expect(skillState(drills, mastered)).toBe('mastered');
		const missed = [...mastered, attempt('a', false, '2026-01-05', 'a2')];
		expect(skillState(drills, missed)).toBe('practicing');
		const restored = [...missed, attempt('a', true, '2026-01-09', 'a3')];
		expect(skillState(drills, restored)).toBe('mastered');
	});

	it('goes by the latest counted attempt, not the order the log was written in', () => {
		const shuffledLog = [attempt('a', true, '2026-01-09', 'a3'), attempt('a', false, '2026-01-05', 'a2'), ...mastered];
		expect(skillState(drills, shuffledLog)).toBe('mastered');
	});

	it('does not let a same-day second attempt change the counted result', () => {
		const sameDayMiss = [...mastered, attempt('a', true, '2026-01-05', 'first'), attempt('a', false, '2026-01-05', 'second')];
		expect(skillState(drills, sameDayMiss)).toBe('mastered');
	});

	it('locks an exam that has not been passed when a skill decays, and keeps a passed one', () => {
		const curriculum = tree();
		const skills = ['a1q', 'a2q', 'b1q', 'forkq'].map((id, index) => attempt(id, true, `2026-01-0${index + 1}`, id));
		expect(projectCurriculum(curriculum, skills, 'deep').branches[1]!.paths[0]!.checkpoints[0]!.state).toBe('available');
		const decayed = [...skills, attempt('b1q', false, '2026-02-01', 'late-miss')];
		expect(projectCurriculum(curriculum, decayed, 'deep').branches[1]!.paths[0]!.checkpoints[0]!.state).toBe('locked');
		const passed = [...decayed, attempt('beta-exam-q', true, '2026-02-02', 'exam')];
		expect(projectCurriculum(curriculum, passed, 'deep').branches[1]!.paths[0]!.checkpoints[0]!.state).toBe('passed');
	});
});

describe('missed skills and a failed sitting (#207)', () => {
	const skills = ['a1q', 'a2q', 'b1q', 'forkq'].map((id, index) => attempt(id, true, `2026-01-0${index + 1}`, id));
	const path = (attempts: Attempt[], today?: string) => projectCurriculum(tree(), attempts, 'deep', new Map(), today).branches[1]!.paths[0]!;
	const skillOf = (view: ReturnType<typeof path>, questionDrill: string) =>
		[...view.main, ...view.forks.flatMap((fork) => fork.skills)].find((one) => one.drills.some((drill) => drill.questionId === questionDrill))!;

	it("marks a skill missed while a drill's latest counted answer is wrong, and clears it when answered right", () => {
		expect(skillOf(path(skills), 'b1q').missed).toBe(false);
		const missed = [...skills, attempt('b1q', false, '2026-02-01', 'late-miss')];
		expect(skillOf(path(missed), 'b1q').missed).toBe(true);
		expect(skillOf(path(missed), 'forkq').missed).toBe(false);
		expect(skillOf(path([...missed, attempt('b1q', true, '2026-02-02', 'fixed')]), 'b1q').missed).toBe(false);
		// The same day too (Kyle, 2026-11-30): a right answer after the miss clears the mark, though
		// scheduling counts only the day's first answer.
		const retry = { ...attempt('b1q', true, '2026-02-01', 'retry'), at: '2026-02-01T13:00:00.000Z' };
		expect(skillOf(path([...missed, retry]), 'b1q').missed).toBe(false);
	});

	it('fails a checkpoint for today after a full sitting that did not pass, and lists the skills to review', () => {
		const sat = [...skills, attempt('beta-exam-q', false, '2026-02-03', 'exam-miss')];
		const today = path(sat, '2026-02-03').checkpoints[0]!;
		expect(today.failedToday).toBe(true);
		const all = [...path(sat).main, ...path(sat).forks.flatMap((fork) => fork.skills)].map((one) => one.id);
		// Its missed drill names no skill, so every skill of the path is to review.
		expect([...today.retest].sort()).toEqual([...all].sort());
		const tomorrow = path(sat, '2026-02-04').checkpoints[0]!;
		expect([tomorrow.failedToday, tomorrow.retest]).toEqual([false, []]);
		expect(path(sat).checkpoints[0]!.failedToday).toBe(false);
	});

	// Kyle, 2026-12-01 (#218): a sitting begun today is the day's sitting, so leaving it partway ends it.
	it('fails a checkpoint for today when its sitting is left partway, and reviews the whole path', () => {
		const twoItems: Curriculum = { ...tree(), drills: [...tree().drills, drill('beta-exam-q2', 'beta', 'exam')] };
		const left = [...skills, attempt('beta-exam-q', true, '2026-02-03', 'exam-begun')];
		const view = projectCurriculum(twoItems, left, 'deep', new Map(), '2026-02-03').branches[1]!.paths[0]!;
		const all = [...view.main, ...view.forks.flatMap((fork) => fork.skills)].map((one) => one.id);
		expect(view.checkpoints[0]!.failedToday).toBe(true);
		expect([...view.checkpoints[0]!.retest].sort()).toEqual([...all].sort());
		expect(projectCurriculum(twoItems, left, 'deep', new Map(), '2026-02-04').branches[1]!.paths[0]!.checkpoints[0]!.failedToday).toBe(false);
	});
});

describe('labels', () => {
	it('names each disposition', () => {
		const names: Disposition[] = ['keep', 'rewrite', 'exam', 'retire'];
		expect(names.map(dispositionLabel)).toEqual(['Keep', 'Rewrite', 'Exam', 'Retire']);
	});
});

describe('rollup', () => {
	it('is mastered only when every skill is, and practicing when any has started', () => {
		expect(rollup([])).toBe('unexplored');
		expect(rollup(['unexplored', 'unexplored'])).toBe('unexplored');
		expect(rollup(['mastered', 'unexplored'])).toBe('practicing');
		expect(rollup(['mastered', 'mastered'])).toBe('mastered');
	});
});

function skip(target: SkipTarget, at = '2026-01-02T00:00:00.000Z', id = `skip-${target.kind}-${target.id}-${at}`): Skip {
	return { id, at, skip: target };
}

function drill(questionId: string, pathId: string, disposition: CurriculumDrill['disposition']): CurriculumDrill {
	return { questionId, deckId: 'deck', disposition, pathId, covers: [], depth: 'interview', note: 'Noted.' };
}

function tree(): Curriculum {
	return {
		branches: [
			{
				id: 'one',
				title: 'One',
				summary: 'First.',
				order: 1,
				paths: [
					{
						id: 'alpha',
						title: 'Alpha',
						summary: 'Start.',
						branchId: 'one',
						after: [],
						depth: 'interview',
						skills: [
							{ kind: 'skill', id: 'a1', title: 'First', pathId: 'alpha', branchId: 'one', line: 'main', after: [], depth: 'interview' },
							{ kind: 'skill', id: 'a2', title: 'Second', pathId: 'alpha', branchId: 'one', line: 'main', after: ['a1'], depth: 'interview' }
						],
						forks: [],
						checkpoints: [
							{
								kind: 'checkpoint',
								id: 'alpha-exam',
								title: 'Alpha exam',
								summary: 'Both.',
								pathId: 'alpha',
								branchId: 'one',
								requires: ['a1', 'a2'],
								mix: []
							}
						]
					}
				]
			},
			{
				id: 'two',
				title: 'Two',
				summary: 'Second.',
				order: 2,
				paths: [
					{
						id: 'beta',
						title: 'Beta',
						summary: 'Joins.',
						branchId: 'two',
						after: ['alpha'],
						afterNote: 'Alpha leads in.',
						depth: 'interview',
						skills: [
							{ kind: 'skill', id: 'b1', title: 'Beta skill', pathId: 'beta', branchId: 'two', line: 'main', after: ['a2'], depth: 'interview' },
							{
								kind: 'skill',
								id: 'b-fork',
								title: 'Fork skill',
								pathId: 'beta',
								branchId: 'two',
								line: 'side',
								after: ['a2'],
								depth: 'interview'
							}
						],
						forks: [{ id: 'side', title: 'Side', after: null, skillIds: ['b-fork'] }],
						checkpoints: [
							{
								kind: 'checkpoint',
								id: 'beta-exam',
								title: 'Beta exam',
								summary: 'Waits on both branches.',
								pathId: 'beta',
								branchId: 'two',
								requires: ['b1', 'b-fork', 'a1', 'a2'],
								mix: []
							}
						]
					}
				]
			}
		],
		drills: [
			drill('a1q', 'alpha', 'keep'),
			drill('a2q', 'alpha', 'rewrite'),
			drill('alpha-exam-q', 'alpha', 'exam'),
			drill('retired', 'alpha', 'retire'),
			drill('b1q', 'beta', 'keep'),
			drill('forkq', 'beta', 'keep'),
			drill('beta-exam-q', 'beta', 'exam')
		],
		followUps: []
	};
}

describe('projectCurriculum', () => {
	const curriculum = tree();

	it('puts a drill on the skill it names and pairs the others by position', () => {
		const named: Curriculum = {
			...curriculum,
			drills: [
				{ ...drill('a1q', 'alpha', 'keep'), skillId: 'a2' },
				drill('a2q', 'alpha', 'keep'),
				drill('a3q', 'alpha', 'keep')
			]
		};
		const alpha = projectCurriculum(named, [], 'deep').branches[0]!.paths[0]!;
		expect(alpha.main.map((skill) => skill.drills.map((item) => item.questionId))).toEqual([
			['a2q'],
			['a3q', 'a1q']
		]);
	});

	it('masters a skill from the drills it names, not from the last-skill pile', () => {
		const named: Curriculum = {
			...curriculum,
			drills: [
				{ ...drill('a1q', 'alpha', 'keep'), skillId: 'a1' },
				{ ...drill('a2q', 'alpha', 'keep'), skillId: 'a2' },
				{ ...drill('a3q', 'alpha', 'keep'), skillId: 'a2' }
			]
		};
		const alpha = projectCurriculum(named, [attempt('a1q', true)], 'deep').branches[0]!.paths[0]!;
		expect(alpha.main.map((skill) => skill.state)).toEqual(['mastered', 'unexplored']);
	});

	it('locks a converging exam while one incoming skill is unmastered, then unlocks it', () => {
		const almost = [
			attempt('a1q', true),
			attempt('a2q', true, '2026-01-02', 'a2'),
			attempt('b1q', true, '2026-01-03', 'b1')
		];
		const locked = projectCurriculum(curriculum, almost, 'deep');
		const beta = locked.branches[1]!.paths[0]!;
		expect(beta.checkpoints[0]).toMatchObject({ state: 'locked', lit: false });
		expect(beta.checkpoints[0]!.remaining.map((skill) => skill.id)).toEqual(['b-fork']);
		expect(beta.after[0]).toMatchObject({ id: 'alpha', cross: true, mastered: true });

		const open = projectCurriculum(curriculum, [...almost, attempt('forkq', true, '2026-01-04', 'fork')], 'deep');
		expect(open.branches[1]!.paths[0]!.checkpoints[0]!.state).toBe('available');
		expect(open.branches[1]!.paths[0]!.main[0]).toMatchObject({ state: 'mastered', lit: true });
	});

	it('does not mark the exam passed until its own drill is correct and the gate is open', () => {
		const skills = ['a1q', 'a2q', 'b1q', 'forkq'].map((id, index) =>
			attempt(id, true, `2026-01-0${index + 1}`, id)
		);
		expect(projectCurriculum(curriculum, skills, 'deep').branches[1]!.paths[0]!.checkpoints[0]!.state).toBe('available');
		const passed = projectCurriculum(curriculum, [...skills, attempt('beta-exam-q', true, '2026-01-08', 'exam')], 'deep');
		expect(passed.branches[1]!.paths[0]!.checkpoints[0]!.state).toBe('passed');
		// A full sitting answered right is evidence enough, so it passes even before the skills are mastered.
		// The lock only gates the exam link in the tree.
		const early = projectCurriculum(curriculum, [attempt('beta-exam-q', true)], 'deep');
		expect(early.branches[1]!.paths[0]!.checkpoints[0]!.state).toBe('passed');
		const wrongEarly = projectCurriculum(curriculum, [attempt('beta-exam-q', false)], 'deep');
		expect(wrongEarly.branches[1]!.paths[0]!.checkpoints[0]!.state).toBe('locked');
	});

	it('locks a path\'s entrance skills until every checkpoint of the path before it is passed', () => {
		const mastered = [attempt('a1q', true), attempt('a2q', true, '2026-01-02', 'a2')];
		const beta = (attempts: Attempt[]) => projectCurriculum(curriculum, attempts, 'deep').branches[1]!.paths[0]!;
		const before = beta(mastered);
		expect(before.main[0]!.lockedBy).toEqual([{ id: 'alpha', title: 'Alpha' }]);
		expect(before.after[0]).toMatchObject({ id: 'alpha', mastered: true, cleared: false });
		// Mastering the last skill is not enough. The checkpoint has to be passed.
		const passed = beta([...mastered, attempt('alpha-exam-q', true, '2026-01-03', 'ex')]);
		expect(passed.main[0]!.lockedBy).toEqual([]);
		expect(passed.after[0]).toMatchObject({ cleared: true });
	});

	it('never locks a root path, a later skill in a path, or a path that has no exam drill to sit', () => {
		const alpha = projectCurriculum(curriculum, [], 'deep').branches[0]!.paths[0]!;
		expect(alpha.main.map((skill) => skill.lockedBy)).toEqual([[], []]);
		const noExam: Curriculum = { ...curriculum, drills: curriculum.drills.filter((item) => item.questionId !== 'alpha-exam-q') };
		const beta = projectCurriculum(noExam, [], 'deep').branches[1]!.paths[0]!;
		expect(beta.main[0]!.lockedBy).toEqual([]);
		expect(beta.after[0]).toMatchObject({ cleared: true });
	});

	it('ignores retired drills and leaves an unexplored root unlit', () => {
		const view = projectCurriculum(curriculum, [attempt('retired', true)], 'deep');
		expect(view.branches[0]!.paths[0]!.main[0]!.state).toBe('unexplored');
		expect(view.branches[0]!.paths[0]!.main[0]!.lit).toBe(false);
		expect(view.state).toBe('unexplored');
	});

	it('lights the next skill only after the previous one is mastered', () => {
		const started = projectCurriculum(curriculum, [attempt('a1q', false)], 'deep');
		expect(started.branches[0]!.paths[0]!.main[0]).toMatchObject({ state: 'practicing', lit: true });
		expect(started.branches[0]!.paths[0]!.main[1]!.lit).toBe(false);
		const done = projectCurriculum(curriculum, [attempt('a1q', true)], 'deep');
		expect(done.branches[0]!.paths[0]!.main[1]!.lit).toBe(true);
	});
});

describe('review after a failed exam', () => {
	const alpha = tree().branches[0]!.paths[0]!;
	const drills: CurriculumDrill[] = [
		{ ...drill('a1q', 'alpha', 'keep'), skillId: 'a1' },
		{ ...drill('a2q', 'alpha', 'keep'), skillId: 'a2' },
		{ ...drill('a2r', 'alpha', 'keep'), skillId: 'a2' },
		drill('alpha-exam-q', 'alpha', 'exam')
	];

	it('sends the learner to the named skills, and to the whole path when none is named', () => {
		expect(drillsToReview(alpha, drills, ['a2']).map((item) => item.questionId)).toEqual(['a2q', 'a2r']);
		expect(drillsToReview(alpha, drills, []).map((item) => item.questionId)).toEqual(['a1q', 'a2q', 'a2r']);
	});

	it('takes the skills the missed items check, and none when any of them does not say', () => {
		const named = { ...drill('x', 'alpha', 'exam'), tests: ['a1'] };
		const alsoNamed = { ...drill('y', 'alpha', 'exam'), tests: ['a1', 'a2'] };
		expect(skillsChecked([named, alsoNamed])).toEqual(['a1', 'a2']);
		expect(skillsChecked([named, drill('z', 'alpha', 'exam')])).toEqual([]);
		expect(skillsChecked([])).toEqual([]);
	});
});

describe('due drills in the tree', () => {
	const curriculum = tree();
	const answered = [attempt('a1q', true, '2026-01-01', 'a1'), attempt('a2q', true, '2026-01-01', 'a2')];

	it('counts the drills of a skill that are due today, and none without a date', () => {
		const withDate = projectCurriculum(curriculum, answered, 'deep', new Map(), '2026-02-01').branches[0]!.paths[0]!;
		expect(withDate.main.map((skill) => skill.due)).toEqual([1, 1]);
		const notYet = projectCurriculum(curriculum, answered, 'deep', new Map(), '2026-01-01').branches[0]!.paths[0]!;
		expect(notYet.main.map((skill) => skill.due)).toEqual([0, 0]);
		const noDate = projectCurriculum(curriculum, answered, 'deep').branches[0]!.paths[0]!;
		expect(noDate.main.map((skill) => skill.due)).toEqual([0, 0]);
	});

	it('finds the drills of one skill wherever it sits, and none for an unknown skill', () => {
		expect(drillsOfSkill(curriculum, 'a1').map((item) => item.questionId)).toEqual(['a1q']);
		expect(drillsOfSkill(curriculum, 'nope')).toEqual([]);
	});
});

describe('examDrills', () => {
	const path = {
		id: 'alpha',
		title: 'Alpha',
		summary: 'Two checkpoints.',
		branchId: 'one',
		after: [],
		depth: 'interview' as const,
		skills: [],
		forks: [],
		checkpoints: [
			{ kind: 'checkpoint' as const, id: 'first', title: 'First', summary: 'One.', pathId: 'alpha', branchId: 'one', requires: [], mix: [] },
			{ kind: 'checkpoint' as const, id: 'second', title: 'Second', summary: 'Two.', pathId: 'alpha', branchId: 'one', requires: [], mix: [] }
		]
	};
	const ids = (map: Map<string, CurriculumDrill[]>, key: string) => (map.get(key) ?? []).map((item) => item.questionId);

	it('puts a drill on the checkpoint it names and pairs the rest by list position', () => {
		const drills: CurriculumDrill[] = [
			drill('x1', 'alpha', 'exam'),
			{ ...drill('x2', 'alpha', 'exam'), checkpointId: 'first' },
			drill('x3', 'alpha', 'exam'),
			{ ...drill('x4', 'alpha', 'exam'), checkpointId: 'first' }
		];
		const paired = examDrills(path, drills);
		expect(ids(paired, 'first')).toEqual(['x1', 'x2', 'x4']);
		expect(ids(paired, 'second')).toEqual(['x3']);
	});

	it('gives a drill that names a checkpoint to that one only', () => {
		const drills: CurriculumDrill[] = [
			{ ...drill('a', 'alpha', 'exam'), checkpointId: 'second' },
			{ ...drill('b', 'alpha', 'exam'), checkpointId: 'second' },
			{ ...drill('c', 'alpha', 'exam'), checkpointId: 'first' }
		];
		const paired = examDrills(path, drills);
		expect(ids(paired, 'first')).toEqual(['c']);
		expect(ids(paired, 'second')).toEqual(['a', 'b']);
	});
});

describe('skips (#210)', () => {
	/** `tree()` with alpha's first skill a primer, or the whole of alpha skippable. */
	const marked = (what: 'primer' | 'path'): Curriculum => {
		const base = tree();
		const alpha = base.branches[0]!.paths[0]!;
		const skills = what === 'primer' ? alpha.skills.map((one, index) => (index === 0 ? { ...one, skippable: true as const } : one)) : alpha.skills;
		const paths = [{ ...alpha, skills, ...(what === 'path' ? { skippable: true as const } : {}) }];
		return { ...base, branches: [{ ...base.branches[0]!, paths }, base.branches[1]!] };
	};
	const alphaOf = (curriculum: Curriculum, log: Parameters<typeof projectCurriculum>[1]) => projectCurriculum(curriculum, log, 'deep').branches[0]!.paths[0]!;
	const betaOf = (curriculum: Curriculum, log: Parameters<typeof projectCurriculum>[1]) => projectCurriculum(curriculum, log, 'deep').branches[1]!.paths[0]!;

	it('counts a skipped primer as done: mastered for gating, Skipped to read, the next skill lit, the path started', () => {
		const alpha = alphaOf(marked('primer'), [skip({ kind: 'skill', id: 'a1' })]);
		expect(alpha.main[0]).toMatchObject({ state: 'mastered', status: 'Skipped', skipped: true, skippable: true, lit: true });
		expect(alpha.main[1]).toMatchObject({ state: 'unexplored', skipped: false, lit: true });
		expect(alpha.skipped).toBe(false);
		expect(projectCurriculum(marked('primer'), [skip({ kind: 'skill', id: 'a1' })], 'deep').state).toBe('practicing');
	});

	it('ignores a skip of a skill the curriculum does not mark skippable', () => {
		const alpha = alphaOf(tree(), [skip({ kind: 'skill', id: 'a1' })]);
		expect(alpha.main[0]).toMatchObject({ state: 'unexplored', skipped: false });
	});

	it('lets a later attempt on the skill decide, and keeps the skip against attempts that came before it', () => {
		const curriculum = marked('primer');
		const skipped = skip({ kind: 'skill', id: 'a1' }, '2026-01-02T00:00:00.000Z');
		const before = attempt('a1q', false, '2026-01-01');
		expect(alphaOf(curriculum, [before, skipped]).main[0]).toMatchObject({ state: 'mastered', skipped: true, missed: false });
		const wrong = alphaOf(curriculum, [skipped, attempt('a1q', false, '2026-01-03')]).main[0]!;
		expect(wrong).toMatchObject({ state: 'practicing', skipped: false, status: 'Practicing' });
		const right = alphaOf(curriculum, [skipped, attempt('a1q', true, '2026-01-03')]).main[0]!;
		expect(right).toMatchObject({ state: 'mastered', skipped: false, status: 'Mastered' });
	});

	it('does not let an attempt on another skill override a skip', () => {
		const alpha = alphaOf(marked('primer'), [skip({ kind: 'skill', id: 'a1' }), attempt('a2q', false, '2026-01-03')]);
		expect(alpha.main.map((one) => [one.state, one.skipped])).toEqual([['mastered', true], ['practicing', false]]);
	});

	it('gives real mastery the last word: a skip logged after the answers changes nothing', () => {
		const alpha = alphaOf(marked('primer'), [attempt('a1q', true, '2026-01-01'), skip({ kind: 'skill', id: 'a1' }, '2026-01-02T00:00:00.000Z')]);
		expect(alpha.main[0]).toMatchObject({ state: 'mastered', skipped: false, status: 'Mastered' });
	});

	it('reaches the same answer whatever order the log arrives in', () => {
		const log = [attempt('a1q', false, '2026-01-01'), skip({ kind: 'skill', id: 'a1' }), attempt('a1q', true, '2026-01-03')];
		const one = alphaOf(marked('primer'), log).main[0];
		expect(alphaOf(marked('primer'), [...log].reverse()).main[0]).toEqual(one);
		expect(one).toMatchObject({ state: 'mastered', skipped: false });
	});

	it('skips a whole path: every skill and the checkpoint read skipped, and the paths after it unlock', () => {
		const curriculum = marked('path');
		const log = [skip({ kind: 'path', id: 'alpha' })];
		const alpha = alphaOf(curriculum, log);
		expect(alpha.skipped).toBe(true);
		expect(alpha.main.map((one) => [one.state, one.skipped])).toEqual([['mastered', true], ['mastered', true]]);
		expect(alpha.checkpoints[0]).toMatchObject({ state: 'passed', status: 'Skipped', skipped: true, lit: true });
		const beta = betaOf(curriculum, log);
		expect(beta.after[0]).toMatchObject({ cleared: true, mastered: true });
		expect(beta.main[0]!.lockedBy).toEqual([]);
		expect(betaOf(curriculum, []).main[0]!.lockedBy).toEqual([{ id: 'alpha', title: 'Alpha' }]);
	});

	it('skipped skills count toward a converging exam: it opens once the other branch is mastered', () => {
		const curriculum = marked('path');
		const log = [skip({ kind: 'path', id: 'alpha' }), attempt('b1q', true, '2026-01-03'), attempt('forkq', true, '2026-01-04')];
		expect(betaOf(curriculum, log).checkpoints[0]).toMatchObject({ state: 'available', remaining: [] });
	});

	it('ignores a path skip for a path the curriculum does not mark skippable', () => {
		const alpha = alphaOf(tree(), [skip({ kind: 'path', id: 'alpha' })]);
		expect(alpha.skipped).toBe(false);
		expect(alpha.main[0]!.state).toBe('unexplored');
	});

	it('undoes a path skip one row at a time: an answer on a skill brings back that skill, and the path stops reading skipped', () => {
		const curriculum = marked('path');
		const log = [skip({ kind: 'path', id: 'alpha' }), attempt('a1q', false, '2026-01-03')];
		const alpha = alphaOf(curriculum, log);
		expect(alpha.skipped).toBe(false);
		expect(alpha.main.map((one) => [one.state, one.skipped])).toEqual([['practicing', false], ['mastered', true]]);
		// Only that skill comes back. The path stays cleared until its exam is answered.
		expect(alpha.checkpoints[0]).toMatchObject({ skipped: true, state: 'passed' });
	});

	it("brings back a skipped checkpoint's own result once its exam is attempted", () => {
		const curriculum = marked('path');
		const wrong = alphaOf(curriculum, [skip({ kind: 'path', id: 'alpha' }), attempt('alpha-exam-q', false, '2026-01-03')]);
		expect(wrong.checkpoints[0]).toMatchObject({ skipped: false, state: 'available' });
		const passed = alphaOf(curriculum, [skip({ kind: 'path', id: 'alpha' }), attempt('alpha-exam-q', true, '2026-01-03')]);
		expect(passed.checkpoints[0]).toMatchObject({ skipped: false, state: 'passed', status: 'Passed' });
	});

	it('takes the latest of several skips, so skipping again after an attempt stands', () => {
		const curriculum = marked('primer');
		const log = [skip({ kind: 'skill', id: 'a1' }, '2026-01-02T00:00:00.000Z'), attempt('a1q', false, '2026-01-03'), skip({ kind: 'skill', id: 'a1' }, '2026-01-04T00:00:00.000Z')];
		expect(alphaOf(curriculum, log).main[0]).toMatchObject({ state: 'mastered', skipped: true });
	});

	it('is not an answer: the schedule, the miss marks and the due count never see a skip', () => {
		const withSkip = projectCurriculum(marked('primer'), [skip({ kind: 'skill', id: 'a1' })], 'deep', new Map(), '2026-02-01').branches[0]!.paths[0]!;
		expect(withSkip.main[0]).toMatchObject({ due: 0, missed: false });
	});
});

describe('a miss put right the same day', () => {
	it('is due and owed to Review from the next day, without the missed mark, until a later first answer is right', () => {
		const curriculum = tree();
		const right = { ...attempt('a1q', true, '2026-01-10', 'again'), at: '2026-01-10T13:00:00.000Z' };
		const log = [
			...['2026-01-01', '2026-01-02', '2026-01-05'].map((day) => attempt('a1q', true, day, day)),
			{ ...attempt('a1q', false, '2026-01-10', 'miss'), followUp: { pickedId: 'x', correct: true } },
			right
		];
		const on = (entries: (Attempt | Skip)[], today: string) => projectCurriculum(curriculum, entries, 'deep', new Map(), today).branches[0]!.paths[0]!.main[0]!;
		expect(on(log, '2026-01-10')).toMatchObject({ state: 'practicing', missed: false, owed: false, due: 0 });
		expect(on(log, '2026-01-11')).toMatchObject({ state: 'practicing', missed: false, owed: true, due: 1 });
		expect(on([...log, attempt('a1q', true, '2026-01-11', 'later')], '2026-01-11')).toMatchObject({ state: 'mastered', owed: false, due: 0 });
	});
});

describe('reviewIn: when a finished lesson goes on', () => {
	const alpha: Curriculum = {
		...tree(),
		drills: [
			{ ...drill('l1', 'alpha', 'keep'), skillId: 'a1' },
			{ ...drill('l2', 'alpha', 'keep'), skillId: 'a1' },
			{ ...drill('fresh', 'alpha', 'keep'), skillId: 'a1', variant: true }
		]
	};
	const on = (log: (Attempt | Skip)[], today?: string) => projectCurriculum(alpha, log, 'deep', new Map(), today).branches[0]!.paths[0]!;
	const first = (log: (Attempt | Skip)[], today?: string) => on(log, today).main[0]!.reviewIn;
	const day = (n: number) => `2026-01-${String(n).padStart(2, '0')}`;
	const lesson = [attempt('l1', true, day(1), 'l1'), attempt('l2', true, day(1), 'l2')];

	it('is null while the lesson has a drill unanswered, even when its cards are due', () => {
		expect(first([], day(1))).toBeNull();
		expect(first(lesson.slice(0, 1), day(1))).toBeNull();
		expect(first(lesson.slice(0, 1), day(5))).toBeNull();
		expect(on(lesson.slice(0, 1), day(5)).main[0]!.due).toBe(1);
	});

	it('counts the days to the next card once every lesson drill is right, and is 0 when one is due', () => {
		expect(first(lesson, day(1))).toBe(1);
		expect(first(lesson, day(2))).toBe(0);
		// Both reviewed on day 2: next due three days on.
		const reviewed = [...lesson, attempt('l1', true, day(2), 'r1'), attempt('l2', true, day(2), 'r2')];
		expect(first(reviewed, day(2))).toBe(3);
		expect(first(reviewed, day(4))).toBe(1);
		expect(on(reviewed, day(4)).checkpoints[0]!.remaining[0]).toMatchObject({ id: 'a1', reviewIn: 1 });
	});

	it('is null once mastered, and without today', () => {
		expect(first([...lesson, attempt('fresh', true, day(2), 'v')], day(2))).toBeNull();
		expect(first(lesson)).toBeNull();
	});

	it('is null while a lesson drill is missed, and tomorrow once it is put right the same day', () => {
		const miss = { ...attempt('l1', false, day(9), 'miss'), followUp: { pickedId: 'x', correct: true } };
		const earlier = [2, 5].flatMap((n) => [attempt('l1', true, day(n), `l1-${n}`), attempt('l2', true, day(n), `l2-${n}`)]);
		expect(first([...lesson, ...earlier, miss], day(9))).toBeNull();
		const right = { ...attempt('l1', true, day(9), 'right'), at: `${day(9)}T13:00:00.000Z` };
		expect(first([...lesson, ...earlier, miss, right], day(9))).toBe(1);
		expect(first([...lesson, ...earlier, miss, right], day(10))).toBe(0);
	});
});

describe('one grouping of the log per projection', () => {
	const drills = realCurriculum.drills.filter((drill) => drill.disposition !== 'retire');
	/** Answers over a few weeks, written out of order: half walk the drills in list order, so whole sittings happen. */
	function randomLog(size: number, seed: number): Attempt[] {
		const rng = seededRng(seed);
		return Array.from({ length: size }, (_, i) => {
			const drill = drills[rng() < 0.5 ? i % drills.length : Math.floor(rng() * drills.length)]!;
			const day = `2026-01-${String(1 + Math.floor(i / 60)).padStart(2, '0')}`;
			const correct = rng() < 0.9;
			return { ...attempt(drill.questionId, correct, day, `r${rng()}`), deckId: drill.deckId, at: `${day}T${10 + Math.floor(rng() * 10)}:00:00.000Z` };
		});
	}

	it('reads every skill and checkpoint as the whole log, reduced for that one alone, does', () => {
		const seen = new Set<string>();
		for (let seed = 1; seed <= 6; seed++) {
			const log = randomLog(seed * 250, seed);
			// The rule spelled out per skill: the latest first try of the day on each of its drills.
			const latest = new Map(countedAttempts([...log].sort(compareAttempts)).map((entry) => [`${entry.deckId}/${entry.questionId}`, entry.correct]));
			for (const path of projectCurriculum(realCurriculum, log, 'deep').branches.flatMap((branch) => branch.paths)) {
				for (const skill of [...path.main, ...path.forks.flatMap((fork) => fork.skills)]) {
					const results = skill.drills.map((drill) => latest.get(`${drill.deckId}/${drill.questionId}`));
					const answered = results.filter((result) => result !== undefined);
					const expected = answered.length === 0 ? 'unexplored' : results.every((result) => result) ? 'mastered' : 'practicing';
					expect(skill.state, `${skill.id}, seed ${seed}`).toBe(expected);
					seen.add(expected);
				}
				for (const checkpoint of path.checkpoints) {
					// The raw log, so this call sorts and groups it on its own.
					const passed = checkpointPassed(realCurriculum, checkpoint.id, log);
					expect(checkpoint.state === 'passed', `${checkpoint.id}, seed ${seed}`).toBe(passed);
					seen.add(`passed ${passed}`);
				}
			}
		}
		expect([...seen].sort()).toEqual(['mastered', 'passed false', 'passed true', 'practicing', 'unexplored']);
	});

	it('does not read the whole log again for each skill and checkpoint', () => {
		let reads = 0;
		const log = randomLog(300, 1).map(({ day, ...entry }) => ({
			...entry,
			get day() {
				reads += 1;
				return day;
			}
		}));
		// With `today`, as the home screen calls it: each unpassed checkpoint also looks for a sitting failed that day.
		projectCurriculum(realCurriculum, log, 'deep', new Map(), '2026-01-05');
		const perAnswer = reads / log.length;
		// Before, each of the 200 or so skills and checkpoints read every answer's day (277 reads per answer without `today`).
		expect(perAnswer).toBeLessThan(25);
	});
});
