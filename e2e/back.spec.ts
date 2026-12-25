import { expect, test, type Page } from './fixtures';
import { loadCurriculum } from '../src/lib/content/loadCurriculum.ts';
import { addDays, localDay } from '../src/lib/domain/days.ts';
import { deck, pathNode } from './helpers';
import { answerRight, decks, onScreen, seenEveryDeck, summaryHeading } from './learn-helpers';
import { appProxy } from './proxy';
import { history, seed } from './seed';

// Back on the tree closes what is open (Settings, a path, a branch, the list view) and leaves the tree
// as it was; Back again leaves the page. One history entry each, whatever closes it.

const SCREENS = [
	{ name: 'phone', width: 390, height: 844 },
	{ name: 'desktop', width: 1280, height: 800 }
] as const;

const curriculum = loadCurriculum('content/curriculum', 'content/decks');
const PATH = curriculum.branches.flatMap((branch) => branch.paths).find((path) => path.id === 'arrays-and-strings')!;
const OTHER = 'Pointer scans';
const BRANCH = 'Foundations';

const panel = (page: Page, name = PATH.title) => page.getByRole('dialog', { name, exact: true });
const settings = (page: Page) => page.getByRole('dialog', { name: 'Settings', exact: true });
const gear = (page: Page) => page.getByRole('button', { name: 'Settings', exact: true });
const quit = (page: Page) => page.getByRole('button', { name: 'Quit lesson' });
const branchNode = (page: Page) => page.getByRole('button', { name: new RegExp(`^${BRANCH}, `) });
const open = (page: Page, title = PATH.title) => pathNode(page, title).dispatchEvent('click');

/** The tree, entered from another page of the app, so that leaving it shows. */
async function openTree(page: Page) {
	await page.goto('/ui');
	await page.goto('/');
	await expect(branchNode(page)).toBeVisible();
}

/** Back leaves the tree for the page before it. */
async function expectNextBackLeaves(page: Page) {
	// X hides a dialog at once and steps back over its history entries a moment later.
	await expect.poll(() => page.evaluate(() => JSON.stringify(window.history.state))).not.toContain('kind');
	await page.goBack();
	await expect(page).toHaveURL('/ui');
}

/** Where the tree's nodes are on screen, once the camera rests. */
async function placed(page: Page) {
	const read = () =>
		page
			.locator('.node')
			.evaluateAll((all) => all.filter((one) => /^(Foundations|Data structures), /.test(one.getAttribute('aria-label')!)).flatMap((one) => [Math.round(one.getBoundingClientRect().x), Math.round(one.getBoundingClientRect().y)]));
	let last = await read();
	await expect(async () => {
		await page.waitForTimeout(250);
		const now = await read();
		const same = now.join() === last.join();
		last = now;
		expect(same).toBe(true);
	}).toPass();
	return last;
}

