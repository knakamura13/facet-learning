import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from './fixtures';
import { loadCurriculum } from '../src/lib/content/loadCurriculum.ts';
import { plainText } from '../src/lib/markdown/render.ts';
import { isChoiceQuestion } from '../src/lib/content/schema.ts';
import { createAccount, serverState, signIn } from './account';
import { cutRing, deck } from './helpers';
import {
	URL as LESSON_URL,
	current,
	deck as flagDeck,
	firstChoice,
	onScreen,
	optionLabel,
	panel,
	pick,
	primary,
	seenEveryDeck,
	violations
} from './learn-helpers';
import { history, seed } from './seed';

// Settings (UI build 19, #221): the view, its switches, the Depth row and sheet, the Flagged questions
// list and sheet, and the Account row. The Offline card is #222's; it is checked here in place.

const DECK_URL = `/play/${deck.id}`;
const choices = deck.questions.filter(isChoiceQuestion);
const curriculum = loadCurriculum('content/curriculum', 'content/decks');

const SCREENS = [
	{ name: 'phone', width: 390, height: 844, view: 'fullscreen' },
	{ name: 'landscape', width: 844, height: 390, view: 'drawer' },
	{ name: 'desktop', width: 1440, height: 900, view: 'drawer' }
] as const;

async function expectNoViolations(page: Page) {
	await page.evaluate(() => Promise.allSettled(document.getAnimations().map((animation) => animation.finished)));
	const results = await new AxeBuilder({ page }).analyze();
	expect(
		results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((n) => n.target).join(', ')}`)
	).toEqual([]);
}

/** The browser goes offline: the real switch, plus the event, which not every engine fires. */
async function goOffline(page: Page) {
	await page.context().setOffline(true);
	await page.evaluate(() => window.dispatchEvent(new Event('offline')));
}

async function goOnline(page: Page) {
	await page.context().setOffline(false);
	await page.evaluate(() => window.dispatchEvent(new Event('online')));
}

/** A device that can vibrate: Chromium on Android has it, WebKit never does. */
async function withVibration(page: Page) {
	await page.addInitScript(() => {
		navigator.vibrate = () => true;
	});
}

async function size(page: Page, screen: (typeof SCREENS)[number]) {
	await page.setViewportSize({ width: screen.width, height: screen.height });
}

async function openSettings(page: Page, screen?: (typeof SCREENS)[number]) {
	if (screen) await size(page, screen);
	await page.goto('/settings');
	await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
	if (screen) await expect(page.locator('html')).toHaveAttribute('data-view', screen.view);
	// The view's own dialog, whatever it is titled: its name follows the nested view (Depth, Flagged questions).
	return drawer(page);
}

/** The Settings view's dialog. A sheet opened over it is another dialog. */
const drawer = (page: Page) => page.locator('dialog:not(.sheet)');

/** One flag on a question the curriculum maps to a path, saved the way the lesson saves it. */
const flagged = curriculum.drills.find((drill) => drill.deckId === flagDeck.id && drill.disposition !== 'retire')!;
const flaggedQuestion = flagDeck.questions.find((question) => question.id === flagged.questionId)!;
const flaggedTitle = flaggedQuestion.heading ?? plainText(flaggedQuestion.prompt, 90);
const flaggedPath = curriculum.branches.flatMap((branch) => branch.paths).find((path) => path.id === flagged.pathId)!;
const NOTE = 'The explanation overclaims.';

async function seedFlag(page: Page) {
	const flag = {
		id: `${flagDeck.id}/${flagged.questionId}/question`,
		at: '2026-11-20T12:00:00.000Z',
		deckId: flagDeck.id,
		questionId: flagged.questionId,
		stage: 'question',
		note: NOTE
	};
	await page.addInitScript(
		([key, value]) => {
			if (!localStorage.getItem(key)) localStorage.setItem(key, value);
		},
		['facet:v1:flags', JSON.stringify([flag])] as const
	);
}

test.describe('settings view', () => {
	for (const screen of SCREENS) {
		test(`${screen.name} (${screen.width}x${screen.height}): rows, layout and axe, signed out`, async ({ page }) => {
			await withVibration(page);
			const dialog = await openSettings(page, screen);
			// A full-screen view on the phone, the 400px right drawer elsewhere.
			const box = (await dialog.boundingBox())!;
			expect(box.width).toBe(screen.view === 'drawer' ? 400 : screen.width);
			expect(box.height).toBe(screen.height);

			for (const name of ['Sound effects', 'Haptics', 'Check on tap', 'Single-key shortcuts', 'Reduce effects']) {
				await expect(dialog.getByRole('switch', { name })).toBeVisible();
			}
			// Appearance is gone.
			await expect(dialog.getByText('Appearance')).toHaveCount(0);
			await expect(dialog.getByRole('radio')).toHaveCount(0);
			await expect(dialog.getByRole('button', { name: /^Depth/ })).toContainText('Interview');
			await expect(dialog.getByRole('button', { name: 'Flagged questions' })).toBeVisible();
			await expect(dialog.getByText('Progress is on this device only', { exact: true })).toBeVisible();
			await expect(dialog.getByRole('link', { name: 'Sign in', exact: true })).toHaveAttribute('href', '/api/auth/google');
			// No sync status line.
			await expect(dialog.getByText(/Synced|Syncing|Waiting to reconnect|Sync failed/)).toHaveCount(0);
			await expectNoViolations(page);
		});

		test(`${screen.name}: signed in shows the email with Sign out, and axe is clean`, async ({ page, request, baseURL }) => {
			const account = await createAccount(request);
			await signIn(page.context(), account, baseURL!);
			const dialog = await openSettings(page, screen);
			await expect(dialog.getByText(account.email, { exact: true })).toBeVisible();
			await expect(dialog.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
			await expect(dialog.getByRole('link', { name: 'Sign in' })).toHaveCount(0);
			await expect(dialog.getByText(/Synced|Syncing|Waiting to reconnect|Sync failed/)).toHaveCount(0);
			await expectNoViolations(page);
		});

		test(`${screen.name}: offline puts the Offline card first, and axe is clean`, async ({ page }) => {
			const dialog = await openSettings(page, screen);
			await expect(dialog.getByRole('heading', { name: 'Offline', level: 3 })).toHaveCount(0);
			// The offline event is heard only after hydration.
			await expect(async () => {
				await goOffline(page);
				await expect(dialog.getByRole('heading', { name: 'Offline', level: 3 })).toBeVisible({ timeout: 1000 });
			}).toPass();
			const card = dialog.getByRole('region', { name: 'Offline' });
			await expect(card).toContainText('Answers are saved on this device and sync when you reconnect.');
			// The first row: nothing in the settings column comes before it.
			expect(await dialog.locator('.settings > section').first().getAttribute('aria-labelledby')).toBe('offline-heading');
			// Sign in leaves the app, which offline would end on the browser's error page.
			const signInLink = dialog.getByRole('link', { name: 'Sign in', exact: true });
			await expect(signInLink).toBeDisabled();
			await expect(signInLink).not.toHaveAttribute('href');
			await expectNoViolations(page);
			await goOnline(page);
			await expect(card).toHaveCount(0);
			await expect(signInLink).toBeEnabled();
			await expect(signInLink).toHaveAttribute('href', '/api/auth/google');
		});

		test(`${screen.name}: the Flagged questions list and the flag sheet pass axe`, async ({ page }) => {
			await seedFlag(page);
			const dialog = await openSettings(page, screen);
			await dialog.getByRole('button', { name: 'Flagged questions' }).click();
			await expect(dialog.getByRole('heading', { name: 'Flagged questions', level: 2 })).toBeVisible();
			await expect(dialog.getByText(flaggedTitle, { exact: true })).toBeVisible();
			await expectNoViolations(page);
			await dialog.getByRole('button', { name: new RegExp(flaggedTitle.slice(0, 20)) }).click();
			await expect(page.getByRole('dialog', { name: flaggedTitle })).toBeVisible();
			await expectNoViolations(page);
		});

		test(`${screen.name}: the Depth ${screen.view === 'fullscreen' ? 'sheet' : 'view'} passes axe`, async ({ page }) => {
			const dialog = await openSettings(page, screen);
			await dialog.getByRole('button', { name: /^Depth/ }).click();
			const depth = screen.view === 'fullscreen' ? page.getByRole('dialog', { name: 'Depth' }) : dialog;
			await expect(depth.getByRole('radio', { name: /Interview/ })).toBeChecked();
			await expect(depth.getByRole('radio', { name: /Deeper fundamentals/ })).not.toBeChecked();
			await expectNoViolations(page);
		});
	}

	test('Close leaves, back to the home', async ({ page }) => {
		const dialog = await openSettings(page);
		await dialog.getByRole('button', { name: 'Close' }).click();
		await expect(page).toHaveURL('/');
	});

	for (const screen of SCREENS) {
		test(`${screen.name}: every focused control shows its whole ring`, async ({ page }) => {
			await seedFlag(page);
			const dialog = await openSettings(page, screen);
			// A key press first: the ring shows only for the keyboard.
			await page.keyboard.press('Tab');
			for (const name of [/^Depth/, /^Flagged questions/]) {
				await dialog.getByRole('button', { name }).focus();
				expect(await cutRing(page), String(name)).toEqual([]);
			}
			await page.keyboard.press('Enter');
			await dialog.getByRole('button', { name: new RegExp(flaggedTitle.slice(0, 20)) }).focus();
			expect(await cutRing(page), 'the only flagged question').toEqual([]);
			if (screen.view === 'fullscreen') return;
			await dialog.getByRole('button', { name: 'Back' }).press('Enter');
			await dialog.getByRole('button', { name: /^Depth/ }).press('Enter');
			for (const control of [dialog.getByRole('radio', { name: /Interview/ }), dialog.getByRole('button', { name: 'Save' })]) {
				await control.focus();
				expect(await cutRing(page), 'Depth').toEqual([]);
			}
		});

		test(`${screen.name}: Escape in a nested view goes back to Settings, every time`, async ({ page }) => {
			await seedFlag(page);
			const dialog = await openSettings(page, screen);
			const heading = dialog.getByRole('heading', { name: 'Settings', level: 2 });
			// Chrome closes a dialog that refuses too many close requests, so once is not enough to check.
			for (let round = 0; round < 4; round++) {
				await dialog.getByRole('button', { name: 'Flagged questions' }).click();
				await expect(dialog.getByRole('heading', { name: 'Flagged questions', level: 2 })).toBeVisible();
				await page.keyboard.press('Escape');
				await expect(heading).toBeVisible();
			}
			// A flag's sheet answers its own Escape, back to the list.
			await dialog.getByRole('button', { name: 'Flagged questions' }).click();
			await dialog.getByRole('button', { name: new RegExp(flaggedTitle.slice(0, 20)) }).click();
			await page.keyboard.press('Escape');
			await expect(page.getByRole('dialog', { name: flaggedTitle })).toBeHidden();
			await expect(dialog.getByRole('heading', { name: 'Flagged questions', level: 2 })).toBeVisible();
			await page.keyboard.press('Escape');
			await expect(heading).toBeVisible();
			await expect(page).toHaveURL('/settings');
			// From Settings itself, it leaves.
			await page.keyboard.press('Escape');
			await expect(page).toHaveURL('/');
		});
	}
});

test.describe('preferences', () => {
	test('switches persist on this device', async ({ page }) => {
		await withVibration(page);
		const dialog = await openSettings(page);
		const names = ['Sound effects', 'Haptics', 'Check on tap'];
		for (const name of names) await dialog.getByRole('switch', { name }).click();
		await dialog.getByRole('switch', { name: 'Single-key shortcuts' }).click();
		// Turning Check on tap on opens no dialog (#214).
		await expect(page.getByRole('dialog')).toHaveCount(1);

		await page.reload();
		const again = drawer(page);
		for (const name of names) await expect(again.getByRole('switch', { name })).toBeChecked();
		await expect(again.getByRole('switch', { name: 'Single-key shortcuts' })).not.toBeChecked();
	});

	test('Reduce effects starts from the OS setting, and a saved choice wins', async ({ page }) => {
		// The suite runs with reduced motion on, so a device with no saved choice shows the switch on.
		const dialog = await openSettings(page);
		const reduce = dialog.getByRole('switch', { name: 'Reduce effects' });
		await expect(reduce).toBeChecked();
		await reduce.click();
		await expect(page.locator('html')).toHaveAttribute('data-effects', 'full');
		await page.reload();
		await expect(drawer(page).getByRole('switch', { name: 'Reduce effects' })).not.toBeChecked();
		await expect(page.locator('html')).toHaveAttribute('data-effects', 'full');
		await drawer(page).getByRole('switch', { name: 'Reduce effects' }).click();
		await expect(page.locator('html')).toHaveAttribute('data-effects', 'reduced');
	});

	test('Haptics shows only on a device that can vibrate', async ({ page }) => {
		await page.addInitScript(() => {
			Object.defineProperty(Navigator.prototype, 'vibrate', { value: undefined, configurable: true });
		});
		const dialog = await openSettings(page);
		await expect(dialog.getByRole('switch', { name: 'Sound effects' })).toBeVisible();
		await expect(dialog.getByRole('switch', { name: 'Haptics' })).toHaveCount(0);
	});

	test('sound and haptics fire only when their switches are on', async ({ page }) => {
		await page.addInitScript(() => {
			const target = window as unknown as Window & { __tones: number; __vibrations: number };
			target.__tones = 0;
			target.__vibrations = 0;
			const original = AudioContext.prototype.createOscillator;
			AudioContext.prototype.createOscillator = function () {
				target.__tones += 1;
				return original.call(this);
			};
			navigator.vibrate = () => {
				target.__vibrations += 1;
				return true;
			};
		});

		await page.goto(DECK_URL);
		const first = await current(page, choices);
		await pick(page, optionLabel(first, first.correct));
		await primary(page).click();
		await expect.poll(() => page.evaluate(() => (window as unknown as Window & { __tones: number }).__tones)).toBe(0);
		await expect.poll(() => page.evaluate(() => (window as unknown as Window & { __vibrations: number }).__vibrations)).toBe(0);
		await primary(page).click();

		const dialog = await openSettings(page);
		await dialog.getByRole('switch', { name: 'Sound effects' }).click();
		await dialog.getByRole('switch', { name: 'Haptics' }).click();
		await page.goto(DECK_URL);
		const second = await current(page, choices);
		await pick(page, optionLabel(second, second.correct));
		await primary(page).click();
		await expect.poll(() => page.evaluate(() => (window as unknown as Window & { __tones: number }).__tones)).toBeGreaterThan(0);
		await expect
			.poll(() => page.evaluate(() => (window as unknown as Window & { __vibrations: number }).__vibrations))
			.toBeGreaterThan(0);
	});

	test('each answer to a one-question Review has its own cue, after Retry too', async ({ page }) => {
		await page.addInitScript(() => {
			localStorage.setItem('facet:v1:preferences', JSON.stringify({ sound: false, haptics: true, checkOnTap: false }));
			const target = window as unknown as Window & { __vibrations: number };
			target.__vibrations = 0;
			navigator.vibrate = () => {
				target.__vibrations += 1;
				return true;
			};
		});
		await seed(page, history(3).slice(0, 1));
		await page.goto('/review');
		for (let round = 1; round <= 3; round++) {
			const question = await current(page, choices);
			await pick(page, optionLabel(question, question.correct));
			await primary(page).click();
			await expect.poll(() => page.evaluate(() => (window as unknown as Window & { __vibrations: number }).__vibrations)).toBe(round);
			await primary(page).click();
			await page.getByRole('button', { name: 'Retry' }).click();
		}
	});

	test('check on tap checks the pick and still requires the follow-up', async ({ page }) => {
		await page.addInitScript(() => {
			localStorage.setItem('facet:v1:preferences', JSON.stringify({ sound: false, haptics: false, checkOnTap: true }));
		});
		await page.goto(LESSON_URL);
		const question = await firstChoice(page);
		await expect(page.getByRole('button', { name: 'Check', exact: true })).toHaveCount(0);
		const wrong = question.options.find((option) => option.id !== question.correct)!;
		await page.getByRole('button', { name: optionLabel(question, wrong.id), exact: true }).click();
		await expect(panel(page)).toHaveAccessibleName('Not quite');
		await primary(page).click();
		await expect(page.getByText('Follow-up', { exact: true })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Check', exact: true })).toHaveCount(0);
		expect(await violations(page)).toEqual([]);
		// The follow-up is checked on tap as well.
		const followUp = question.followUps[wrong.id]!;
		const right = followUp.options.find((option) => option.id === followUp.correct)!;
		await page.getByRole('button', { name: plainText(right.text, 1000), exact: true }).click();
		await expect(panel(page)).toHaveAccessibleName('Correct');
	});
});

test.describe('depth', () => {
	for (const screen of [SCREENS[0], SCREENS[2]]) {
		test(`${screen.name}: choosing Deeper fundamentals and saving changes the row, the tree and survives a reload`, async ({ page }) => {
			await seed(page, []);
			const dialog = await openSettings(page, screen);
			await dialog.getByRole('button', { name: /^Depth/ }).click();
			const depth = screen.view === 'fullscreen' ? page.getByRole('dialog', { name: 'Depth' }) : dialog;
			// The two choices, each with its one-line description.
			await expect(depth.getByRole('radio', { name: 'Interview What coding interviews ask' })).toBeChecked();
			await depth.getByRole('radio', { name: 'Deeper fundamentals Adds algorithms-course topics' }).check();
			await depth.getByRole('button', { name: 'Save' }).click();
			await expect(dialog.getByRole('button', { name: /^Depth/ })).toContainText('Deeper fundamentals');

			await page.reload();
			await expect(drawer(page).getByRole('button', { name: /^Depth/ })).toContainText('Deeper fundamentals');
			await page.goto('/');
			await expect(page.getByRole('button', { name: /^Bit manipulation, / })).toHaveCount(1);
		});
	}

	test('a view in the drawer has a Back control, and leaving without saving keeps the level', async ({ page }) => {
		const dialog = await openSettings(page, SCREENS[2]);
		await dialog.getByRole('button', { name: /^Depth/ }).click();
		await expect(dialog.getByRole('heading', { name: 'Depth', level: 2 })).toBeFocused();
		await dialog.getByRole('radio', { name: /Deeper fundamentals/ }).check();
		await dialog.getByRole('button', { name: 'Back' }).click();
		await expect(dialog.getByRole('heading', { name: 'Settings', level: 2 })).toBeVisible();
		await expect(dialog.getByRole('button', { name: /^Depth/ })).toContainText('Interview');
	});

	test('Escape leaves Depth for Settings without saving, as on the phone', async ({ page }) => {
		const dialog = await openSettings(page, SCREENS[1]);
		await dialog.getByRole('button', { name: /^Depth/ }).click();
		await dialog.getByRole('radio', { name: /Deeper fundamentals/ }).check();
		await page.keyboard.press('Escape');
		await expect(dialog.getByRole('button', { name: /^Depth/ })).toContainText('Interview');
		await expect(page).toHaveURL('/settings');
	});

	// Safari does not focus a tapped button; a click from script leaves focus where it was in every engine.
	test('focus returns to the row that opened a sheet, even when the tap never focused it', async ({ page }) => {
		await seedFlag(page);
		const dialog = await openSettings(page, SCREENS[0]);
		const depth = dialog.getByRole('button', { name: /^Depth/ });
		await depth.evaluate((row: HTMLButtonElement) => row.click());
		await expect(page.getByRole('dialog', { name: 'Depth' })).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(depth).toBeFocused();
		await dialog.getByRole('button', { name: 'Flagged questions' }).click();
		const flag = dialog.getByRole('button', { name: new RegExp(flaggedTitle.slice(0, 20)) });
		await flag.evaluate((row: HTMLButtonElement) => row.click());
		await expect(page.getByRole('dialog', { name: flaggedTitle })).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(flag).toBeFocused();
	});

	test('the row and the choices follow the level the app applies, even when another tab changed it', async ({ page }) => {
		const dialog = await openSettings(page, SCREENS[2]);
		await expect(dialog.getByRole('button', { name: /^Depth/ })).toContainText('Interview');
		// Another tab saves the deeper level: storage is what the tree and lessons read.
		await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ depth: 'deep' })), 'facet:v1:preferences');
		await dialog.getByRole('button', { name: /^Depth/ }).click();
		await expect(dialog.getByRole('radio', { name: /Deeper fundamentals/ })).toBeChecked();
		await dialog.getByRole('button', { name: 'Back' }).click();
		await expect(dialog.getByRole('button', { name: /^Depth/ })).toContainText('Deeper fundamentals');
	});

	test('on the phone the Depth sheet closes without saving', async ({ page }) => {
		const dialog = await openSettings(page, SCREENS[0]);
		await dialog.getByRole('button', { name: /^Depth/ }).click();
		const sheet = page.getByRole('dialog', { name: 'Depth' });
		await sheet.getByRole('radio', { name: /Deeper fundamentals/ }).check();
		await page.keyboard.press('Escape');
		await expect(sheet).toBeHidden();
		await expect(dialog.getByRole('button', { name: /^Depth/ })).toContainText('Interview');
	});
});

test.describe('flagged questions', () => {
	test('lists each flag with its question, path and note, and opens it as a sheet', async ({ page }) => {
		await seedFlag(page);
		const dialog = await openSettings(page);
		await dialog.getByRole('button', { name: 'Flagged questions' }).click();
		const row = dialog.getByRole('button', { name: new RegExp(flaggedTitle.slice(0, 20)) });
		await expect(row).toContainText(flaggedPath.title);
		await expect(row).toContainText(NOTE);
		await row.click();

		const sheet = page.getByRole('dialog', { name: flaggedTitle });
		await expect(sheet).toContainText(flaggedPath.title);
		await expect(sheet).toContainText(NOTE);
		const link = sheet.getByRole('link', { name: 'Open as GitHub issue' });
		const url = new URL((await link.getAttribute('href'))!);
		expect(url.origin + url.pathname).toBe('https://github.com/knakamura13/facet-learning/issues/new');
		expect(url.searchParams.get('title')).toContain(flagged.questionId);
		expect(url.searchParams.get('body')).toContain(NOTE);
		await expect(link).toHaveAttribute('target', '_blank');
		await expect(link).toHaveAttribute('rel', /noopener/);

		await sheet.getByRole('button', { name: 'Remove flag' }).click();
		await expect(sheet).toBeHidden();
		await expect(dialog.getByText('Nothing flagged.')).toBeVisible();
		await expect.poll(() => page.evaluate(() => localStorage.getItem('facet:v1:flags'))).toContain('"removed":true');
	});

	test('shows Nothing flagged. when there are none', async ({ page }) => {
		const dialog = await openSettings(page);
		await dialog.getByRole('button', { name: 'Flagged questions' }).click();
		await expect(dialog.getByText('Nothing flagged.')).toBeVisible();
	});

	test('a flag saved in a lesson is listed here', async ({ page }) => {
		await seenEveryDeck(page);
		await page.goto(LESSON_URL);
		const question = await onScreen(page);
		const title = question.heading ?? plainText(question.prompt, 90);
		await page.getByRole('button', { name: 'More options' }).click();
		await page.getByRole('menu', { name: 'Question options' }).getByRole('menuitem', { name: 'Flag this question' }).click();
		const flag = page.getByRole('dialog', { name: 'Flag this question' });
		await flag.getByRole('textbox', { name: /What looks wrong/ }).fill(NOTE);
		await flag.getByRole('button', { name: 'Save' }).click();
		await expect(flag).toBeHidden();

		const dialog = await openSettings(page);
		await dialog.getByRole('button', { name: 'Flagged questions' }).click();
		await expect(dialog.getByText(title, { exact: true })).toBeVisible();
		await expect(dialog.getByText(NOTE)).toBeVisible();
		expect(await violations(page)).toEqual([]);
	});
});

test('a flag removed on another device closes its open sheet', async ({ browser, page, request, baseURL }) => {
	const account = await createAccount(request);
	await signIn(page.context(), account, baseURL!);
	await seedFlag(page);
	// Device A opens the flag's sheet; its first sync sends the flag to the server.
	const dialog = await openSettings(page);
	await expect.poll(async () => (await serverState(request, account, baseURL!)).flags.length).toBe(1);
	await dialog.getByRole('button', { name: 'Flagged questions' }).click();
	await dialog.getByRole('button', { name: new RegExp(flaggedTitle.slice(0, 20)) }).click();
	const sheet = page.getByRole('dialog', { name: flaggedTitle });
	await expect(sheet).toBeVisible();

	// Device B removes it.
	const other = await browser.newContext({ baseURL });
	await signIn(other, account, baseURL!);
	const phone = await other.newPage();
	await phone.goto('/settings');
	await phone.getByRole('button', { name: 'Flagged questions' }).click();
	await phone.getByRole('button', { name: new RegExp(flaggedTitle.slice(0, 20)) }).click();
	await phone.getByRole('button', { name: 'Remove flag' }).click();
	await expect.poll(async () => (await serverState(request, account, baseURL!)).flags.some((flag) => flag.removed)).toBe(true);
	await other.close();

	// Device A hears of it on its next sync: the sheet closes and the list is empty.
	await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
	await expect(sheet).toBeHidden();
	await expect(drawer(page).getByText('Nothing flagged.')).toBeVisible();
});

test.describe('account', () => {
	test('Sign out returns the row to the signed-out text', async ({ page, request, baseURL }) => {
		const account = await createAccount(request);
		await signIn(page.context(), account, baseURL!);
		const dialog = await openSettings(page);
		await dialog.getByRole('button', { name: 'Sign out', exact: true }).focus();
		await page.keyboard.press('Enter');
		// The button is gone, so focus moves to the line that says what happened.
		await expect(dialog.getByText('Progress is on this device only', { exact: true })).toBeFocused();
		await expect(dialog.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
	});

	test('Sign out says when it did not finish, and keeps the account signed in', async ({ page, request, baseURL }) => {
		const account = await createAccount(request);
		await signIn(page.context(), account, baseURL!);
		await page.route('**/api/auth/logout', (route) => route.fulfill({ status: 500 }));
		const dialog = await openSettings(page);
		const signOut = dialog.getByRole('button', { name: 'Sign out', exact: true });
		await signOut.click();
		const message = dialog.getByRole('alert');
		await expect(message).toHaveText(/^Sign-out didn't finish/);
		await expect(dialog.getByText(account.email)).toBeVisible();
		await expectNoViolations(page);

		await page.unroute('**/api/auth/logout');
		await signOut.click();
		await expect(dialog.getByText('Progress is on this device only', { exact: true })).toBeVisible();
		await expect(message).toHaveCount(0);
	});
});

// The thumb of an on switch must stand out from its track (3:1 for non-text contrast).
test('an on switch shows its thumb', async ({ page }) => {
	const dialog = await openSettings(page);
	const sound = dialog.getByRole('switch', { name: 'Sound effects' });
	if (!(await sound.isChecked())) await sound.click();
	await expect(sound).toBeChecked();
	// Reduce effects keeps color transitions, so measure the colors the switch settles on.
	await sound.evaluate((input) =>
		Promise.all(input.parentElement!.querySelector('.track')!.getAnimations({ subtree: true }).map((animation) => animation.finished))
	);
	const ratio = await sound.evaluate((input) => {
		const track = input.parentElement!.querySelector('.track')!;
		const context = document.createElement('canvas').getContext('2d')!;
		function luminance(color: string) {
			context.fillStyle = color;
			context.fillRect(0, 0, 1, 1);
			const [r, g, b] = Array.from(context.getImageData(0, 0, 1, 1).data.slice(0, 3), (byte) => {
				const value = byte / 255;
				return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
			});
			return 0.2126 * r + 0.7152 * g + 0.0722 * b;
		}
		const thumb = luminance(getComputedStyle(track, '::after').backgroundColor);
		const fill = luminance(getComputedStyle(track).backgroundColor);
		return (Math.max(thumb, fill) + 0.05) / (Math.min(thumb, fill) + 0.05);
	});
	expect(ratio).toBeGreaterThanOrEqual(3);
});
