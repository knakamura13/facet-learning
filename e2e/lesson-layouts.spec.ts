import { expect, test, type Locator, type Page } from './fixtures';
import { isCellStep, isDragPointersQuestion, isStepTraceQuestion } from '../src/lib/content/schema.ts';
import { cutRing } from './helpers.ts';
import { answerRight, cell, deck, decks, onScreen, optionLabel, panel, pick, placePointer, primary, questions, reach, seenEveryDeck, settled, violations } from './learn-helpers.ts';

/** A multiple-choice question, so the answer column holds tiles. */
const openChoice = (page: Page) => reach(page, deck.id, questions[0]!.id).then(() => settled(page));

// Desktop and landscape lesson layouts (#215): the desktop states' spacing (frames 49089 to 49093),
// and the landscape two columns (frames 41328, 48938, 48976, 49345).

const box = async (locator: Locator) => (await locator.boundingBox())!;
const ask = (page: Page) => page.locator('main .question-pane:not([data-leaving] *)');
const answer = (page: Page) => page.locator('main .answer-pane:not([data-leaving] *)');
const pageScrolls = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight + 1);

test.beforeEach(async ({ page }) => {
	await seenEveryDeck(page);
});

test.describe('landscape 844x390', () => {
	test.use({ viewport: { width: 844, height: 390 } });

	test('the question and its answers are two columns under a full-width top bar, Check under the answers', async ({ page }) => {
		await openChoice(page);
		// The top bar spans the width: quit at the left edge, the menu at the right.
		const quit = await box(page.getByRole('button', { name: 'Quit lesson' }));
		const more = await box(page.getByRole('button', { name: 'More options' }));
		expect(quit.x).toBeLessThan(16);
		expect(more.x + more.width).toBeGreaterThan(844 - 16);
		// Two equal columns, 24 apart, starting 16 under the progress segments.
		const left = await box(ask(page));
		const right = await box(answer(page));
		expect(Math.abs(left.width - right.width)).toBeLessThan(1);
		expect(right.x - (left.x + left.width)).toBeCloseTo(24 - 8, 0);
		const heading = await box(page.getByRole('heading', { level: 1 }));
		const firstTile = await box(page.locator('fieldset').first().locator('label').first());
		expect(Math.abs(heading.y - firstTile.y)).toBeLessThan(1);
		expect(heading.y).toBeCloseTo(74, -1);
		// Check sits under the answer column only, at the bottom edge, and the page itself never scrolls.
		const check = await box(primary(page));
		expect(Math.abs(check.x - firstTile.x)).toBeLessThan(1);
		expect(Math.abs(check.width - firstTile.width)).toBeLessThan(1);
		expect(390 - (check.y + check.height)).toBeCloseTo(20, 0);
		expect(check.y).toBeGreaterThan(heading.y + 200);
		expect(await pageScrolls(page)).toBe(false);
		// The answer column ends above the footer and scrolls to its last answer.
		const column = answer(page);
		const lastTile = page.locator('fieldset').first().locator('label').last();
		await lastTile.scrollIntoViewIfNeeded();
		expect((await box(lastTile)).y + (await box(lastTile)).height).toBeLessThanOrEqual(check.y);
		expect(await column.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
		expect(await violations(page)).toEqual([]);
	});

	test('the feedback panel takes the footer under the answers, and the question stays beside it', async ({ page }) => {
		await openChoice(page);
		await page.locator('fieldset').first().locator('label').first().click();
		await primary(page).click();
		await expect(panel(page)).toBeVisible();
		await page.evaluate(() => Promise.allSettled(document.getAnimations().map((animation) => animation.finished)));
		const sheet = await box(panel(page));
		const right = await box(answer(page));
		expect(Math.abs(sheet.x - (right.x + 4))).toBeLessThan(1);
		// The panel is filled, so its text and Continue stand clear of its edges.
		const button = await box(primary(page));
		expect(button.x - sheet.x).toBeCloseTo(16, 0);
		expect(sheet.x + sheet.width - (button.x + button.width)).toBeCloseTo(16, 0);
		// The footer ends at the bottom edge; a panel taller than its room scrolls to Continue.
		expect((await box(page.locator('.foot'))).y + (await box(page.locator('.foot'))).height).toBeLessThanOrEqual(390 + 0.5);
		await primary(page).scrollIntoViewIfNeeded();
		await expect(primary(page)).toBeInViewport({ ratio: 0.99 });
		await expect(page.locator('fieldset label').first()).toBeInViewport();
		await expect(page.getByRole('heading', { level: 1 })).toBeInViewport();
		expect(await pageScrolls(page)).toBe(false);
		expect(await violations(page)).toEqual([]);
	});

	test('the answers, Check and Continue show their whole focus ring', async ({ page }) => {
		await openChoice(page);
		await page.keyboard.press('Tab');
		await page.getByRole('radio').first().focus();
		expect(await cutRing(page), 'an answer').toEqual([]);
		await page.keyboard.press('Space');
		await primary(page).focus();
		expect(await cutRing(page), 'Check').toEqual([]);
		await page.keyboard.press('Enter');
		await expect(primary(page)).toHaveText('Continue');
		await settled(page);
		await primary(page).scrollIntoViewIfNeeded();
		await expect(primary(page)).toBeFocused();
		expect(await cutRing(page), 'Continue').toEqual([]);
	});

	test('dialogs are the centered 560 dialog', async ({ page }) => {
		await openChoice(page);
		await answerRight(page, await onScreen(page));
		await settled(page);
		await page.getByRole('button', { name: 'Quit lesson' }).click();
		const dialog = page.getByRole('dialog', { name: 'Quit this lesson?' });
		await expect(dialog).toBeVisible();
		await page.evaluate(() => Promise.allSettled(document.getAnimations().map((animation) => animation.finished)));
		const sheet = await box(dialog);
		expect(sheet.width).toBe(560);
		expect(Math.abs(sheet.x + sheet.width / 2 - 422)).toBeLessThan(1);
	});

	test('drag-pointers: the code is in the question column and the board centered in the answer column', async ({ page }) => {
		await reach(page, 'boundary-search', 'insert-after-last');
		await settled(page);
		await expect(ask(page).getByLabel('Code')).toBeVisible();
		const board = await box(answer(page).locator('.board'));
		const right = await box(answer(page));
		expect(Math.abs(board.x + board.width / 2 - (right.x + right.width / 2))).toBeLessThan(2);
		await expect(primary(page)).toHaveText('Check');
		expect(await pageScrolls(page)).toBe(false);
		expect(await violations(page)).toEqual([]);
	});

});

// A small landscape phone (iPhone SE with Safari's bars), where a trace's code runs below the fold.
test.describe('landscape 667x320', () => {
	test.use({ viewport: { width: 667, height: 320 } });

	test('step-trace: no footer, and at each step the question column brings the running line beside the step', async ({ page }) => {
		await reach(page, 'boundary-search', 'all-equal-trace');
		await settled(page);
		await expect(page.getByRole('button', { name: 'Check' })).toHaveCount(0);
		// The running line is centered in the question column, or as near as its scroll allows.
		const centered = () =>
			ask(page).evaluate((column) => {
				const line = column.querySelector('[aria-current="step"]')!.getBoundingClientRect();
				const box = column.getBoundingClientRect();
				const off = line.top + line.height / 2 - (box.top + box.height / 2);
				const max = column.scrollHeight - column.clientHeight;
				return Math.abs(off) < 2 || (off > 0 && column.scrollTop >= max - 1) || (off < 0 && column.scrollTop <= 1);
			});
		expect(await ask(page).evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
		await expect.poll(centered).toBe(true);
		// Scroll the column back to the top: the next step centers its line again.
		await ask(page).evaluate((node) => node.scrollTo({ top: 0 }));
		expect(await centered()).toBe(false);
		await page.getByRole('button', { name: /^Index 2,/ }).click();
		await expect(panel(page)).toBeVisible();
		await page.getByRole('button', { name: 'Next step' }).click();
		await expect(page.locator('main').getByText(/^Step 2 of \d+$/)).toBeVisible();
		await expect.poll(centered).toBe(true);
		expect(await pageScrolls(page)).toBe(false);
	});

	test('a long explanation scrolls inside the feedback panel and leaves both columns in sight', async ({ page }) => {
		// The wrong answer with the longest explanation in the deck.
		const [question, wrong] = questions
			.flatMap((one) => one.options.filter((option) => option.id !== one.correct).map((option) => [one, option] as const))
			.sort((a, b) => b[1].explanation.length - a[1].explanation.length)[0]!;
		await reach(page, deck.id, question.id);
		await settled(page);
		await pick(page, optionLabel(question, wrong.id));
		await primary(page).click();
		await expect(panel(page)).toBeVisible();
		await page.evaluate(() => Promise.allSettled(document.getAnimations().map((animation) => animation.finished)));
		await expect(page.getByRole('heading', { level: 1 })).toBeInViewport();
		// One answer stays in sight above the panel, and Continue is reachable by scrolling the panel.
		const top = await box(page.locator('.foot'));
		expect(top.y).toBeGreaterThanOrEqual(58 + 74 - 0.5);
		await primary(page).scrollIntoViewIfNeeded();
		await expect(primary(page)).toBeInViewport({ ratio: 0.99 });
		expect(await pageScrolls(page)).toBe(false);
	});
});

test.describe('landscape 844x390 offline', () => {
	test.use({ viewport: { width: 844, height: 390 } });

	test('the offline box sits 4px under the segments, and both columns 20px under it', async ({ page }) => {
		await openChoice(page);
		const notice = page.locator('.notice').first();
		await expect(async () => {
			await page.context().setOffline(true);
			await page.evaluate(() => window.dispatchEvent(new Event('offline')));
			await expect(notice).toBeVisible({ timeout: 1000 });
		}).toPass();
		await page.evaluate(() => Promise.allSettled(document.getAnimations().map((animation) => animation.finished)));
		const bar = await box(page.getByRole('progressbar', { name: 'Lesson progress' }));
		const frame = await box(notice);
		expect(frame.y - (bar.y + bar.height)).toBeCloseTo(4, 0);
		expect((await box(page.getByRole('heading', { level: 1 }))).y - (frame.y + frame.height)).toBeCloseTo(20, 0);
		expect((await box(page.locator('fieldset label').first())).y - (frame.y + frame.height)).toBeCloseTo(20, 0);
	});
});

test.describe('desktop 1440x900', () => {
	test.use({ viewport: { width: 1440, height: 900 } });

	test('offline, the box sits 16px under the segments and the content 24px under it', async ({ page }) => {
		await openChoice(page);
		const notice = page.locator('.notice').first();
		await expect(async () => {
			await page.context().setOffline(true);
			await page.evaluate(() => window.dispatchEvent(new Event('offline')));
			await expect(notice).toBeVisible({ timeout: 1000 });
		}).toPass();
		await page.evaluate(() => Promise.allSettled(document.getAnimations().map((animation) => animation.finished)));
		const bar = await box(page.getByRole('progressbar', { name: 'Lesson progress' }));
		const frame = await box(notice);
		expect(frame.y - (bar.y + bar.height)).toBeCloseTo(16, 0);
		expect((await box(page.getByRole('heading', { level: 1 }))).y - (frame.y + frame.height)).toBeCloseTo(24, 0);
	});

	test('the top bar starts 40 down, the content at 120, and the footer keeps 24 under Check', async ({ page }) => {
		await openChoice(page);
		const quit = await box(page.getByRole('button', { name: 'Quit lesson' }));
		// The 24px icon sits at y 40 inside its 44px target.
		expect(quit.y + 10).toBeCloseTo(40, 0);
		const heading = await box(page.getByRole('heading', { level: 1 }));
		expect(heading.y).toBeCloseTo(120, 0);
		expect(heading.x).toBeCloseTo(400, 0);
		expect(heading.width).toBeCloseTo(640, 0);
		const check = await box(primary(page));
		expect(900 - (check.y + check.height)).toBeCloseTo(24, 0);
	});

	test('the menu is 232 wide, its right edge on the column', async ({ page }) => {
		await openChoice(page);
		await page.getByRole('button', { name: 'More options' }).click();
		const menu = await box(page.getByRole('menu', { name: 'Question options' }));
		expect(menu.width).toBe(232);
		expect(menu.x + menu.width).toBeCloseTo(1040, 0);
	});
});

test.describe('320 wide', () => {
	test.use({ viewport: { width: 320, height: 640 } });

	// After a step is checked its cells stop taking focus, so a strip wider than the screen takes a
	// tab stop of its own: the keyboard can still scroll it (WCAG 2.1.1, axe scrollable-region-focusable).
	test('a checked strip wider than the screen still scrolls from the keyboard', async ({ page }) => {
		await page.goto('/play/bounded-heaps');
		const question = await onScreen(page, decks.find((candidate) => candidate.id === 'bounded-heaps')!.questions);
		if (!isStepTraceQuestion(question)) throw new Error(`${question.id} is not the step trace this test expects first`);
		const step = question.steps[0]!;
		if (!isCellStep(step)) throw new Error(`${question.id} does not open on a cell step`);
		const scroller = page.locator('main .scroller').first();
		await expect(scroller).not.toHaveAttribute('tabindex');
		await cell(page, step.misses?.[0]?.index ?? (step.correct === 0 ? 1 : step.correct - 1)).click();
		await expect(panel(page)).toBeVisible();
		expect(await scroller.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true);
		await expect(scroller).toHaveAttribute('tabindex', '0');
		expect(await violations(page)).toEqual([]);
	});

	// Pointer tabs stay focusable after Check and already scroll the strip into view, so a checked
	// pointer strip takes no extra, unlabeled tab stop.
	test('a checked pointer strip wider than the screen adds no tab stop of its own', async ({ page }) => {
		await page.goto('/play/boundary-search');
		const question = await onScreen(page, decks.find((candidate) => candidate.id === 'boundary-search')!.questions);
		if (!isDragPointersQuestion(question)) throw new Error(`${question.id} is not the drag question this test expects first`);
		const example = page.getByRole('dialog', { name: 'Worked example' });
		if (await example.isVisible()) await page.keyboard.press('Escape');
		await expect(example).toBeHidden();
		const scroller = page.locator('main .scroller').first();
		const [first] = question.pointers;
		await placePointer(page, first!.name, first!.correct === 0 ? 1 : first!.correct - 1);
		await primary(page).click();
		await expect(panel(page)).toBeVisible();
		expect(await scroller.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true);
		await expect(page.locator('[data-pointer]').first()).toBeVisible();
		await expect(scroller).not.toHaveAttribute('tabindex');
		expect(await violations(page)).toEqual([]);
	});
});

// Played, not opened on the card: Safari kept the scroll position of the answer before, so the heading
// could open under the top bar.
test.describe('desktop 1440x900, played from the first card', () => {
	test.use({ viewport: { width: 1440, height: 900 } });

	test('a card that follows a scrolled answer starts at the top', async ({ page }) => {
		await page.goto(`/play/${deck.id}`);
		for (let question = await onScreen(page, deck.questions); question.id !== questions[0]!.id; question = await onScreen(page, deck.questions)) await answerRight(page, question);
		await settled(page);
		await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
		expect(await page.evaluate(() => window.scrollY)).toBe(0);
	});
});

test.describe('phone 390x844', () => {
	test.use({ viewport: { width: 390, height: 844 } });

	test('a title that fits between the controls is not cut, and gives way only to the offline button', async ({ page }) => {
		await page.goto('/play/arrays-and-strings-checkpoint');
		const title = page.getByRole('banner').getByText('Arrays and strings: checkpoint', { exact: true });
		const cut = () => title.evaluate((node) => node.scrollWidth > node.clientWidth);
		await expect(title).toBeVisible();
		expect(await cut()).toBe(false);
		const close = page.getByRole('button', { name: 'Close the notice' });
		await expect(async () => {
			await page.evaluate(() => window.dispatchEvent(new Event('offline')));
			await expect(close).toBeVisible({ timeout: 1000 });
		}).toPass();
		await close.click();
		const ghost = await box(page.getByRole('button', { name: 'Show the offline notice' }));
		const text = await box(title);
		expect(text.x + text.width).toBeLessThanOrEqual(ghost.x);
	});

	/** Which edges of the scroller around `content` show that it goes on. */
	const fades = (scroller: Locator) =>
		scroller.locator('..').evaluate((wrap) => ({
			before: getComputedStyle(wrap.querySelector('.fade.before')!).opacity,
			after: getComputedStyle(wrap.querySelector('.fade.after')!).opacity
		}));

	test('code wider than the screen fades at the edge it goes on past, until the end of its scroll', async ({ page }) => {
		await reach(page, 'arrays-and-strings-checkpoint', 'checkpoint-reverse-range');
		const code = ask(page).getByLabel('Code');
		expect(await code.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeGreaterThan(40);
		await expect.poll(() => fades(code)).toEqual({ before: '0', after: '1' });
		await code.evaluate((node) => node.scrollTo({ left: 40 }));
		await expect.poll(() => fades(code)).toEqual({ before: '1', after: '1' });
		await code.evaluate((node) => node.scrollTo({ left: node.scrollWidth }));
		await expect.poll(() => fades(code)).toEqual({ before: '1', after: '0' });
	});

	test('a strip whose pointers start off screen shows that it goes on, and one that fits shows nothing', async ({ page }) => {
		test.slow();
		await reach(page, 'one-dimensional-tables-review', 'word-break-drag-review');
		const strip = page.locator('main .scroller');
		await expect.poll(() => fades(strip)).toEqual({ before: '0', after: '1' });
		// Focusing a pointer brings it out from under the fade.
		await page.locator('[data-pointer]').first().focus();
		await expect.poll(() => fades(strip)).toMatchObject({ before: '1' });
		await reach(page, 'boundary-search', 'all-equal-trace');
		await expect.poll(() => strip.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
		await expect.poll(() => fades(strip)).toEqual({ before: '0', after: '0' });
	});

	// Check stays pinned over the bottom of the screen, and the browser's focus scrolling does not count
	// it, so a pointer tab reached by Tab sat hidden under it (WCAG 2.4.11 Focus Not Obscured).
	test('a pointer tab reached by Tab is in sight above the footer', async ({ page, browserName }) => {
		test.skip(browserName === 'webkit', 'WebKit Tab order skips buttons by default');
		await page.goto('/play/boundary-search');
		await onScreen(page, decks.find((candidate) => candidate.id === 'boundary-search')!.questions);
		const tabs = page.locator('[data-pointer]');
		await expect(tabs.first()).toBeVisible();
		for (let step = 0; step < 12; step++) {
			await page.keyboard.press('Tab');
			if (await page.evaluate(() => document.activeElement?.hasAttribute('data-pointer'))) break;
		}
		const focused = page.locator('[data-pointer]:focus');
		await expect(focused).toHaveCount(1);
		const tab = await box(focused);
		const footer = await box(page.locator('footer.footer'));
		expect(tab.y + tab.height).toBeLessThanOrEqual(footer.y);
	});
});
