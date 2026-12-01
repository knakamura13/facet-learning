import { describe, expect, it } from 'vitest';
import type { BranchView, CheckpointView, PathView, SkillState, SkillView, TreeView } from '$lib/domain/mastery';
import { pathSheet, practiceHref } from './pathSheet';

type SkillOpts = Partial<Pick<SkillView, 'missed' | 'lockedBy'>> & { deck?: string };
const skill = (id: string, state: SkillState, opts: SkillOpts = {}) =>
	({ id, title: id.toUpperCase(), state, due: 0, missed: false, lockedBy: [], decks: [{ deckId: opts.deck ?? `${id}-deck`, deckTitle: '' }], ...opts }) as unknown as SkillView;
const gate = (id: string, state: CheckpointView['state'], extra: Partial<CheckpointView> = {}) =>
	({ id, title: id.toUpperCase(), state, sitting: 5, failedToday: false, retest: [], ...extra }) as CheckpointView;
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
		const one = sheet(viewOf([path('p', [skill('read-binary', 'unexplored')], { checkpoints: [gate('x', 'locked', { sitting: 0 })] })]));
		expect(one.primary.label).toBe('Start');
		expect(one.skip).toBe('read-binary');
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

	it("offers 'I know this' only when Start opens an approved primer", () => {
		expect(sheet(viewOf([path('p', [skill('read-binary', 'unexplored')])])).skip).toBe('read-binary');
		expect(sheet(viewOf([path('p', [skill('read-binary', 'practicing')])])).skip).toBeNull();
		expect(sheet(viewOf([path('p', [skill('trace-scan', 'unexplored')])])).skip).toBeNull();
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
});
