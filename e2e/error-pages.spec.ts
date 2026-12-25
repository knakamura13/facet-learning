import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from './fixtures';
import { deck } from './helpers.ts';

// The error and 404 pages (UI build slice 21) at the three screens the design covers.
const SCREENS = [
	{ name: 'phone', width: 390, height: 844, layout: 'portrait' },
	{ name: 'landscape', width: 844, height: 390, layout: 'landscape' },
	{ name: 'desktop', width: 1440, height: 900, layout: 'desktop' }
] as const;

// A client error reaches the page as 'Internal Error', so this proves little alone. The guards below cover the messages that do arrive.
const SECRET = 'SECRET-ERROR-MESSAGE-do-not-show';

async function violations(page: Page) {
	await page.evaluate(() => Promise.allSettled(document.getAnimations().map((animation) => animation.finished)));
	return (await new AxeBuilder({ page }).analyze()).violations;
}

/** Makes the deck's code chunk throw when it loads, so /play/<deck> fails with a non-404 error. */
async function breakDeckLoad(page: Page, message: string) {
	await page.route('**/_app/immutable/chunks/*.js', async (route) => {
		const response = await route.fetch();
		const body = await response.text();
		// The fetch decodes the body, so the encoding header must not describe it any more.
		const { 'content-encoding': _encoding, ...headers } = response.headers();
		// The deck's own chunk starts with the deck, parsed from a JSON string. Other chunks that list it
		// are loaded with the app.
		const broken = new RegExp(`^\\s*(?:var|const|let)\\s+\\w+=JSON\\.parse\\(['"\`]\\{"id":"${deck.id}"`).test(body);
		// Chunks are immutable, so a stub must not be cached for the reload that follows.
		await route.fulfill({ status: response.status(), headers: { ...headers, 'cache-control': 'no-store' }, body: broken ? `throw new Error(${JSON.stringify(message)});` : body });
	});
}

const box = async (page: Page, name: string | RegExp, role: 'link' | 'button' = 'link') => {
	const rect = await page.getByRole(role, { name }).boundingBox();
	if (!rect) throw new Error(`${String(name)} is not on screen`);
	return rect;
};

// The old UI's routes are gone (#224): each is the 404 page, with its one way back to the tree.
test('the old routes are not found', async ({ page }) => {
	for (const path of ['/tree', '/decks', '/progress', '/weak', '/list']) {
		const response = await page.goto(path);
		expect(response?.status(), path).toBe(404);
		await expect(page.getByRole('link', { name: 'Back to the tree' })).toHaveAttribute('href', '/');
	}
});