for (const screen of SCREENS) {
	test.describe(`${screen.name} ${screen.width}x${screen.height}`, () => {
		test.use({ viewport: { width: screen.width, height: screen.height } });

		test('Back closes Settings, keeps the map in place and returns focus to the gear', async ({ page }) => {
			await openTree(page);
			await page.getByRole('button', { name: 'Zoom in' }).click();
			const before = await placed(page);
			await gear(page).click();
			await expect(settings(page)).toBeVisible();
			await page.goBack();
			await expect(settings(page)).toBeHidden();
			await expect(gear(page)).toBeFocused();
			expect(await placed(page)).toEqual(before);
			await expectNextBackLeaves(page);
		});

		test('Back closes a path and returns the camera and focus to where they were', async ({ page }) => {
			await openTree(page);
			await page.getByRole('button', { name: 'Zoom in' }).click();
			const before = await placed(page);
			await open(page);
			await expect(panel(page).getByRole('heading')).toBeFocused();
			expect(await placed(page)).not.toEqual(before);
			await page.goBack();
			await expect(panel(page)).toHaveCount(0);
			await expect(pathNode(page, PATH.title)).toBeFocused();
			expect(await placed(page)).toEqual(before);
			await expectNextBackLeaves(page);
		});

		test('Back closes a branch and returns the camera and focus to where they were', async ({ page }) => {
			await openTree(page);
			const before = await placed(page);
			await branchNode(page).dispatchEvent('click');
			await expect(panel(page, BRANCH).getByRole('heading')).toBeFocused();
			await page.goBack();
			await expect(panel(page, BRANCH)).toHaveCount(0);
			await expect(branchNode(page)).toBeFocused();
			expect(await placed(page)).toEqual(before);
			await expectNextBackLeaves(page);
		});

		test('Escape, the close button and the open node take their entry with them', async ({ page }) => {
			await openTree(page);
			const home = await placed(page);
			const node = (name: string) => (name === BRANCH ? branchNode(page) : pathNode(page, name));
			const closing: [string, (name: string) => Promise<unknown>][] = [
				['Escape', () => page.keyboard.press('Escape')],
				[
					// A held key repeats before the page has gone back.
					'Escape held',
					() =>
						page.evaluate(() => {
							for (let press = 0; press < 3; press++) document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
						})
				],
				['Close', (name) => panel(page, name).getByRole('button', { name: 'Close' }).click()],
				['the node', (name) => node(name).dispatchEvent('click')]
			];
			for (const [how, close] of closing) {
				for (const name of [PATH.title, BRANCH]) {
					await node(name).dispatchEvent('click');
					await expect(panel(page, name).getByRole('heading')).toBeFocused();
					await close(name);
					await expect(panel(page, name), how).toHaveCount(0);
					await expect(node(name), how).toBeFocused();
				}
			}
			expect(await placed(page)).toEqual(home);
			await expectNextBackLeaves(page);
		});

		test('Settings closed with Close, Escape or the scrim takes its entry with it', async ({ page }) => {
			await openTree(page);
			const closing = [() => settings(page).getByRole('button', { name: 'Close' }).click(), () => page.keyboard.press('Escape')];
			// The phone's Settings covers the screen, so it has no scrim.
			if (screen.name === 'desktop') closing.push(() => page.mouse.click(300, 400));
			for (const close of closing) {
				await gear(page).click();
				await expect(settings(page)).toBeVisible();
				await close();
				await expect(settings(page)).toBeHidden();
				await expect(gear(page)).toBeFocused();
			}
			await expectNextBackLeaves(page);
		});

		test('a path opened from a branch or another path takes its place, and one Back closes it', async ({ page }) => {
			await openTree(page);
			const home = await placed(page);
			await branchNode(page).dispatchEvent('click');
			await expect(panel(page, BRANCH)).toBeVisible();
			await open(page);
			await expect(panel(page)).toBeVisible();
			await open(page, OTHER);
			await expect(panel(page, OTHER).getByRole('heading')).toBeFocused();
			await expect(panel(page)).toHaveCount(0);
			const there = await placed(page);
			await page.goBack();
			await expect(page.locator('.map').getByRole('dialog')).toHaveCount(0);
			await expect(pathNode(page, OTHER)).toBeFocused();
			expect(await placed(page)).toEqual(home);
			// The camera framed it as it does a path opened on its own.
			await open(page, OTHER);
			await expect(panel(page, OTHER).getByRole('heading')).toBeFocused();
			expect(await placed(page)).toEqual(there);
			await page.goBack();
			await expect(panel(page, OTHER)).toHaveCount(0);
			await expectNextBackLeaves(page);
		});

		test('Back in Depth goes up to Settings, then to the tree', async ({ page }) => {
			await openTree(page);
			const depth = page.getByRole('dialog', { name: 'Depth', exact: true });
			const row = settings(page).getByRole('button', { name: /^Depth/ });
			await gear(page).click();
			await row.click();
			await depth.getByRole('radio', { name: /Deeper fundamentals/ }).check();
			await page.goBack();
			await expect(depth).toBeHidden();
			await expect(row).toContainText('Interview');
			// Saving goes up one level too, and the choices start from the saved level.
			await row.click();
			await expect(depth.getByRole('radio', { name: /Interview/ })).toBeChecked();
			await depth.getByRole('radio', { name: /Deeper fundamentals/ }).check();
			await depth.getByRole('button', { name: 'Save' }).click();
			await expect(row).toContainText('Deeper fundamentals');
			await page.goBack();
			await expect(settings(page)).toBeHidden();
			await expect(page.getByRole('button', { name: /^Bit manipulation, / })).toHaveCount(1);
			// The phone's Depth is a sheet with no Close of its own.
			if (screen.name === 'desktop') {
				await gear(page).click();
				await row.click();
				await depth.getByRole('button', { name: 'Close' }).click();
				await expect(page.locator('dialog[open]')).toHaveCount(0);
				await expect(gear(page)).toBeFocused();
			}
			await expectNextBackLeaves(page);
		});

		test('leaving a lesson with Back or Quit opens the path again, with its row', async ({ page }) => {
			test.slow();
			// No worked example opens over the first question.
			await seenEveryDeck(page);
			await openTree(page);
			await page.getByRole('button', { name: 'Zoom in' }).click();
			const before = await placed(page);
			await open(page);
			const row = panel(page).locator('button.row').nth(1);
			await row.click();
			await expect(row).toHaveAttribute('aria-current', 'true');
			await expect(row).toBeFocused();
			const there = await placed(page);
			const leaving = [
				() => page.goBack(),
				() => quit(page).click(),
				// A double tap on the way out goes back once.
				() =>
					quit(page).evaluate((button: HTMLButtonElement) => {
						button.click();
						button.click();
					}),
				// A reload, such as a new version's, keeps the way back.
				async () => {
					await page.reload();
					await quit(page).click();
				}
			];
			for (const leave of leaving) {
				await panel(page).locator('.primary').click();
				await expect(quit(page)).toBeVisible();
				await leave();
				await expect(page).toHaveURL('/');
				await expect(row).toHaveAttribute('aria-current', 'true');
				await expect(panel(page).getByRole('heading')).toBeFocused();
				expect(await placed(page)).toEqual(there);
			}
			await page.goBack();
			await expect(panel(page)).toHaveCount(0);
			expect(await placed(page)).toEqual(before);
			await expectNextBackLeaves(page);
		});

		test('a reload keeps the path open, and Back closes it', async ({ page }) => {
			await openTree(page);
			await open(page);
			const there = await placed(page);
			await page.reload();
			await expect(panel(page)).toBeVisible();
			expect(await placed(page)).toEqual(there);
			await page.goBack();
			await expect(panel(page)).toHaveCount(0);
			await expect(pathNode(page, PATH.title)).toBeFocused();
			await expect(page.getByRole('heading', { level: 1 })).toHaveCSS('opacity', '1');
			await expectNextBackLeaves(page);
		});

		test('the skip link adds no entry: one Escape and one Quit still go back', async ({ page }) => {
			await seenEveryDeck(page);
			await openTree(page);
			const skip = async () => {
				await page.getByRole('link', { name: 'Skip to content' }).focus();
				await page.keyboard.press('Enter');
				await expect(page.locator('#content')).toBeFocused();
			};
			await open(page);
			await expect(panel(page).getByRole('heading')).toBeFocused();
			await skip();
			await page.keyboard.press('Escape');
			await expect(panel(page)).toHaveCount(0);
			await open(page);
			await panel(page).locator('.primary').click();
			await expect(quit(page)).toBeVisible();
			await skip();
			await quit(page).click();
			await expect(page).toHaveURL('/');
			await expect(panel(page)).toBeVisible();
			await page.goBack();
			await expect(panel(page)).toHaveCount(0);
			await expectNextBackLeaves(page);
		});

		test('Forward opens again what Back closed', async ({ page }) => {
			await openTree(page);
			await open(page);
			await expect(panel(page)).toBeVisible();
			const there = await placed(page);
			await page.goBack();
			await expect(panel(page)).toHaveCount(0);
			await page.goForward();
			await expect(panel(page).getByRole('heading')).toBeFocused();
			expect(await placed(page)).toEqual(there);
			await page.keyboard.press('Escape');
			await expect(panel(page)).toHaveCount(0);

			await gear(page).click();
			await expect(settings(page)).toBeVisible();
			await page.goBack();
			await page.goForward();
			await expect(settings(page)).toBeVisible();
			await page.goBack();
			await expect(settings(page)).toBeHidden();
			await expectNextBackLeaves(page);
		});
	});
}

