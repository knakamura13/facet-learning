import { describe, expect, it } from 'vitest';
import type { BranchView, CheckpointView, PathView, SkillState, SkillView, TreeView } from '#lib/domain/mastery.ts';
import { practiceHref } from './nodeStates';
import { pathSheet } from './pathSheet';

type SkillOpts = Partial<Pick<SkillView, 'missed' | 'owed' | 'lockedBy' | 'skipped' | 'skippable' | 'reviewIn'>> & { deck?: string };
const skill = (id: string, state: SkillState, opts: SkillOpts = {}) =>
	({ id, title: id.toUpperCase(), state, due: 0, missed: false, owed: false, reviewIn: null, lockedBy: [], decks: [{ deckId: opts.deck ?? `${id}-deck`, deckTitle: '' }], ...opts }) as unknown as SkillView;
const gate = (id: string, state: CheckpointView['state'], extra: Partial<CheckpointView> = {}) =>
	({ id, title: id.toUpperCase(), state, sitting: 5, rule: 'RULE', failedToday: false, retest: [], remaining: [], ...extra }) as CheckpointView;
const needing = (...skills: SkillView[]): Partial<CheckpointView> => ({
	remaining: skills.map((one) => ({ id: one.id, title: one.title, pathTitle: '', branchTitle: '', reviewIn: one.reviewIn }))
});
const path = (id: string, skills: SkillView[], extra: Partial<PathView> = {}) =>
	({ id, title: id.toUpperCase(), after: [], main: skills, forks: [], checkpoints: [], ...extra }) as unknown as PathView;
const viewOf = (paths: PathView[], other: PathView[] = []): TreeView =>
	({
		branches: [
			{ id: 'foundations', title: 'Foundations', paths },
			{ id: 'data-structures', title: 'Data structures', paths: other }
		] as unknown as BranchView[]
	}) as unknown as TreeView;
const sheet = (view: TreeView, id = 'p', selected: string | null = null) => pathSheet(view, id, selected)!;
const highlighted = (one: ReturnType<typeof sheet>) => one.rows.filter((row) => row.highlighted).map((row) => row.key);

