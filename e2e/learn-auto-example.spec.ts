import { expect, test, type APIRequestContext, type Page } from './fixtures';
import { createAccount, signIn } from './account.ts';
import { URL, answerRight, cellsDeck, deck, onScreen, violations } from './learn-helpers.ts';
import { markdownParts } from './helpers.ts';

// Lesson Round 2: on a deck the learner has never answered in, the first question's worked example
// opens by itself; after that only the link opens it. Unlike learn.spec.ts, these tests start with
// no saved answers. Every boundary-search question has a worked example.

const sheet = (page: Page) => page.getByRole('dialog', { name: 'Worked example' });
const exampleLink = (page: Page) => page.getByRole('button', { name: 'Walk through a worked example' });

/** Signs this browser in to an account whose other device already answered the deck's first question. */
async function signInWithAnswer(page: Page, request: APIRequestContext, baseURL: string) {
	const account = await createAccount(request);
	// The other device's answer, already on the server; this browser has never synced.
	const pushed = await request.post('/api/sync', {
		headers: { cookie: `session=${account.token}`, origin: baseURL },
		data: {
			cursor: 0,
			flags: [],
			saves: [],
			attempts: [
				{
					id: 'other-device-1',
					at: '2026-01-01T12:00:00.000Z',
					day: '2026-01-01',
					deckId: deck.id,
					questionId: deck.questions[0]!.id,
					pickedId: 'seen',
					correct: true
				}
			]
		}
	});
	expect(pushed.ok()).toBe(true);
	await signIn(page.context(), account, baseURL);
}

const synced = (page: Page) => page.evaluate(() => localStorage.getItem('facet:v1:attempts') ?? '');

test('a deck never answered in opens the first worked example, and opens it again until an answer is saved', async ({ page }) => {
	await page.goto(URL);
	await expect(sheet(page)).toBeVisible();
	await expect(sheet(page).getByRole('button', { name: 'Close' })).toBeFocused();
	const shownText = await sheet(page).innerText();
	expect(await violations(page)).toEqual([]);
	await page.keyboard.press('Escape');
	await expect(sheet(page)).toBeHidden();
	await expect(exampleLink(page)).toBeFocused();
	const question = await onScreen(page);
	for (const part of markdownParts(question.workedExample!)) expect(shownText.replace(/\s+/g, ' ')).toContain(part);

	// Leaving without an answer saves nothing, so the next visit is still a first visit.
	await page.reload();
	await expect(sheet(page)).toBeVisible();
});

test('a worked example taller than the screen opens at its title, not at its last line', async ({ page }) => {
	await page.setViewportSize({ width: 844, height: 390 });
	await page.goto('/play/arrays-and-strings');
	await expect(sheet(page)).toBeVisible();
	await page.evaluate(() => Promise.allSettled(document.getAnimations().map((animation) => animation.finished)));
	expect(await sheet(page).evaluate((dialog) => dialog.scrollHeight > dialog.clientHeight)).toBe(true);
	await expect(sheet(page).getByRole('heading', { name: 'Worked example' })).toBeInViewport({ ratio: 1 });
	// The keyboard still starts on the sheet's own control.
	await expect(sheet(page).getByRole('button', { name: 'Close' })).toBeFocused();
});

test('once an answer is saved it stays closed: on the next question and on the next visit', async ({ page }) => {
	await page.goto(URL);
	await sheet(page).getByRole('button', { name: 'Close' }).click();
	await answerRight(page, await onScreen(page));
	await onScreen(page);
	await expect(exampleLink(page)).toBeVisible();
	await expect(sheet(page)).toBeHidden();

	await page.reload();
	await expect(exampleLink(page)).toBeVisible();
	await expect(sheet(page)).toBeHidden();
});

test.describe('on a slow connection', () => {
	/** Holds back the account check, which the example waits for, until the returned function is called. */
	async function slowAccount(page: Page) {
		let release = () => {};
		const held = new Promise<void>((resolve) => (release = resolve));
		await page.route('**/api/me', async (route) => {
			await held;
			await route.continue();
		});
		return async () => {
			const answered = page.waitForResponse('**/api/me');
			release();
			await answered;
			await page.waitForTimeout(300);
		};
	}

	test('an example the learner opened and closed does not open again', async ({ page }) => {
		const finish = await slowAccount(page);
		await page.goto(URL);
		await exampleLink(page).click();
		await sheet(page).getByRole('button', { name: 'Close' }).click();
		await finish();
		await expect(sheet(page)).toBeHidden();
	});

	test('the example never opens over the flag sheet', async ({ page }) => {
		const finish = await slowAccount(page);
		await page.goto(URL);
		await page.getByRole('button', { name: 'More options' }).click();
		await page.getByRole('menuitem', { name: 'Flag this question' }).click();
		const note = page.getByRole('dialog', { name: 'Flag this question' }).getByRole('textbox');
		await note.fill('The prompt');
		await finish();
		await expect(sheet(page)).toBeHidden();
		await expect(note).toBeFocused();
		await expect(note).toHaveValue('The prompt');
	});

	test('answers from another device wait for an open dialog to close, then the lesson starts past them', async ({ page, request, baseURL }) => {
		await signInWithAnswer(page, request, baseURL!);
		const finish = await slowAccount(page);
		await page.goto(URL);
		await exampleLink(page).click();
		await finish();
		await expect.poll(() => synced(page)).toContain('other-device-1');
		await page.waitForTimeout(300);
		// The example on screen belongs to this question, so it stays until the example closes.
		expect((await onScreen(page)).id).toBe(deck.questions[0]!.id);
		await sheet(page).getByRole('button', { name: 'Close' }).click();
		// Reading the question takes several steps, and the plan can change between them, so a read that throws is tried again.
		await expect(async () => expect((await onScreen(page)).id).toBe(deck.questions[1]!.id)).toPass({ timeout: 15_000 });
		await expect(sheet(page)).toBeHidden();
	});

	test('it still opens by itself when the learner has done nothing yet', async ({ page }) => {
		const finish = await slowAccount(page);
		await page.goto(URL);
		await expect(exampleLink(page)).toBeVisible();
		await finish();
		await expect(sheet(page)).toBeVisible();
	});
});

test('a deck without worked examples opens nothing', async ({ page }) => {
	await page.goto(`/play/${cellsDeck.id}`);
	await expect(page.locator('[aria-label^="Index "]').first()).toBeVisible();
	await expect(sheet(page)).toBeHidden();
});

test('a signed-in device waits for its first sync, so an answer from another device counts as seen', async ({ page, request, baseURL }) => {
	await signInWithAnswer(page, request, baseURL!);

	await page.goto(URL);
	await expect.poll(() => synced(page)).toContain('other-device-1');
	await expect(exampleLink(page)).toBeVisible();
	await expect(sheet(page)).toBeHidden();
});
