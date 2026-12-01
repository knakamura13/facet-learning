import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { pathNode } from './helpers';

// The tree renderer and camera (UI build slice 4, #206) at the three screens the design covers.
const SCREENS = [
	{ name: 'phone', width: 390, height: 844, layout: 'portrait' },
	{ name: 'landscape', width: 844, height: 390, layout: 'landscape' },
	{ name: 'desktop', width: 1440, height: 900, layout: 'desktop' }
] as const;

const BRANCHES = ['Foundations', 'Sequences and search', 'Data structures', 'Trees and graphs', 'Problem-solving patterns', 'Role-specific topics'];

const label = (page: Page, text: string) => page.locator('.labels .label:not(.measure)', { hasText: new RegExp(`^${text}$`) });
const title = (page: Page) => page.getByRole('heading', { level: 1, name: 'Facet Learning' });

async function violations(page: Page) {
	await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished)));
	return (await new AxeBuilder({ page }).analyze()).violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target).join(', ')}`);
}

/** The tree is prerendered: wait until the page has hydrated and read progress. */
async function openTree(page: Page) {
	await page.goto('/tree');
	await expect(page.getByRole('button', { name: /^Foundations, / })).toBeVisible();
}

for (const screen of SCREENS) {
	test.describe(`${screen.name} ${screen.width}x${screen.height}`, () => {
		test.use({ viewport: { width: screen.width, height: screen.height } });

		test('the whole tree: title, every branch labeled, minimap and stack, nothing else', async ({ page }) => {
			await openTree(page);
			await expect(title(page)).toHaveCSS('opacity', '1');
			for (const name of BRANCHES) await expect(label(page, name)).toBeVisible();
			await expect(page.getByRole('button', { name: 'Show the whole tree' })).toBeVisible();
			await expect(page.getByRole('button', { name: 'Zoom in' })).toBeEnabled();
			await expect(page.getByRole('button', { name: 'Zoom out' })).toBeDisabled();
			await expect(page.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings');
			// The old top bar is gone from the tree.
			await expect(page.getByRole('banner')).toHaveCount(0);
			// The canvas paints: rings, radar, edges and nodes.
			const painted = await page.locator('canvas.tree').evaluate((canvas: HTMLCanvasElement) => {
				const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
				let count = 0;
				for (let index = 3; index < data.length; index += 4) if (data[index]! > 0) count++;
				return count;
			});
			expect(painted).toBeGreaterThan(1000);
			expect(await violations(page)).toEqual([]);
		});

		test('the planned branch is read once and skipped by focus', async ({ page, browserName }) => {
			await openTree(page);
			await expect(page.getByRole('img', { name: 'Role-specific topics, not written yet' })).toHaveCount(1);
			for (const name of ['Role-specific topics', 'Practical Python', 'Statistics', 'AI engineering']) {
				await expect(page.getByRole('button', { name: new RegExp(`^${name}`) })).toHaveCount(0);
			}
			// Branches and paths are buttons in curriculum order, named by title and status. WebKit's Tab
			// skips buttons unless the user turns that on, as Safari does.
			if (browserName === 'webkit') return;
			// The header's controls come first (Search, then Review when something is due), then the nodes.
			for (let step = 0; step < 6; step++) {
				await page.keyboard.press('Tab');
				if (/^(Foundations|Arrays and strings), /.test((await page.locator(':focus').getAttribute('aria-label')) ?? '')) break;
			}
			await expect(page.locator(':focus')).toHaveAccessibleName(/^(Foundations|Arrays and strings), /);
		});

		test('zooming hides the title and the minimap brings the whole tree back', async ({ page }) => {
			await openTree(page);
			await page.getByRole('button', { name: 'Zoom in' }).click();
			await expect(title(page)).toHaveCSS('opacity', '0');
			await expect(page.getByRole('button', { name: 'Zoom out' })).toBeEnabled();
			await page.getByRole('button', { name: 'Show the whole tree' }).click();
			await expect(title(page)).toHaveCSS('opacity', '1');
			await expect(page.getByRole('button', { name: 'Zoom out' })).toBeDisabled();
		});

		test('opening a path labels its skills, and Escape closes it with focus back on the path', async ({ page }) => {
			await openTree(page);
			const path = pathNode(page, 'Arrays and strings');
			await path.focus();
			await page.keyboard.press('Enter');
			await expect(path).toHaveAttribute('aria-expanded', 'true');
			await expect(label(page, 'Arrays and strings')).toBeVisible();
			await expect(page.locator('.labels .label:not(.measure)')).not.toHaveCount(1);
			// The path's sheet or card takes over; the title and map controls step aside.
			await expect(title(page)).toBeHidden();
			expect(await violations(page)).toEqual([]);
			await page.keyboard.press('Escape');
			await expect(path).toHaveAttribute('aria-expanded', 'false');
			await expect(path).toBeFocused();
			await expect(title(page)).toHaveCSS('opacity', '1');
		});

		test('tapping a branch zooms to it, past the zoom where paths are labeled', async ({ page }) => {
			await openTree(page);
			await page.getByRole('button', { name: /^Trees and graphs, / }).dispatchEvent('click');
			await expect(label(page, 'Reachability')).toBeVisible();
			// The title steps aside for the branch's bar or card (#208).
			await expect(title(page)).toBeHidden();
		});
	});
}

test('a drag pans the tree, and a wheel step zooms it', async ({ page, isMobile }) => {
	test.skip(isMobile, 'a mouse drag and wheel are desktop input');
	await page.setViewportSize({ width: 1440, height: 900 });
	await openTree(page);
	await page.mouse.move(700, 450);
	await page.mouse.down();
	await page.mouse.move(600, 400, { steps: 5 });
	await page.mouse.up();
	await expect(title(page)).toHaveCSS('opacity', '0');
	await page.getByRole('button', { name: 'Show the whole tree' }).click();
	await expect(title(page)).toHaveCSS('opacity', '1');
	await page.mouse.move(720, 450);
	await page.mouse.wheel(0, -100);
	await expect(page.getByRole('button', { name: 'Zoom out' })).toBeEnabled();
});

test.describe('camera edge cases', () => {
	test.use({ viewport: { width: 1440, height: 900 } });

	test('a tap on the minimap after a touch drag shows the whole tree', async ({ page, isMobile }) => {
		test.skip(isMobile, 'the drag is dispatched by hand, the same on every engine');
		await openTree(page);
		// A touch drag ends without a click, unlike a mouse drag.
		const map = page.getByRole('region', { name: 'Mastery tree' });
		const at = (x: number, y: number) => ({ pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0, clientX: x, clientY: y, bubbles: true });
		await map.dispatchEvent('pointerdown', at(700, 450));
		await map.dispatchEvent('pointermove', at(660, 430));
		await map.dispatchEvent('pointermove', at(600, 400));
		await map.dispatchEvent('pointerup', at(600, 400));
		await expect(title(page)).toHaveCSS('opacity', '0');
		await page.getByRole('button', { name: 'Show the whole tree' }).click();
		await expect(title(page)).toHaveCSS('opacity', '1');
	});

	test.describe('with full effects', () => {
		test.use({ reducedMotion: 'no-preference' });

		test('a wheel that interrupts a fly still leaves labels placed', async ({ page, isMobile }) => {
			test.skip(isMobile, 'a mouse wheel is desktop input');
			await openTree(page);
			await pathNode(page, 'Arrays and strings').dispatchEvent('click');
			await page.mouse.move(720, 450);
			await page.mouse.wheel(0, -100);
			await expect(page.locator('.labels')).not.toHaveClass(/hidden/);
			await expect(label(page, 'Arrays and strings')).toBeVisible();
		});
	});
});
