import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from './fixtures';
import { loadCurriculum } from '../src/lib/content/loadCurriculum.ts';
import { pathNode } from './helpers';

// Branch tap (UI build slice 6, #208): the phone's bottom bar (frame 30088) and the desktop and
// landscape corner card (frame 47127).
const SCREENS = [
	{ name: 'phone', width: 390, height: 844, edge: 0 },
	{ name: 'landscape', width: 844, height: 390, edge: 16 },
	{ name: 'desktop', width: 1440, height: 900, edge: 40 }
] as const;

const curriculum = loadCurriculum('content/curriculum', 'content/decks');
const BRANCH = curriculum.branches.find((branch) => branch.id === 'trees-and-graphs')!;

const branchNode = (page: Page) => page.getByRole('button', { name: new RegExp(`^${BRANCH.title}, `) });
const panel = (page: Page) => page.getByRole('dialog', { name: BRANCH.title });
const label = (page: Page, text: string) => page.locator('.labels .label:not(.measure)', { hasText: new RegExp(`^${text}$`) });

async function openBranch(page: Page) {
	await page.goto('/');
	await expect(branchNode(page)).toBeVisible();
	await branchNode(page).dispatchEvent('click');
	await expect(panel(page)).toBeVisible();
	await expect(page.locator('.labels')).not.toHaveClass(/stale/);
	await page.evaluate(() => Promise.allSettled(document.getAnimations().map((animation) => animation.finished)));
}

const apart = (a: DOMRect | { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) =>
	a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;

for (const screen of SCREENS) {
	test.describe(`${screen.name} ${screen.width}x${screen.height}`, () => {
		test.use({ viewport: { width: screen.width, height: screen.height } });

		test('a branch tap zooms to the branch, labels its paths, and shows Practice for the branch', async ({ page }) => {
			await openBranch(page);
			await expect(panel(page).getByRole('link', { name: 'Practice' })).toHaveAttribute('href', `/practice?branch=${BRANCH.id}`);
			await expect(branchNode(page)).toHaveAttribute('aria-expanded', 'true');
			// The minimap and the map controls step aside; the phone keeps Search and Review.
			await expect(page.getByRole('button', { name: 'Show the whole tree' })).toBeHidden();
			await expect(page.getByRole('button', { name: 'Zoom in' })).toBeHidden();
			await expect(page.locator('.top').getByRole('button', { name: 'Search', exact: true })).toBeVisible({ visible: screen.name === 'phone' });
			// Every path of the branch on screen is labeled, and no label sits under the panel.
			const box = (await panel(page).boundingBox())!;
			// The zoom is past the path-label threshold. The solver still hides a label with no clear spot
			// (#205's rule): on the phone two of this branch's nine paths have none (PR note for Kyle), and on
			// a landscape phone Tree summaries has none since Role-specific widened its sector (PR 276 note).
			const hidden = { phone: 2, landscape: 1, desktop: 0 }[screen.name];
			const missing: string[] = [];
			for (const path of BRANCH.paths) {
				if ((await pathNode(page, path.title).count()) === 0) continue;
				const node = (await pathNode(page, path.title).boundingBox())!;
				if (node.y < 0 || node.y > screen.height || node.x < 0 || node.x > screen.width) continue;
				if ((await label(page, path.title).count()) === 0) missing.push(path.title);
			}
			expect(missing.length, missing.join(', ')).toBeLessThanOrEqual(hidden);
			const labels = await page.locator('.labels .label:not(.measure)').evaluateAll((all) => all.map((one) => one.getBoundingClientRect().toJSON()));
			for (const one of labels) expect(apart(one, box)).toBe(true);
			if (screen.name === 'phone') {
				// A full-width bar on the bottom edge, every branch node above it.
				expect(box.x).toBe(0);
				expect(box.width).toBe(screen.width);
				expect(box.y + box.height).toBeCloseTo(screen.height, 0);
				for (const path of BRANCH.paths) {
					if ((await pathNode(page, path.title).count()) === 0) continue;
					const node = (await pathNode(page, path.title).boundingBox())!;
					expect(node.y + node.height / 2).toBeLessThan(box.y);
				}
			} else {
				// The 362 card in a corner, its edge away from the screen's, over no node of the branch.
				expect(box.width).toBe(362);
				expect([screen.edge, screen.width - screen.edge - box.width]).toContainEqual(Math.round(box.x));
				expect([screen.edge, screen.height - screen.edge - box.height]).toContainEqual(Math.round(box.y));
				for (const path of BRANCH.paths) {
					if ((await pathNode(page, path.title).count()) === 0) continue;
					const node = (await pathNode(page, path.title).boundingBox())!;
					expect(apart(node, box)).toBe(true);
				}
			}
			const violations = (await new AxeBuilder({ page }).analyze()).violations.map((one) => `${one.id}: ${one.nodes.map((node) => node.target).join(', ')}`);
			expect(violations).toEqual([]);
		});

		test('Escape and the close button close it, and focus returns to the branch', async ({ page }) => {
			await openBranch(page);
			await expect(panel(page).getByRole('heading', { name: BRANCH.title })).toBeFocused();
			await page.keyboard.press('Escape');
			await expect(panel(page)).toHaveCount(0);
			await expect(branchNode(page)).toBeFocused();
			await expect(page.getByRole('button', { name: 'Show the whole tree' })).toBeVisible();
			await branchNode(page).dispatchEvent('click');
			await expect(panel(page)).toBeVisible();
			await panel(page).getByRole('button', { name: 'Close' }).click();
			await expect(panel(page)).toHaveCount(0);
			await expect(branchNode(page)).toHaveAttribute('aria-expanded', 'false');
		});

		test('tapping another branch moves the panel and the camera to it', async ({ page }) => {
			await openBranch(page);
			const other = curriculum.branches.find((branch) => branch.id === 'data-structures')!;
			await page.getByRole('button', { name: new RegExp(`^${other.title}, `) }).dispatchEvent('click');
			const next = page.getByRole('dialog', { name: other.title });
			await expect(next).toBeVisible();
			await expect(next.getByRole('heading', { name: other.title })).toBeFocused();
			await expect(next.getByRole('link', { name: 'Practice' })).toHaveAttribute('href', `/practice?branch=${other.id}`);
			await expect(panel(page)).toHaveCount(0);
			await expect(label(page, other.paths[0]!.title)).toBeVisible();
		});

		test('a path tapped on the zoomed branch opens its sheet in place of the bar', async ({ page }) => {
			await openBranch(page);
			const path = BRANCH.paths[0]!;
			await pathNode(page, path.title).dispatchEvent('click');
			await expect(page.getByRole('dialog', { name: path.title })).toBeVisible();
			await expect(panel(page)).toHaveCount(0);
		});
	});
}

test('at 400 percent zoom the branch card is all on screen', async ({ page }) => {
	// A 1280x1024 window at 400 percent.
	await page.setViewportSize({ width: 320, height: 256 });
	await openBranch(page);
	await expect(panel(page)).toBeInViewport({ ratio: 1 });
	await panel(page).getByRole('button', { name: 'Close' }).click();
	await expect(panel(page)).toHaveCount(0);
});

test('Practice opens practice across the branch', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await openBranch(page);
	await panel(page).getByRole('link', { name: 'Practice' }).click();
	await expect(page).toHaveURL(new RegExp(`/practice\\?branch=${BRANCH.id}$`));
});

