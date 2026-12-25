import { expect, test, type Locator, type Page } from './fixtures';
import { loadCurriculum } from '../src/lib/content/loadCurriculum.ts';
import { addDays, localDay } from '../src/lib/domain/days.ts';
import { pathNode } from './helpers';
import { answeredWholeDeck, answerWrong, cell, current, deck, decks, firstChoice, onScreen, optionLabel, pick, pointersTaken, primary, reach, seenEveryDeck, settled, tiles, URL } from './learn-helpers';
import { seed } from './seed';

// Every control's hover, pressed and tooltip states, one screen at a time (src/lib/ui/controls.css).
// The desktop project hovers with a mouse. The mobile one cannot hover: nothing may change under a
// resting pointer, or it would stick after a tap, but a press must still show.
test.skip(({ browserName }) => browserName === 'webkit', 'the states are plain CSS, and an iPhone has no pointer to rest');

const curriculum = loadCurriculum('content/curriculum', 'content/decks');
const paths = curriculum.branches.flatMap((branch) => branch.paths);
const ARRAYS = paths.find((path) => path.id === 'arrays-and-strings')!;
const STACK = paths.find((path) => path.id === 'stack-matching')!;

/** Every running transition done, so the colors read are the state's own. */
const still = (page: Page) =>
	page.evaluate(() => Promise.allSettled(document.getAnimations().filter((one) => one instanceof CSSTransition).map((one) => one.finished)));

/**
 * What a state may change: the control's fill, border and text, its underline, and a handle's bar. A
 * fill in the color already behind it is no fill.
 */
const look = (control: Locator) =>
	control.evaluate((node) =>
		[node, ...node.children]
			.map((part) => {
				const style = getComputedStyle(part);
				let behind = part.parentElement;
				while (behind && /, 0\)$/.test(getComputedStyle(behind).backgroundColor)) behind = behind.parentElement;
				const fill = behind && getComputedStyle(behind).backgroundColor === style.backgroundColor ? 'rgba(0, 0, 0, 0)' : style.backgroundColor;
				return [fill, style.borderTopColor, style.color, style.textDecorationThickness].join(' ');
			})
			.join(' | ')
	);

/**
 * How far the control's fill is from the nearest text or icon outside it, in px. Only what the eye
 * sees counts: an icon button's fill is smaller than its target, and content under a sheet or a pinned
 * footer is not beside it. `within` limits the search, for controls that float over the drawn tree.
 */
