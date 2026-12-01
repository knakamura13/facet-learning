import { expect, test, type Page } from '@playwright/test';
import { isChoiceQuestion } from '../src/lib/content/schema.ts';
import { deck, firstWrongId } from './helpers';
import { answerRight, current, decks, onScreen, optionLabel, pick, playThrough, primary } from './learn-helpers';

const DECK_URL = `/play/${deck.id}`;

/** Waits until the service worker controls the page and has cached `path`. */
async function waitForOfflineReady(page: Page, path: string) {
	await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
	await expect
		.poll(() =>
			page.evaluate(async (target) => {
				for (const key of await caches.keys()) {
					if (await (await caches.open(key)).match(target)) return true;
				}
				return false;
			}, path)
		)
		.toBe(true);
}

test.describe('installable and offline', () => {
	test('the manifest names the app, its scope, and its shortcuts', async ({ request }) => {
		const manifest = await (await request.get('/manifest.webmanifest')).json();
		expect(manifest).toMatchObject({ id: '/', scope: '/', start_url: '/', display: 'standalone' });
		expect(manifest.shortcuts.map((shortcut: { url: string }) => shortcut.url)).toEqual(['/review', '/weak']);
		for (const shortcut of manifest.shortcuts) expect((await request.get(shortcut.url)).status()).toBe(200);
	});

	test('the deck list the service worker reads is served', async ({ request }) => {
		const response = await request.get('/decks.json');
		expect(response.status()).toBe(200);
		expect(await response.json()).toContain(deck.id);
	});

	test('opening the installed app while already offline shows the indicator', async ({ page, context }) => {
		await page.goto('/');
		await waitForOfflineReady(page, '/');
		await context.setOffline(true);
		// A fresh document does not get an offline event; the badge has to read navigator.onLine.
		await page.reload();
		await expect(page.getByText('Offline', { exact: true })).toBeVisible();
	});

	test('the service worker takes control and the app keeps working with no connection', async ({ page, context }) => {
		await page.goto('/');
		await waitForOfflineReady(page, DECK_URL);
		await waitForOfflineReady(page, '/review');

		await context.setOffline(true);

		// A lesson loads and records an answer with the network down.
		await page.goto(DECK_URL);
		const question = await current(page, deck.questions.filter(isChoiceQuestion));
		await pick(page, optionLabel(question, firstWrongId(question)));
		await primary(page).click();
		await primary(page).click();
		await page.getByText('Follow-up', { exact: true }).waitFor();
		const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('facet:v1:attempts') ?? '[]').length);
		expect(saved).toBe(0); // The attempt is written when the follow-up finishes.

		// Other pages load from the cache too, and the API is not served from it.
		await page.goto('/progress');
		await expect(page.getByRole('heading', { name: 'Progress' })).toBeVisible();
		await page.goto('/');
		await expect(page.getByRole('heading', { name: 'Facet Learning', level: 1 })).toBeVisible();
		await page.goto('/decks');
		await expect(page.locator(`a[href="/play/${deck.id}"]`)).toBeVisible();
		const apiFailed = await page.evaluate(() => fetch('/api/me').then(() => false, () => true));
		expect(apiFailed).toBe(true);

		await context.setOffline(false);
	});

	test('path and branch practice load and run with no connection', async ({ page, context }) => {
		await page.goto('/');
		await waitForOfflineReady(page, '/practice');
		await context.setOffline(true);

		// Nothing answered yet, so the branch draws ten from all its skills. The branch comes first:
		// an answer in path practice would start a skill and narrow the branch's draw to it.
		await page.goto('/practice?branch=sequences-and-search');
		await expect(page.getByRole('banner').getByText('Sequences and search practice', { exact: true })).toBeVisible();
		await expect(page.getByRole('progressbar', { name: 'Lesson progress' })).toHaveAttribute('aria-valuemax', '10');

		// Exact search is one deck, so its questions are the pool.
		const pool = decks.find((candidate) => candidate.id === 'exact-search')!.questions;
		await page.goto('/practice?path=exact-search');
		await expect(page.getByRole('banner').getByText('Exact search practice', { exact: true })).toBeVisible();
		await answerRight(page, await onScreen(page, pool));
		await expect(page.getByRole('progressbar', { name: 'Lesson progress' })).toHaveAttribute('aria-valuenow', '1');
		await context.setOffline(false);
	});

	test('a whole lesson can be finished offline and its answers are kept', async ({ page, context }) => {
		await page.goto('/');
		await waitForOfflineReady(page, DECK_URL);
		await context.setOffline(true);

		await playThrough(page, deck.id);
		const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('facet:v1:attempts') ?? '[]').length);
		expect(saved).toBe(deck.questions.length);
		await context.setOffline(false);
	});
});
