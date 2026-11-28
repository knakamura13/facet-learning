import { expect, test } from '@playwright/test';

// The service worker would serve the app's scripts from its cache, past page.route.
test.use({ serviceWorkers: 'block' });

test('prerendered pages have their layout class before the app starts', async ({ page }) => {
	// Block the app's modules so nothing hydrates: only the pre-paint scripts in the head run.
	await page.route('**/_app/immutable/**/*.js', (route) => route.abort());
	await page.goto('/');
	const { width, height } = page.viewportSize()!;
	const layout = width >= 1024 ? 'desktop' : width > height ? 'landscape' : 'portrait';
	expect(await page.evaluate(() => ({ ...document.documentElement.dataset }))).toMatchObject({
		layout,
		dialog: layout === 'portrait' ? 'sheet' : 'centered',
		view: layout === 'portrait' ? 'fullscreen' : 'drawer'
	});
});
