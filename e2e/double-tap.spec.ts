import { isCellStep, isChoiceQuestion, isStepTraceQuestion } from '../src/lib/content/schema.ts';
import { plainText } from '../src/lib/markdown/render.ts';
import { expect, test, type Locator, type Page } from './fixtures';
import { deck, firstWrongId } from './helpers';
import { cell, current, decks, optionLabel, panel, pick, primary, reach, seenEveryDeck, stepCount } from './learn-helpers';
import { history, seed } from './seed';

// The screen changes under the finger: Continue comes up where Check was, and the next step's answers
// where Next step was. A second tap on the same spot must not press what arrived.

const URL = `/play/${deck.id}`;
const pool = deck.questions.filter(isChoiceQuestion);
const first = pool[0]!;
const followUpLabel = (page: Page) => page.getByText('Follow-up', { exact: true });

/** Two taps on one spot, as fast as a finger makes them. Raw input, so nothing waits for the page. */
async function doubleTap(page: Page, target: Locator) {
	await target.scrollIntoViewIfNeeded();
	const box = (await target.boundingBox())!;
	const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
	const touch = await page.evaluate(() => navigator.maxTouchPoints > 0);
	const tap = () => (touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
	await tap();
	// Short, because a busy machine stretches it: a tap after the pause is a press of its own.
	await page.waitForTimeout(50);
	await tap();
	// Longer than the pause itself, so a press that got through would show by now.
	await page.waitForTimeout(600);
}

test.use({ doubleTapPause: true });

test.beforeEach(async ({ page }) => page.setViewportSize({ width: 390, height: 844 }));

test('a double tap on Check leaves the feedback up, and a later tap on Continue moves on', async ({ page }) => {
	await page.goto(URL);
	expect((await current(page, pool)).id).toBe(first.id);
	await pick(page, optionLabel(first, firstWrongId(first)));
	await doubleTap(page, primary(page));
	await expect(panel(page)).toHaveAccessibleName('Not quite');
	await expect(followUpLabel(page)).toHaveCount(0);
	await expect(primary(page)).toBeFocused();
	await primary(page).click();
	await expect(followUpLabel(page)).toBeVisible();
});

test('a pick alone changes no screen, so Check takes the very next tap', async ({ page }) => {
	await page.goto(URL);
	await current(page, pool);
	const held = await page.evaluate(async () => {
		document.querySelector<HTMLElement>('main input[type="radio"]')!.click();
		for (let frame = 0; frame < 2; frame++) await new Promise(requestAnimationFrame);
		return document.querySelectorAll('.settling').length;
	});
	expect(held).toBe(0);
	await expect(primary(page)).toBeEnabled();
});

test('Enter held down checks the answer and stops there; the next press moves on at once', async ({ page }) => {
	await page.goto(URL);
	expect((await current(page, pool)).id).toBe(first.id);
	await pick(page, optionLabel(first, firstWrongId(first)));
	for (let press = 0; press < 4; press++) await page.keyboard.down('Enter');
	await page.keyboard.up('Enter');
	await expect(panel(page)).toHaveAccessibleName('Not quite');
	await expect(followUpLabel(page)).toHaveCount(0);
	await page.keyboard.press('Enter');
	await expect(followUpLabel(page)).toBeVisible();
});

test('a double tap on Next step opens the next step unanswered', async ({ page }) => {
	const id = 'design-structures';
	const trace = decks.find((candidate) => candidate.id === id)!.questions.find(isStepTraceQuestion)!;
	await seenEveryDeck(page);
	await reach(page, id, trace.id);
	for (const [index, step] of trace.steps.entries()) {
		await expect(stepCount(page)).toHaveText(`Step ${index + 1} of ${trace.steps.length}`);
		await expect(panel(page)).toHaveCount(0);
		if (isCellStep(step)) await cell(page, step.correct).click();
		else await page.getByRole('button', { name: plainText(step.options.find((option) => option.id === step.correct)!.text, 1000), exact: true }).click();
		if (index === trace.steps.length - 1) break;
		await page.waitForTimeout(500);
		await doubleTap(page, page.getByRole('button', { name: 'Next step' }));
	}
});

test('a double tap on the last Continue leaves the result up', async ({ page }) => {
	await seed(page, history(3).slice(0, 1));
	await page.goto('/review');
	const question = await current(page, pool);
	await pick(page, optionLabel(question, question.correct));
	await primary(page).click();
	await page.waitForTimeout(500);
	await doubleTap(page, primary(page));
	await expect(page.getByText('Review complete!', { exact: true })).toBeVisible();
	await expect(page).toHaveURL(/\/review$/);
});