for (const screen of SCREENS) {
	test.describe(`${screen.name} ${screen.width}x${screen.height}`, () => {
		test.use({ viewport: { width: screen.width, height: screen.height } });

		test('404 shows the title, the Mist line and one way back', async ({ page }) => {
			const response = await page.goto('/no-such-page');
			expect(response?.status()).toBe(404);
			expect(await page.locator('body').innerText()).not.toContain('Not Found');
			await expect(page.getByRole('heading', { name: 'Page not found', level: 1 })).toBeVisible();
			await expect(page.getByText("That link doesn't lead anywhere.")).toBeVisible();
			await expect(page.getByRole('link', { name: 'Back to the tree' })).toHaveAttribute('href', '/');
			await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
			// An error screen has no header: a header reads the curriculum and attempt log, which may be what failed.
			await expect(page.getByRole('banner')).toHaveCount(0);
			await expect.poll(() => page.evaluate(() => document.documentElement.dataset.layout)).toBe(screen.layout);
			expect(await violations(page)).toEqual([]);
		});

		test('an error shows its title, the Mist line, Try again first and Back to the tree', async ({ page }) => {
			await breakDeckLoad(page, SECRET);
			await page.goto(`/play/${deck.id}`);
			await expect(page.getByRole('heading', { name: 'Something went wrong', level: 1 })).toBeVisible();
			await expect(page.getByText("This page didn't load.")).toBeVisible();
			await expect(page.getByRole('banner')).toHaveCount(0);
			const buttons = page.locator('main .actions > *');
			await expect(buttons).toHaveText(['Try again', 'Back to the tree']);
			await expect(page.getByRole('link', { name: 'Back to the tree' })).toHaveAttribute('href', '/');
			expect(await violations(page)).toEqual([]);
		});

		test('the layout follows the design', async ({ page }) => {
			await breakDeckLoad(page, SECRET);
			await page.goto(`/play/${deck.id}`);
			await expect(page.getByRole('heading', { name: 'Something went wrong' })).toBeVisible();
			await expect.poll(() => page.evaluate(() => document.documentElement.dataset.layout)).toBe(screen.layout);
			const title = await page.getByRole('heading').boundingBox();
			await expect(page.getByRole('heading')).toHaveCSS('font-size', '22px');
			const line = await page.getByText("This page didn't load.").boundingBox();
			const retry = await box(page, 'Try again', 'button');
			const back = await box(page, 'Back to the tree');
			if (screen.layout === 'portrait') {
				// Buttons stacked in the footer at the bottom of the screen, full width inside the edge.
				expect(retry.width).toBeGreaterThan(screen.width - 40);
				expect(back.y).toBeGreaterThan(retry.y);
				expect(back.y + back.height).toBeGreaterThan(screen.height - 40);
				expect(title!.x).toBeLessThan(24);
			} else {
				// One centered block: 8 between title and line, 32 to the buttons, 200 wide, side by side.
				expect(line!.y - (title!.y + title!.height)).toBeCloseTo(8, 0);
				expect(retry.y - (line!.y + line!.height)).toBeCloseTo(32, 0);
				expect(retry.width).toBeCloseTo(200, 0);
				expect(back.width).toBeCloseTo(200, 0);
				expect(back.y).toBeCloseTo(retry.y, 0);
				expect(back.x).toBeGreaterThan(retry.x);
				const center = (rect: { x: number; width: number }) => rect.x + rect.width / 2;
				expect(center(title!)).toBeCloseTo(screen.width / 2, 0);
				expect(center({ x: retry.x, width: back.x + back.width - retry.x })).toBeCloseTo(screen.width / 2, 0);
				await expect(page.getByRole('contentinfo')).toHaveCount(0);
			}
		});
	});
}

test('Try again reloads the page', async ({ page }) => {
	await breakDeckLoad(page, SECRET);
	await page.goto(`/play/${deck.id}`);
	await expect(page.getByRole('heading', { name: 'Something went wrong' })).toBeVisible();
	await page.unroute('**/_app/immutable/chunks/*.js');
	await page.getByRole('button', { name: 'Try again' }).click();
	await expect(page.getByRole('heading', { name: 'Something went wrong' })).toHaveCount(0);
	await expect(page.getByRole('radio').first()).toBeVisible();
});

test('Try again has no native border when the home page fails to start', async ({ page, request }) => {
	// The home page module throws, so the root error page shows in place of the tree; its Button must not
	// wear the browser's native button border.
	const html = await (await request.get('/')).text();
	const pageNode = [...html.matchAll(/_app\/immutable\/nodes\/\d+\.[\w-]+\.js/g)].at(-1)![0];
	await page.route(`**/${pageNode}`, (route) =>
		route.fulfill({ contentType: 'text/javascript', headers: { 'cache-control': 'no-store' }, body: 'throw new Error("home failed");' })
	);
	await page.goto('/');
	await expect(page.getByRole('button', { name: 'Try again' })).toHaveCSS('border-top-width', '0px');
});

test('a thrown error never reaches the page: no message, no stack', async ({ page }) => {
	await breakDeckLoad(page, SECRET);
	await page.goto(`/play/${deck.id}`);
	await expect(page.getByRole('heading', { name: 'Something went wrong' })).toBeVisible();
	const shown = await page.locator('body').innerText();
	for (const leak of [SECRET, 'Internal Error', 'Error:', 'dynamically imported', '_app/immutable', 'node_modules', /\n\s+at /]) {
		if (typeof leak === 'string') expect(shown).not.toContain(leak);
		else expect(shown).not.toMatch(leak);
	}
	expect(await page.locator('body').innerHTML()).not.toContain(SECRET);
});

test('an expected error keeps its message off the page', async ({ page }) => {
	await page.goto('/play/does-not-exist');
	await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
	expect(await page.locator('body').innerText()).not.toContain('Deck not found');
});
