import { expect, test, type Page } from '@playwright/test';
import { loadCurriculum } from '../src/lib/content/loadCurriculum.ts';
import { PREFERENCES_KEY } from '../src/lib/preferences/preferences.ts';
import { PRACTICE_SIZE } from '../src/lib/review/practice.ts';
import { answerRight, decks, onScreen, summaryHeading, violations } from './learn-helpers';
import { ATTEMPTS_KEY, seed } from './seed';

// Per-path and per-branch Practice (#216): /practice?path=<id> and /practice?branch=<id>.
const curriculum = loadCurriculum('content/curriculum', 'content/decks');
const paths = curriculum.branches.flatMap((branch) => branch.paths);
const teaching = (pathId: string) =>
	curriculum.drills.filter((drill) => drill.pathId === pathId && (drill.disposition === 'keep' || drill.disposition === 'rewrite') && !drill.variant);
const questionsOf = (pathId: string) =>
	teaching(pathId).map((drill) => decks.find((deck) => deck.id === drill.deckId)!.questions.find((question) => question.id === drill.questionId)!);
const savedAttempts = (page: Page) =>
	page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '[]') as { id: string; deckId: string; questionId: string }[], ATTEMPTS_KEY);

// Eight teaching drills, all at the first level, on one deck.
const PATH = paths.find((path) => path.id === 'exact-search')!;
// Two paths of one branch, every skill of each started; the branch's other paths untouched.
const BRANCH = curriculum.branches.find((branch) => branch.id === 'data-structures')!;
const STARTED = ['stack-matching', 'priority-order'];

test.describe('path practice', () => {
	// Eight questions on a phone viewport, with workers sharing the machine, can pass 30 seconds.
	test.slow();

	test('draws the path’s teaching questions, runs the lesson loop, and ends at the path', async ({ page }) => {
		const pool = questionsOf(PATH.id);
		await page.goto(`/practice?path=${PATH.id}`);
		await expect(page.getByRole('banner').getByText(`${PATH.title} practice`)).toBeVisible();
		await expect(page).toHaveTitle(new RegExp(`^${PATH.title} practice`));

		const size = Math.min(pool.length, PRACTICE_SIZE);
		const seen = new Set<string>();
		for (let index = 0; index < size; index++) {
			const question = await onScreen(page, pool);
			seen.add(question.id);
			await answerRight(page, question);
		}
		expect(seen.size).toBe(size);
		await expect(summaryHeading(page)).toBeVisible();
		expect(await violations(page)).toEqual([]);

		// Practice answers are recorded like any other lesson's.
		const saved = await savedAttempts(page);
		expect(saved.map((attempt) => attempt.questionId).sort()).toEqual([...seen].sort());
	});

	test('the practice screen has no accessibility violations', async ({ page }) => {
		await page.goto(`/practice?path=${PATH.id}`);
		await onScreen(page, questionsOf(PATH.id));
		expect(await violations(page)).toEqual([]);
	});
});

test.describe('branch practice', () => {
	test.slow();

	test('draws ten questions across the skills started on the branch, from both started paths', async ({ page }) => {
		const pool = STARTED.flatMap(questionsOf);
		const started = STARTED.flatMap(teaching);
		await seed(
			page,
			started.map((drill, index) => ({
				id: `started-${index}`,
				at: '2026-01-01T12:00:00.000Z',
				day: '2026-01-01',
				deckId: drill.deckId,
				questionId: drill.questionId,
				pickedId: 'seen',
				correct: true
			}))
		);
		await page.goto(`/practice?branch=${BRANCH.id}`);
		await expect(page.getByRole('banner').getByText(`${BRANCH.title} practice`)).toBeVisible();
		expect(await violations(page)).toEqual([]);

		const seen: string[] = [];
		for (let index = 0; index < 10; index++) {
			const question = await onScreen(page, pool);
			seen.push(question.id);
			await answerRight(page, question);
		}
		expect(new Set(seen).size).toBe(10);
		await expect(summaryHeading(page)).toBeVisible();

		const answered = (await savedAttempts(page)).filter((attempt) => !attempt.id.startsWith('started-'));
		expect(answered).toHaveLength(10);
		expect(new Set(answered.map((attempt) => attempt.deckId))).toEqual(new Set(STARTED.map((pathId) => teaching(pathId)[0]!.deckId)));
	});
});

test.describe('practice links', () => {
	test('a path deeper than the learner’s level does not exist there (#155)', async ({ page }) => {
		const deep = paths.find((path) => path.depth === 'deep')!;
		await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [PREFERENCES_KEY, JSON.stringify({ depth: 'interview' })] as const);
		await page.goto(`/practice?path=${deep.id}`);
		await expect(page.getByRole('heading', { name: 'Page not found', level: 1 })).toBeVisible();
	});

	for (const url of ['/practice', '/practice?path=no-such-path', '/practice?branch=no-such-branch', `/practice?branch=${PATH.id}`]) {
		test(`${url} is a page that does not exist`, async ({ page }) => {
			await page.goto(url);
			await expect(page.getByRole('heading', { name: 'Page not found', level: 1 })).toBeVisible();
		});
	}
});
