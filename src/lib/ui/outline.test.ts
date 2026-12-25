import { describe, expect, it } from 'vitest';
import { loadCurriculum } from '#lib/content/loadCurriculum.ts';
import { projectCurriculum } from '#lib/domain/mastery.ts';
import type { Attempt, LogEntry } from '#lib/storage/index.ts';
import { buildOutline, matchCount, nextStepKey, visibleOutline, type OutlineItem, type OutlineNode } from './outline';
import { pathSheet } from './pathSheet';

const curriculum = loadCurriculum('content/curriculum', 'content/decks');
// Deep, so the whole curriculum is under test, whatever level a new learner starts at.
const project = (attempts: LogEntry[] = []) => projectCurriculum(curriculum, attempts, 'deep');
const outline = buildOutline(project());
const next = nextStepKey(outline);
const view = (query = '', toggled: string[] = []) => visibleOutline(outline, { query, nextKey: next, toggled: new Set(toggled) });

const flat = (items: readonly OutlineItem[]): OutlineItem[] => items.flatMap((item) => [item, ...flat(item.children)]);
const nodes = (list: readonly OutlineNode[]): OutlineNode[] => list.flatMap((node) => [node, ...nodes(node.children)]);

/** An attempt log that masters every skill of one path: a right first answer on each drill. */
function masterAll(): Attempt[] {
	let n = 0;
	return curriculum.drills
		.filter((drill) => drill.disposition === 'keep' || drill.disposition === 'rewrite')
		.map((drill) => ({
			id: `a${n++}`,
			deckId: drill.deckId,
			questionId: drill.questionId,
			pickedId: 'x',
			correct: true,
			at: new Date(1_000_000 + n * 1000).toISOString(),
			day: '2026-01-01'
		}));
}

/** Arrays and strings finished, which opens Growth rates. */
function clearArrays(): Attempt[] {
	const day = '2026-01-01';
	return curriculum.drills
		.filter((drill) => drill.pathId === 'arrays-and-strings' && drill.disposition !== 'retire')
		.map((drill, index) => ({
			id: `arrays-${index}`,
			deckId: drill.deckId,
			questionId: drill.questionId,
			pickedId: 'x',
			correct: true,
			at: `${day}T12:${String(index % 60).padStart(2, '0')}:00.000Z`,
			day: drill.disposition === 'exam' ? '2026-01-03' : day
		}));
}

describe('skips (#210)', () => {
	it('lists a skipped path, its skills and its checkpoint as skipped, and opens the path after it', () => {
		const skip = { id: 's1', at: '2026-02-01T00:00:00.000Z', skip: { kind: 'path' as const, id: 'growth-rates' } };
		const rows = nodes(buildOutline(project([...clearArrays(), skip])));
		const under = (id: string) => nodes(rows.find((node) => node.id === id)!.children);
		expect(under('growth-rates').map((node) => node.status)).toEqual(['skipped', 'skipped', 'skipped', 'skipped', 'checkpoint, skipped']);
		// A skipped skill's row starts its own questions, as the path sheet does.
		const first = under('growth-rates')[0]!;
		expect(first.href).toMatch(/^\/play\/[^?]+\?skill=/);
		expect(first.href!.endsWith(`?skill=${first.id}`)).toBe(true);
		expect(rows.find((node) => node.id === 'operation-costs')!.status).toBe('');
		expect(rows.find((node) => node.id === 'operation-costs')!.action).toBe('toggle');
		const before = nodes(buildOutline(project(clearArrays())));
		expect(before.find((node) => node.id === 'operation-costs')!.status).toBe('locked');
	});
});

