import { expect, test, type Page } from '@playwright/test';
import { createAccount, serverState, signIn } from './account';
import { deck } from './helpers';
import { answerRight, onScreen, violations } from './learn-helpers';

// 'Review later' in the lesson menu saves the question for the next Review session (#213). The deck
// has no worked examples, so nothing opens over its first card, which is its first question.

const URL = `/play/${deck.id}`;
const first = deck.questions[0]!;
const SAVES_KEY = 'facet:v1:saves';

const more = (page: Page) => page.getByRole('button', { name: 'More options' });
const menu = (page: Page) => page.getByRole('menu', { name: 'Question options' });

async function openLesson(page: Page) {
	await page.goto(URL);
	await expect(page.locator('fieldset').first()).toBeVisible();
}

async function saveFromMenu(page: Page) {
	await more(page).click();
	await menu(page).getByRole('menuitem', { name: 'Review later' }).click();
	await expect(menu(page).getByRole('menuitem', { name: 'Added to Review' })).toBeVisible();
	await expect(menu(page)).toHaveCount(0, { timeout: 3000 });
}

/** The home header's Review control: a link with the due count, or a disabled button when nothing is due. */
async function expectDue(page: Page, count: number) {
	await page.goto('/');
	await expect(page.getByRole('button', { name: /^Foundations, / })).toBeVisible();
	if (count === 0) {
		await expect(page.getByRole('button', { name: 'Review, nothing due' })).toBeDisabled();
		await expect(page.getByRole('link', { name: /^Review, / })).toHaveCount(0);
	} else await expect(page.getByRole('link', { name: `Review, ${count} due` })).toBeVisible();
	expect(await violations(page)).toEqual([]);
}

/** Starts Review from the home header and answers its one question right. */
async function answerInReview(page: Page) {
	await page.getByRole('link', { name: 'Review, 1 due' }).click();
	await answerReview(page);
}

/** On /review, answers its one question, the saved one, right. */
async function answerReview(page: Page) {
	await expect(page).toHaveURL('/review');
	const question = await onScreen(page, deck.questions);
	expect(question.id).toBe(first.id);
	await answerRight(page, question);
	await expect(page.getByRole('heading', { name: /right the first time$/ })).toBeVisible();
}

const storedSaves = (page: Page) =>
	page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '[]') as { questionId: string; removed?: true }[], SAVES_KEY);

test('saving from the lesson menu adds the question to Review, and the item then reads Remove from Review', async ({ page }) => {
	await expectDue(page, 0);
	await openLesson(page);
	await saveFromMenu(page);
	await expect(more(page)).toBeFocused();

	await more(page).click();
	await expect(menu(page).getByRole('menuitem')).toHaveText(['Remove from Review', 'Flag this question']);
	expect(await violations(page)).toEqual([]);
	await page.keyboard.press('Escape');

	// Saved in storage, so a reload keeps it.
	await page.reload();
	await expect(page.locator('fieldset').first()).toBeVisible();
	await more(page).click();
	await expect(menu(page).getByRole('menuitem', { name: 'Remove from Review' })).toBeVisible();

	// The Review count includes it.
	await expectDue(page, 1);
});

test('answering the saved question in Review clears the save', async ({ page }) => {
	await openLesson(page);
	await saveFromMenu(page);
	await expectDue(page, 1);
	await answerInReview(page);

	expect(await storedSaves(page)).toEqual([expect.objectContaining({ questionId: first.id, removed: true })]);
	// Answered right today, so it is not due again today either.
	await expectDue(page, 0);
});

test('Remove from Review confirms inside the menu and takes the question out of Review', async ({ page }) => {
	await openLesson(page);
	await saveFromMenu(page);

	await more(page).click();
	await menu(page).getByRole('menuitem', { name: 'Remove from Review' }).click();
	await expect(menu(page).getByRole('menuitem', { name: 'Removed from Review' })).toBeVisible();
	await expect(menu(page)).toHaveCount(0, { timeout: 3000 });
	await expect(more(page)).toBeFocused();

	await more(page).click();
	await expect(menu(page).getByRole('menuitem', { name: 'Review later' })).toBeVisible();
	await expectDue(page, 0);
});

test('a save reaches Review on another device, and its clearing comes back', async ({ browser, page, request, baseURL }) => {
	const account = await createAccount(request);
	await signIn(page.context(), account, baseURL!);

	// Device A saves the question. The page syncs in the background shortly after.
	await openLesson(page);
	await saveFromMenu(page);
	await expect.poll(async () => (await serverState(request, account, baseURL!)).saves).toEqual([
		expect.objectContaining({ questionId: first.id })
	]);

	// Device B: a fresh browser opened straight on Review. The sitting waits for the first sync, so
	// it holds the question saved on device A instead of finding nothing and going home.
	const other = await browser.newContext({ baseURL });
	await signIn(other, account, baseURL!);
	const phone = await other.newPage();
	await phone.goto('/review');
	await answerReview(phone);
	await expectDue(phone, 0);
	await expect.poll(async () => (await serverState(request, account, baseURL!)).saves).toEqual([
		expect.objectContaining({ questionId: first.id, removed: true })
	]);
	await other.close();

	// Device A picks up the clearing on its next sync: the save is gone from Review there too.
	await page.goto('/settings');
	await expect(page.getByText(account.email)).toBeVisible();
	await expect.poll(async () => (await storedSaves(page)).filter((save) => !save.removed)).toEqual([]);
	await expectDue(page, 0);
});
