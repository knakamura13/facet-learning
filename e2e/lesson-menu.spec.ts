import { expect, test } from './fixtures';
import { URL, seenEveryDeck, violations } from './learn-helpers.ts';

// The lesson's '...' menu and flag sheet on /play/<deck> (#212).

test.beforeEach(async ({ page }) => {
	await seenEveryDeck(page);
	await page.goto(URL);
	await expect(page.locator('fieldset').first()).toBeVisible();
});

const more = (page: import('@playwright/test').Page) => page.getByRole('button', { name: 'More options' });
const menu = (page: import('@playwright/test').Page) => page.getByRole('menu', { name: 'Question options' });
const sheet = (page: import('@playwright/test').Page) => page.getByRole('dialog', { name: 'Flag this question' });

test('the menu opens under the button with its two items, and is axe clean', async ({ page }) => {
	await more(page).click();
	await expect(menu(page)).toBeVisible();
	await expect(menu(page).getByRole('menuitem')).toHaveText(['Review later', 'Flag this question']);
	await expect(more(page)).toHaveAttribute('aria-expanded', 'true');
	expect(await violations(page)).toEqual([]);

	const button = (await more(page).boundingBox())!;
	const box = (await menu(page).boundingBox())!;
	expect(box.y).toBeGreaterThanOrEqual(button.y + button.height);
	// Right-aligned with the button, so on desktop it sits at the 640 column's right edge.
	expect(Math.abs(box.x + box.width - (button.x + button.width))).toBeLessThanOrEqual(12);
});

test('the button has a 44px tap area', async ({ page }) => {
	const box = (await more(page).boundingBox())!;
	expect(box.width).toBeGreaterThanOrEqual(44);
	expect(box.height).toBeGreaterThanOrEqual(44);
});

test('flagging with a note saves it, and the item then reads Edit flag with the note kept', async ({ page }) => {
	await more(page).click();
	await menu(page).getByRole('menuitem', { name: 'Flag this question' }).click();
	await expect(menu(page)).toHaveCount(0);
	await expect(sheet(page)).toBeVisible();
	await expect(sheet(page).getByText('What looks wrong? (optional)')).toBeVisible();
	expect(await violations(page)).toEqual([]);

	await sheet(page).getByRole('textbox', { name: /What looks wrong/ }).fill('The second option is also correct.');
	await sheet(page).getByRole('button', { name: 'Save' }).click();
	await expect(sheet(page)).toBeHidden();
	await expect(more(page)).toBeFocused();

	await more(page).click();
	await expect(menu(page).getByRole('menuitem')).toHaveText(['Review later', 'Edit flag']);
	await expect(menu(page).getByRole('menuitem', { name: 'Flag this question' })).toHaveCount(0);
	await menu(page).getByRole('menuitem', { name: 'Edit flag' }).click();
	await expect(sheet(page).getByRole('textbox', { name: /What looks wrong/ })).toHaveValue('The second option is also correct.');
	expect(await violations(page)).toEqual([]);

	// Editing replaces the note; the menu still reads Edit flag after a reload.
	await sheet(page).getByRole('textbox', { name: /What looks wrong/ }).fill('Wrong explanation.');
	await sheet(page).getByRole('button', { name: 'Save' }).click();
	await page.reload();
	await expect(page.locator('fieldset').first()).toBeVisible();
	await more(page).click();
	await menu(page).getByRole('menuitem', { name: 'Edit flag' }).click();
	await expect(sheet(page).getByRole('textbox', { name: /What looks wrong/ })).toHaveValue('Wrong explanation.');
});

test('Cancel leaves the question unflagged', async ({ page }) => {
	await more(page).click();
	await menu(page).getByRole('menuitem', { name: 'Flag this question' }).click();
	await sheet(page).getByRole('textbox', { name: /What looks wrong/ }).fill('never saved');
	await sheet(page).getByRole('button', { name: 'Cancel' }).click();
	await expect(sheet(page)).toBeHidden();
	await more(page).click();
	await expect(menu(page).getByRole('menuitem', { name: 'Flag this question' })).toBeVisible();
});

test('selecting text in the note and letting go outside the sheet keeps it open, and a click there still closes it', async ({ page, isMobile }) => {
	test.skip(isMobile, 'a mouse on the centered dialog');
	await more(page).click();
	await menu(page).getByRole('menuitem', { name: 'Flag this question' }).click();
	const note = sheet(page).getByRole('textbox', { name: /What looks wrong/ });
	await note.fill('Both options look right.');
	await page.evaluate(() => Promise.allSettled(document.getAnimations().map((animation) => animation.finished)));
	const field = (await note.boundingBox())!;
	const dialog = (await sheet(page).boundingBox())!;
	await page.mouse.move(field.x + 120, field.y + 20);
	await page.mouse.down();
	await page.mouse.move(dialog.x - 40, field.y + 20, { steps: 5 });
	await page.mouse.up();
	// Not its visibility: a sheet on its way out still shows for a moment.
	await expect(sheet(page)).toHaveAttribute('open');
	await expect(note).toHaveValue('Both options look right.');
	await page.mouse.click(dialog.x - 40, field.y + 20);
	await expect(sheet(page)).toBeHidden();
});

test('typing in the note does not pick answers', async ({ page }) => {
	await more(page).click();
	await menu(page).getByRole('menuitem', { name: 'Flag this question' }).click();
	await sheet(page).getByRole('textbox', { name: /What looks wrong/ }).fill('1 2 3');
	await sheet(page).getByRole('button', { name: 'Cancel' }).click();
	await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);
});

test('Review later confirms inside the menu, then closes', async ({ page }) => {
	await more(page).click();
	await menu(page).getByRole('menuitem', { name: 'Review later' }).click();
	await expect(menu(page).getByRole('menuitem', { name: 'Added to Review' })).toBeVisible();
	await expect(menu(page)).toHaveCount(0, { timeout: 3000 });
	await expect(more(page)).toBeFocused();
});

test('keyboard: Enter opens, arrows move, Escape closes and returns focus to the button', async ({ page }) => {
	await more(page).focus();
	await page.keyboard.press('Enter');
	await expect(menu(page).getByRole('menuitem', { name: 'Review later' })).toBeFocused();
	await page.keyboard.press('ArrowDown');
	await expect(menu(page).getByRole('menuitem', { name: 'Flag this question' })).toBeFocused();
	await page.keyboard.press('ArrowDown');
	await expect(menu(page).getByRole('menuitem', { name: 'Review later' })).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(menu(page)).toHaveCount(0);
	await expect(more(page)).toBeFocused();

	// The sheet closes on Escape too, and focus returns to the button.
	await page.keyboard.press('Enter');
	await page.keyboard.press('ArrowDown');
	await page.keyboard.press('Enter');
	await expect(sheet(page)).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(sheet(page)).toBeHidden();
	await expect(more(page)).toBeFocused();
});

test('a tap outside the menu closes it', async ({ page }) => {
	await more(page).click();
	await page.locator('main').click({ position: { x: 2, y: 2 } });
	await expect(menu(page)).toHaveCount(0);
});

test.describe('touch', () => {
	test.use({ hasTouch: true });

	test('tapping opens the menu and the flag sheet', async ({ page }) => {
		await more(page).tap();
		await expect(menu(page)).toBeVisible();
		await menu(page).getByRole('menuitem', { name: 'Flag this question' }).tap();
		await expect(sheet(page)).toBeVisible();
		await sheet(page).getByRole('button', { name: 'Cancel' }).tap();
		await expect(sheet(page)).toBeHidden();
	});
});
