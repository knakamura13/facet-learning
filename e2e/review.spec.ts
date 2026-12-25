import { expect, test, type Page } from './fixtures';
import { deck } from './helpers';
import { playThrough } from './learn-helpers';
import { history, seed } from './seed';

// Spaced review as the tree home's header shows it: 'Review, N due' links to the sitting, and
// 'Review, nothing due' is a disabled button.

async function openHome(page: Page) {
	await page.goto('/');
	await expect(page.getByRole('button', { name: /^Foundations, / })).toBeVisible();
}

const due = (page: Page) => page.getByRole('link', { name: /^Review, \d+ due$/ });
const nothingDue = (page: Page) => page.getByRole('button', { name: 'Review, nothing due' });

test.describe('spaced review', () => {
	test('retaking a deck on the same day leaves the schedule alone, and a miss stays due until answered right', async ({ page }) => {
		// Plays the deck more than once, and the lesson takes no click for 400 ms after each screen change.
		test.slow();
		// Answered right three days ago, so every question is due today.
		await seed(page, history(3, true));
		await openHome(page);
		await expect(due(page)).toHaveAccessibleName(`Review, ${deck.questions.length} due`);

		// Every question missed today: a missed question is always due (#217).
		await playThrough(page, deck.id, () => true, false);
		await openHome(page);
		await expect(due(page)).toHaveAccessibleName(`Review, ${deck.questions.length} due`);

		// Answering them all right the same day clears today, and brings them back tomorrow.
		await playThrough(page, deck.id);
		await page.clock.install();
		await openHome(page);
		await expect(nothingDue(page)).toBeDisabled();
		await page.clock.fastForward('25:00:00');
		await expect(due(page)).toHaveAccessibleName(`Review, ${deck.questions.length} due`);
	});

	test('review with nothing due returns to the home screen', async ({ page }) => {
		await page.goto('/review');
		await expect(page).toHaveURL('/');
		await expect(nothingDue(page)).toBeDisabled();
	});
});
