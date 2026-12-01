import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { deck } from './helpers';
import { answerRight, answerWrong, onScreen, playThrough } from './learn-helpers';
import { failedHistory, history, seed } from './seed';

test.describe('spaced review', () => {
	test('a fresh device explains the review schedule instead of listing anything due', async ({ page }) => {
		await page.goto('/');
		await expect(page.getByRole('heading', { name: 'Facet Learning' })).toBeVisible();
		await expect(page.getByRole('heading', { name: 'Nothing scheduled yet' })).toBeVisible();
		await expect(page.getByRole('article', { name: /due/ })).toHaveCount(0);
		await expect(page.getByRole('link', { name: /^Review/ })).toHaveCount(0);
	});

	test('playing a deck schedules it, and the home screen says when the next review is', async ({ page }) => {
		await playThrough(page, deck.id);

		await page.goto('/');
		await expect(page.getByRole('heading', { name: 'Nothing due' })).toBeVisible();
		await expect(page.getByText('Next review tomorrow.')).toBeVisible();
		await expect(page.getByText(/\d+ of \d+ learned/)).toBeVisible();
	});

	test('the questions due are the ones from earlier days, reviewed on the lesson screen', async ({ page }) => {
		// Missed questions are asked as themselves, never swapped for a fresh variant.
		await seed(page, failedHistory(3));
		await page.goto('/');
		await expect(page.getByText(`${deck.questions.length} questions due`)).toBeVisible();
		await page.getByRole('link', { name: `Review ${deck.questions.length}` }).click();
		await expect(page).toHaveURL('/review');

		// A miss in review still gets its follow-up, exactly like a deck session.
		await answerWrong(page, await onScreen(page, deck.questions));
		for (let index = 1; index < deck.questions.length; index++) await answerRight(page, await onScreen(page, deck.questions));
		await expect(page.getByRole('heading', { name: `${deck.questions.length - 1} of ${deck.questions.length} right the first time` })).toBeVisible();

		// The sitting moved the schedule; only its miss is still due (a missed question always is, #217).
		await page.goto('/');
		await expect(page.getByText('1 question due')).toBeVisible();
	});

	test('retaking a deck on the same day leaves the schedule alone, and a miss stays due until answered right', async ({ page }) => {
		await seed(page, history(3, true));
		await playThrough(page, deck.id, () => true, false);
		await page.goto('/');
		// Every question was missed today: weak spots fold into Review (#217), so all are due now.
		await expect(page.getByText(`${deck.questions.length} questions due`)).toBeVisible();

		await playThrough(page, deck.id);
		await page.goto('/');
		await expect(page.getByRole('heading', { name: 'Nothing due' })).toBeVisible();
		await expect(page.getByText('Next review tomorrow.')).toBeVisible();
	});

	test('a day streak shows after answering on consecutive days', async ({ page }) => {
		await seed(page, [...history(2, true), ...history(1, true)]);
		await playThrough(page, deck.id);
		await page.goto('/');
		await expect(page.getByText('3 day streak')).toBeVisible();
	});

	test('review with nothing due returns to the home screen', async ({ page }) => {
		await page.goto('/review');
		await expect(page).toHaveURL('/');
	});

	test('the home screen with a due review card has no accessibility violations', async ({ page }) => {
		await seed(page, history(3));
		await page.goto('/');
		await expect(page.getByText(`${deck.questions.length} questions due`)).toBeVisible();
		await page.evaluate(() => Promise.allSettled(document.getAnimations().map((animation) => animation.finished)));
		const results = await new AxeBuilder({ page }).analyze();
		expect(results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
	});
});
