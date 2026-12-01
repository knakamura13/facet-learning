import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { deck, openMenu, playDeck } from './helpers';
import { failedHistory, history, seed } from './seed';

async function expectNoViolations(page: Page) {
	await page.evaluate(() => Promise.allSettled(document.getAnimations().map((animation) => animation.finished)));
	const results = await new AxeBuilder({ page }).analyze();
	expect(results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
}

test.describe('weak spots', () => {
	test('no card before anything has been missed', async ({ page }) => {
		await seed(page, history(0, true));
		await page.goto('/');
		await expect(page.getByRole('heading', { name: 'Nothing due' })).toBeVisible();
		await expect(page.getByRole('heading', { name: /you have missed/ })).toHaveCount(0);
		await page.goto('/weak');
		await expect(page).toHaveURL('/');
	});

	test('questions failed before are offered for practice, through the usual lesson loop', async ({ page }) => {
		await seed(page, failedHistory(3));
		await page.goto('/');
		await expect(page.getByRole('heading', { name: `${deck.questions.length} questions you have missed` })).toBeVisible();
		await page.getByRole('link', { name: `Drill ${deck.questions.length} weak spots` }).click();
		await expect(page).toHaveURL('/weak');
		await expect(page.getByRole('heading', { name: 'Weak spots', level: 1, exact: true })).toBeVisible();

		await playDeck(page, () => ({ main: 'right' }));
		await expect(page.getByRole('heading', { name: 'Session complete' })).toBeVisible();
		await expect(page.getByText(`${deck.questions.length} of ${deck.questions.length} right on the first try`)).toBeVisible();
	});

	test('the home screen with the weak-spot card has no accessibility violations', async ({ page }) => {
		await seed(page, failedHistory(3));
		await page.goto('/');
		await expect(page.getByRole('heading', { name: /you have missed/ })).toBeVisible();
		await expectNoViolations(page);
	});
});

test.describe('progress', () => {
	test('says so when there is nothing to show yet', async ({ page }) => {
		await page.goto('/progress');
		await expect(page.getByText('Nothing to show yet.')).toBeVisible();
	});

	test('shows streak, calendar, topics, and decks from the answer history', async ({ page }) => {
		await seed(page, [...history(2, true), ...history(1, true), ...history(0)]);
		await page.goto('/');
		await openMenu(page);
		await page.getByRole('dialog', { name: 'Menu' }).getByRole('link', { name: 'Progress' }).click();
		await expect(page).toHaveURL('/progress');

		const totals = page.getByRole('region', { name: 'Totals' });
		await expect(totals).toContainText(/3\s*day streak/);
		await expect(totals).toContainText(/3\s*days practiced/);

		await expect(page.getByRole('img', { name: /you practiced on 3 of the last 84 days/ })).toBeVisible();
		await expect(page.getByRole('heading', { name: 'Topics' })).toBeVisible();
		await expect(page.getByText('Sliding window', { exact: true })).toBeVisible();
		await expect(page.getByRole('heading', { name: 'Decks' })).toBeVisible();
		await expect(page.getByText(deck.title, { exact: true })).toBeVisible();
	});

	test('active calendar levels increase in contrast and each meets 3:1 in both themes', async ({ page }) => {
		await seed(page, history(0));
		await page.goto('/progress');
		const swatches = page.locator('figure figcaption .key');
		await expect(swatches).toHaveCount(5);
		for (const theme of ['light', 'dark']) {
			const ratios = await swatches.evaluateAll((cells, theme) => {
				document.documentElement.dataset.theme = theme;
				const context = document.createElement('canvas').getContext('2d')!;
				function luminance(color: string) {
					context.fillStyle = color;
					context.fillRect(0, 0, 1, 1);
					const [r, g, b] = Array.from(context.getImageData(0, 0, 1, 1).data, (byte) => {
						const value = byte / 255;
						return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
					});
					return 0.2126 * r + 0.7152 * g + 0.0722 * b;
				}
				const background = luminance(getComputedStyle(document.body).backgroundColor);
				return cells.map((cell) => {
					const level = luminance(getComputedStyle(cell).backgroundColor);
					return (Math.max(level, background) + 0.05) / (Math.min(level, background) + 0.05);
				});
			}, theme);
			for (let level = 1; level < ratios.length; level++) {
				expect(ratios[level], theme).toBeGreaterThanOrEqual(3);
				expect(ratios[level], theme).toBeGreaterThan(ratios[level - 1]);
			}
		}
	});

	test('has no accessibility violations with history', async ({ page }) => {
		await seed(page, [...history(2, true), ...history(1), ...history(0)]);
		await page.goto('/progress');
		await expect(page.getByRole('heading', { name: 'Topics' })).toBeVisible();
		await expectNoViolations(page);
	});
});
