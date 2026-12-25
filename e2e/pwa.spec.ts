import { expect, test, type Page } from '@playwright/test';
import { loadCurriculum } from '../src/lib/content/loadCurriculum.ts';
import { isChoiceQuestion } from '../src/lib/content/schema.ts';
import { addDays, localDay } from '../src/lib/domain/days.ts';
import { deck, firstWrongId } from './helpers';
import { answerRight, current, decks, next, onScreen, optionLabel, pick, playThrough, primary } from './learn-helpers';
import { appProxy } from './proxy.ts';
import { history, seed } from './seed';

const DECK_URL = `/play/${deck.id}`;

/** The tree home, once its paths are drawn. */
const homeTree = (page: Page) => page.getByRole('button', { name: /^Foundations, / });

/** Waits until the service worker controls the page and has cached `path`. */
async function waitForOfflineReady(page: Page, path: string) {
	// The install caches every page, which can take a while with many browsers running at once.
	await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null), { timeout: 30_000 }).toBe(true);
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
		expect(manifest.shortcuts.map((shortcut: { url: string }) => shortcut.url)).toEqual(['/review']);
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
		// A fresh document does not get an offline event; the notice has to read navigator.onLine.
		await page.reload();
		await expect(homeTree(page)).toBeVisible();
		await expect(page.locator('.notice')).toHaveText('Offline. Answers save on this device.');
	});

	test('the service worker takes control and the app keeps working with no connection', async ({ page, context }) => {
		// Questions due, so Review opens a sitting rather than going home.
		await seed(page, history(3));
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
		const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('facet:v1:attempts') ?? '[]').length);
		// The attempt is written once the follow-up is done with.
		expect(await saved()).toBe(deck.questions.length);
		await page.getByRole('radio').first().check();
		await primary(page).click();
		await next(page);
		expect(await saved()).toBe(deck.questions.length + 1);

		// Other pages load from the cache too, and the API is not served from it.
		await page.goto('/');
		await expect(homeTree(page)).toBeVisible();
		await page.goto('/review');
		await expect(page.getByRole('banner').getByText('Review', { exact: true })).toBeVisible();
		await expect(page.getByRole('progressbar', { name: 'Lesson progress' })).toHaveAttribute('aria-valuemax', String(deck.questions.length));
		await page.goto('/settings');
		await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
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

	test('an address that is not cached opens the tree when offline', async ({ page, context }) => {
		await page.goto('/');
		await waitForOfflineReady(page, '/');
		await context.setOffline(true);
		// Such as an old link to a deck that was renamed.
		for (const path of ['/play/nope', '/nope']) {
			await page.goto(path);
			await expect(page).toHaveURL('/');
			await expect(homeTree(page)).toBeVisible();
		}
		await context.setOffline(false);
	});

	test('the cache leaves out the font files the app never uses', async ({ page }) => {
		await page.goto('/');
		await waitForOfflineReady(page, DECK_URL);
		const fonts = await page.evaluate(async () => {
			const paths: string[] = [];
			for (const key of await caches.keys()) {
				for (const request of await (await caches.open(key)).keys()) paths.push(new URL(request.url).pathname);
			}
			return paths.filter((path) => path.endsWith('.woff2')).map((path) => path.split('/').at(-1)!);
		});
		expect(fonts.some((name) => name.startsWith('geist-latin-wght'))).toBe(true);
		expect(fonts.some((name) => name.startsWith('geist-mono-latin-wght'))).toBe(true);
		expect(fonts.filter((name) => /cyrillic|vietnamese|greek/.test(name))).toEqual([]);
	});
});

test.describe('behind a server that changes', () => {
	const proxied = test.extend<{ server: Awaited<ReturnType<typeof appProxy>> }>({
		server: async ({ baseURL }, use) => {
			const server = await appProxy(baseURL!);
			await use(server);
			await server.close();
		}
	});

	proxied('the cached app opens while the server answers with errors', async ({ page, server }) => {
		test.slow();
		await page.goto(server.url);
		await waitForOfflineReady(page, '/');
		server.takeDown();
		await page.reload();
		await expect(homeTree(page)).toBeVisible();
	});

	proxied('a deploy during an exam leaves the sitting alone, and the new build loads on leaving it', async ({ page, server }) => {
		// The worker installs twice.
		test.slow();
		const curriculum = loadCurriculum('content/curriculum', 'content/decks');
		const path = curriculum.branches.flatMap((branch) => branch.paths).find((one) => one.id === 'arrays-and-strings')!;
		const day = addDays(localDay(new Date()), -5);
		const mastered = curriculum.drills
			.filter((drill) => drill.pathId === path.id && (drill.disposition === 'keep' || drill.disposition === 'rewrite'))
			.map((drill) => ({
				id: `seed-${drill.questionId}`,
				at: `${day}T12:00:00.000Z`,
				day,
				deckId: drill.deckId,
				questionId: drill.questionId,
				pickedId: 'seeded',
				correct: true
			}));
		await seed(page, mastered);
		const exam = `${server.url}/exam/${path.checkpoints[0]!.id}`;
		await page.goto(exam);
		await waitForOfflineReady(page, '/');
		const questions = decks.flatMap((candidate) => candidate.questions);
		await answerRight(page, await onScreen(page, questions));

		let loads = 0;
		page.on('load', () => loads++);
		const cache = server.deploy();
		// Returning to the tab checks for a new worker. It installs, takes over and deletes the old cache.
		await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
		await expect.poll(() => page.evaluate(() => caches.keys()), { timeout: 30_000 }).toEqual([cache]);
		// Long enough for a reload to have started.
		await page.waitForTimeout(1000);
		expect(loads).toBe(0);
		await expect(page).toHaveURL(exam);
		await expect(page.getByRole('progressbar', { name: 'Lesson progress' })).toHaveAttribute('aria-valuenow', '1');
		await answerRight(page, await onScreen(page, questions));

		await page.getByRole('button', { name: 'Quit lesson' }).click();
		await page.getByRole('dialog', { name: 'Quit this exam?' }).getByRole('button', { name: 'Quit', exact: true }).click();
		await expect(homeTree(page)).toBeVisible();
		await expect(page).toHaveURL(`${server.url}/`);
		expect(loads).toBe(1);
	});
});
