import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from './fixtures';
import { PREFERENCES_KEY } from '../src/lib/preferences/preferences.ts';

// The outline list and its search (UI build slice 9): the keyboard and screen-reader alternative to the tree.

const SCREENS = [
	{ name: 'phone', width: 390, height: 844, layout: 'portrait' },
	{ name: 'landscape', width: 844, height: 390, layout: 'landscape' },
	{ name: 'desktop', width: 1440, height: 900, layout: 'desktop' }
] as const;

const STARLIGHT = 'rgb(241, 242, 244)';
const MIST = 'rgb(164, 164, 167)';

async function violations(page: Page) {
	await page.evaluate(() => Promise.allSettled(document.getAnimations().map((animation) => animation.finished)));
	return (await new AxeBuilder({ page }).analyze()).violations;
}

async function openList(page: Page) {
	await page.goto('/');
	await expect(page.getByRole('button', { name: /^Foundations, / })).toBeVisible();
	await page.getByRole('button', { name: 'Search', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'Paths and skills' });
	await expect(dialog).toBeVisible();
	// The tree is read on the device after hydration; the next step's row is the sign it has been.
	await expect(dialog.getByRole('link', { name: /next step/ })).toBeVisible();
	return dialog;
}

// A screen reader hears the status after a pause; Chromium's accessible name puts a space before the comma.
const named = (title: string, status: string) => new RegExp(`^${title}\\s*, ${status}$`);

const FIRST_SKILL = 'Read a zero-based index or character';
const LOCKED_CHECKPOINT = 'Trace a two-pointer edit';
// Sealed on an open path, it says what it still needs, as the path sheet's row does.
const LOCKED_STATUS = `checkpoint, locked, needs 3 more: ${FIRST_SKILL.toLowerCase()}`;

test('opens with only the next step\'s branch and path expanded, and the next step marked', async ({ page }) => {
	const dialog = await openList(page);
	await expect(dialog.getByRole('button', { name: 'Foundations' })).toHaveAttribute('aria-expanded', 'true');
	await expect(dialog.getByRole('button', { name: 'Arrays and strings' })).toHaveAttribute('aria-expanded', 'true');
	// A path whose prerequisites are not cleared is locked: text, no chevron.
	await expect(dialog.getByRole('button', { name: 'Names and objects' })).toHaveCount(0);
	await expect(dialog.getByText(named('Names and objects', 'locked'))).toBeVisible();
	await expect(dialog.getByRole('button', { name: 'Sequences and search' })).toHaveAttribute('aria-expanded', 'false');
	await expect(dialog.getByRole('link', { name: named(FIRST_SKILL, 'not started, next step') })).toBeVisible();
	await expect(dialog.getByRole('link', { name: /next step/ })).toHaveCount(1);
	// It opens at the top of the list.
	expect(await dialog.locator('.content').evaluate((node) => node.scrollTop)).toBe(0);
});

test('opening puts focus on the search field with a mouse and keyboard, and not on a touch screen', async ({ page, isMobile }) => {
	const dialog = await openList(page);
	const field = dialog.getByRole('searchbox', { name: 'Search paths and skills' });
	if (isMobile) await expect(field).not.toBeFocused();
	else await expect(field).toBeFocused();
});

test('announces each row\'s state, and a path not written yet as such', async ({ page }) => {
	const dialog = await openList(page);
	// A locked row is text, not a control.
	await expect(dialog.getByText(named(LOCKED_CHECKPOINT, LOCKED_STATUS))).toBeVisible();
	await expect(dialog.getByRole('link', { name: new RegExp(LOCKED_CHECKPOINT) })).toHaveCount(0);
	await expect(dialog.getByRole('button', { name: new RegExp(LOCKED_CHECKPOINT) })).toHaveCount(0);
	// A path not written yet is inert, with no chevron, under its written branch.
	await dialog.getByRole('button', { name: 'Role-specific topics' }).click();
	await expect(dialog.getByText(named('AI engineering', 'not written yet'))).toBeVisible();
	await expect(dialog.getByRole('button', { name: /AI engineering/ })).toHaveCount(0);
	await expect(dialog.getByRole('link', { name: /AI engineering/ })).toHaveCount(0);
});

