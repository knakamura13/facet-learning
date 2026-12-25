import { expect, test } from './fixtures';
import { createAccount, serverState, signIn } from './account';
import { allDecks, deck } from './helpers';
import { URL as learnURL, deck as learnDeck, answerRight, onScreen, playThrough, seenEveryDeck, violations } from './learn-helpers';
import { seed } from './seed';
import { VERSION_TIMEOUT_MS } from '../src/lib/pwa/protocol.ts';
import { loadCurriculum } from '../src/lib/content/loadCurriculum.ts';

const curriculum = loadCurriculum('content/curriculum', 'content/decks');

const TWO_DAYS_MS = 2 * 86_400_000;
const allQuestions = allDecks.flatMap((candidate) => candidate.questions);

test.describe('accounts and sync', () => {
	test('signed out, settings offers Google sign-in and everything still works locally', async ({ page }) => {
		await page.goto('/');
		await expect(page.getByRole('button', { name: /^Foundations, / })).toBeVisible();
		await expect(page.getByRole('link', { name: 'Settings', exact: true })).toHaveAttribute('href', '/settings');
		await expect(page.getByRole('link', { name: /Sign in/ })).toHaveCount(0);
		await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(0);
		expect(await violations(page)).toEqual([]);

		await page.goto('/settings');
		await expect(page.getByText('Progress is on this device only', { exact: true })).toBeVisible();
		await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toHaveAttribute('href', '/api/auth/google');

		await playThrough(page, deck.id);
	});

	test('a client ID that is not a Google client ID shows the failed message instead of failing at Google', async ({ page }) => {
		// The e2e server is configured with a bogus ID, so the hop returns straight to the app (the server logs
		// the cause; the learner sees the same message as any failed sign-in).
		await page.goto('/settings');
		let loads = 0;
		page.on('load', () => loads++);
		await page.getByRole('link', { name: 'Sign in', exact: true }).click();
		await expect(page.getByText(/Sign-in didn't finish/)).toBeVisible();
		// The message is shown once and the URL is cleaned.
		await expect(page).toHaveURL('/');
		// The service worker, installing since /settings, can take over this page around now. A first
		// install must not reload it, or the notice is gone a moment after it shows (#191). The race behind
		// #191 shows up here only some of the time; `src/lib/pwa/register.test.ts` pins it. The page
		// asks the worker for its build and reloads if it gets no answer in time, so wait past that too.
		// The install caches every page, which can take a while with many browsers running at once.
		await expect
			.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null), { timeout: 30_000 })
			.toBe(true);
		await page.waitForTimeout(VERSION_TIMEOUT_MS + 500);
		expect(loads).toBe(1);
		await expect(page.getByText(/Sign-in didn't finish/)).toBeVisible();
	});

	test('answers made on one device show up on another with no save step', async ({ browser, page, request, baseURL }) => {
		// Plays the deck more than once, and the lesson takes no click for 400 ms after each screen change.
		test.slow();
		const account = await createAccount(request);
		await signIn(page.context(), account, baseURL!);

		// Device A: answer every question, missing the first one.
		await playThrough(page, deck.id, (index) => index === 0);

		// The page syncs in the background shortly after each answer.
		await expect
			.poll(async () => (await serverState(request, account, baseURL!)).attempts.length)
			.toBe(deck.questions.length);

		// Device B: a fresh browser that has never seen this data, two days later.
		const other = await browser.newContext({ baseURL });
		await signIn(other, account, baseURL!);
		const phone = await other.newPage();
		await phone.clock.setFixedTime(new Date(Date.now() + TWO_DAYS_MS));
		await phone.goto('/settings');
		await expect(phone.getByText(account.email)).toBeVisible();
		await phone.goto('/');
		const review = phone.getByRole('link', { name: `Review, ${deck.questions.length} due` });
		await expect(review).toBeVisible();

		// Reviewing there syncs back with no save button either.
		await review.click();
		// Review can swap a due card for a fresh variant from another deck (#41).
		for (let index = 0; index < deck.questions.length; index++) await answerRight(phone, await onScreen(phone, allQuestions));
		await expect(phone.getByRole('heading', { name: /right the first time$/ })).toBeVisible();
		await expect
			.poll(async () => (await serverState(request, account, baseURL!)).attempts.length)
			.toBe(deck.questions.length * 2);
		await other.close();
	});

	test('a deck lesson on a new device counts answers made on another device', async ({ browser, page, request, baseURL }) => {
		const account = await createAccount(request);
		// Device A holds one answer, to the deck's first question, and syncs it on load.
		await seed(page, [
			{
				id: 'device-a-first',
				at: '2026-01-01T12:00:00.000Z',
				day: '2026-01-01',
				deckId: learnDeck.id,
				questionId: learnDeck.questions[0]!.id,
				pickedId: 'seen',
				correct: true
			}
		]);
		await signIn(page.context(), account, baseURL!);
		await page.goto('/settings');
		await expect.poll(async () => (await serverState(request, account, baseURL!)).attempts.length).toBe(1);

		// Device B opens the lesson straight away, before its first sync has run. Once the sync brings
		// in the answer from device A, the untouched lesson is planned again and leads with the second
		// question, the first one this learner has not answered.
		const other = await browser.newContext({ baseURL });
		await signIn(other, account, baseURL!);
		const phone = await other.newPage();
		await phone.goto(learnURL);
		// The replan can swap the question between onScreen's reads (one question's cells, the next one's
		// pointers), so a read that matches no question counts as "not yet" instead of ending the poll.
		await expect
			.poll(async () => (await onScreen(phone).catch((error: Error) => ({ id: error.message }))).id)
			.toBe(learnDeck.questions[1]!.id);
		await expect(phone.getByRole('dialog')).toHaveCount(0);
		await other.close();
	});

	test('practice on a new device draws from the skills started on another device', async ({ browser, page, request, baseURL }) => {
		const account = await createAccount(request);
		// Device A has answered every teaching question of exact search, eight in all, and nothing else
		// on its branch.
		const started = curriculum.drills.filter(
			(drill) => drill.pathId === 'exact-search' && (drill.disposition === 'keep' || drill.disposition === 'rewrite') && !drill.variant
		);
		await seed(
			page,
			started.map((drill, index) => ({
				id: `device-a-${index}`,
				at: '2026-01-01T12:00:00.000Z',
				day: '2026-01-01',
				deckId: drill.deckId,
				questionId: drill.questionId,
				pickedId: 'seen',
				correct: true
			}))
		);
		await signIn(page.context(), account, baseURL!);
		await page.goto('/settings');
		await expect.poll(async () => (await serverState(request, account, baseURL!)).attempts.length).toBe(started.length);

		// Device B opens branch practice before its first sync. With nothing started on this device it
		// draws ten from the whole branch; once the sync brings device A's answers, the untouched
		// sitting is drawn again from the started skills only.
		// The sync response is held until the first draw is on screen, so the redraw is what is tested.
		const other = await browser.newContext({ baseURL });
		await signIn(other, account, baseURL!);
		const phone = await other.newPage();
		let release = () => {};
		const held = new Promise<void>((resolve) => (release = resolve));
		await phone.route('**/api/sync', async (route) => {
			await held;
			await route.continue();
		});
		await phone.goto('/practice?branch=sequences-and-search');
		const progress = phone.getByRole('progressbar', { name: 'Lesson progress' });
		await expect(progress).toHaveAttribute('aria-valuemax', '10');
		release();
		await expect(progress).toHaveAttribute('aria-valuemax', String(started.length));
		await other.close();
	});

	test('a flag made on one device appears on the other', async ({ browser, page, request, baseURL }) => {
		const account = await createAccount(request);
		await signIn(page.context(), account, baseURL!);
		await seenEveryDeck(page);
		await page.goto(learnURL);
		await expect(page.locator('fieldset').first()).toBeVisible();
		await page.getByRole('button', { name: 'More options' }).click();
		await page.getByRole('menu', { name: 'Question options' }).getByRole('menuitem', { name: 'Flag this question' }).click();
		await page.getByRole('textbox', { name: /What looks wrong/ }).fill('The second option is also defensible.');
		await page.getByRole('dialog', { name: 'Flag this question' }).getByRole('button', { name: 'Save' }).click();

		await expect.poll(async () => (await serverState(request, account, baseURL!)).flags.length).toBe(1);

		const other = await browser.newContext({ baseURL });
		await signIn(other, account, baseURL!);
		const phone = await other.newPage();
		await phone.goto('/settings');
		await phone.getByRole('button', { name: 'Flagged questions' }).click();
		await expect(phone.getByText('The second option is also defensible.')).toBeVisible();
		await other.close();
	});

	test('a flag that syncs in during a lesson updates the open menu and the flag sheet', async ({ browser, page, request, baseURL }) => {
		const account = await createAccount(request);
		const more = (on: typeof page) => on.getByRole('button', { name: 'More options' });
		const menu = (on: typeof page) => on.getByRole('menu', { name: 'Question options' });
		const note = 'The second option is also correct.';

		// Device A has the lesson's menu open before any flag exists.
		await signIn(page.context(), account, baseURL!);
		await seenEveryDeck(page);
		await page.goto(learnURL);
		await expect(page.locator('fieldset').first()).toBeVisible();
		await more(page).click();
		await expect(menu(page).getByRole('menuitem')).toHaveText(['Review later', 'Flag this question']);

		// Device B flags the same question, which reaches the server.
		const other = await browser.newContext({ baseURL });
		await signIn(other, account, baseURL!);
		const phone = await other.newPage();
		await seenEveryDeck(phone);
		await phone.goto(learnURL);
		await expect(phone.locator('fieldset').first()).toBeVisible();
		await more(phone).click();
		await menu(phone).getByRole('menuitem', { name: 'Flag this question' }).click();
		await phone.getByRole('textbox', { name: /What looks wrong/ }).fill(note);
		await phone.getByRole('dialog', { name: 'Flag this question' }).getByRole('button', { name: 'Save' }).click();
		await expect.poll(async () => (await serverState(request, account, baseURL!)).flags.length).toBe(1);
		await other.close();

		// Returning to device A's tab syncs in the background; the open menu follows without reopening.
		await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
		await expect(menu(page).getByRole('menuitem')).toHaveText(['Review later', 'Edit flag']);
		await menu(page).getByRole('menuitem', { name: 'Edit flag' }).click();
		await expect(page.getByRole('textbox', { name: /What looks wrong/ })).toHaveValue(note);
	});

	test('a flag that syncs in updates the open Flagged questions list', async ({ browser, page, request, baseURL }) => {
		const account = await createAccount(request);
		const note = 'The second option is also correct.';

		// Device A has the list open, empty, before any flag exists.
		await signIn(page.context(), account, baseURL!);
		await page.goto('/settings');
		await page.getByRole('button', { name: 'Flagged questions' }).click();
		const list = page.getByRole('dialog', { name: 'Flagged questions' });
		await expect(list.getByText('Nothing flagged.')).toBeVisible();

		// Device B flags a question, which reaches the server.
		const other = await browser.newContext({ baseURL });
		await signIn(other, account, baseURL!);
		const phone = await other.newPage();
		await seenEveryDeck(phone);
		await phone.goto(learnURL);
		await expect(phone.locator('fieldset').first()).toBeVisible();
		await phone.getByRole('button', { name: 'More options' }).click();
		await phone.getByRole('menu', { name: 'Question options' }).getByRole('menuitem', { name: 'Flag this question' }).click();
		await phone.getByRole('textbox', { name: /What looks wrong/ }).fill(note);
		await phone.getByRole('dialog', { name: 'Flag this question' }).getByRole('button', { name: 'Save' }).click();
		await expect.poll(async () => (await serverState(request, account, baseURL!)).flags.length).toBe(1);

		// Returning to device A's tab syncs in the background; the open list follows without reopening.
		await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
		await expect(list.getByText(note)).toBeVisible();
		await other.close();
	});

	test('a device with more unsent notes than one request holds still syncs them all', async ({ page, request, baseURL }) => {
		const account = await createAccount(request);
		// About 640 KB of flags: past the body limit of the production server (512 KiB).
		const flags = Array.from({ length: 220 }, (_, index) => ({
			id: `deck/q${index}/question`,
			at: '2026-01-01T12:00:00.000Z',
			deckId: 'deck',
			questionId: `q${index}`,
			stage: 'question',
			note: 'あ'.repeat(900)
		}));
		await page.addInitScript((value) => localStorage.setItem('facet:v1:flags', value), JSON.stringify(flags));
		await signIn(page.context(), account, baseURL!);
		await page.goto('/settings');
		await expect.poll(async () => (await serverState(request, account, baseURL!)).flags.length).toBe(flags.length);
	});

	test('signing out returns the device to local-only', async ({ page, request, baseURL }) => {
		const account = await createAccount(request);
		await signIn(page.context(), account, baseURL!);
		await page.goto('/');
		await expect(page.getByText(account.email)).toHaveCount(0);
		await page.goto('/settings');
		await expect(page.getByText(account.email)).toBeVisible();

		await page.getByRole('button', { name: 'Sign out' }).click();
		await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
		const me = await page.request.get('/api/me');
		expect(await me.json()).toEqual({ user: null });
	});

	test('a request from another origin cannot write', async ({ request, baseURL }) => {
		const account = await createAccount(request);
		expect(baseURL).toBeTruthy();
		const response = await request.post('/api/sync', {
			headers: { cookie: `session=${account.token}`, origin: 'https://evil.example' },
			data: { cursor: 0, attempts: [], flags: [], saves: [] }
		});
		expect(response.status()).toBe(403);
	});

	test('rejects an unauthenticated sync', async ({ request, baseURL }) => {
		const response = await request.post('/api/sync', {
			headers: { origin: baseURL! },
			data: { cursor: 0, attempts: [], flags: [], saves: [] }
		});
		expect(response.status()).toBe(401);
	});
});
