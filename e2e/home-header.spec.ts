import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from './fixtures';
import { createAccount, signIn } from './account';
import { loadCurriculum } from '../src/lib/content/loadCurriculum.ts';
import { deck, pathNode } from './helpers';
import { addDays, localDay } from '../src/lib/domain/days.ts';
import { history, seed } from './seed';

// The home header (UI build slice 7, #209): 'Facet Learning', Search, Review with its count, the offline
// notice as a strip (phone) or a box in the header row (landscape, desktop), the ghost button, the
// sync-failed variant, and the notice after a failed sign-in.

const SCREENS = [
	{ name: 'phone', width: 390, height: 844, layout: 'portrait' },
	{ name: 'landscape', width: 844, height: 390, layout: 'landscape' },
	{ name: 'desktop', width: 1440, height: 900, layout: 'desktop' }
] as const;

const OFFLINE = 'Offline. Answers save on this device.';
const CANT_SYNC = "Can't sync. Answers save on this device.";
const DENIED = "That Google account can't sync here.";
const FAILED = "Sign-in didn't finish. Try again from Settings.";

async function violations(page: Page) {
	await page.evaluate(() => Promise.allSettled(document.getAnimations().map((animation) => animation.finished)));
	return (await new AxeBuilder({ page }).analyze()).violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target).join(', ')}`);
}

async function openHome(page: Page, path = '/') {
	await page.goto(path);
	await expect(page.getByRole('button', { name: /^Foundations, / })).toBeVisible();
}

async function goOffline(page: Page) {
	await page.context().setOffline(true);
	await page.evaluate(() => window.dispatchEvent(new Event('offline')));
}

const search = (page: Page) => page.getByRole('button', { name: 'Search', exact: true });
const review = (page: Page) => page.getByRole('link', { name: /^Review, \d+ due$/ });
const notice = (page: Page) => page.locator('.notice');
const close = (page: Page) => page.getByRole('button', { name: 'Close the notice' });
const ghost = (page: Page) => page.getByRole('button', { name: /^Show the (offline|sync) notice$/ });
const title = (page: Page) => page.getByRole('heading', { level: 1, name: 'Facet Learning' });

/** Where a branch's button sits, which moves with the camera. */
async function nodeCenter(page: Page, name: RegExp) {
	const box = (await page.getByRole('button', { name }).boundingBox())!;
	return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

const FOUNDATIONS = /^Foundations, /;
const DATA_STRUCTURES = /^Data structures, /;
const BRANCHES = ['Data structures', 'Foundations', 'Problem-solving patterns', 'Role-specific topics', 'Sequences and search', 'Trees and graphs'];

/** Goes offline until the notice shows; the offline event is heard only after hydration. */
async function offlineOnHome(page: Page) {
	await openHome(page);
	await expect(notice(page)).toHaveCount(0);
	await expect(async () => {
		await goOffline(page);
		await expect(notice(page)).toBeVisible({ timeout: 1000 });
	}).toPass();
}

for (const screen of SCREENS) {
	test.describe(`${screen.name} ${screen.width}x${screen.height}`, () => {
		test.use({ viewport: { width: screen.width, height: screen.height } });

		test('the header: title top-left, Search and Review top-right, nothing due yet', async ({ page }) => {
			await openHome(page);
			await expect(title(page)).toHaveCSS('opacity', '1');
			const edge = screen.layout === 'desktop' ? 40 : 16;
			const find = (await search(page).boundingBox())!;
			// Review has no count while nothing is due: a dimmed button, still named.
			const none = page.getByRole('button', { name: 'Review, nothing due' });
			await expect(none).toBeDisabled();
			const rev = (await none.boundingBox())!;
			expect([find.height, find.width, rev.height]).toEqual([44, 44, 44]);
			expect(find.y).toBe(edge);
			expect(rev.y).toBe(edge);
			// 8px between them, and the pair 16px (40 on desktop) from the right edge.
			expect(rev.x - (find.x + find.width)).toBe(8);
			expect(screen.width - (rev.x + rev.width)).toBe(edge);
			// Squared buttons: Night fill, Twilight border, radius 8.
			expect(await search(page).evaluate((node) => getComputedStyle(node).borderTopLeftRadius)).toBe('8px');
			// The title stays left of the buttons.
			const heading = (await title(page).boundingBox())!;
			expect(heading.x + heading.width).toBeLessThan(find.x);
			expect(await violations(page)).toEqual([]);
		});

		test('Review shows how many questions are due and goes to the sitting', async ({ page }) => {
			await seed(page, history(3));
			await openHome(page);
			await expect(review(page)).toHaveAccessibleName(`Review, ${deck.questions.length} due`);
			await expect(review(page)).toContainText(String(deck.questions.length));
			await expect(review(page)).toHaveAttribute('href', '/review');
			await expect(review(page)).toHaveCSS('text-decoration-line', 'none');
			expect(await violations(page)).toEqual([]);
			await review(page).click();
			await expect(page).toHaveURL('/review');
		});

		test('Search opens the list view over the tree, Escape closes it, and focus returns to Search', async ({ page }) => {
			await openHome(page);
			await search(page).click();
			const dialog = page.getByRole('dialog', { name: 'Paths and skills' });
			await expect(dialog).toBeVisible();
			await expect(dialog.getByRole('searchbox', { name: 'Search paths and skills' })).toBeVisible();
			expect(await violations(page)).toEqual([]);
			await page.keyboard.press('Escape');
			await expect(dialog).toBeHidden();
			await expect(search(page)).toBeFocused();
		});

		test('the offline notice: a strip on a phone, a box in the header row elsewhere; closing leaves the ghost', async ({ page }) => {
			await openHome(page);
			const before = await nodeCenter(page, FOUNDATIONS);
			const beforeFar = await nodeCenter(page, DATA_STRUCTURES);
			await expect(async () => {
				await goOffline(page);
				await expect(notice(page)).toBeVisible({ timeout: 1000 });
			}).toPass();
			await expect(notice(page)).toHaveText(OFFLINE);
			const frame = (await notice(page).boundingBox())!;
			const find = (await search(page).boundingBox())!;
			if (screen.layout === 'portrait') {
				// A full-width strip under the header, with the buttons still on top.
				expect(frame.x).toBe(0);
				expect(frame.width).toBe(screen.width);
				expect(frame.y).toBeGreaterThanOrEqual(find.y + find.height);
				// The tree refits below it: the whole tree a little under its usual size.
				await expect
					.poll(async () => {
						const [a, b] = [await nodeCenter(page, FOUNDATIONS), await nodeCenter(page, DATA_STRUCTURES)];
						return Math.hypot(a.x - b.x, a.y - b.y) / Math.hypot(before.x - beforeFar.x, before.y - beforeFar.y);
					})
					.toBeCloseTo(0.98, 2);
				expect((await nodeCenter(page, FOUNDATIONS)).y).not.toBeCloseTo(before.y, 0);
			} else {
				// The compact box sits in the header row, 8px left of Search, and the tree does not move.
				expect(frame.height).toBe(44);
				expect(frame.y).toBe(find.y);
				expect(find.x - (frame.x + frame.width)).toBe(8);
				const style = await notice(page).evaluate((node) => {
					const css = getComputedStyle(node);
					return { radius: css.borderTopLeftRadius, border: css.borderTopWidth, left: css.paddingLeft };
				});
				expect(style).toEqual({ radius: '8px', border: '1px', left: '12px' });
				await page.waitForTimeout(300);
				const after = await nodeCenter(page, FOUNDATIONS);
				expect(after.x).toBeCloseTo(before.x, 0);
				expect(after.y).toBeCloseTo(before.y, 0);
			}
			expect(await violations(page)).toEqual([]);

			// Closing leaves the ghost: 44px, no fill or border, 8px left of Search on desktop and landscape.
			await close(page).click();
			await expect(notice(page)).toHaveCount(0);
			await expect(ghost(page)).toBeVisible();
			await expect(ghost(page)).toBeFocused();
			const ghostBox = (await ghost(page).boundingBox())!;
			expect([ghostBox.width, ghostBox.height]).toEqual([44, 44]);
			expect(ghostBox.y).toBe(find.y);
			expect(find.x - (ghostBox.x + ghostBox.width)).toBe(8);
			// The ghost takes the place of the X on some screens, so the pointer moves off it first.
			await page.mouse.move(0, 0);
			await expect(ghost(page)).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
			await expect(ghost(page)).toHaveCSS('border-top-width', '0px');
			if (screen.layout === 'portrait') {
				// Without the strip the tree is back at its whole-tree fit.
				await expect.poll(async () => (await nodeCenter(page, FOUNDATIONS)).y).toBeCloseTo(before.y, 0);
			}
			expect(await violations(page)).toEqual([]);

			// The ghost reopens it, and the notice is gone when the connection returns.
			await ghost(page).click();
			await expect(notice(page)).toHaveText(OFFLINE);
			await page.context().setOffline(false);
			await page.evaluate(() => window.dispatchEvent(new Event('online')));
			await expect(notice(page)).toHaveCount(0);
			await expect(ghost(page)).toHaveCount(0);
		});

		test('the sign-in notice after a failed sign-in: an account that cannot sync, then any other failure', async ({ page }) => {
			await openHome(page, '/?auth=denied');
			await expect(notice(page)).toHaveText(DENIED);
			// The message shows once: the URL is clean, so a reload does not repeat it.
			await expect(page).toHaveURL('/');
			const frame = (await notice(page).boundingBox())!;
			if (screen.layout === 'portrait') expect(frame.width).toBe(screen.width);
			else {
				expect(frame.height).toBe(44);
				const find = (await search(page).boundingBox())!;
				expect(find.x - (frame.x + frame.width)).toBe(8);
			}
			expect(await violations(page)).toEqual([]);
			await close(page).click();
			await expect(notice(page)).toHaveCount(0);
			await expect(search(page)).toBeFocused();
			// No ghost: a sign-in can be tried again from Settings.
			await expect(ghost(page)).toHaveCount(0);
			await page.reload();
			await expect(page.getByRole('button', { name: /^Foundations, / })).toBeVisible();
			await expect(notice(page)).toHaveCount(0);

			await openHome(page, '/?auth=failed');
			await expect(notice(page)).toHaveText(FAILED);
			expect(await violations(page)).toEqual([]);
		});
	});
}

test('a server that cannot sign in sends the learner home with the failed message', async ({ page }) => {
	// The e2e server's Google client ID is deliberately not a real one: the misconfigured case.
	await page.goto('/api/auth/google');
	await expect(page).toHaveURL('/');
	await expect(notice(page)).toHaveText(FAILED);
});

test('an unknown ?auth= value shows nothing', async ({ page }) => {
	await openHome(page, '/?auth=misconfigured');
	await expect(notice(page)).toHaveCount(0);
});

test('Search comes before the tree for keyboard users', async ({ page, browserName }) => {
	test.skip(browserName === 'webkit', "WebKit's Tab skips buttons unless the user turns that on, as Safari does.");
	await openHome(page);
	for (let step = 0; step < 4; step++) {
		await page.keyboard.press('Tab');
		if ((await page.locator(':focus').getAttribute('aria-label')) === 'Search') break;
	}
	await expect(search(page)).toBeFocused();
});

test.describe('sync failed on the home', () => {
	test.use({ viewport: { width: 1440, height: 900 } });

	test('says "Can\'t sync" after two failed syncs with the "!" cloud, and closes to a "!" ghost', async ({ page, request, baseURL }) => {
		const account = await createAccount(request);
		await signIn(page.context(), account, baseURL!);
		let hits = 0;
		await page.route('**/api/sync', (route) => {
			hits++;
			return route.fulfill({ status: 500, body: '{}' });
		});
		await openHome(page);
		await expect.poll(() => hits).toBe(1);
		await expect(notice(page)).toHaveCount(0);
		await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
		await expect(notice(page)).toHaveText(CANT_SYNC);
		expect(await violations(page)).toEqual([]);
		await close(page).click();
		await expect(ghost(page)).toHaveAccessibleName('Show the sync notice');
		expect(await violations(page)).toEqual([]);
	});
});

test('the sign-in notice does not come back when the learner returns to the tree', async ({ page }) => {
	await seed(page, history(3));
	await openHome(page, '/?auth=failed');
	await expect(notice(page)).toHaveText(FAILED);
	await review(page).click();
	await expect(page).toHaveURL('/review');
	await page.goBack();
	await expect(page).toHaveURL('/');
	await expect(page.getByRole('button', { name: /^Foundations, / })).toBeVisible();
	await expect(notice(page)).toHaveCount(0);
});

test('the prerendered home leaves the Review count out until it is read', async ({ request }) => {
	// The page is built with no progress, so it cannot know what is due: Review shows no count and
	// no 'nothing due' until the device reads the attempt log.
	const response = await request.get('/');
	expect(response.ok()).toBe(true);
	const body = await response.text();
	expect(body).not.toContain('nothing due');
	// No count of any kind before the read, and the control is there under its plain name, whatever its attribute order.
	expect(body).not.toMatch(/aria-label="Review,[^"]*"/);
	expect(body).toMatch(/<a\b[^>]*\baria-label="Review"[^>]*>/);
});

test('the Review count moves on at midnight without a reload', async ({ page }) => {
	// Answered today, so nothing is due until tomorrow.
	await seed(page, history(0, true));
	await page.clock.install();
	await openHome(page);
	await expect(page.getByRole('button', { name: 'Review, nothing due' })).toBeVisible();
	await page.clock.fastForward('25:00:00');
	await expect(review(page)).toHaveAccessibleName(`Review, ${deck.questions.length} due`);
});

test.describe('with full effects', () => {
	test.use({ reducedMotion: 'no-preference', viewport: { width: 390, height: 844 } });

	test('turning the phone while the tree refits ends at the landscape whole tree', async ({ page, browser }) => {
		// Where the landscape whole tree puts two branches, from a page that never saw a notice.
		const fresh = await browser.newPage({ viewport: { width: 844, height: 390 }, reducedMotion: 'no-preference' });
		await openHome(fresh);
		await fresh.waitForTimeout(600);
		const [a, b] = [await nodeCenter(fresh, FOUNDATIONS), await nodeCenter(fresh, DATA_STRUCTURES)];
		await fresh.close();

		await openHome(page);
		await expect(async () => {
			await goOffline(page);
			await expect(notice(page)).toBeVisible({ timeout: 1000 });
		}).toPass();
		// The refit fly is running when the screen turns.
		await page.setViewportSize({ width: 844, height: 390 });
		await page.waitForTimeout(900);
		const [x, y] = [await nodeCenter(page, FOUNDATIONS), await nodeCenter(page, DATA_STRUCTURES)];
		expect(Math.hypot(x.x - y.x, x.y - y.y)).toBeCloseTo(Math.hypot(a.x - b.x, a.y - b.y), 0);
		expect(x.x).toBeCloseTo(a.x, 0);
		expect(x.y).toBeCloseTo(a.y, 0);
	});
});

test('a notice on a short landscape screen gives way instead of running under the title', async ({ page }) => {
	await page.setViewportSize({ width: 667, height: 375 });
	await openHome(page, '/?auth=denied');
	await expect(notice(page)).toHaveText(DENIED);
	const frame = (await notice(page).boundingBox())!;
	const heading = (await title(page).boundingBox())!;
	expect(frame.x).toBeGreaterThanOrEqual(heading.x + heading.width);
	expect(frame.x + frame.width).toBeLessThanOrEqual(667);
	expect(await violations(page)).toEqual([]);
});

test('the sign-in notice owns the slot: no ghost while it shows, and the offline notice returns after it', async ({ page }) => {
	await openHome(page, '/?auth=failed');
	await expect(notice(page)).toHaveText(FAILED);
	await expect(page.getByRole('alert')).toHaveText(FAILED);
	await expect(async () => {
		await goOffline(page);
		await close(page).waitFor({ timeout: 1000 });
	}).toPass();
	// Offline, but the sign-in message still owns the slot.
	await expect(notice(page)).toHaveText(FAILED);
	await expect(ghost(page)).toHaveCount(0);
	await close(page).click();
	await expect(search(page)).toBeFocused();
	await expect(notice(page)).toHaveText(OFFLINE);
	await expect(search(page)).toBeFocused();
});

test.describe('narrow phones', () => {
	test.use({ viewport: { width: 320, height: 568 } });

	test('the title keeps clear of the ghost, Search and Review at 320px', async ({ page }) => {
		await seed(page, history(3));
		await openHome(page);
		await expect(async () => {
			await goOffline(page);
			await close(page).waitFor({ timeout: 1000 });
		}).toPass();
		await close(page).click();
		await expect(ghost(page)).toBeVisible();
		const heading = (await title(page).boundingBox())!;
		expect(heading.x + heading.width).toBeLessThanOrEqual((await ghost(page).boundingBox())!.x);
		// Review keeps its count in its name when the number is hidden.
		await expect(review(page)).toHaveAccessibleName(`Review, ${deck.questions.length} due`);
		expect(await violations(page)).toEqual([]);
	});
});

test.describe('the phone strip', () => {
	for (const depth of ['interview', 'deep'] as const) {
		test(`every branch keeps its label below it (${depth})`, async ({ page }) => {
			await page.addInitScript((level) => localStorage.setItem('facet:v1:preferences', JSON.stringify({ depth: level })), depth);
			await page.setViewportSize({ width: 390, height: 844 });
			await offlineOnHome(page);
			for (const [width, height] of [[390, 844], [360, 640], [375, 667], [412, 823], [430, 932], [768, 1024]] as const) {
				await page.setViewportSize({ width, height });
				await expect
					.poll(() => page.locator('.labels .label.branch:not(.measure)').evaluateAll((all) => all.map((one) => one.textContent).sort()), { message: `${width}x${height}` })
					.toEqual(BRANCHES);
			}
		});
	}
});

test.describe('a notice while a path is open on a phone', () => {
	test.use({ viewport: { width: 390, height: 844 } });

	test('reframes the open path below the strip', async ({ page }) => {
		await openHome(page);
		const path = pathNode(page, 'Arrays and strings');
		await path.focus();
		await page.keyboard.press('Enter');
		await expect(path).toHaveAttribute('aria-expanded', 'true');
		await page.waitForTimeout(800);
		const before = (await pathNode(page, 'Arrays and strings').boundingBox())!;
		await expect(async () => {
			await goOffline(page);
			await expect(notice(page)).toBeVisible({ timeout: 1000 });
		}).toPass();
		await expect.poll(async () => (await pathNode(page, 'Arrays and strings').boundingBox())!.y - before.y).toBeGreaterThan(40);
	});
});

test.describe('Settings from the tree', () => {
	const settings = (page: Page) => page.getByRole('button', { name: 'Settings', exact: true });

	for (const screen of SCREENS) {
		test(`opens over the tree and gives the learner's place back (${screen.name})`, async ({ page }) => {
			await page.setViewportSize({ width: screen.width, height: screen.height });
			await openHome(page);
			await page.getByRole('button', { name: 'Zoom in' }).click();
			await expect(title(page)).toHaveCSS('opacity', '0');
			const place = await nodeCenter(page, FOUNDATIONS);
			await settings(page).focus();
			await page.keyboard.press('Enter');
			const dialog = page.getByRole('dialog', { name: 'Settings' });
			await expect(dialog).toBeVisible();
			await expect(page).toHaveURL('/');
			await expect(page.locator('canvas.tree')).toBeVisible();
			expect(await violations(page)).toEqual([]);
			await page.keyboard.press('Escape');
			await expect(dialog).toBeHidden();
			await expect(settings(page)).toBeFocused();
			expect(await nodeCenter(page, FOUNDATIONS)).toEqual(place);
		});
	}

	test('a Depth change saved there shows on the tree and in the Review count when it closes', async ({ page }) => {
		// Missed three days ago, on a path only Deeper fundamentals shows.
		const drill = loadCurriculum('content/curriculum', 'content/decks').drills.find((one) => one.pathId === 'bit-manipulation' && one.disposition === 'keep')!;
		const day = addDays(localDay(new Date()), -3);
		await seed(page, [{ id: 'deep', at: `${day}T12:00:00.000Z`, day, deckId: drill.deckId, questionId: drill.questionId, pickedId: 'seeded', correct: false }]);
		await page.setViewportSize({ width: 1440, height: 900 });
		await openHome(page);
		await expect(page.getByRole('button', { name: 'Review, nothing due' })).toBeVisible();
		await expect(page.locator('[data-key="path:bit-manipulation"]')).toHaveCount(0);
		await settings(page).click();
		const dialog = page.locator('dialog[open]');
		await dialog.getByRole('button', { name: /^Depth/ }).click();
		await dialog.getByRole('radio', { name: /Deeper fundamentals/ }).check();
		await dialog.getByRole('button', { name: 'Save' }).click();
		await expect(dialog.getByRole('button', { name: /^Depth/ })).toContainText('Deeper fundamentals');
		await page.keyboard.press('Escape');
		await expect(page.getByRole('button', { name: /^Bit manipulation, / })).toHaveCount(1);
		await expect(review(page)).toHaveAccessibleName('Review, 1 due');
	});
});