test('finishing a lesson opens its path again', async ({ page }) => {
	test.slow();
	await seenEveryDeck(page);
	await openTree(page);
	await open(page);
	const href = (await panel(page).locator('.primary').getAttribute('href'))!;
	await panel(page).locator('.primary').click();
	await expect(page).toHaveURL(href);
	const { questions } = decks.find((one) => href.endsWith(`/${one.id}`))!;
	for (let answered = 0; answered < questions.length; answered++) await answerRight(page, await onScreen(page, questions));
	await expect(summaryHeading(page)).toBeVisible();
	await page.getByRole('button', { name: 'Done' }).click();
	await expect(page).toHaveURL('/');
	await expect(panel(page)).toBeVisible();
	await page.goBack();
	await expect(panel(page)).toHaveCount(0);
	await expectNextBackLeaves(page);
});

test('Settings over an open path: Back closes Settings, then the path', async ({ page }) => {
	await openTree(page);
	await open(page);
	await expect(panel(page)).toBeVisible();
	// The gear steps aside while a path is open, so only a script can press it then.
	await expect(gear(page)).toHaveCount(0);
	await page.locator('button[aria-label="Settings"]').dispatchEvent('click');
	await expect(settings(page)).toBeVisible();
	await page.goBack();
	await expect(settings(page)).toBeHidden();
	await expect(panel(page)).toBeVisible();
	await page.goBack();
	await expect(panel(page)).toHaveCount(0);
	await expectNextBackLeaves(page);
});

