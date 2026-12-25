import { expect, test, type Page } from '@playwright/test';
import { createAccount, serverState, signIn } from './account';
import { URL, answerRight, onScreen, seenEveryDeck, violations } from './learn-helpers.ts';
import { ATTEMPTS_KEY } from './seed.ts';

// The offline strip or box, the ghost cloud button and the Settings card (issue #222), driven by the
// store's `account.offline` and `account.failures`.

const OFFLINE = 'Offline. Answers save on this device.';
const CANT_SYNC = "Can't sync. Answers save on this device.";

/** The browser goes offline: the real switch, plus the event, which not every engine fires. */
async function goOffline(page: Page) {
	await page.context().setOffline(true);
	await page.evaluate(() => window.dispatchEvent(new Event('offline')));
}

async function goOnline(page: Page) {
	await page.context().setOffline(false);
	await page.evaluate(() => window.dispatchEvent(new Event('online')));
}

const notice = (page: Page) => page.locator('.notice');
const announced = (page: Page) => page.getByRole('status').filter({ hasText: /Answers save on this device/ });
const close = (page: Page) => page.getByRole('button', { name: 'Close the notice' });
const ghost = (page: Page) => page.getByRole('button', { name: /^Show the (offline|sync) notice$/ });

async function openLesson(page: Page) {
	await seenEveryDeck(page);
	await page.goto(URL);
	await expect(page.getByRole('progressbar', { name: 'Lesson progress' })).toBeVisible();
}

/** Keeps the notice's reaction honest: the offline event is heard only after hydration. */
async function offlineOnLesson(page: Page) {
	await openLesson(page);
	await expect(notice(page)).toHaveCount(0);
	await expect(async () => {
		await goOffline(page);
		await expect(notice(page)).toBeVisible({ timeout: 1000 });
	}).toPass();
}

test.describe('offline on the lesson', () => {
	test('shows the notice, closes to a ghost button, reopens from it, and goes away on reconnect', async ({ page }) => {
		await offlineOnLesson(page);
		await expect(notice(page)).toHaveText(OFFLINE);
		await expect(announced(page)).toHaveText(OFFLINE);
		await expect(close(page)).toHaveAccessibleDescription(OFFLINE);
		await expect(ghost(page)).toHaveCount(0);

		await close(page).click();
		await expect(notice(page)).toHaveCount(0);
		await expect(ghost(page)).toBeVisible();
		await expect(ghost(page)).toBeFocused();
		// A ghost is a target of 44px with no fill or border.
		const box = await ghost(page).boundingBox();
		expect(box!.width).toBe(44);
		expect(box!.height).toBe(44);
		const style = await ghost(page).evaluate((node) => {
			const css = getComputedStyle(node);
			return { background: css.backgroundColor, border: css.borderTopWidth, color: css.color };
		});
		expect(style.background).toBe('rgba(0, 0, 0, 0)');
		expect(style.border).toBe('0px');
		expect(await violations(page)).toEqual([]);

		await ghost(page).click();
		await expect(notice(page)).toHaveText(OFFLINE);
		await expect(close(page)).toBeFocused();
		await expect(ghost(page)).toHaveCount(0);

		await close(page).click();
		await goOnline(page);
		await expect(notice(page)).toHaveCount(0);
		await expect(ghost(page)).toHaveCount(0);

		// The next outage starts with the notice open again.
		await goOffline(page);
		await expect(notice(page)).toBeVisible();
	});

	test('has no accessibility violations with the notice open', async ({ page }) => {
		await offlineOnLesson(page);
		expect(await violations(page)).toEqual([]);
	});

	test('keeps saving answers while offline', async ({ page }) => {
		await offlineOnLesson(page);
		const saved = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '[]').length as number, ATTEMPTS_KEY);
		const before = await saved();
		await answerRight(page, await onScreen(page));
		expect(await saved()).toBe(before + 1);
		await expect(notice(page)).toBeVisible();
	});

	test('is a strip on a phone and a box in the column on desktop', async ({ page }) => {
		await offlineOnLesson(page);
		const layout = await page.evaluate(() => document.documentElement.dataset.layout);
		const frame = await notice(page).boundingBox();
		const viewport = page.viewportSize()!;
		const style = await notice(page).evaluate((node) => {
			const css = getComputedStyle(node);
			return { radius: css.borderTopLeftRadius, border: css.borderTopWidth, left: css.paddingLeft, gap: css.columnGap };
		});
		if (layout === 'portrait') {
			expect(frame!.x).toBe(0);
			expect(frame!.width).toBe(viewport.width);
			// The close X's glyph is 16px from the right edge, the icon 16px from the left.
			const x = await close(page).boundingBox();
			expect(viewport.width - (x!.x + x!.width) + 10).toBe(16);
			expect(style.left).toBe('16px');
		} else {
			expect(frame!.height).toBe(44);
			expect(style).toEqual({ radius: '8px', border: '1px', left: '12px', gap: '12px' });
			// It spans the top bar's width, which is the 640 column from desktop up.
			const bar = await page.getByRole('progressbar', { name: 'Lesson progress' }).boundingBox();
			expect(frame!.x).toBeCloseTo(bar!.x, 0);
			expect(frame!.width).toBeCloseTo(bar!.width, 0);
			// 16px under the progress segments.
			expect(frame!.y - (bar!.y + bar!.height)).toBeCloseTo(16, 0);
			// Night fill and Twilight border, and the content starts 24px under the box.
			const colors = await notice(page).evaluate((node) => {
				const css = getComputedStyle(node);
				const probe = (value: string) => {
					const el = document.createElement('i');
					el.style.color = value;
					document.body.append(el);
					const resolved = getComputedStyle(el).color;
					el.remove();
					return resolved;
				};
				return {
					fill: css.backgroundColor,
					border: css.borderTopColor,
					night: probe('var(--color-surface-card)'),
					twilight: probe('var(--color-border-default)')
				};
			});
			expect(colors.fill).toBe(colors.night);
			expect(colors.border).toBe(colors.twilight);
			const heading = await page.locator('main h1').first().boundingBox();
			expect(heading!.y - (frame!.y + frame!.height)).toBeGreaterThanOrEqual(24);
		}
	});

	test('is a box under the top bar in landscape', async ({ page }) => {
		await openLesson(page);
		await page.setViewportSize({ width: 844, height: 390 });
		await expect.poll(() => page.evaluate(() => document.documentElement.dataset.layout)).toBe('landscape');
		await expect(async () => {
			await goOffline(page);
			await expect(notice(page)).toBeVisible({ timeout: 1000 });
		}).toPass();
		const frame = await notice(page).boundingBox();
		const bar = await page.getByRole('progressbar', { name: 'Lesson progress' }).boundingBox();
		expect(frame!.height).toBe(44);
		expect(frame!.width).toBeCloseTo(bar!.width, 0);
		expect(await violations(page)).toEqual([]);
	});

	test('the close X is a 44px borderless target', async ({ page }) => {
		await offlineOnLesson(page);
		const box = await close(page).boundingBox();
		expect([box!.width, box!.height]).toEqual([44, 44]);
		const border = await close(page).evaluate((node) => getComputedStyle(node).borderTopWidth);
		expect(border).toBe('0px');
	});
});

