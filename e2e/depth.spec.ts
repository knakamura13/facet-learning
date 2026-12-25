import { expect, test, type Page } from './fixtures';
import type { Depth } from '../src/lib/content/depth.ts';
import { loadCurriculum } from '../src/lib/content/loadCurriculum.ts';
import { addDays, localDay } from '../src/lib/domain/days.ts';
import { PREFERENCES_KEY } from '../src/lib/preferences/preferences.ts';
import { currentQuestionAny, pathNode } from './helpers';
import { answerRight, decks, onScreen, seenEveryDeck, summaryHeading, violations } from './learn-helpers';
import { seed } from './seed';

// The depth setting (#155), chosen on Settings (#221) and stored in localStorage.

const curriculum = loadCurriculum('content/curriculum', 'content/decks');
const WEIGHTED = 'cheapest-within-stops';
const BITS = 'trace-and-choose-bits';

async function atLevel(page: Page, depth: Depth) {
	await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [PREFERENCES_KEY, JSON.stringify({ depth })] as const);
}

type Drill = (typeof curriculum.drills)[number];

function rightOn(drills: readonly Drill[], daysAgo: number) {
	const day = addDays(localDay(new Date()), -daysAgo);
	return drills.map((drill) => ({
		id: `depth-${drill.questionId}-${daysAgo}`,
		at: `${day}T12:00:00.000Z`,
		day,
		deckId: drill.deckId,
		questionId: drill.questionId,
		pickedId: 'seeded',
		correct: true
	}));
}

const teaching = curriculum.drills.filter((drill) => drill.disposition === 'keep' || drill.disposition === 'rewrite');
/** Every interview teaching drill answered right: every skill the interview level shows is mastered there. */
const interviewMastered = () => rightOn(teaching.filter((drill) => drill.depth === 'interview'), 5);
const weightedExam = curriculum.drills.filter((drill) => drill.pathId === 'weighted-paths' && drill.disposition === 'exam');

/** A deep question in a mixed deck. */
const deepDrill = curriculum.drills.find((drill) => drill.deckId === 'weighted-paths' && drill.depth === 'deep' && drill.disposition !== 'retire')!;

/** The home, once the tree has read the device. */
async function openHome(page: Page) {
	await page.goto('/');
	await expect(page.getByRole('button', { name: /^Foundations, / })).toBeVisible();
}

/** `deepDrill` missed `daysAgo` days ago, so it is due for review today. */
function missedDeep(daysAgo: number) {
	const day = addDays(localDay(new Date()), -daysAgo);
	return [
		{
			id: `depth-missed-${deepDrill.questionId}`,
			at: `${day}T12:00:00.000Z`,
			day,
			deckId: deepDrill.deckId,
			questionId: deepDrill.questionId,
			pickedId: 'seeded',
			correct: false,
			followUp: { pickedId: 'seeded', correct: false }
		}
	];
}