test('fast repeated Back closes each thing once and then leaves', async ({ page }) => {
	await openTree(page);
	await gear(page).click();
	await settings(page).getByRole('button', { name: /^Depth/ }).click();
	await expect(page.getByRole('radio', { name: /Interview/ })).toBeVisible();
	// Not in the same instant: Safari makes two calls at once into one step back, on any page.
	const twice = () =>
		page.evaluate(async () => {
			window.history.back();
			await new Promise((done) => setTimeout(done, 20));
			window.history.back();
		});
	await twice();
	await expect(page.locator('dialog[open]')).toHaveCount(0);
	await expect(page).toHaveURL('/');
	await gear(page).click();
	await expect(settings(page)).toBeVisible();
	await twice();
	await expect(page).toHaveURL('/ui');
});

test('a double press on the gear adds one entry', async ({ page }) => {
	await openTree(page);
	await gear(page).evaluate((button: HTMLButtonElement) => {
		button.click();
		button.click();
	});
	await expect(settings(page)).toBeVisible();
	await page.goBack();
	await expect(settings(page)).toBeHidden();
	await expectNextBackLeaves(page);
});

/** Back, and Forward `wait` ms after it has gone back. */
const backThenForward = (page: Page, wait: number) =>
	page.evaluate(
		(ms) =>
			new Promise<void>((resolve) => {
				const forward = () => {
					window.history.forward();
					setTimeout(resolve, 500);
				};
				window.addEventListener('popstate', () => (ms === 0 ? forward() : setTimeout(forward, ms)), { once: true });
				window.history.back();
			}),
		wait
	);

// The dialog's close event is still on its way when Forward opens it again.
test('Forward right after Back leaves Settings open', async ({ page }) => {
	await openTree(page);
	for (const wait of [0, 1, 2, 4]) {
		await gear(page).click();
		await expect(settings(page)).toBeVisible();
		await backThenForward(page, wait);
		await expect(settings(page), `${wait} ms`).toBeVisible();
		await page.goBack();
		await expect(settings(page)).toBeHidden();
	}
	await expectNextBackLeaves(page);
});

test('Forward right after Back leaves the Depth sheet of a phone open', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await openTree(page);
	await gear(page).click();
	const depth = page.getByRole('dialog', { name: 'Depth', exact: true });
	for (const wait of [0, 1, 2, 4]) {
		await settings(page).getByRole('button', { name: /^Depth/ }).click();
		await expect(depth).toBeVisible();
		await backThenForward(page, wait);
		await expect(depth, `${wait} ms`).toBeVisible();
		await page.goBack();
		await expect(depth).toBeHidden();
	}
});

test.describe('the list view', () => {
	test.use({ viewport: { width: 390, height: 844 } });

	test('Back closes the list before the branch under it, and a lesson from the list returns to the tree', async ({ page }) => {
		await seenEveryDeck(page);
		await openTree(page);
		const list = page.getByRole('dialog', { name: 'Paths and skills' });
		const search = page.getByRole('button', { name: 'Search', exact: true });
		await branchNode(page).dispatchEvent('click');
		await expect(panel(page, BRANCH)).toBeVisible();
		await search.click();
		await expect(list).toBeVisible();
		await page.goBack();
		await expect(list).toBeHidden();
		await expect(search).toBeFocused();
		await expect(panel(page, BRANCH)).toBeVisible();
		await page.goBack();
		await expect(panel(page, BRANCH)).toHaveCount(0);

		await search.click();
		await list.locator('a.row').first().click();
		await quit(page).click();
		await expect(page).toHaveURL('/');
		await expect(branchNode(page)).toBeVisible();
		await expect(list).toBeHidden();
		await expectNextBackLeaves(page);
	});
});

