import { expect, test, type Page } from './fixtures';
import { PREFERENCES_KEY } from '../src/lib/preferences/preferences.ts';
import { isChoiceQuestion } from '../src/lib/content/schema.ts';
import { cellQuestions, cellsDeck, deck, decks, optionLabel, panel, pick, primary, tiles, violations } from './learn-helpers.ts';
import { forgetAnswers, seed } from './seed.ts';

// Check on tap and the first-time hints (#214).

const PICK = 'Pick one, then Check';
const PLACE = 'Place each pointer, then Check';
const TAP = 'Tap an answer to check it';
const WHY = 'A follow-up checks why';

const CHOICE = 'equal-probe-update';
const DRAG = 'keep-passing-probe';

const hint = (page: Page, text: string) => page.getByText(text, { exact: true });
const footer = (page: Page) => page.getByRole('contentinfo');
const cellButton = (page: Page, index: number) => page.getByRole('button', { name: new RegExp(`^Index ${index},`) });
const saved = (page: Page) =>
	page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{}') as { hintsSeen?: string[] }, PREFERENCES_KEY);

/** Saved before the app loads, once, so a reload keeps what the app later writes. */
async function preferences(page: Page, value: object) {
	await page.addInitScript(
		([key, json]) => {
			if (!localStorage.getItem(key)) localStorage.setItem(key, json);
		},
		[PREFERENCES_KEY, JSON.stringify(value)] as const
	);
}

/**
 * Every deck's first question answered, and every `boundary-search` question but one, so that
 * deck's lesson opens on `questionId` (a deck plays its unanswered questions first).
 */
async function leadWith(page: Page, questionId: string) {
	const old = (deckId: string, id: string) => ({
		id: `seen-${deckId}-${id}`,
		at: '2026-01-01T12:00:00.000Z',
		day: '2026-01-01',
		deckId,
		questionId: id,
		pickedId: 'seen',
		correct: true
	});
	await seed(page, [
		...decks.map((candidate) => old(candidate.id, candidate.questions[0]!.id)),
		...deck.questions.filter((question) => question.id !== questionId).map((question) => old(deck.id, question.id))
	]);
}

const lessonUrl = `/play/${deck.id}`;

test.describe('Check on tap off', () => {
	test('a multiple-choice question has a footer with Check and the hint above it, once', async ({ page }) => {
		await leadWith(page, CHOICE);
		await page.goto(lessonUrl);
		await expect(tiles(page).first()).toBeVisible();
		await expect(footer(page)).toBeVisible();
		await expect(primary(page)).toHaveText('Check');
		await expect(hint(page, PICK)).toBeVisible();
		await expect(hint(page, TAP)).toHaveCount(0);
		expect(await violations(page)).toEqual([]);

		// A pick keeps the hint; Check hides it for good.
		await page.getByRole('radio').first().check();
		await expect(hint(page, PICK)).toBeVisible();
		await primary(page).click();
		await expect(hint(page, PICK)).toHaveCount(0);
		expect((await saved(page)).hintsSeen).toContain('pickThenCheck');

		// A new lesson on this device does not show it again.
		await page.goto(lessonUrl);
		await expect(footer(page)).toBeVisible();
		await expect(hint(page, PICK)).toHaveCount(0);
	});

	test('drag-pointers waits for Check and shows its own hint, once', async ({ page }) => {
		// A learner who already saw the multiple-choice hint still sees the drag one.
		await preferences(page, { hintsSeen: ['pickThenCheck'] });
		await leadWith(page, DRAG);
		await page.goto(lessonUrl);
		await expect(page.locator('[data-pointer]').first()).toBeVisible();
		await expect(footer(page)).toBeVisible();
		await expect(hint(page, PLACE)).toBeVisible();
		await expect(hint(page, PICK)).toHaveCount(0);
		expect(await violations(page)).toEqual([]);
		expect((await saved(page)).hintsSeen).toContain('placeThenCheck');

		await page.goto(lessonUrl);
		await expect(page.locator('[data-pointer]').first()).toBeVisible();
		await expect(footer(page)).toBeVisible();
		await expect(hint(page, PLACE)).toHaveCount(0);
	});

	test('a tap-cell question has no footer and shows the tap hint, once', async ({ page }) => {
		await leadWith(page, CHOICE);
		await page.goto(`/play/${cellsDeck.id}`);
		await expect(cellButton(page, 0)).toBeVisible();
		await expect(footer(page)).toHaveCount(0);
		await expect(page.getByRole('button', { name: 'Check' })).toHaveCount(0);
		await expect(hint(page, TAP)).toBeVisible();
		await expect(hint(page, PICK)).toHaveCount(0);
		expect(await violations(page)).toEqual([]);
		await cellButton(page, 0).click();
		await expect(panel(page)).toBeVisible();
		await expect(hint(page, TAP)).toHaveCount(0);
		expect((await saved(page)).hintsSeen).toContain('tapToCheck');
		await page.reload();
		await expect(cellButton(page, 0)).toBeVisible();
		await expect(footer(page)).toHaveCount(0);
		await expect(hint(page, TAP)).toHaveCount(0);
	});

	test('a device that saved a hint as seen never shows it', async ({ page }) => {
		await preferences(page, { hintsSeen: ['pickThenCheck'] });
		await leadWith(page, CHOICE);
		await page.goto(lessonUrl);
		await expect(footer(page)).toBeVisible();
		await expect(hint(page, PICK)).toHaveCount(0);
	});
});