test('only actionable rows are controls: locked and planned rows hold nothing focusable', async ({ page }) => {
	const dialog = await openList(page);
	const inert = dialog.locator('.row.inert');
	expect(await inert.count()).toBeGreaterThan(1);
	for (const row of await inert.all()) {
		expect(await row.evaluate((node) => node.matches('button, a, [tabindex]') || node.querySelector('button, a, input, [tabindex]') !== null)).toBe(false);
	}
	// Every control, in document order, is the field, Close, or an expandable or startable row.
	const controls = await dialog.locator('input, button, a[href]').evaluateAll((nodes) => nodes.map((node) => node.tagName));
	expect(controls.slice(0, 6)).toEqual(['INPUT', 'BUTTON', 'BUTTON', 'BUTTON', 'A', 'A']);
});

test('Tab visits the field, Close, then each actionable row in order, skipping locked and planned rows', async ({ page, browserName }) => {
	test.skip(browserName === 'webkit', 'WebKit Tab order skips links and buttons by default');
	const dialog = await openList(page);
	await dialog.getByRole('searchbox').focus();
	const names: string[] = [];
	for (let i = 0; i < 20; i++) {
		await page.keyboard.press('Tab');
		names.push(await page.evaluate(() => {
			const element = document.activeElement as HTMLElement;
			// Past the last row focus leaves the page for the browser, and the body is not a row.
			if (!element.closest('dialog')) return '';
			return (element.getAttribute('aria-label') ?? element.innerText).replace(/\s+/g, ' ').replace(/ ,/g, ',').trim();
		}));
	}
	expect(names.slice(0, 7)).toEqual([
		'Close',
		'Foundations',
		'Arrays and strings',
		expect.stringMatching(named(FIRST_SKILL, 'not started, next step')),
		expect.stringContaining('Trace a scan'),
		expect.stringContaining('Read a slice and keep a string unchanged'),
		// The locked skill is skipped.
		'Sequences and search'
	]);
	expect(names.join('|')).not.toContain(LOCKED_CHECKPOINT);
	expect(names.join('|')).not.toContain('AI engineering');
	// Focus stays inside the open view.
	await expect.poll(() => dialog.evaluate((node) => node.contains(document.activeElement))).toBe(true);
});

test('a branch or path row expands and collapses', async ({ page }) => {
	const dialog = await openList(page);
	const sequences = dialog.getByRole('button', { name: 'Sequences and search' });
	await sequences.click();
	await expect(sequences).toHaveAttribute('aria-expanded', 'true');
	// Its paths are locked for a new learner: shown, but not controls.
	await expect(dialog.getByText(named('Exact search', 'locked'))).toBeVisible();
	await expect(dialog.getByRole('button', { name: 'Exact search' })).toHaveCount(0);
	await sequences.click();
	await expect(sequences).toHaveAttribute('aria-expanded', 'false');
	await expect(dialog.getByText('Exact search')).toHaveCount(0);
	const path = dialog.getByRole('button', { name: 'Arrays and strings' });
	await path.click();
	await expect(path).toHaveAttribute('aria-expanded', 'false');
	await expect(dialog.getByRole('link', { name: /Trace a scan/ })).toHaveCount(0);
	await path.click();
	await expect(path).toHaveAttribute('aria-expanded', 'true');
	await expect(dialog.getByRole('link', { name: /Trace a scan/ })).toBeVisible();
	// Space and Enter work from the keyboard.
	await dialog.getByRole('button', { name: 'Foundations' }).focus();
	await page.keyboard.press('Enter');
	await expect(dialog.getByRole('button', { name: 'Foundations' })).toHaveAttribute('aria-expanded', 'false');
	await page.keyboard.press('Space');
	await expect(dialog.getByRole('button', { name: 'Foundations' })).toHaveAttribute('aria-expanded', 'true');
});

test('a skill row starts that lesson', async ({ page }) => {
	const dialog = await openList(page);
	await dialog.getByRole('link', { name: named(FIRST_SKILL, 'not started, next step') }).click();
	await expect(page).toHaveURL(/\/play\/[a-z0-9-]+$/);
});