const seedFlag = (page: Page) => {
	const flag = { id: `${deck.id}/${deck.questions[0]!.id}/question`, at: '2026-11-20T12:00:00.000Z', deckId: deck.id, questionId: deck.questions[0]!.id, stage: 'question', note: 'A note.' };
	return page.addInitScript(([key, value]) => localStorage.setItem(key, value), ['facet:v1:flags', JSON.stringify([flag])] as const);
};

for (const from of ['the tree', '/settings']) {
	test(`a reload on a phone keeps the Depth and flag sheets on top of Settings, opened from ${from}`, async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await seedFlag(page);
		if (from === '/settings') await page.goto(from);
		else {
			await openTree(page);
			await gear(page).click();
		}
		await settings(page).getByRole('button', { name: /^Depth/ }).click();
		await expect(page.getByRole('radio', { name: /Interview/ })).toBeVisible();
		await page.reload();
		// A click lands only on what is on top.
		await page.getByRole('radio', { name: /Deeper fundamentals/ }).click();
		await page.getByRole('button', { name: 'Save' }).click();
		await settings(page).getByRole('button', { name: 'Flagged questions' }).click();
		await page.getByRole('button', { name: /A note\./ }).click();
		await expect(page.getByRole('button', { name: 'Remove flag' })).toBeVisible();
		await page.reload();
		await page.getByRole('button', { name: 'Remove flag' }).click();
		await expect(page.getByRole('button', { name: 'Remove flag' })).toBeHidden();
	});
}

test('Back in Flagged questions closes the flag, then the list of flags, then Settings', async ({ page }) => {
	await seedFlag(page);
	await openTree(page);
	const list = page.getByRole('dialog', { name: 'Flagged questions' });
	await gear(page).click();
	await settings(page).getByRole('button', { name: 'Flagged questions' }).click();
	const row = list.getByRole('button', { name: /A note\./ });
	await row.click();
	await expect(page.getByRole('button', { name: 'Remove flag' })).toBeVisible();
	await page.goBack();
	await expect(page.getByRole('button', { name: 'Remove flag' })).toBeHidden();
	await expect(row).toBeFocused();
	await page.goBack();
	await expect(settings(page)).toBeVisible();
	await page.goBack();
	await expect(gear(page)).toBeFocused();
	await expectNextBackLeaves(page);
});

test('a direct link to /settings: Back in Depth goes up, and closing leaves a tree that Back leaves', async ({ page }) => {
	const row = settings(page).getByRole('button', { name: /^Depth/ });
	await page.goto('/ui');
	await page.goto('/settings');
	await row.click();
	await expect(page.getByRole('radio', { name: /Interview/ })).toBeVisible();
	await page.goBack();
	await expect(row).toBeVisible();
	await expect(page).toHaveURL('/settings');
	await settings(page).getByRole('button', { name: 'Close' }).click();
	await expect(page).toHaveURL('/');
	await expect(branchNode(page)).toBeVisible();
	await expect(page.locator('dialog[open]')).toHaveCount(0);
	await expectNextBackLeaves(page);
});

test('Close in Depth on /settings leaves for the tree at once', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto('/ui');
	await page.goto('/settings');
	await settings(page).getByRole('button', { name: /^Depth/ }).click();
	await page.getByRole('dialog', { name: 'Depth' }).getByRole('button', { name: 'Close' }).click();
	await expect(page).toHaveURL('/');
	await expectNextBackLeaves(page);
});

test('Review from the header returns to the tree it left, not to a second one', async ({ page }) => {
	await seed(page, history(3));
	await openTree(page);
	await page.getByRole('link', { name: `Review, ${deck.questions.length} due` }).click();
	await quit(page).click();
	await expect(page).toHaveURL('/');
	await expect(branchNode(page)).toBeVisible();
	await expectNextBackLeaves(page);
});

test('Back and Forward work on a tree that opened with a sign-in notice', async ({ page }) => {
	await page.goto('/ui');
	await page.goto('/?auth=failed');
	await expect(page).toHaveURL('/');
	await open(page);
	await expect(panel(page)).toBeVisible();
	await page.goBack();
	await expect(panel(page)).toHaveCount(0);
	await page.goForward();
	await expect(panel(page)).toBeVisible();
	await expect(page).toHaveURL('/');
	await page.goBack();
	await expect(panel(page)).toHaveCount(0);
	await expectNextBackLeaves(page);
});