describe('buildOutline', () => {
	it('lists the branches in curriculum order, then the planned material', () => {
		const written = curriculum.branches.some((branch) => branch.id === 'role-specific');
		expect(outline.slice(0, written ? undefined : -1).map((node) => node.id)).toEqual(curriculum.branches.map((branch) => branch.id));
		if (!written) expect(outline.at(-1)!).toMatchObject({ id: 'role-specific', title: 'Role-specific topics', action: 'none', status: 'not written yet', children: [] });
		const rows = nodes(outline).filter((node) => node.status === 'not written yet');
		expect(rows.length).toBeGreaterThan(0);
		for (const row of rows) expect(row).toMatchObject({ action: 'none', href: null, pending: false, children: [] });
	});

	it('adds a written branch the paths it does not write yet, as inert rows, and no separate branch row', () => {
		const planned = { id: 'foundations', title: 'Foundations later', paths: [{ id: 'arrays-and-strings', title: 'Arrays and strings' }, { id: 'future-path', title: 'Future path' }] };
		const rows = buildOutline(project(), planned);
		expect(rows.map((node) => node.id)).toEqual(curriculum.branches.map((branch) => branch.id));
		const foundations = rows.find((node) => node.id === 'foundations')!;
		expect(foundations.children.filter((node) => node.id === 'arrays-and-strings')).toHaveLength(1);
		expect(foundations.children.at(-1)).toEqual({
			key: 'path:future-path',
			kind: 'path',
			id: 'future-path',
			title: 'Future path',
			branchId: 'foundations',
			action: 'none',
			href: null,
			status: 'not written yet',
			line: null,
			pending: false,
			waiting: false,
			children: []
		});
	});

	it('gives every row a title, and only locked or planned rows no action', () => {
		for (const node of nodes(outline)) {
			expect(node.title).not.toBe('');
			if (node.action === 'link') expect(node.href).toMatch(/^\/(play|exam)\//);
			else expect(node.href).toBeNull();
		}
	});

	it('makes branch and path rows toggles and leaves skills and checkpoints as links or inert', () => {
		for (const node of nodes(outline.slice(0, -1))) {
			if (node.kind === 'branch') expect(node.action).toBe('toggle');
			else if (node.kind === 'path') expect(node.action).toBe(node.status === 'locked' ? 'none' : 'toggle');
			else expect(node.action).not.toBe('toggle');
		}
	});

	it('orders a path as its skills, then its checkpoints', () => {
		for (const path of nodes(outline).filter((node) => node.kind === 'path')) {
			const kinds = path.children.map((child) => child.kind);
			expect(kinds).toEqual([...kinds].sort((a, b) => (a === b ? 0 : a === 'skill' ? -1 : 1)));
		}
	});

	it('locks a checkpoint before its skills are mastered and opens it after', () => {
		const exam = (list: OutlineNode[]) => nodes(list).filter((node) => node.kind === 'checkpoint');
		expect(exam(outline).every((node) => node.action === 'none' && node.status.startsWith('checkpoint, locked'))).toBe(true);
		// A checkpoint on an open path also says what it still needs, as the path sheet's row does;
		// one on a locked path stays plain.
		const needs = exam(outline).filter((node) => node.status !== 'checkpoint, locked');
		expect(needs.length).toBeGreaterThan(0);
		expect(needs.every((node) => /^checkpoint, locked, needs \d+ more: \S/.test(node.status))).toBe(true);
		const done = buildOutline(project(masterAll()));
		const ready = exam(done).filter((node) => node.action === 'link');
		expect(ready.length).toBeGreaterThan(0);
		// A ready one states what passing takes, to the eye and to a screen reader.
		for (const node of ready) {
			expect(node.line).toMatch(/^You can miss 1 of 5/);
			expect(node.status).toBe(`checkpoint, available, ${node.line!.toLowerCase()}`);
		}
	});
});

describe('nextStepKey', () => {
	it('is the first skill of the first branch for a new learner', () => {
		const first = nodes(outline).find((node) => node.kind === 'skill')!;
		expect(next).toBe(first.key);
	});

	it('moves on once the learner has mastered earlier skills', () => {
		const done = buildOutline(project(masterAll()));
		expect(nextStepKey(done)).not.toBeNull();
		expect(nextStepKey(done)).not.toBe(next);
	});
});

describe('visibleOutline without a query', () => {
	it('opens only the branch and path holding the next step, and marks that row', () => {
		const items = flat(view());
		const open = items.filter((item) => item.expanded).map((item) => item.node.kind);
		expect(open).toEqual(['branch', 'path']);
		expect(items.filter((item) => item.next).map((item) => item.node.key)).toEqual([next]);
		const branches = view();
		expect(branches).toHaveLength(outline.length);
		expect(branches.slice(1).every((branch) => branch.expanded === false || branch.node.action === 'none')).toBe(true);
	});

	it('gives a row that is not written yet no expanded state', () => {
		const planned = nodes(outline).filter((node) => node.status === 'not written yet');
		expect(planned.length).toBeGreaterThan(0);
		for (const row of planned) expect(flat(view(row.title)).find((item) => item.node.key === row.key)!.expanded).toBeNull();
	});

	it('flips a row from its default when toggled', () => {
		const [first, second] = view();
		expect(first.expanded).toBe(true);
		expect(view('', [first.node.key])[0].expanded).toBe(false);
		expect(view('', [second.node.key])[1].expanded).toBe(true);
	});
});

describe('visibleOutline with a query', () => {
	it('matches path, skill and checkpoint titles ignoring case, and never branch titles', () => {
		expect(matchCount(view('ORDER'))).toBe(matchCount(view('order')));
		const titles = flat(view('order')).filter((item) => item.match).map((item) => item.node.title);
		expect(titles.length).toBeGreaterThan(0);
		for (const title of titles) expect(title.toLowerCase()).toContain('order');
		expect(view('Foundations').flatMap((item) => flat([item])).every((item) => item.node.kind === 'branch' || !item.match || item.node.title.includes('oundations'))).toBe(true);
		expect(view('role-specific topics')).toEqual([]);
	});

	it('matches titles in four branches, as the design example does (it counted 10; the curriculum has grown)', () => {
		const items = view('order');
		expect(matchCount(items)).toBeGreaterThanOrEqual(10);
		expect(items).toHaveLength(4);
	});

	it('keeps each match with its ancestors, every ancestor open, and turns the next-step mark off', () => {
		const items = view('order');
		const all = flat(items);
		expect(all.some((item) => item.next)).toBe(false);
		for (const item of all) if (item.children.length > 0) expect(item.expanded === true || item.expanded === null).toBe(true);
		for (const branch of items) expect(branch.children.length).toBeGreaterThan(0);
	});

	it('records the matched part of the title', () => {
		for (const item of flat(view('order')).filter((item) => item.match)) {
			const [start, end] = item.match!;
			expect(item.node.title.slice(start, end).toLowerCase()).toBe('order');
		}
	});

	it('shows locked rows, inert, under their open ancestors', () => {
		const lockedMatch = nodes(outline).find((node) => node.action === 'none' && node.kind === 'checkpoint')!;
		const items = flat(view(lockedMatch.title));
		expect(items.find((item) => item.node.key === lockedMatch.key)?.match).not.toBeNull();
	});

	it('returns nothing for a query that matches nothing, and treats a blank query as none', () => {
		expect(view('zzzz-no-such-title')).toEqual([]);
		expect(flat(view('   ')).some((item) => item.next)).toBe(true);
	});

	it('shows a matching path closed when none of its skills match, and opens it on toggle', () => {
		const path = nodes(outline).find((node) => node.key === 'path:' + curriculum.branches[0].paths[0].id)!;
		expect(path.action).toBe('toggle');
		const title = path.title.toLowerCase().includes(path.children[0].title.toLowerCase()) ? '' : path.title;
		const find = (items: readonly OutlineItem[]) => flat(items).find((item) => item.node.key === path.key)!;
		const closed = find(view(title));
		expect(closed.children).toHaveLength(0);
		expect(closed.expanded).toBe(false);
		expect(find(view(title, [path.key])).children).toHaveLength(path.children.length);
	});

	it('locks a path, and every row in it, until its prerequisite paths are cleared', () => {
		const lockedPaths = nodes(outline).filter((node) => node.kind === 'path' && node.action === 'none' && node.status !== 'not written yet');
		expect(lockedPaths.length).toBeGreaterThan(0);
		for (const path of lockedPaths) {
			expect(path.status).toBe('locked');
			expect(path.children.every((child) => child.action === 'none')).toBe(true);
		}
		// Nothing but the first path of a branch is open to a new learner, and the next step is in the first.
		expect(nodes(outline).find((node) => node.key === next)).toBeDefined();
		const [locked] = lockedPaths;
		// No chevron, no control, but a search still shows a match inside it under its open branch.
		const hits = flat(view('')).find((item) => item.node.key === locked.key)!;
		expect(hits.expanded).toBeNull();
		const inside = flat(view(locked.children[0].title)).find((item) => item.node.key === locked.key)!;
		expect(inside.expanded).toBeNull();
		expect(inside.children.length).toBeGreaterThan(0);
	});

	it('lets a learner collapse an open ancestor while searching', () => {
		const [branch] = view('order');
		expect(view('order', [branch.node.key])[0].expanded).toBe(false);
		expect(view('order', [branch.node.key])[0].children).toEqual([]);
	});
});

describe('missed skills and failed sittings in the list (#207)', () => {
	const teaching = curriculum.drills.filter((drill) => drill.pathId === 'arrays-and-strings' && (drill.disposition === 'keep' || drill.disposition === 'rewrite'));
	const exam = curriculum.drills.filter((drill) => drill.pathId === 'arrays-and-strings' && drill.disposition === 'exam');
	const answer = (drill: (typeof teaching)[number], correct: boolean, day: string, tag: string): Attempt => ({
		id: `${tag}-${drill.questionId}`,
		at: `${day}T12:00:00.000Z`,
		day,
		deckId: drill.deckId,
		questionId: drill.questionId,
		pickedId: 'x',
		correct
	});
	const find = (nodes: readonly OutlineNode[], key: string): OutlineNode | undefined => {
		for (const node of nodes) {
			if (node.key === key) return node;
			const inner = find(node.children, key);
			if (inner) return inner;
		}
		return undefined;
	};

	it('reads a missed skill as missed, as the tree does', () => {
		const tree = projectCurriculum(curriculum, [answer(teaching[0]!, false, '2026-03-01', 'm')], 'deep', new Map(), '2026-03-01');
		const skillId = tree.branches[0]!.paths[0]!.main.find((skill) => skill.missed)!.id;
		expect(find(buildOutline(tree), `skill:${skillId}`)!.status).toBe('missed');
	});

	it('leads a checkpoint failed today to its review, not to a retake that cannot count', () => {
		const attempts = [...teaching.map((drill) => answer(drill, true, '2026-03-01', 't')), ...exam.map((drill, index) => answer(drill, index > 1, '2026-03-05', 'x'))];
		const tree = projectCurriculum(curriculum, attempts, 'deep', new Map(), '2026-03-05');
		const checkpoint = tree.branches[0]!.paths.find((one) => one.id === 'arrays-and-strings')!.checkpoints[0]!;
		const row = find(buildOutline(tree), `checkpoint:${checkpoint.id}`)!;
		expect(row.status).toBe('checkpoint, failed, retake tomorrow');
		expect(row.href).toMatch(new RegExp(`^/exam/${checkpoint.id}/review`));
		expect(row.pending).toBe(false);
	});

	it('keeps the link to a failed sitting’s review once a skill lapses and the checkpoint locks again', () => {
		const attempts = [
			...teaching.map((drill) => answer(drill, true, '2026-03-01', 't')),
			...exam.map((drill, index) => answer(drill, index > 1, '2026-03-05', 'x')),
			answer(teaching[0]!, false, '2026-03-05', 'lapse')
		];
		const tree = projectCurriculum(curriculum, attempts, 'deep', new Map(), '2026-03-05');
		const checkpoint = tree.branches[0]!.paths.find((one) => one.id === 'arrays-and-strings')!.checkpoints[0]!;
		expect(checkpoint).toMatchObject({ state: 'locked', failedToday: true });
		const row = find(buildOutline(tree), `checkpoint:${checkpoint.id}`)!;
		expect(row).toMatchObject({ action: 'link', status: 'checkpoint, failed, retake tomorrow', pending: false });
		expect(row.href).toBe(pathSheet(tree, 'arrays-and-strings', `checkpoint:${checkpoint.id}`)!.primary.href);
	});

	it('leads a skill to its Review, as the path sheet does, the day after a miss put right the same day', () => {
		const reviewOnly = teaching.find((drill) => drill.variant)!;
		const attempts = [
			...['2026-03-01', '2026-03-02', '2026-03-05'].flatMap((day) => teaching.map((drill) => answer(drill, true, day, day))),
			...teaching.filter((drill) => drill !== reviewOnly).map((drill) => answer(drill, true, '2026-03-13', '13')),
			{ ...answer(reviewOnly, false, '2026-03-13', 'miss'), followUp: { pickedId: 'x', correct: true } },
			{ ...answer(reviewOnly, true, '2026-03-13', 'right'), at: '2026-03-13T13:00:00.000Z' }
		];
		const tree = projectCurriculum(curriculum, attempts, 'deep', new Map(), '2026-03-14');
		const skill = tree.branches.flatMap((branch) => branch.paths).find((path) => path.id === 'arrays-and-strings')!.main.find((one) => one.state === 'practicing')!;
		const primary = { label: 'Review', href: `/review?skill=${skill.id}` };
		expect(pathSheet(tree, 'arrays-and-strings')!.primary).toEqual(primary);
		expect(find(buildOutline(tree), `skill:${skill.id}`)).toMatchObject({ action: 'link', href: primary.href, status: 'practicing' });
	});

	it('leads a missed skill where the path sheet does: its Review, or the failed sitting’s review', () => {
		const right = teaching.map((drill) => answer(drill, true, '2026-03-01', 't'));
		// A review drill the skill's lesson does not hold, so finishing the lesson could not clear the miss.
		const reviewOnly = teaching.find((drill) => drill.variant)!;
		const missed = [...right, answer(reviewOnly, false, '2026-03-04', 'm')];
		const failed = [...right, ...exam.map((drill, index) => answer(drill, index > 1, '2026-03-05', 'x'))];
		for (const [attempts, link] of [[missed, /^\/review\?skill=/], [failed, /^\/exam\/.+\/review/]] as const) {
			const tree = projectCurriculum(curriculum, attempts, 'deep', new Map(), '2026-03-05');
			const rows = find(buildOutline(tree), 'path:arrays-and-strings')!.children.filter((row) => row.kind === 'skill' && row.status === 'missed');
			expect(rows.length).toBeGreaterThan(0);
			for (const row of rows) {
				expect(row).toMatchObject({ action: 'link', href: expect.stringMatching(link) });
				expect(row.href).toBe(pathSheet(tree, 'arrays-and-strings', row.key)!.primary.href);
			}
		}
	});
});