const clearance = (control: Locator, within: string) =>
	control.evaluate((node, within) => {
		const style = getComputedStyle(node);
		const box = node.getBoundingClientRect();
		const edge = style.backgroundClip === 'content-box' ? parseFloat(style.paddingTop) : 0;
		const fill = { left: box.left + edge, right: box.right - edge, top: box.top + edge, bottom: box.bottom - edge };
		const root = node.closest(within) ?? document.body;
		let nearest = { gap: Infinity, what: '' };
		const measure = (owner: Element, rect: DOMRect, what: string) => {
			if (rect.width < 1 || rect.height < 1 || !owner.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return;
			const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
			if (!top || !(top.contains(owner) || owner.contains(top))) return;
			const dx = Math.max(rect.left - fill.right, fill.left - rect.right, 0);
			const dy = Math.max(rect.top - fill.bottom, fill.top - rect.bottom, 0);
			const gap = Math.hypot(dx, dy);
			if (gap < nearest.gap) nearest = { gap, what };
		};
		const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
		for (let text = walker.nextNode(); text; text = walker.nextNode()) {
			const owner = text.parentElement!;
			if (!text.textContent!.trim() || node.contains(owner) || owner.closest('.visually-hidden')) continue;
			const range = document.createRange();
			range.selectNodeContents(text);
			for (const rect of range.getClientRects()) measure(owner, rect, text.textContent!.trim().slice(0, 40));
		}
		for (const other of root.querySelectorAll('svg, [role="progressbar"]')) {
			if (!node.contains(other) && !other.contains(node)) measure(other, other.getBoundingClientRect(), other.getAttribute('class') ?? other.tagName);
		}
		return nearest;
	}, within);

interface Expected {
	/** Icon-only: a tooltip names the action. */
	tooltip?: boolean;
	/** A handle to drag shows the grab cursor instead of the pointer. */
	cursor?: 'pointer' | 'grab';
	/** The part of the page the 8px are measured in. `null` skips it, for a control joined to its content by design. */
	within?: string | null;
}

/** Presses the control under the pointer, reads it, and lets go without the click that would activate it. */
async function pressedLook(page: Page, control: Locator) {
	const swallow = (on: boolean) =>
		page.evaluate((on) => {
			const state = window as { swallow?: (event: Event) => void };
			state.swallow ??= (event) => {
				event.preventDefault();
				event.stopImmediatePropagation();
			};
			if (on) window.addEventListener('click', state.swallow, true);
			else window.removeEventListener('click', state.swallow, true);
		}, on);
	await page.mouse.down();
	await still(page);
	const pressed = await look(control);
	await swallow(true);
	await page.mouse.up();
	await swallow(false);
	await page.mouse.move(0, 0);
	await still(page);
	return pressed;
}

/** A control answers a resting pointer and a press, each with its own look. */
async function expectStates(page: Page, control: Locator, { tooltip = false, cursor = 'pointer', within = 'dialog, body' }: Expected = {}) {
	await control.scrollIntoViewIfNeeded();
	const name = await control.evaluate((node) => node.getAttribute('aria-label') ?? node.textContent!.trim().slice(0, 40));
	await page.mouse.move(0, 0);
	await still(page);
	const rest = await look(control);
	await control.hover();
	await still(page);
	const hovered = await look(control);
	if (await page.evaluate(() => matchMedia('(hover: hover)').matches)) expect(hovered, `${name}: hover differs from rest`).not.toBe(rest);
	else expect(hovered, `${name}: no hover where the device cannot hover`).toBe(rest);
	await expect(control, `${name}: cursor`).toHaveCSS('cursor', cursor);
	if (tooltip) await expect(control, `${name}: tooltip`).toHaveAttribute('title', /\S/);
	else expect(await control.getAttribute('title'), `${name}: its text already says it`).toBeNull();
	if (within !== null) {
		const { gap, what } = await clearance(control, within);
		expect(gap, `${name}: px from its fill to "${what}"`).toBeGreaterThanOrEqual(7.9);
	}
	const pressed = await pressedLook(page, control);
	expect(pressed, `${name}: pressed differs from hover`).not.toBe(hovered);
	expect(pressed, `${name}: pressed differs from rest`).not.toBe(rest);
	expect(await look(control), `${name}: back to rest`).toBe(rest);
}

/** A control whose state already says it (picked, right, wrong, disabled) does not answer the pointer. */
async function expectNoStates(page: Page, control: Locator) {
	const name = await control.evaluate((node) => node.getAttribute('aria-label') ?? node.textContent!.trim().slice(0, 40));
	await page.mouse.move(0, 0);
	await still(page);
	const rest = await look(control);
	const box = (await control.boundingBox())!;
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await still(page);
	expect(await look(control), `${name}: no hover`).toBe(rest);
	expect(await pressedLook(page, control), `${name}: no press`).toBe(rest);
}

/** The path or branch panel after its camera has stopped. */
async function openNode(page: Page, title: string) {
	const node = pathNode(page, title);
	await expect(node).toHaveAccessibleName(new RegExp(`^${title}, `));
	await node.dispatchEvent('click');
	const panel = page.getByRole('dialog', { name: title });
	await expect(panel).toBeVisible();
	await page.evaluate(() => Promise.allSettled(document.getAnimations().map((animation) => animation.finished)));
	return panel;
}

/** Right answers to a path's drills, which finish it. */
const finished = (pathId: string) =>
	curriculum.drills
		.filter((drill) => drill.pathId === pathId && drill.disposition !== 'retire')
		.map((drill) => {
			const day = addDays(localDay(new Date()), drill.disposition === 'exam' ? -2 : -5);
			return { id: `done-${drill.questionId}`, at: `${day}T12:00:00.000Z`, day, deckId: drill.deckId, questionId: drill.questionId, pickedId: 'seeded', correct: true };
		});

const button = (scope: Page | Locator, name: string | RegExp) => scope.getByRole('button', { name, exact: true });

test('the tree and its panels', async ({ page }) => {
	await seed(page, finished(ARRAYS.id));
	await page.goto('/');
	await expect(pathNode(page, STACK.title)).toHaveAccessibleName(new RegExp(`^${STACK.title}, `));
	await expectStates(page, button(page, 'Search'), { tooltip: true, within: '.bar' });
	await expectStates(page, page.getByRole('link', { name: /^Review/ }), { tooltip: true, within: '.bar' });
	await expectStates(page, button(page, 'Zoom in'), { tooltip: true, within: '.stack' });
	await expectStates(page, button(page, 'Settings'), { tooltip: true, within: '.stack' });
	await expectNoStates(page, button(page, 'Zoom out'));

	const path = await openNode(page, STACK.title);
	const own = { within: '.panel' };
	await expectStates(page, button(path, 'Close'), { tooltip: true, ...own });
	await expectStates(page, path.locator('button.row:not([aria-current])').first(), own);
	await expectNoStates(page, path.locator('button.row[aria-current]'));
	await expectStates(page, button(path, 'I know this'), own);
	await expectStates(page, path.getByRole('link', { name: 'Start' }), own);
	await button(path, 'Close').click();

	const branch = await openNode(page, 'Foundations');
	await expectStates(page, button(branch, 'Close'), { tooltip: true, ...own });
	await expectStates(page, branch.getByRole('link', { name: 'Practice' }), own);
});

test('the search list', async ({ page }) => {
	await page.goto('/');
	await button(page, 'Search').click();
	const list = page.getByRole('dialog', { name: 'Paths and skills' });
	await expectStates(page, button(list, 'Close'), { tooltip: true });
	await expectStates(page, list.locator('button.row').first());
	await expectStates(page, list.locator('a.row:not(.next)').first());
	await expectStates(page, list.locator('a.row.next').first());
	// Longer than the field, so its text runs up to the Clear button.
	await list.getByRole('searchbox').or(list.getByRole('textbox')).first().fill('a');
	await expectStates(page, button(list, 'Clear search'), { tooltip: true });
});

test('Settings, Depth and the flagged questions', async ({ page }) => {
	const flagged = [deck.questions[0]!, deck.questions[1]!];
	await page.addInitScript(
		([entries]) => localStorage.setItem('facet:v1:flags', entries!),
		[
			JSON.stringify(
				flagged.map((question, index) => ({
					id: `flag-${index}`,
					at: '2026-01-01T12:00:00.000Z',
					updatedAt: '2026-01-01T12:00:00.000Z',
					deckId: deck.id,
					questionId: question.id,
					stage: 'question',
					note: 'A note.'
				}))
			)
		]
	);
	await page.goto('/settings');
	const settings = page.getByRole('dialog', { name: 'Settings' });
	await expectStates(page, button(settings, 'Close'), { tooltip: true });
	for (const label of ['Sound effects', 'Check on tap', 'Reduce effects']) await expectStates(page, settings.locator('label', { hasText: label }));
	await expectStates(page, settings.getByRole('button', { name: /^Depth/ }));
	await expectStates(page, button(settings, 'Flagged questions'));
	await expectStates(page, settings.getByRole('link', { name: 'Sign in' }));

	await settings.getByRole('button', { name: /^Depth/ }).click();
	const depth = page.getByRole('dialog', { name: 'Depth' });
	await still(page);
	await expectStates(page, depth.locator('label:not(:has(:checked))').first());
	await expectNoStates(page, depth.locator('label:has(:checked)'));
	await expectStates(page, button(depth, 'Save'));
	await button(depth, 'Save').click();

	await button(settings, 'Flagged questions').click();
	const flags = page.getByRole('dialog', { name: 'Flagged questions' });
	await expectStates(page, button(flags, 'Back'), { tooltip: true });
	const rows = flags.getByRole('listitem').getByRole('button');
	await expect(rows).toHaveCount(2);
	await expectStates(page, rows.first());
	// The divider between two rows is content too.
	const [fill, next] = [(await rows.first().boundingBox())!, (await flags.getByRole('listitem').nth(1).boundingBox())!];
	expect(next.y - (fill.y + fill.height)).toBeGreaterThanOrEqual(7.9);
	await rows.first().click();
	await still(page);
	await expectStates(page, page.getByRole('link', { name: 'Open as GitHub issue' }));
	await expectStates(page, button(page, 'Remove flag'));
});

test('a multiple-choice question, its menu and its follow-up', async ({ page }) => {
	await seenEveryDeck(page);
	await page.goto(URL);
	const question = await firstChoice(page);
	await pointersTaken(page);
	await expectStates(page, button(page, 'Quit lesson'), { tooltip: true });
	await expectStates(page, button(page, 'More options'), { tooltip: true });
	await expectNoStates(page, button(page, 'Check'));
	await expectStates(page, tiles(page).first());

	await button(page, 'More options').click();
	await expectStates(page, page.getByRole('menuitem', { name: 'Review later' }), { within: '[role="menu"]' });
	await expectStates(page, page.getByRole('menuitem', { name: 'Flag this question' }), { within: '[role="menu"]' });
	await page.keyboard.press('Escape');

	const wrong = question.options.find((option) => option.id !== question.correct)!;
	const tile = (id: string) => tiles(page).filter({ hasText: optionLabel(question, id) }).first();
	await pick(page, optionLabel(question, wrong.id));
	await expectNoStates(page, tile(wrong.id));
	await expectStates(page, button(page, 'Check'));
	await button(page, 'Check').click();
	await still(page);
	await expectNoStates(page, tile(wrong.id));
	await expectNoStates(page, tile(question.correct));
	await expectStates(page, button(page, 'Continue'));

	await button(page, 'Continue').click();
	await settled(page);
	await pointersTaken(page);
	const recap = page.locator('summary');
	await expectStates(page, recap);
	// Open, the prompt starts under the fill.
	await recap.click();
	await expectStates(page, recap);
	await button(page, 'Quit lesson').click();
	const quit = page.getByRole('dialog', { name: 'Quit this lesson?' });
	await still(page);
	await expectStates(page, button(quit, 'Continue'));
	await expectStates(page, button(quit, 'Quit'));
});

test('a worked example, cells that answer on tap, and pointers to place', async ({ page }) => {
	await seenEveryDeck(page);
	const joined = { within: null };
	const helped = decks.find((one) => one.questions[1]?.workedExample || one.questions[0]?.workedExample)!;
	await page.goto(`/play/${helped.id}`);
	const example = button(page, 'Walk through a worked example');
	await expect(example).toBeVisible();
	await pointersTaken(page);
	// A link inside a line of text has no fill to keep clear.
	await expectStates(page, example, joined);

	await page.goto('/play/arrays-and-strings-review');
	await onScreen(page, decks.find((one) => one.id === 'arrays-and-strings-review')!.questions);
	await pointersTaken(page);
	await expectStates(page, cell(page, 1), joined);
	await cell(page, 1).click();
	await still(page);
	await expectNoStates(page, cell(page, 1));
	await expectNoStates(page, cell(page, 0));

	await reach(page, 'boundary-search', 'insert-after-last');
	await pointersTaken(page);
	const tab = page.locator('[data-pointer="lo"]');
	// With no pointer picked up, a tap on a cell does nothing, so it does not look like a button.
	await expectNoStates(page, cell(page, 3));
	await expect(cell(page, 3)).toHaveCSS('cursor', 'default');
	await expectStates(page, tab, { cursor: 'grab', within: null });
	await tab.click();
	await expectNoStates(page, tab);
	await expect(tab).toHaveAttribute('aria-pressed', 'true');
	await expectStates(page, cell(page, 3), joined);
});

test('the result of a lesson, with its drawer of misses on a phone', async ({ page }) => {
	// It plays a whole lesson first, to miss enough questions for the drawer.
	test.slow();
	await page.setViewportSize({ width: 390, height: 844 });
	await seenEveryDeck(page);
	await page.goto(URL);
	await answeredWholeDeck(page);
	await page.goto(URL);
	for (let index = 0; index < deck.questions.length; index++) await answerWrong(page, await onScreen(page));
	await expect(button(page, 'Done')).toBeVisible();
	await page.evaluate(() => Promise.allSettled(document.getAnimations().map((animation) => animation.finished)));
	await expectStates(page, button(page, 'Close'), { tooltip: true, within: '.column' });
	await expectStates(page, button(page, 'Done'));
	await expectStates(page, button(page, 'Retry'));
	await expectStates(page, button(page, 'Missed questions'), { tooltip: true, cursor: 'grab', within: null });
});

test('the offline notice and the button that brings it back', async ({ page }) => {
	await seenEveryDeck(page);
	await page.goto(URL);
	await expect(primary(page).or(tiles(page).first()).first()).toBeVisible();
	await page.context().setOffline(true);
	await page.evaluate(() => window.dispatchEvent(new Event('offline')));
	const close = button(page, 'Close the notice');
	await expectStates(page, close, { tooltip: true });
	await close.click();
	await expectStates(page, button(page, 'Show the offline notice'), { tooltip: true });
	await expectStates(page, button(page, 'More options'), { tooltip: true });
});