// The Settings 'Offline' card is checked with the rest of Settings, at each screen size (settings.spec.ts).

test.describe('full storage', () => {
	const FULL = "Storage is full, so new answers aren't saved on this device.";
	const FILLER = 'filler';

	/** Fills what is left of the browser's storage, to the character. */
	const fill = (page: Page) =>
		page.evaluate((key) => {
			let text = '';
			for (let size = 8 * 1024 * 1024; size >= 1; size = Math.floor(size / 2)) {
				for (;;) {
					try {
						localStorage.setItem(key, text + 'x'.repeat(size));
						text += 'x'.repeat(size);
					} catch {
						break;
					}
				}
			}
		}, FILLER);

	test('says that answers are not saved, still syncs them, and saves them once there is room', async ({ page, request, baseURL }) => {
		const account = await createAccount(request);
		await signIn(page.context(), account, baseURL!);
		await openLesson(page);
		const onServer = async () => (await serverState(request, account, baseURL!)).attempts.length;
		const saved = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '[]').length as number, ATTEMPTS_KEY);
		const before = await saved();
		await expect.poll(onServer).toBe(before);
		await fill(page);
		await expect(notice(page)).toHaveCount(0);

		await answerRight(page, await onScreen(page));
		await expect(notice(page)).toHaveText(FULL);
		await expect(announced(page)).toHaveCount(0);
		expect(await violations(page)).toEqual([]);
		expect(await saved()).toBe(before);
		await expect.poll(onServer).toBe(before + 1);

		await close(page).click();
		const ghost = page.getByRole('button', { name: 'Show the storage notice' });
		await expect(ghost).toBeFocused();

		// With room again, the next answer takes the waiting one with it.
		await page.evaluate((key) => localStorage.removeItem(key), FILLER);
		await answerRight(page, await onScreen(page));
		expect(await saved()).toBe(before + 2);
		await expect(ghost).toHaveCount(0);
		await expect(notice(page)).toHaveCount(0);
	});

	test('an answer that was only synced comes back after a reload', async ({ page, request, baseURL }) => {
		const account = await createAccount(request);
		await signIn(page.context(), account, baseURL!);
		await openLesson(page);
		const onServer = async () => (await serverState(request, account, baseURL!)).attempts.length;
		const saved = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '[]').length as number, ATTEMPTS_KEY);
		const before = await saved();
		await expect.poll(onServer).toBe(before);
		await fill(page);
		await answerRight(page, await onScreen(page));
		await expect.poll(onServer).toBe(before + 1);
		// Leaving the app loses what was only in memory.
		await page.evaluate((key) => localStorage.removeItem(key), FILLER);
		await page.goto('/settings');
		await expect.poll(saved).toBe(before + 1);
	});

	test('the quit sheet and the Offline card in Settings do not say that answers are saved', async ({ page }) => {
		await openLesson(page);
		await fill(page);
		await answerRight(page, await onScreen(page));
		await expect(notice(page)).toHaveText(FULL);
		await page.getByRole('button', { name: 'Quit lesson' }).click();
		const sheet = page.getByRole('dialog', { name: 'Quit this lesson?' });
		await expect(sheet.locator('p')).toHaveText("The lesson won't count as finished.");
		await sheet.getByRole('button', { name: 'Quit', exact: true }).click();

		await page.getByRole('link', { name: 'Settings', exact: true }).click();
		const card = page.getByRole('region', { name: 'Offline', exact: true });
		await expect(async () => {
			await goOffline(page);
			await expect(card).toBeVisible({ timeout: 1000 });
		}).toPass();
		await expect(card.locator('p')).toHaveText(`${FULL} Keep the app open until you reconnect, so they can sync.`);
	});

	test('what is already stored can still be read', async ({ page }) => {
		await page.addInitScript(() => {
			localStorage.setItem(
				'facet:v1:flags',
				JSON.stringify([{ id: 'deck/q/question', at: '2026-01-01T12:00:00.000Z', deckId: 'deck', questionId: 'q', stage: 'question', note: 'My old note' }])
			);
		});
		await page.goto('/settings');
		await fill(page);
		await page.reload();
		await page.getByRole('button', { name: 'Flagged questions' }).click();
		await expect(page.getByText('My old note')).toBeVisible();
	});
});

