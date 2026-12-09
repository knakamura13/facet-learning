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
	await page.goto('/');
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
			// The canvas paints: the radar and its axes, edges and nodes.
			const painted = await page.locator('canvas.tree').evaluate((canvas: HTMLCanvasElement) => {
				const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
				let count = 0;
				for (let index = 3; index < data.length; index += 4) if (data[index]! > 0) count++;
				return count;
			});
			expect(painted).toBeGreaterThan(1000);
			// Nothing is drawn under a label: edges by the label rules, the radar's axes by breaking around them.
			const under = await page.locator('canvas.tree').evaluate((canvas: HTMLCanvasElement) => {
				const g = canvas.getContext('2d')!;
				const scale = canvas.width / canvas.clientWidth;
				return [...document.querySelectorAll('.labels .label:not(.measure)')].map((label) => {
					const r = label.getBoundingClientRect();
					const data = g.getImageData(Math.round(r.x * scale), Math.round(r.y * scale), Math.max(1, Math.round(r.width * scale)), Math.max(1, Math.round(r.height * scale))).data;
					let count = 0;
					for (let index = 3; index < data.length; index += 4) if (data[index]! > 0) count++;
					return `${label.textContent}: ${count}`;
				});
			});
			expect(under.length).toBeGreaterThan(0);
			expect(under.filter((line) => !line.endsWith(': 0'))).toEqual([]);
			expect(await violations(page)).toEqual([]);
		});

		test('a path not written yet is read once and skipped by focus', async ({ page, browserName }) => {
			await openTree(page);
			await expect(page.getByRole('img', { name: 'AI engineering, not written yet' })).toHaveCount(1);
			await expect(page.getByRole('button', { name: /^AI engineering/ })).toHaveCount(0);
			// Its branch and the written paths beside it are buttons.
			for (const name of ['Role-specific topics', 'Statistics: describing data', 'Practical Python']) {
				await expect(page.getByRole('button', { name: new RegExp(`^${name}, `) })).toHaveCount(1);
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
			await expect(page.locator('.labels')).not.toHaveClass(/stale/);
			await expect(label(page, 'Arrays and strings')).toBeVisible();
		});
	});
});

// Mouse controls (Kyle, 2026-12-01): every wheel event zooms and never pans, a double click zooms in
// on the point clicked, the minimap can be clicked to fly, and the pointer lights what it is on.
test.describe('mouse', () => {
	test.use({ viewport: { width: 1440, height: 900 } });
	test.skip(({ isMobile }) => isMobile, 'mouse input is desktop input');

	const center = (box: { x: number; y: number; width: number; height: number } | null) => [box!.x + box!.width / 2, box!.y + box!.height / 2] as const;

	test('every wheel step zooms around the pointer, and a sideways scroll does nothing', async ({ page }) => {
		await openTree(page);
		const node = page.getByRole('button', { name: /^Data structures, / });
		const [x, y] = center(await node.boundingBox());
		await page.mouse.move(720, 450);
		await page.mouse.wheel(150, 0);
		await expect(page.getByRole('button', { name: 'Zoom out' })).toBeDisabled();
		expect(center(await node.boundingBox())).toEqual([x, y]);
		await page.mouse.move(x, y);
		await page.mouse.wheel(0, -100);
		await expect(page.getByRole('button', { name: 'Zoom out' })).toBeEnabled();
		const [after, afterY] = center(await node.boundingBox());
		// The point under the pointer stays under it, and the page itself never scrolls.
		expect(Math.abs(after - x)).toBeLessThan(2);
		expect(Math.abs(afterY - y)).toBeLessThan(2);
		expect(await page.evaluate(() => [window.scrollX, window.scrollY])).toEqual([0, 0]);
	});

	test('a double click zooms in, centering the point clicked, and Shift zooms back out', async ({ page }) => {
		await openTree(page);
		const node = page.getByRole('button', { name: /^Data structures, / });
		const [x, y] = center(await node.boundingBox());
		// 60px left of the node (empty tree, where the right side holds Stack matching) lands at the
		// screen's center, at twice the zoom.
		await page.mouse.dblclick(x - 60, y);
		await expect(title(page)).toHaveCSS('opacity', '0');
		await expect.poll(async () => center(await node.boundingBox())[0]).toBeCloseTo(720 + 120, -1);
		expect(Math.abs(center(await node.boundingBox())[1] - 450)).toBeLessThan(3);
		await page.keyboard.down('Shift');
		await page.mouse.dblclick(720, 450);
		await page.keyboard.up('Shift');
		await expect(page.getByRole('button', { name: 'Zoom out' })).toBeDisabled();
	});

	test('a double click on a path opens it, and the second click does not close it again', async ({ page }) => {
		await openTree(page);
		const path = pathNode(page, 'Arrays and strings');
		await path.dblclick();
		await expect(path).toHaveAttribute('aria-expanded', 'true');
		await page.waitForTimeout(300);
		await expect(path).toHaveAttribute('aria-expanded', 'true');
	});

	test('a click on the minimap flies there, and Enter on it shows the whole tree', async ({ page }) => {
		await openTree(page);
		const zoomIn = page.getByRole('button', { name: 'Zoom in' });
		await zoomIn.click();
		await zoomIn.click();
		const node = page.getByRole('button', { name: /^Foundations, / });
		const before = center(await node.boundingBox());
		const minimap = page.getByRole('button', { name: 'Show the whole tree' });
		// A corner of the minimap, outside the box that shows the view.
		await minimap.click({ position: { x: 14, y: 14 } });
		await expect.poll(async () => center(await node.boundingBox())).not.toEqual(before);
		await expect(title(page)).toHaveCSS('opacity', '0');
		await minimap.focus();
		await page.keyboard.press('Enter');
		await expect(title(page)).toHaveCSS('opacity', '1');
	});

	test('the pointer on a node lights its label', async ({ page }) => {
		await openTree(page);
		await expect(label(page, 'Data structures')).not.toHaveClass(/\blit\b/);
		await page.getByRole('button', { name: /^Data structures, / }).hover();
		await expect(label(page, 'Data structures')).toHaveClass(/\blit\b/);
		await page.mouse.move(5, 450);
		await expect(label(page, 'Data structures')).not.toHaveClass(/\blit\b/);
	});
});
