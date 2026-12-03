import { expect, test } from '@playwright/test';
import { isChoiceQuestion } from '../src/lib/content/schema.ts';
import { firstWrongId } from './helpers';
import { answerRight, decks, next, onScreen, optionLabel, pick, primary, seenEveryDeck } from './learn-helpers';

test.describe('deployment surface', () => {
	test('the health check answers ok', async ({ request }) => {
		const response = await request.get('/healthz');
		expect(response.status()).toBe(200);
		expect(await response.text()).toBe('ok');
	});

	test('the manifest installs to the home screen and its icons exist', async ({ request }) => {
		const response = await request.get('/manifest.webmanifest');
		expect(response.status()).toBe(200);
		const manifest = await response.json();
		expect(manifest).toMatchObject({
			name: 'Facet Learning',
			display: 'standalone',
			start_url: '/',
			theme_color: '#08080A',
			background_color: '#08080A'
		});
		// One dark theme: no light or dark variant.
		expect(manifest).not.toHaveProperty('color_scheme_dark');
		expect(manifest.icons.length).toBeGreaterThanOrEqual(3);
		for (const icon of manifest.icons) {
			const iconResponse = await request.get(icon.src);
			expect(iconResponse.status(), icon.src).toBe(200);
			expect(iconResponse.headers()['content-type']).toContain('image/png');
		}
		expect((await request.get('/apple-touch-icon.png')).status()).toBe(200);
		expect((await request.get('/favicon.svg')).status()).toBe(200);
	});

	// The CSP allows only scripts from this origin and SvelteKit's own hashed ones, so an inline script
	// in app.html is refused on every page (#224 review). A refusal caught in a try block logs nothing,
	// so the page's own violation events are read too: Zod's eval probe was one, on every lesson page,
	// and Lighthouse fails Best Practices for it.
	test('no page breaks the content security policy', async ({ page }) => {
		const refused: string[] = [];
		page.on('console', (message) => {
			if (message.text().includes('Content Security Policy')) refused.push(message.text());
		});
		await page.exposeFunction('reportViolation', (violation: string) => refused.push(violation));
		await page.addInitScript(() => {
			document.addEventListener('securitypolicyviolation', (event) =>
				(window as unknown as { reportViolation: (violation: string) => void }).reportViolation(`${event.violatedDirective} ${event.blockedURI}`)
			);
		});
		await seenEveryDeck(page);
		for (const path of ['/', '/settings', '/no-such-page']) {
			await page.goto(path);
			await page.waitForLoadState('load');
		}
		// Lesson pages load the content schemas once the lesson is on screen.
		for (const path of ['/play/boundary-search', '/practice?path=exact-search']) {
			await page.goto(path);
			await page.locator('fieldset').first().waitFor();
		}
		expect(refused).toEqual([]);
	});

	test('pages declare the home-screen app meta tags', async ({ page }) => {
		await page.goto('/');
		// SvelteKit emits asset links relative to the page, so compare the resolved URL.
		const manifest = await page.locator('link[rel="manifest"]').evaluate((link) => (link as HTMLLinkElement).href);
		expect(new URL(manifest).pathname).toBe('/manifest.webmanifest');
		await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);
		await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute('content', 'yes');
		const themeColors = await page.locator('meta[name="theme-color"]').evaluateAll((nodes) =>
			nodes.map((node) => ({ content: node.getAttribute('content'), media: node.getAttribute('media') }))
		);
		expect(themeColors).toEqual([{ content: '#08080A', media: null }]);
		await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute('content', 'dark');
		await expect(page.locator('meta[name="viewport"]')).toHaveAttribute('content', /viewport-fit=cover/);
	});

	test('declares a content security policy', async ({ page }) => {
		// Prerendered pages carry the policy as a meta tag, since they are static files.
		await page.goto('/');
		const policy = await page.locator('meta[http-equiv="content-security-policy"]').getAttribute('content');
		expect(policy).toContain("default-src 'self'");
		expect(policy).toContain("object-src 'none'");
	});
});

test.describe('layout on a phone', () => {
	// A tree or a call written out on one line is a long unbreakable string. It must wrap inside the
	// card instead of widening the page, which on a phone shrinks everything and breaks taps.
	for (const deckId of ['tree-summaries', 'link-rewrites', 'dependency-order', 'search-state', 'grid-tables']) {
		test(`${deckId}: no question or follow-up scrolls sideways`, async ({ page }) => {
			await seenEveryDeck(page);
			const pool = decks.find((candidate) => candidate.id === deckId)!.questions;
			await page.goto(`/play/${deckId}`);
			const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
			for (let index = 0; index < Math.min(6, pool.length); index++) {
				const question = await onScreen(page, pool);
				expect(await overflow(), question.id).toBeLessThanOrEqual(0);
				if (!isChoiceQuestion(question)) {
					await answerRight(page, question);
					continue;
				}
				await pick(page, optionLabel(question, firstWrongId(question)));
				await primary(page).click();
				await primary(page).click();
				await page.getByText('Follow-up', { exact: true }).waitFor();
				expect(await overflow(), `${question.id} follow-up`).toBeLessThanOrEqual(0);
				await page.getByRole('radio').first().check();
				await primary(page).click();
				await next(page);
			}
		});
	}
});