test.describe('Check on tap on', () => {
	test.beforeEach(async ({ page }) => {
		await preferences(page, { checkOnTap: true });
	});

	test('a multiple-choice tap answers at once: no footer, the panel rises, the tap hint shows once', async ({ page }) => {
		await leadWith(page, CHOICE);
		await page.goto(lessonUrl);
		await expect(tiles(page).first()).toBeVisible();
		await expect(footer(page)).toHaveCount(0);
		await expect(page.getByRole('button', { name: 'Check' })).toHaveCount(0);
		await expect(hint(page, TAP)).toBeVisible();
		await expect(hint(page, PICK)).toHaveCount(0);
		expect(await violations(page)).toEqual([]);
		await tiles(page).first().click();
		await expect(panel(page)).toBeVisible();
		await expect(hint(page, TAP)).toHaveCount(0);
		await forgetAnswers(page);
		await page.goto(lessonUrl);
		await expect(tiles(page).first()).toBeVisible();
		await expect(footer(page)).toHaveCount(0);
		await expect(hint(page, TAP)).toHaveCount(0);
	});

	test('drag-pointers still waits for Check', async ({ page }) => {
		await leadWith(page, DRAG);
		await page.goto(lessonUrl);
		await expect(page.locator('[data-pointer]').first()).toBeVisible();
		await expect(footer(page)).toBeVisible();
		await expect(primary(page)).toHaveText('Check');
		await expect(hint(page, PLACE)).toBeVisible();
		await expect(hint(page, TAP)).toHaveCount(0);
	});
});

test.describe('the follow-up hint', () => {
	const question = deck.questions.find((candidate) => candidate.id === CHOICE)!;
	if (!isChoiceQuestion(question)) throw new Error(`${CHOICE} is not multiple choice`);
	const wrong = question.options.find((option) => option.id !== question.correct)!;

	test('shows in the Not quite panel after the first wrong pick, and never after', async ({ page }) => {
		await preferences(page, { hintsSeen: ['pickThenCheck'] });
		await leadWith(page, CHOICE);
		await page.goto(lessonUrl);
		await pick(page, optionLabel(question, wrong.id));
		await primary(page).click();
		await expect(panel(page)).toHaveAccessibleName('Not quite');
		await expect(panel(page).getByText(WHY, { exact: true })).toBeVisible();
		expect(await violations(page)).toEqual([]);
		expect((await saved(page)).hintsSeen).toContain('followUpChecksWhy');

		await forgetAnswers(page);
		await page.goto(lessonUrl);
		await pick(page, optionLabel(question, wrong.id));
		await primary(page).click();
		await expect(panel(page)).toHaveAccessibleName('Not quite');
		await expect(hint(page, WHY)).toHaveCount(0);
	});

	test('shows with Check on tap on, too', async ({ page }) => {
		await preferences(page, { checkOnTap: true });
		await leadWith(page, CHOICE);
		await page.goto(lessonUrl);
		await page.getByRole('button', { name: optionLabel(question, wrong.id), exact: true }).click();
		await expect(panel(page)).toHaveAccessibleName('Not quite');
		await expect(panel(page).getByText(WHY, { exact: true })).toBeVisible();
	});

	test('does not show after a right answer or a missed cell', async ({ page }) => {
		await preferences(page, { hintsSeen: ['pickThenCheck'] });
		await leadWith(page, CHOICE);
		await page.goto(lessonUrl);
		await pick(page, optionLabel(question, question.correct));
		await primary(page).click();
		await expect(panel(page)).toHaveAccessibleName('Correct');
		await expect(hint(page, WHY)).toHaveCount(0);

		await page.goto(`/play/${cellsDeck.id}`);
		const miss = cellQuestions[1]!;
		await cellButton(page, miss.misses[0]!.index).click();
		await expect(panel(page)).toHaveAccessibleName('Not quite');
		await expect(hint(page, WHY)).toHaveCount(0);
	});
});