test.describe('sync failed', () => {
	/** Fails every sync and counts the requests, so a test can wait for each failure to land. */
	async function failSyncs(page: Page) {
		const state = { failing: true, hits: 0 };
		await page.route('**/api/sync', (route) => {
			if (!state.failing) return route.continue();
			state.hits++;
			return route.fulfill({ status: 500, body: '{}' });
		});
		return state;
	}
	const visible = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

	test('shows "Can\'t sync" after two failed syncs, leaves a "!" ghost when closed, and clears when a sync works', async ({
		page,
		request,
		baseURL
	}) => {
		const account = await createAccount(request);
		await signIn(page.context(), account, baseURL!);
		const syncs = await failSyncs(page);
		await openLesson(page);

		// One failure is not enough. The first sync of the page load is the first failure.
		await expect.poll(() => syncs.hits).toBe(1);
		await expect(notice(page)).toHaveCount(0);
		await visible(page);
		await expect(notice(page)).toHaveText(CANT_SYNC);
		await expect(announced(page)).toHaveText(CANT_SYNC);
		expect(await violations(page)).toEqual([]);

		await close(page).click();
		await expect(notice(page)).toHaveCount(0);
		await expect(ghost(page)).toHaveAccessibleName('Show the sync notice');
		await ghost(page).click();
		await expect(notice(page)).toHaveText(CANT_SYNC);
		await close(page).click();

		// A sync that works takes everything away.
		syncs.failing = false;
		await expect(async () => {
			await visible(page);
			await expect(ghost(page)).toHaveCount(0, { timeout: 1000 });
		}).toPass();
		await expect(notice(page)).toHaveCount(0);
	});

	test('failures while offline show as offline, not as "Can\'t sync"', async ({ page, request, baseURL }) => {
		const account = await createAccount(request);
		await signIn(page.context(), account, baseURL!);
		const syncs = await failSyncs(page);
		await openLesson(page);
		await expect.poll(() => syncs.hits).toBe(1);
		await expect(async () => {
			await goOffline(page);
			await expect(notice(page)).toHaveText(OFFLINE, { timeout: 1000 });
		}).toPass();
		// Two syncs fail while offline. The page shows offline, never "Can't sync".
		await visible(page);
		await expect.poll(() => syncs.hits).toBeGreaterThanOrEqual(2);
		await visible(page);
		await expect.poll(() => syncs.hits).toBeGreaterThanOrEqual(3);
		await expect(notice(page)).toHaveText(OFFLINE);
	});

	test('keyboard focus moves to the lesson heading when the connection returns', async ({ page }) => {
		await openLesson(page);
		await expect(async () => {
			await goOffline(page);
			await expect(close(page)).toBeVisible({ timeout: 1000 });
		}).toPass();
		await close(page).focus();
		await goOnline(page);
		await expect(notice(page)).toHaveCount(0);
		await expect(page.locator('main h1').first()).toBeFocused();
	});
});