// Codex on PR 249: a placed card must not keep resettling the camera, which redrew the tree and
// re-placed every label every 120 ms while the card stayed open.
test.describe('an open card leaves an idle tree idle', () => {
	test.use({ viewport: { width: 1440, height: 900 } });

	async function redrawsWhileIdle(page: Page) {
		await page.evaluate(() => Promise.allSettled(document.getAnimations().map((animation) => animation.finished)));
		await page.waitForTimeout(1000);
		await page.evaluate(() => ((window as unknown as { __treeDraws: number }).__treeDraws = 0));
		await page.waitForTimeout(1500);
		return page.evaluate(() => (window as unknown as { __treeDraws: number }).__treeDraws);
	}

	test.beforeEach(async ({ page }) => {
		// Count clears of the tree canvas: it is cleared once per redraw.
		await page.addInitScript(() => {
			const counter = window as unknown as { __treeDraws: number };
			counter.__treeDraws = 0;
			const clear = CanvasRenderingContext2D.prototype.clearRect;
			CanvasRenderingContext2D.prototype.clearRect = function (...args) {
				if (this.canvas.classList.contains('tree')) counter.__treeDraws++;
				return clear.apply(this, args);
			};
		});
	});

	test('the branch card', async ({ page }) => {
		await openBranch(page);
		expect(await redrawsWhileIdle(page)).toBe(0);
	});

	test('the path card', async ({ page }) => {
		await page.goto('/');
		const path = BRANCH.paths[0]!;
		await expect(pathNode(page, path.title)).toBeVisible();
		await pathNode(page, path.title).dispatchEvent('click');
		await expect(page.getByRole('dialog', { name: path.title })).toBeVisible();
		expect(await redrawsWhileIdle(page)).toBe(0);
	});
});