test('searching "order" keeps matches and their ancestors, bolds the match and drops the next-step mark', async ({ page }) => {
	// The design example counts matches in the whole curriculum, which the Deep level shows (the default is Interview).
	await page.addInitScript((key) => localStorage.setItem(key, JSON.stringify({ depth: 'deep' })), PREFERENCES_KEY);
	const dialog = await openList(page);
	const field = dialog.getByRole('searchbox', { name: 'Search paths and skills' });
	await field.fill('order');
	await expect(dialog.getByText('Sort order')).toBeVisible();
	// Every ancestor of a match is open, so Foundations (no match) is gone.
	await expect(dialog.getByRole('button', { name: 'Foundations' })).toHaveCount(0);
	for (const branch of ['Sequences and search', 'Data structures', 'Trees and graphs', 'Problem-solving patterns']) {
		await expect(dialog.getByRole('button', { name: branch })).toHaveAttribute('aria-expanded', 'true');
	}
	// Sort order is in a path the new learner has not unlocked: a match shows, as text.
	await expect(dialog.getByRole('button', { name: 'Sort order' })).toHaveCount(0);
	await expect(dialog.getByRole('link', { name: /next step/ })).toHaveCount(0);
	const bold = dialog.locator('strong');
	expect(await bold.count()).toBeGreaterThanOrEqual(10);
	for (const text of await bold.allInnerTexts()) expect(text.toLowerCase()).toBe('order');
	expect(await bold.first().evaluate((node) => getComputedStyle(node).fontWeight)).toBe('600');
	// Matching ignores case.
	await field.fill('ORDER');
	expect(await bold.count()).toBeGreaterThanOrEqual(10);
	// Locked rows stay inert under their open ancestors.
	await field.fill('two-pointer edit');
	await expect(dialog.getByText(named(LOCKED_CHECKPOINT, LOCKED_STATUS))).toBeVisible();
	await expect(dialog.getByRole('link', { name: new RegExp(LOCKED_CHECKPOINT) })).toHaveCount(0);
	// A path not written yet is found, and stays inert.
	await field.fill('engineering');
	await expect(dialog.getByText(named('AI engineering', 'not written yet'))).toBeVisible();
	await expect(dialog.getByRole('button', { name: /AI engineering/ })).toHaveCount(0);
});

test('no match shows one line, and the clear control brings the outline back', async ({ page }) => {
	const dialog = await openList(page);
	const field = dialog.getByRole('searchbox', { name: 'Search paths and skills' });
	await field.fill('zzzq');
	const line = dialog.getByText('Nothing matches zzzq');
	await expect(line).toBeVisible();
	await expect(dialog.locator('nav')).toHaveCount(0);
	expect(await line.evaluate((node) => getComputedStyle(node).color)).toBe(MIST);
	expect(await dialog.locator('.query').evaluate((node) => getComputedStyle(node).color)).toBe(STARLIGHT);
	const style = await line.evaluate((node) => {
		const css = getComputedStyle(node);
		return [css.fontSize, css.lineHeight];
	});
	expect(style).toEqual(['16px', '24px']);
	await dialog.getByRole('button', { name: 'Clear search' }).click();
	await expect(field).toHaveValue('');
	await expect(field).toBeFocused();
	await expect(dialog.getByText('Nothing matches')).toHaveCount(0);
	await expect(dialog.getByRole('link', { name: /next step/ })).toBeVisible();
	await expect(dialog.getByRole('button', { name: 'Clear search' })).toHaveCount(0);
});

for (const screen of SCREENS) {
	test.describe(`${screen.name} ${screen.width}x${screen.height}`, () => {
		test.use({ viewport: { width: screen.width, height: screen.height } });

		test('is a full-screen view on the phone and a 400px drawer elsewhere, and has no accessibility violations', async ({ page }) => {
			const dialog = await openList(page);
			await expect.poll(() => page.evaluate(() => document.documentElement.dataset.layout)).toBe(screen.layout);
			const box = (await dialog.boundingBox())!;
			expect(Math.round(box.width)).toBe(screen.layout === 'portrait' ? screen.width : 400);
			expect(await violations(page)).toEqual([]);

			const field = dialog.getByRole('searchbox', { name: 'Search paths and skills' });
			await field.fill('order');
			await expect(dialog.getByText('Sort order')).toBeVisible();
			expect(await violations(page)).toEqual([]);

			await field.fill('zzzq');
			await expect(dialog.getByText('Nothing matches zzzq')).toBeVisible();
			expect(await violations(page)).toEqual([]);
		});

		test('the next step\'s highlight runs the full width of the view', async ({ page }) => {
			const dialog = await openList(page);
			const [view, row] = await Promise.all([dialog.boundingBox(), dialog.getByRole('link', { name: /next step/ }).boundingBox()]);
			// The drawer's left border is 1px; the highlight starts inside it and runs to the right edge.
			expect(Math.round(row!.x) - Math.round(view!.x)).toBeLessThanOrEqual(1);
			expect(Math.round(row!.x + row!.width)).toBe(Math.round(view!.x + view!.width));
		});
	});
}