describe('pathSheet', () => {
	it('starts a fresh path on its first skill', () => {
		const one = sheet(viewOf([path('p', [skill('a', 'unexplored'), skill('b', 'unexplored')], { checkpoints: [gate('x', 'locked')] })]));
		expect(one.primary).toEqual({ label: 'Start', href: '/play/a-deck' });
		expect(highlighted(one)).toEqual(['skill:a']);
		expect(one.ring).toBe('skill:a');
		expect(one.rows.map((row) => row.state)).toEqual(['open', 'open', 'sealed']);
	});

	it('continues a started path on its next skill not yet mastered', () => {
		const one = sheet(viewOf([path('p', [skill('a', 'mastered'), skill('b', 'practicing'), skill('c', 'unexplored')])]));
		expect(one.primary).toEqual({ label: 'Continue', href: '/play/b-deck' });
		expect(highlighted(one)).toEqual(['skill:b']);
	});

	it('state 1: a missed skill is highlighted, and Review goes to that skill', () => {
		const one = sheet(viewOf([path('p', [skill('a', 'mastered'), skill('b', 'practicing', { missed: true }), skill('c', 'unexplored')])]));
		expect(one.primary).toEqual({ label: 'Review', href: '/review?skill=b' });
		expect(highlighted(one)).toEqual(['skill:b']);
		expect(one.rows[1]!.state).toBe('missed');
	});

	it('state 2: a ready checkpoint is highlighted, and Take exam opens it', () => {
		const one = sheet(viewOf([path('p', [skill('a', 'mastered')], { checkpoints: [gate('x', 'available')] })]));
		expect(one.primary).toEqual({ label: 'Take exam', href: '/exam/x' });
		expect(highlighted(one)).toEqual(['checkpoint:x']);
		expect(one.rows[1]!.line).toBe('RULE');
	});

	it('state 3: a checkpoint failed today says Retake tomorrow, marks the skills to review, and Review retests them', () => {
		const failed = gate('x', 'available', { failedToday: true, retest: ['b'] });
		const one = sheet(viewOf([path('p', [skill('a', 'mastered'), skill('b', 'mastered')], { checkpoints: [failed] })]));
		expect(one.rows.map((row) => [row.key, row.state, row.line])).toEqual([
			['skill:a', 'mastered', null],
			['skill:b', 'missed', null],
			['checkpoint:x', 'failed', 'Retake tomorrow']
		]);
		expect(highlighted(one)).toEqual(['skill:b']);
		expect(one.primary).toEqual({ label: 'Review', href: '/exam/x/review?skills=b' });
	});

	it('state 3 wins over a missed skill and over a ready checkpoint', () => {
		const failed = gate('x', 'available', { failedToday: true, retest: ['b'] });
		const one = sheet(viewOf([path('p', [skill('a', 'practicing', { missed: true }), skill('b', 'mastered')], { checkpoints: [failed, gate('y', 'available')] })]));
		expect(highlighted(one)).toEqual(['skill:b']);
	});

	it('state 4: a finished path highlights nothing and offers Practice', () => {
		const one = sheet(viewOf([path('p', [skill('a', 'mastered')], { checkpoints: [gate('x', 'passed'), gate('y', 'locked', { sitting: 0 })] })]));
		expect(one.primary).toEqual({ label: 'Practice', href: practiceHref('p') });
		expect(highlighted(one)).toEqual([]);
		expect(one.ring).toBeNull();
	});

	it('E: a locked path dims its rows with locks, names its prerequisite, and continues there', () => {
		const prerequisite = path('q', [skill('q1', 'mastered'), skill('q2', 'practicing')]);
		const locked = path('p', [skill('a', 'unexplored')], { after: [{ id: 'q', title: 'Q', cleared: false } as PathView['after'][number]], checkpoints: [gate('x', 'locked')] });
		const one = sheet(viewOf([locked], [prerequisite]));
		expect(one.rows.map((row) => [row.state, row.selectable, row.highlighted])).toEqual([
			['locked', false, false],
			['locked', false, false]
		]);
		expect(one.needs).toEqual({ pathId: 'q', title: 'Q', branchId: 'data-structures' });
		expect(one.primary).toEqual({ label: 'Continue', href: '/play/q2-deck' });
		expect(one.ring).toBe('skill:q2');
	});

	it('opens the first unlocked path down a chain of locked prerequisites, never a locked one', () => {
		const root = path('r', [skill('r1', 'unexplored')]);
		const middle = path('q', [skill('q1', 'unexplored')], { after: [{ id: 'r', title: 'R', cleared: false } as PathView['after'][number]] });
		const locked = path('p', [skill('a', 'unexplored')], { after: [{ id: 'q', title: 'Q', cleared: false } as PathView['after'][number]] });
		const one = sheet(viewOf([locked, middle], [root]));
		expect(one.needs?.pathId).toBe('q');
		expect(one.opens).toBe('r');
		expect(one.ring).toBe('skill:r1');
		expect(one.primary).toEqual({ label: 'Continue', href: '/play/r1-deck' });
		expect(sheet(viewOf([path('p', [skill('a', 'unexplored')])])).opens).toBe('p');
	});

	it('starts, not continues, a fresh path whose checkpoint cannot be sat at this level', () => {
		const one = sheet(viewOf([path('p', [skill('read-binary', 'unexplored', { skippable: true })], { checkpoints: [gate('x', 'locked', { sitting: 0 })] })]));
		expect(one.primary.label).toBe('Start');
		expect(one.skip).toEqual({ kind: 'skill', id: 'read-binary' });
	});

	it("links a failed sitting's review without a skill list when it retests the whole path", () => {
		const failed = gate('x', 'available', { failedToday: true, retest: ['a', 'b'] });
		const one = sheet(viewOf([path('p', [skill('a', 'mastered'), skill('b', 'mastered')], { checkpoints: [failed] })]));
		expect(one.primary.href).toBe('/exam/x/review');
	});

	it('names what blocks a skill that waits on another path', () => {
		const blocked = skill('b', 'unexplored', { lockedBy: [{ id: 'z', title: 'Hash lookups' }] });
		const one = sheet(viewOf([path('p', [skill('a', 'mastered'), blocked, skill('c', 'unexplored')])]));
		expect(one.rows[1]).toMatchObject({ state: 'locked', line: 'Needs Hash lookups', selectable: false });
		expect(highlighted(one)).toEqual(['skill:c']);
	});

	it('acts on a tapped row instead, and ignores a tap on a locked one', () => {
		const view = viewOf([path('p', [skill('a', 'mastered'), skill('b', 'unexplored'), skill('c', 'unexplored', { lockedBy: [{ id: 'z', title: 'Z' }] })])]);
		expect(sheet(view, 'p', 'skill:a').primary).toEqual({ label: 'Continue', href: '/play/a-deck' });
		expect(highlighted(sheet(view, 'p', 'skill:a'))).toEqual(['skill:a']);
		expect(highlighted(sheet(view, 'p', 'skill:c'))).toEqual(['skill:b']);
	});

	it('offers no Review for a locked skill that is owed, tapped or not', () => {
		const owed = skill('c', 'practicing', { owed: true, lockedBy: [{ id: 'z', title: 'Z' }] });
		const view = viewOf([path('p', [skill('a', 'mastered'), owed])]);
		expect(sheet(view).primary.label).toBe('Practice');
		expect(sheet(view, 'p', 'skill:c').primary.label).toBe('Practice');
	});

	it("offers 'I know this' only on an open skill the curriculum marks skippable", () => {
		const primer = (state: SkillState, opts: SkillOpts = {}) => skill('read-binary', state, { skippable: true, ...opts });
		expect(sheet(viewOf([path('p', [primer('unexplored')])])).skip).toEqual({ kind: 'skill', id: 'read-binary' });
		expect(sheet(viewOf([path('p', [primer('practicing')])])).skip).toBeNull();
		expect(sheet(viewOf([path('p', [skill('trace-scan', 'unexplored')])])).skip).toBeNull();
		expect(sheet(viewOf([path('p', [skill('read-binary', 'unexplored')])])).skip).toBeNull();
	});

	it("offers 'I know this' for the whole path on an unstarted path marked skippable, and not once it has progress", () => {
		const fresh = path('p', [skill('a', 'unexplored'), skill('b', 'unexplored')], { skippable: true, checkpoints: [gate('x', 'locked')] });
		expect(sheet(viewOf([fresh])).skip).toEqual({ kind: 'path', id: 'p' });
		const started = path('p', [skill('a', 'practicing'), skill('b', 'unexplored')], { skippable: true });
		expect(sheet(viewOf([started])).skip).toBeNull();
		const locked = path('p', [skill('a', 'unexplored')], { skippable: true, after: [{ id: 'q', title: 'Q', cleared: false } as PathView['after'][number]] });
		expect(sheet(viewOf([locked], [path('q', [skill('q1', 'unexplored')])])).skip).toBeNull();
	});

	it('shows a skipped primer as an outlined row that stays tappable, and Start opens its lesson', () => {
		const view = viewOf([path('p', [skill('read-binary', 'mastered', { skipped: true, skippable: true }), skill('b', 'unexplored')])]);
		const one = sheet(view);
		expect(one.rows.map((row) => [row.state, row.selectable])).toEqual([['skipped', true], ['open', true]]);
		expect(highlighted(one)).toEqual(['skill:b']);
		expect(one.primary).toEqual({ label: 'Continue', href: '/play/b-deck' });
		const tapped = sheet(view, 'p', 'skill:read-binary');
		expect(highlighted(tapped)).toEqual(['skill:read-binary']);
		expect(tapped.ring).toBe('skill:read-binary');
		expect(tapped.primary).toEqual({ label: 'Start', href: '/play/read-binary-deck?skill=read-binary' });
		expect(tapped.skip).toBeNull();
	});

	it('shows a skipped path as all outlined rows, nothing highlighted, and Practice; any row can be tapped and started', () => {
		const skipped = path('p', [skill('a', 'mastered', { skipped: true }), skill('b', 'mastered', { skipped: true })], {
			skippable: true,
			skipped: true,
			checkpoints: [gate('x', 'passed', { skipped: true })]
		});
		const view = viewOf([skipped]);
		const one = sheet(view);
		expect(one.rows.map((row) => [row.state, row.selectable])).toEqual([['skipped', true], ['skipped', true], ['skipped', true]]);
		expect(highlighted(one)).toEqual([]);
		expect(one.ring).toBeNull();
		expect(one.primary).toEqual({ label: 'Practice', href: practiceHref('p') });
		expect(one.skip).toBeNull();
		expect(sheet(view, 'p', 'skill:b').primary).toEqual({ label: 'Start', href: '/play/b-deck?skill=b' });
		const tapped = sheet(view, 'p', 'checkpoint:x');
		expect(tapped.primary).toEqual({ label: 'Take exam', href: '/exam/x' });
		// The rule shows once the button opens the exam.
		expect([one, tapped].map((shown) => shown.rows[2]!.line)).toEqual([null, 'RULE']);
	});

	it('shows a skipped skill a failed sitting retests as missed, and offers no exam for a skipped checkpoint that cannot be sat', () => {
		const failed = gate('x', 'available', { failedToday: true, retest: ['a'] });
		const one = sheet(viewOf([path('p', [skill('a', 'mastered', { skipped: true }), skill('b', 'mastered', { skipped: true })], { checkpoints: [failed] })]));
		expect(one.rows.map((row) => row.state)).toEqual(['missed', 'skipped', 'failed']);
		const unsittable = gate('y', 'passed', { skipped: true, sitting: 0 });
		const two = sheet(viewOf([path('p', [skill('a', 'mastered', { skipped: true })], { checkpoints: [unsittable] })]));
		expect(two.rows[1]).toMatchObject({ state: 'skipped', selectable: false });
		expect(sheet(viewOf([path('p', [skill('a', 'mastered', { skipped: true })], { checkpoints: [unsittable] })]), 'p', 'checkpoint:y').primary.label).toBe('Practice');
	});

	it('has one working primary button in every state', () => {
		const views = [
			viewOf([path('p', [skill('a', 'unexplored')])]),
			viewOf([path('p', [skill('a', 'mastered')], { checkpoints: [gate('x', 'passed')] })]),
			viewOf([path('p', [skill('a', 'practicing', { missed: true })])])
		];
		for (const view of views) expect(sheet(view).primary.href).toMatch(/^\//);
		expect(pathSheet(views[0]!, 'nope')).toBeNull();
	});

	describe('a skill whose lesson is finished', () => {
		const lines = (one: ReturnType<typeof sheet>) => one.rows.map((row) => row.line);
		const waiting = (id: string, days = 1) => skill(id, 'practicing', { reviewIn: days });
		const due = (id: string) => skill(id, 'practicing', { reviewIn: 0 });

		it('with nothing due, the exam says when Review goes on, nothing is highlighted, and the button is Practice', () => {
			const [a, b] = [waiting('a', 3), waiting('b')];
			const one = sheet(viewOf([path('p', [a, b], { checkpoints: [gate('x', 'locked', needing(a, b))] })]));
			expect(lines(one)).toEqual([null, null, 'More in Review tomorrow']);
			expect(one.primary).toEqual({ label: 'Practice', href: practiceHref('p') });
			expect(highlighted(one)).toEqual([]);
			expect(one.ring).toBeNull();
			const later = waiting('a', 3);
			expect(lines(sheet(viewOf([path('p', [later], { checkpoints: [gate('x', 'locked', needing(later))] })])))).toEqual([null, 'More in Review in 3 days']);
		});

		it('with cards due, the button is Review for that skill', () => {
			const [a, b] = [waiting('a'), due('b')];
			const one = sheet(viewOf([path('p', [a, b], { checkpoints: [gate('x', 'locked', needing(a, b))] })]));
			expect(one.primary).toEqual({ label: 'Review', href: '/review?skill=b' });
			expect(highlighted(one)).toEqual(['skill:b']);
			expect(lines(one)).toEqual(['More in Review tomorrow', null, 'Needs 2 more: A']);
		});

		it('gives way to a lesson with a question left, on a day with cards due too', () => {
			for (const a of [due('a'), waiting('a')]) {
				for (const b of [skill('b', 'practicing'), skill('b', 'unexplored')]) {
					expect(sheet(viewOf([path('p', [a, b])])).primary).toEqual({ label: 'Continue', href: '/play/b-deck' });
				}
			}
		});

		it('comes after a missed skill, a ready exam and an owed miss', () => {
			const missed = skill('m', 'practicing', { missed: true, reviewIn: 0 });
			expect(sheet(viewOf([path('p', [due('a'), missed])])).primary.href).toBe('/review?skill=m');
			expect(sheet(viewOf([path('p', [due('a')], { checkpoints: [gate('x', 'available')] })])).primary.label).toBe('Take exam');
			const owed = skill('o', 'practicing', { owed: true, reviewIn: 0 });
			expect(sheet(viewOf([path('p', [due('a'), owed])])).primary.href).toBe('/review?skill=o');
		});

		it('says it on its own row when no exam does', () => {
			expect(lines(sheet(viewOf([path('p', [waiting('a', 2)], { checkpoints: [gate('x', 'passed')] })])))).toEqual(['More in Review in 2 days', null]);
		});

		it('leads on to a skill on another path that can be worked now', () => {
			const [a, far] = [waiting('a'), skill('far', 'practicing')];
			const one = sheet(viewOf([path('p', [a], { checkpoints: [gate('x', 'locked', needing(a, far))] })], [path('q', [far])]));
			expect(one.primary).toEqual({ label: 'Continue', href: '/play/far-deck' });
			expect(lines(one)).toEqual(['More in Review tomorrow', 'Needs 2 more: A']);
		});

		it('acts the same when its row is tapped', () => {
			const view = viewOf([path('p', [waiting('a'), due('b'), skill('c', 'unexplored')])]);
			expect(sheet(view, 'p', 'skill:a').primary).toEqual({ label: 'Practice', href: practiceHref('p') });
			expect(sheet(view, 'p', 'skill:b').primary).toEqual({ label: 'Review', href: '/review?skill=b' });
		});

		it('is not called Continue on a path locked behind it', () => {
			const locked = path('p', [skill('a', 'unexplored')], { after: [{ id: 'q', title: 'Q', cleared: false } as PathView['after'][number]] });
			expect(sheet(viewOf([locked], [path('q', [waiting('q1')])])).primary).toEqual({ label: 'Practice', href: practiceHref('q') });
		});
	});

	it('states what passing takes when the button opens an exam on another path', () => {
		const behind = (id: string, before: string, skills: SkillView[]) => path(id, skills, { after: [{ id: before, title: before.toUpperCase(), cleared: false } as PathView['after'][number]] });
		const ready = path('q', [skill('q1', 'mastered')], { checkpoints: [gate('x', 'available')] });
		const toExam = { label: 'Continue', href: '/exam/x', rule: 'RULE' };
		const far = skill('far', 'unexplored');
		// Straight behind it, two paths behind it, and from an exam that waits on a skill behind it.
		expect(sheet(viewOf([behind('p', 'q', [skill('a', 'unexplored')]), ready])).primary).toEqual(toExam);
		expect(sheet(viewOf([behind('p', 'r', [skill('a', 'unexplored')]), behind('r', 'q', [far]), ready])).primary).toEqual(toExam);
		expect(sheet(viewOf([path('p', [skill('a', 'mastered')], { checkpoints: [gate('y', 'locked', needing(far))] }), behind('r', 'q', [far]), ready])).primary).toEqual(toExam);
		// On its own path the exam's row says it.
		expect(sheet(viewOf([ready]), 'q').primary).toEqual({ label: 'Take exam', href: '/exam/x' });
	});

	describe('a checkpoint sealed by skills says what it still needs', () => {
		const elsewhere = (one: SkillView) => path('q', [one]);

		it("reads 'Needs 1 more: <skill>' with one skill left", () => {
			const far = skill('far', 'practicing');
			const one = sheet(viewOf([path('p', [skill('a', 'mastered')], { checkpoints: [gate('x', 'locked', needing(far))] })], [elsewhere(far)]));
			expect(one.rows[1]).toMatchObject({ key: 'checkpoint:x', state: 'sealed', line: 'Needs 1 more: FAR', selectable: false });
		});

		it("reads 'Needs N more: <first skill>' with several left, first in requirement order", () => {
			const one = sheet(viewOf([path('p', [skill('a', 'mastered'), skill('b', 'practicing'), skill('c', 'unexplored')], { checkpoints: [gate('x', 'locked', needing(skill('c', 'unexplored'), skill('b', 'practicing')))] })]));
			expect(one.rows[3]!.line).toBe('Needs 2 more: C');
		});

		it('keeps Retake tomorrow on a failed sitting, the rule on a ready exam, and no line on a locked path or a passed exam', () => {
			const far = skill('far', 'practicing');
			const failed = gate('x', 'locked', { ...needing(far), failedToday: true, retest: ['a'] });
			expect(sheet(viewOf([path('p', [skill('a', 'mastered')], { checkpoints: [failed] })], [elsewhere(far)])).rows[1]!.line).toBe('Retake tomorrow');
			const lockedPath = path('p', [skill('a', 'unexplored')], { after: [{ id: 'q', title: 'Q', cleared: false } as PathView['after'][number]], checkpoints: [gate('x', 'locked', needing(skill('a', 'unexplored')))] });
			expect(sheet(viewOf([lockedPath], [path('q', [skill('q1', 'practicing')])])).rows[1]).toMatchObject({ state: 'locked', line: null });
			expect(sheet(viewOf([path('p', [skill('a', 'mastered')], { checkpoints: [gate('x', 'available'), gate('y', 'passed')] })])).rows.map((row) => row.line)).toEqual([null, 'RULE', null]);
		});

		it('leads to the first remaining skill when the path has nothing else to offer: Continue to its lesson', () => {
			const far = skill('far', 'practicing');
			const one = sheet(viewOf([path('p', [skill('a', 'mastered')], { checkpoints: [gate('x', 'locked', needing(far, skill('later', 'unexplored')))] })], [elsewhere(far)]));
			expect(one.primary).toEqual({ label: 'Continue', href: '/play/far-deck' });
			expect(highlighted(one)).toEqual([]);
			expect(one.ring).toBeNull();
			expect(one.opens).toBe('p');
		});

		it('reviews the first remaining skill when it is missed', () => {
			const far = skill('far', 'practicing', { missed: true });
			const one = sheet(viewOf([path('p', [skill('a', 'mastered')], { checkpoints: [gate('x', 'locked', needing(far))] })], [elsewhere(far)]));
			expect(one.primary).toEqual({ label: 'Review', href: '/review?skill=far' });
		});

		it("offers what the remaining skill's own path offers: its retest after a failed sitting, Start when unstarted", () => {
			const far = skill('far', 'practicing', { missed: true });
			const failedThere = path('q', [far], { checkpoints: [gate('y', 'locked', { failedToday: true, retest: ['far'] })] });
			const retest = sheet(viewOf([path('p', [skill('a', 'mastered')], { checkpoints: [gate('x', 'locked', needing(far))] })], [failedThere]));
			expect(retest.primary.label).toBe('Review');
			expect(retest.primary.href).toBe(pathSheet(viewOf([failedThere]), 'q', 'skill:far')!.primary.href);
			expect(retest.primary.href).toMatch(/^\/exam\/y\/review/);
			const fresh = skill('fresh', 'unexplored');
			const start = sheet(viewOf([path('p', [skill('a', 'mastered')], { checkpoints: [gate('x', 'locked', needing(fresh))] })], [elsewhere(fresh)]));
			expect(start.primary).toEqual({ label: 'Start', href: '/play/fresh-deck' });
		});

		it("leads toward a remaining skill whose own path is locked, through that path's prerequisite", () => {
			const far = skill('far', 'unexplored');
			const lockedThere = path('q', [far], { after: [{ id: 'r', title: 'R', cleared: false } as PathView['after'][number]] });
			const one = sheet(viewOf([path('p', [skill('a', 'mastered')], { checkpoints: [gate('x', 'locked', needing(far))] })], [lockedThere, path('r', [skill('r1', 'practicing')])]));
			expect(one.primary).toEqual({ label: 'Continue', href: '/play/r1-deck' });
		});

		it('never recurses when two paths each wait on a skill of the other', () => {
			const a = skill('a', 'unexplored', { lockedBy: [{ id: 'z', title: 'Z' }] });
			const b = skill('b', 'unexplored', { lockedBy: [{ id: 'z', title: 'Z' }] });
			const view = viewOf([path('p', [a], { checkpoints: [gate('x', 'locked', needing(b))] })], [path('q', [b], { checkpoints: [gate('y', 'locked', needing(a))] })]);
			expect(sheet(view).primary).toEqual({ label: 'Practice', href: practiceHref('p') });
		});

		it('keeps every other rule: work on the path itself comes first, and a locked remaining skill falls back to Practice', () => {
			const far = skill('far', 'practicing');
			const own = sheet(viewOf([path('p', [skill('a', 'mastered'), skill('b', 'practicing')], { checkpoints: [gate('x', 'locked', needing(far))] })], [elsewhere(far)]));
			expect(own.primary).toEqual({ label: 'Continue', href: '/play/b-deck' });
			const tapped = sheet(viewOf([path('p', [skill('a', 'mastered')], { checkpoints: [gate('x', 'locked', needing(far))] })], [elsewhere(far)]), 'p', 'skill:a');
			expect(tapped.primary).toEqual({ label: 'Continue', href: '/play/a-deck' });
			const blocked = skill('far', 'unexplored', { lockedBy: [{ id: 'z', title: 'Z' }] });
			const stuck = sheet(viewOf([path('p', [skill('a', 'mastered')], { checkpoints: [gate('x', 'locked', needing(blocked))] })], [elsewhere(blocked)]));
			expect(stuck.primary).toEqual({ label: 'Practice', href: practiceHref('p') });
			expect(stuck.rows[1]!.line).toBe('Needs 1 more: FAR');
		});
	});
});