test.describe('with full effects', () => {
	test.use({ reducedMotion: 'no-preference' });

	test('Back flies the camera to where it was, also in the middle of the flight in, and nothing cross-fades', async ({ page }) => {
		await openTree(page);
		await page.evaluate(() => {
			const start = document.startViewTransition.bind(document);
			document.startViewTransition = ((update: ViewTransitionUpdateCallback) => {
				document.body.dataset.faded = 'true';
				return start(update);
			}) as typeof document.startViewTransition;
		});
		await page.getByRole('button', { name: 'Zoom in' }).click();
		const before = await placed(page);
		await open(page);
		await expect(panel(page)).toBeVisible();
		await page.goBack();
		await expect(panel(page)).toHaveCount(0);
		expect(await placed(page)).toEqual(before);
		await gear(page).click();
		await expect(settings(page)).toBeVisible();
		await page.goBack();
		await expect(settings(page)).toBeHidden();
		await expect(page.locator('body')).not.toHaveAttribute('data-faded');
	});

	test('a reload with a path open starts at the path, with no flight to it', async ({ page }) => {
		await openTree(page);
		await open(page);
		await expect(panel(page).getByRole('heading')).toBeFocused();
		const there = await placed(page);
		await page.addInitScript(() => {
			const seen = new Set<string>();
			(window as unknown as { seen: Set<string> }).seen = seen;
			const watch = () => {
				const node = document.querySelector('.node[aria-label^="Foundations, "]')?.getBoundingClientRect();
				if (node) seen.add(`${Math.round(node.x)},${Math.round(node.y)}`);
				requestAnimationFrame(watch);
			};
			watch();
		});
		await page.reload();
		await expect(panel(page).getByRole('heading')).toBeFocused();
		expect(await placed(page)).toEqual(there);
		// The prerendered whole tree, the same tree at its measured size, then the path.
		expect(await page.evaluate(() => (window as unknown as { seen: Set<string> }).seen.size)).toBeLessThanOrEqual(3);
	});
});

test.describe('a new version', () => {
	const proxied = test.extend<{ server: Awaited<ReturnType<typeof appProxy>> }>({
		server: async ({ baseURL }, use) => {
			const server = await appProxy(baseURL!);
			await use(server);
			await server.close();
		}
	});
	const mastered = () => {
		const day = addDays(localDay(new Date()), -5);
		return curriculum.drills
			.filter((drill) => drill.pathId === PATH.id && (drill.disposition === 'keep' || drill.disposition === 'rewrite'))
			.map((drill) => ({ id: `seed-${drill.questionId}`, at: `${day}T12:00:00.000Z`, day, deckId: drill.deckId, questionId: drill.questionId, pickedId: 'seeded', correct: true }));
	};

	/** The first worker is in charge, with a full cache. */
	const installed = (page: Page) => expect.poll(() => page.evaluate(async () => Boolean(navigator.serviceWorker.controller && (await caches.match('/')))), { timeout: 30_000 }).toBe(true);

	/** The server gets another build, and the page's check for one finds it. */
	async function deploy(page: Page, server: Awaited<ReturnType<typeof appProxy>>) {
		const cache = server.deploy();
		await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
		await expect.poll(() => page.evaluate(() => caches.keys()).catch(() => []), { timeout: 30_000 }).toEqual([cache]);
	}

	proxied('reloads the tree with the path still open, and Back closes it', async ({ page, server }) => {
		test.slow();
		await page.goto(server.url);
		await installed(page);
		await open(page);
		await expect(panel(page)).toBeVisible();
		const loaded = page.waitForEvent('load');
		await deploy(page, server);
		await loaded;
		await expect(panel(page)).toBeVisible();
		await page.goBack();
		await expect(panel(page)).toHaveCount(0);
		await expect(branchNode(page)).toBeVisible();
	});

	proxied('during an exam waits for the learner to quit, and the tree then has the path open', async ({ page, server }) => {
		test.slow();
		await seed(page, mastered());
		await page.goto(server.url);
		await installed(page);
		await open(page);
		await panel(page).getByRole('link', { name: 'Take exam' }).click();
		await expect(quit(page)).toBeVisible();
		let loads = 0;
		page.on('load', () => loads++);
		await deploy(page, server);
		await page.waitForTimeout(1000);
		expect(loads).toBe(0);
		await quit(page).click();
		await expect(page).toHaveURL(`${server.url}/`);
		await expect.poll(() => loads).toBe(1);
		await expect(panel(page)).toBeVisible();
	});
});
