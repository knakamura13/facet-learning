import { expect, test, type Page } from '@playwright/test';
import { pathOfQuestion } from '../src/lib/content/curriculum.ts';
import { loadCurriculum } from '../src/lib/content/loadCurriculum.ts';
import { isChoiceQuestion, type Question } from '../src/lib/content/schema.ts';
import { addDays, localDay } from '../src/lib/domain/days.ts';
import { BRANCH_COLORS } from '../src/lib/ui/tokens.ts';
import { answerRight, answerWrong, decks, expectMissType, expectScoreRing, onScreen, settled, violations } from './learn-helpers.ts';
import { seed } from './seed.ts';

// Review on the new lesson screen (#217, frames 30869 and 30809): every due and missed card across
// paths, the top bar reads 'Review', each progress segment takes its card's branch hue, and the
// summary is pattern C: 'Review complete!', the score ring, the misses naming their paths, Done and Retry.

const curriculum = loadCurriculum('content/curriculum', 'content/decks');

/** Two interview-level multiple-choice questions from each of three branches. */
const cards = ['foundations', 'sequences-and-search', 'trees-and-graphs'].flatMap((branchId) => {
	const paths = new Set(curriculum.branches.find((branch) => branch.id === branchId)!.paths.map((path) => path.id));
	return curriculum.drills
		.filter((drill) => paths.has(drill.pathId) && drill.depth === 'interview' && drill.disposition !== 'retire' && drill.disposition !== 'exam')
		.map((drill) => ({ deckId: drill.deckId, question: decks.find((deck) => deck.id === drill.deckId)?.questions.find((q) => q.id === drill.questionId) }))
		.filter((card): card is { deckId: string; question: Question } => card.question !== undefined && isChoiceQuestion(card.question))
		.slice(0, 2);
});
const pool = cards.map((card) => card.question);
const placeOf = (question: Question) => {
	const { deckId } = cards.find((card) => card.question === question)!;
	return pathOfQuestion(curriculum, deckId, question.id)!;
};

/** Each card missed three days ago: due today, and asked as itself (a missed card is never swapped for a variant). */
function missedEarlier() {
	const day = addDays(localDay(new Date()), -3);
	return cards.map(({ deckId, question }, index) => ({
		id: `review-${index}`,
		at: `${day}T12:00:00.000Z`,
		day,
		deckId,
		questionId: question.id,
		pickedId: 'seen',
		correct: false
	}));
}

const rgb = (hex: string) => `rgb(${[1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(', ')})`;
const hue = (branchId: string) => rgb(BRANCH_COLORS[branchId as keyof typeof BRANCH_COLORS]);
const segments = (page: Page) => page.getByRole('progressbar').locator('.fill');

/** Plays the sitting, missing the questions `miss` names, and checks each segment takes its card's hue. */
async function playReview(page: Page, miss: (index: number) => boolean) {
	for (let index = 0; index < cards.length; index++) {
		const question = await onScreen(page, pool);
		if (miss(index)) await answerWrong(page, question);
		else await answerRight(page, question);
		if (index < cards.length - 1) {
			await settled(page);
			await expect(segments(page).nth(index)).toHaveCSS('background-color', hue(placeOf(question).branchId));
		}
	}
	await expect(page.getByRole('heading', { name: /right the first time$/ })).toBeVisible();
}

for (const size of [
	{ name: 'phone 390x844', viewport: { width: 390, height: 844 } },
	{ name: 'landscape 844x390', viewport: { width: 844, height: 390 } },
	{ name: 'desktop 1440x900', viewport: { width: 1440, height: 900 } }
]) {
	test.describe(size.name, () => {
		test.use({ viewport: size.viewport });

		test.beforeEach(async ({ page }) => {
			await seed(page, missedEarlier());
		});

		test('the question: the top bar reads Review with one segment per card, in its branch hue once done', async ({ page }) => {
			await page.goto('/review');
			await expect(page.locator('header').getByText('Review', { exact: true })).toBeVisible();
			await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuemax', String(cards.length));
			await onScreen(page, pool);
			expect(await violations(page)).toEqual([]);

			// Segments in three hues: the session spans three branches.
			await playReview(page, () => false);
		});

		test("the summary: 'Review complete!', the score ring, each miss naming its path in the branch hue, Done and Retry", async ({ page }) => {
			// Landscape and desktop show the split result: result-split.spec.ts.
			test.skip(size.viewport.width > size.viewport.height, 'the split result has its own spec');
			await page.goto('/review');
			const missed: Question[] = [];
			for (let index = 0; index < cards.length; index++) {
				const question = await onScreen(page, pool);
				if (index % 3 === 1) {
					missed.push(question);
					await answerWrong(page, question);
				} else await answerRight(page, question);
			}
			await expect(page.getByRole('heading', { name: '4 of 6 right the first time' })).toBeVisible();
			await expect(page.getByText('Review complete!', { exact: true })).toBeVisible();
			const ring = page.locator('svg.ring');
			await expect(ring.locator('text')).toHaveText('4 of 6');
			await expect(ring.locator('.segment')).toHaveCount(6);
			await expect(ring.locator('.segment.missed')).toHaveCount(2);
			// No glow: a session can span branches.
			await expect(ring.locator('[fill^="url("]')).toHaveCount(0);
			await expectScoreRing(page);

			const rows = page.getByRole('list', { name: 'Missed questions' }).getByRole('listitem');
			await expect(rows).toHaveCount(2);
			for (const [index, question] of missed.entries()) {
				const { path, branchId } = placeOf(question);
				const place = rows.nth(index).locator('.place');
				await expect(place).toHaveText(path.title);
				await expect(place).toHaveCSS('color', hue(branchId));
			}
			await expectMissType(page);
			await expect(page.getByRole('button', { name: 'Done' })).toBeVisible();
			await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
			expect(await violations(page)).toEqual([]);

			// Retry replays the same sitting.
			await page.getByRole('button', { name: 'Retry' }).click();
			await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuemax', String(cards.length));
			expect(pool).toContain(await onScreen(page, pool));
		});
	});
}

test('a question missed in Review stays due, so the header counts it and Done goes home', async ({ page }) => {
	await seed(page, missedEarlier());
	await page.goto('/review');
	await playReview(page, (index) => index < 2);
	await page.getByRole('button', { name: 'Done' }).click();
	await expect(page).toHaveURL('/');
	// Weak spots fold into Review (#217): the two misses are due again today.
	await page.goto('/tree');
	await expect(page.getByRole('link', { name: 'Review, 2 due' })).toBeVisible();
	await page.getByRole('link', { name: 'Review, 2 due' }).click();
	await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuemax', '2');
});