test.describe('at the Interview level', () => {
	test.beforeEach(async ({ page }) => atLevel(page, 'interview'));

	test('the tree hides the deep paths', async ({ page }) => {
		await seed(page, interviewMastered());
		await openHome(page);
		await expect(pathNode(page, 'Weighted paths')).toHaveAccessibleName(/^Weighted paths, /);
		await expect(pathNode(page, 'Bit manipulation')).toHaveCount(0);
		expect(await violations(page)).toEqual([]);
	});

	test('a lesson plays only the interview questions of a mixed deck', async ({ page }) => {
		await seenEveryDeck(page);
		const ids = new Set(curriculum.drills.filter((drill) => drill.deckId === 'weighted-paths' && drill.depth === 'interview').map((drill) => drill.questionId));
		const pool = decks.find((deck) => deck.id === 'weighted-paths')!.questions.filter((question) => ids.has(question.id));
		expect(pool.length).toBeLessThan(decks.find((deck) => deck.id === 'weighted-paths')!.questions.length);
		await page.goto('/play/weighted-paths');
		const seen = new Set<string>();
		for (let step = 0; step < pool.length; step++) {
			// onScreen throws on a question outside the pool, so a deep question fails here.
			const question = await onScreen(page, pool);
			seen.add(question.id);
			await answerRight(page, question);
		}
		await expect(summaryHeading(page)).toBeVisible();
		expect([...seen].sort()).toEqual([...ids].sort());
	});

	test('a lesson with only deep questions sends the learner back to the tree', async ({ page }) => {
		await page.goto('/play/bit-manipulation');
		await expect(page).toHaveURL(/\/$/);
	});

	test('a checkpoint on a deep path sends the learner back to the tree', async ({ page }) => {
		await seed(page, rightOn(teaching.filter((drill) => drill.pathId === 'bit-manipulation'), 5));
		await page.goto(`/exam/${BITS}`);
		await expect(page).toHaveURL(/\/$/);
	});

	test('an exam draws only interview items, and five right pass it', async ({ page }) => {
		await seed(page, interviewMastered());
		await page.goto(`/exam/${WEIGHTED}`);
		const interviewIds = weightedExam.filter((drill) => drill.depth === 'interview').map((drill) => drill.questionId);
		expect(interviewIds).toHaveLength(6);
		const pool = weightedExam.map((drill) => decks.find((deck) => deck.id === drill.deckId)!.questions.find((question) => question.id === drill.questionId)!);
		const seen: string[] = [];
		for (let item = 0; item < 5; item++) {
			const question = await onScreen(page, pool);
			seen.push(question.id);
			await answerRight(page, question);
		}
		await expect(page.getByText('Exam passed!', { exact: true })).toBeVisible();
		expect(new Set(seen).size).toBe(5);
		expect(seen.filter((id) => !interviewIds.includes(id))).toEqual([]);
	});

	test('the review for a checkpoint on a deep path sends the learner back to the tree', async ({ page }) => {
		await page.goto(`/exam/${BITS}/review`);
		await expect(page).toHaveURL(/\/$/);
	});

	test('a deep question that is due is not counted or offered for review', async ({ page }) => {
		await seed(page, missedDeep(3));
		await openHome(page);
		await expect(page.getByRole('button', { name: 'Review, nothing due' })).toBeDisabled();
		await page.goto('/review');
		// Nothing else is due, so the review sends the learner home.
		await expect(page).toHaveURL(/\/$/);
	});
});

test.describe('at the Deep level', () => {
	test.beforeEach(async ({ page }) => atLevel(page, 'deep'));

	test('the tree shows the deep paths', async ({ page }) => {
		await seed(page, interviewMastered());
		await openHome(page);
		await expect(pathNode(page, 'Bit manipulation')).toHaveAccessibleName(/^Bit manipulation, /);
		expect(await violations(page)).toEqual([]);
	});

	test('the exam on a deep path opens once its skills are mastered', async ({ page }) => {
		await seed(page, rightOn(teaching.filter((drill) => drill.pathId === 'bit-manipulation'), 5));
		await page.goto(`/exam/${BITS}`);
		await expect(page).toHaveURL(new RegExp(`/exam/${BITS}$`));
		await expect(page.getByRole('banner').getByText('Trace bits and choose a bit method', { exact: true })).toBeVisible();
	});

	test('a deep question that is due is counted on the home and offered for review', async ({ page }) => {
		await seed(page, missedDeep(3));
		await openHome(page);
		await page.getByRole('link', { name: 'Review, 1 due' }).click();
		await expect(page).toHaveURL(/\/review$/);
		const { question } = await currentQuestionAny(page);
		expect(question.id).toBe(deepDrill.questionId);
	});
});

// The default is Interview, which the Depth sheet names as such (#155, #221).
test('with no level saved the tree is the Interview one', async ({ page }) => {
	await seed(page, interviewMastered());
	await openHome(page);
	await expect(pathNode(page, 'Weighted paths')).toHaveAccessibleName(/^Weighted paths, /);
	await expect(pathNode(page, 'Bit manipulation')).toHaveCount(0);
});
