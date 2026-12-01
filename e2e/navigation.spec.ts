import { expect, test, type Page } from '@playwright/test';
import { isChoiceQuestion } from '../src/lib/content/schema.ts';
import { deck } from './helpers';
import { current } from './learn-helpers';
import { history, seed } from './seed';

declare global {
	interface Window {
		/** The page's Cumulative Layout Shift so far, summed by the stability test. */
		layoutShift?: number;
	}
}

/** A layout-shift performance entry, which the DOM typings do not include. */
interface LayoutShift extends PerformanceEntry {
	value: number;
	hadRecentInput: boolean;
}

const DECK_URL = `/play/${deck.id}`;
const choices = deck.questions.filter(isChoiceQuestion);

/** The tree home, once its paths are drawn. */
async function openHome(page: Page) {
	await page.goto('/');
	await expect(page.getByRole('button', { name: /^Foundations, / })).toBeVisible();
}

test.describe('single-key shortcuts', () => {
	test('can be switched off, and number keys then do nothing in a lesson', async ({ page }) => {
		const shortcuts = page.getByRole('switch', { name: 'Single-key shortcuts' });
		await page.goto('/settings');
		await shortcuts.click();
		await expect(shortcuts).not.toBeChecked();

		await page.goto(DECK_URL);
		await current(page, choices);
		await page.keyboard.press('1');
		await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);

		// Switching them back on restores the number keys.
		await page.goto('/settings');
		await shortcuts.click();
		await expect(shortcuts).toBeChecked();
		await page.goto(DECK_URL);
		await current(page, choices);
		await page.keyboard.press('1');
		await expect(page.getByRole('radio', { checked: true })).toHaveCount(1);
	});
});

test.describe('keyboard', () => {
	test('the first Tab reaches a skip link that moves focus to the content', async ({ page, browserName }) => {
		// Safari does not move the Tab key to links unless its "press Tab to highlight" setting is on.
		test.skip(browserName === 'webkit', 'WebKit Tab order skips links by default');
		await openHome(page);
		await page.keyboard.press('Tab');
		await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
		await page.keyboard.press('Enter');
		await expect(page.locator('#content')).toBeFocused();
	});
});

test.describe('stability', () => {
	// Cumulative Layout Shift is what Lighthouse reports. The tree's statuses come from stored
	// progress after the page has drawn, and must not move the page when they arrive.
	test('the home does not shift when stored progress arrives', async ({ page }) => {
		await seed(page, history(3));
		await page.addInitScript(() => {
			window.layoutShift = 0;
			new PerformanceObserver((list) => {
				for (const entry of list.getEntries() as LayoutShift[]) {
					if (!entry.hadRecentInput) window.layoutShift! += entry.value;
				}
			}).observe({ type: 'layout-shift', buffered: true });
		});

		await openHome(page);
		// Stored progress has been read once Review counts what it holds.
		await expect(page.getByRole('link', { name: /^Review, \d+ due$/ })).toBeVisible();
		expect(await page.evaluate(() => window.layoutShift)).toBeLessThan(0.01);
	});
});
