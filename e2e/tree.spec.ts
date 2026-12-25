import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from './fixtures';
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

const map = (page: Page) => page.getByRole('region', { name: 'Mastery tree' });

type Spot = readonly [number, number];
/** One pointer event on the map, sent by hand so a finger can lift alone and presses can land mid-flight. */
const point = (page: Page, type: string, id: number, [x, y]: Spot) =>
	map(page).dispatchEvent(type, { pointerId: id, pointerType: 'touch', isPrimary: id === 1, button: 0, clientX: x, clientY: y, bubbles: true });

/** Where a branch or path's button sits, which moves with the camera. */
async function spot(page: Page, name: string): Promise<Spot> {
	const box = (await page.getByRole('button', { name: new RegExp(`^${name}, `) }).boundingBox())!;
	return [box.x + box.width / 2, box.y + box.height / 2];
}

/** The distance on screen between two branches, which grows with the zoom. */
async function span(page: Page): Promise<number> {
	const [a, b] = [await spot(page, 'Foundations'), await spot(page, 'Data structures')];
	return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

/** The labels shown, once they hold still. The camera settles, and only then do labels change and fade. */
async function labelsAtRest(page: Page): Promise<string[]> {
	await page.waitForTimeout(1000);
	const read = () => page.locator('.labels .label:not(.measure)').evaluateAll((all) => all.filter((one) => Number(getComputedStyle(one).opacity) > 0.9).map((one) => one.textContent!).sort());
	let last = await read();
	await expect(async () => {
		await page.waitForTimeout(400);
		const now = await read();
		const same = now.join() === last.join();
		last = now;
		expect(same).toBe(true);
	}).toPass();
	return last;
}

async function violations(page: Page) {
	await page.evaluate(() => Promise.allSettled(document.getAnimations().map((animation) => animation.finished)));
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
			await expect(page.getByRole('button', { name: 'Settings' })).toBeEnabled();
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

	/** A touch drag to the left. */
	async function swipe(page: Page) {
		await point(page, 'pointerdown', 7, [700, 450]);
		await point(page, 'pointermove', 7, [660, 430]);
		await point(page, 'pointermove', 7, [600, 400]);
		await point(page, 'pointerup', 7, [600, 400]);
	}

	test('a tap on the minimap after a touch drag shows the whole tree', async ({ page, isMobile }) => {
		test.skip(isMobile, 'the drag is dispatched by hand, the same on every engine');
		await openTree(page);
		// A touch drag ends without a click, unlike a mouse drag.
		await swipe(page);
		await expect(title(page)).toHaveCSS('opacity', '0');
		await page.getByRole('button', { name: 'Show the whole tree' }).click();
		await expect(title(page)).toHaveCSS('opacity', '1');
	});

	test('the first Enter on a control after a touch drag works', async ({ page }) => {
		await openTree(page);
		await swipe(page);
		await page.getByRole('button', { name: 'Search', exact: true }).focus();
		await page.keyboard.press('Enter');
		await expect(page.getByRole('dialog', { name: 'Paths and skills' })).toBeVisible();
	});

	test('lifting one of three fingers keeps the zoom where the pinch left it', async ({ page }) => {
		await openTree(page);
		await point(page, 'pointerdown', 1, [500, 450]);
		await point(page, 'pointerdown', 2, [900, 450]);
		await point(page, 'pointermove', 2, [1000, 450]);
		await point(page, 'pointerdown', 3, [1020, 470]);
		const before = await span(page);
		await point(page, 'pointerup', 1, [500, 450]);
		await point(page, 'pointermove', 2, [1001, 450]);
		expect((await span(page)) / before).toBeGreaterThan(0.8);
		expect((await span(page)) / before).toBeLessThan(1.2);
		await point(page, 'pointerup', 2, [1001, 450]);
		await point(page, 'pointerup', 3, [1020, 470]);
	});

	test('the canvases follow the window to a sharper screen of the same size', async ({ page }) => {
		// Nothing in the browser can move the window to another monitor, so the ratio and its media query are played by hand.
		await page.addInitScript(() => {
			let ratio = 1;
			const queries: EventTarget[] = [];
			Object.defineProperty(window, 'devicePixelRatio', { get: () => ratio, configurable: true });
			const real = window.matchMedia.bind(window);
			window.matchMedia = (query) => {
				if (!query.startsWith('(resolution')) return real(query);
				const target = Object.assign(new EventTarget(), { matches: true, media: query });
				queries.push(target);
				return target as unknown as MediaQueryList;
			};
			(window as unknown as { __moveTo: (next: number) => void }).__moveTo = (next) => {
				ratio = next;
				for (const query of queries.splice(0)) query.dispatchEvent(new Event('change'));
			};
		});
		await openTree(page);
		const sharpness = () => page.locator('canvas.tree').evaluate((canvas: HTMLCanvasElement) => canvas.width / canvas.clientWidth);
		await expect.poll(sharpness).toBe(1);
		for (const next of [2, 3, 1]) {
			await page.evaluate((to) => (window as unknown as { __moveTo: (next: number) => void }).__moveTo(to), next);
			await expect.poll(sharpness).toBe(next);
		}
	});

	test.describe('with full effects', () => {
		// One pixel per point: CI draws without a GPU, and at a phone's 3x these flights take seconds.
		test.use({ reducedMotion: 'no-preference', deviceScaleFactor: 1 });

		test('a wheel that interrupts a fly still leaves labels placed', async ({ page, isMobile }) => {
			test.skip(isMobile, 'a mouse wheel is desktop input');
			await openTree(page);
			const home = await span(page);
			await page.mouse.move(720, 450);
			await pathNode(page, 'Arrays and strings').dispatchEvent('click');
			// Stopped any earlier, the map is still too far out to label a path.
			await expect.poll(async () => (await span(page)) / home, { intervals: [20] }).toBeGreaterThan(1.5);
			await page.mouse.wheel(0, -100);
			await expect(page.locator('.labels')).not.toHaveClass(/stale/);
			// Which labels fit depends on where the camera stopped.
			await expect(page.locator('.labels .label:not(.measure)').first()).toBeVisible();
		});

		// The second press lands at once, or while the camera is on its way.
		for (const gap of [0, 120]) {
			test(`a double click on a branch opens it as one click does (${gap} ms apart)`, async ({ page, isMobile }) => {
				test.skip(isMobile, 'a double click is desktop input');
				await openTree(page);
				const [x, y] = await spot(page, 'Foundations');
				const card = page.getByRole('dialog', { name: 'Foundations' });
				const atRest = async () => {
					await expect(card).toBeVisible();
					await labelsAtRest(page);
					return span(page);
				};
				await page.mouse.click(x, y);
				const once = await atRest();
				await page.keyboard.press('Escape');
				await expect(title(page)).toHaveCSS('opacity', '1');
				await labelsAtRest(page);
				for (const clickCount of [1, 2]) {
					if (clickCount === 2) await page.waitForTimeout(gap);
					await page.mouse.down({ clickCount });
					await page.mouse.up({ clickCount });
				}
				expect(await atRest()).toBeCloseTo(once, 0);
			});
		}

		test('a press while the camera flies home does not strand it on the way', async ({ page }) => {
			await openTree(page);
			const home = await span(page);
			await page.getByRole('button', { name: /^Foundations, / }).dispatchEvent('click');
			await expect(page.getByRole('dialog', { name: 'Foundations' })).toBeVisible();
			await page.keyboard.press('Escape');
			await page.waitForTimeout(150);
			await point(page, 'pointerdown', 1, [300, 500]);
			await page.waitForTimeout(50);
			await point(page, 'pointerup', 1, [300, 500]);
			await expect(title(page)).toHaveCSS('opacity', '1');
			await expect.poll(async () => (await span(page)) / home).toBeCloseTo(1, 2);
			await expect(page.locator('.labels')).not.toHaveClass(/stale/);
		});

		test('a press that stops a gliding drag places the labels where it stopped', async ({ page }) => {
			await page.setViewportSize({ width: 390, height: 844 });
			await openTree(page);
			await page.getByRole('button', { name: /^Sequences and search, / }).dispatchEvent('click');
			await expect(page.getByRole('dialog', { name: 'Sequences and search' })).toBeVisible();
			await expect.poll(async () => (await labelsAtRest(page)).length).toBeGreaterThan(2);
			// A flick too gentle to reach the edge of the tree, then a tap to stop its glide.
			await page.evaluate(async () => {
				const target = document.querySelector('section.map')!;
				const frame = () => new Promise(requestAnimationFrame);
				const send = (type: string, x: number) =>
					target.dispatchEvent(new PointerEvent(type, { pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0, clientX: x, clientY: 300, bubbles: true }));
				send('pointerdown', 360);
				for (let x = 348; x >= 288; x -= 12) {
					await frame();
					send('pointermove', x);
				}
				send('pointerup', 288);
				for (let count = 0; count < 6; count++) await frame();
				send('pointerdown', 200);
				await frame();
				send('pointerup', 200);
			});
			const stopped = await labelsAtRest(page);
			// A drag there and back settles the map again: the labels were already the ones that belong here.
			await point(page, 'pointerdown', 1, [200, 300]);
			await point(page, 'pointermove', 1, [210, 300]);
			await point(page, 'pointermove', 1, [200, 300]);
			await page.waitForTimeout(100);
			await point(page, 'pointerup', 1, [200, 300]);
			expect(await labelsAtRest(page)).toEqual(stopped);
		});

		test('quick presses on Zoom in add up to every step', async ({ page }) => {
			await openTree(page);
			const home = await span(page);
			await page.getByRole('button', { name: 'Zoom in' }).evaluate(async (button: HTMLButtonElement) => {
				for (let press = 0; press < 3; press++) {
					button.click();
					await new Promise((done) => setTimeout(done, 100));
				}
			});
			// 1.5 cubed.
			await expect.poll(async () => (await span(page)) / home).toBeCloseTo(3.375, 1);
			await page.waitForTimeout(300);
			expect((await span(page)) / home).toBeCloseTo(3.375, 1);
		});

		test('a second finger turns a held node into a pinch', async ({ page }) => {
			await openTree(page);
			// The nodes have to be drawn before a press can hold one.
			await labelsAtRest(page);
			const before = await span(page);
			const [x, y] = await spot(page, 'Foundations');
			await point(page, 'pointerdown', 1, [x, y]);
			// Held long enough that a drag would tug the node.
			await page.waitForTimeout(400);
			await point(page, 'pointerdown', 2, [x, y + 100]);
			await point(page, 'pointermove', 2, [x, y + 150]);
			await point(page, 'pointermove', 2, [x, y + 200]);
			await expect.poll(async () => (await span(page)) / before).toBeCloseTo(2, 1);
			await point(page, 'pointerup', 2, [x, y + 200]);
			await point(page, 'pointerup', 1, [x, y]);
		});

		test('the map draws nothing while a phone\'s list or Settings covers it', async ({ page }) => {
			await page.setViewportSize({ width: 390, height: 844 });
			await page.addInitScript(() => {
				const counter = window as unknown as { __draws: number };
				counter.__draws = 0;
				const clear = CanvasRenderingContext2D.prototype.clearRect;
				CanvasRenderingContext2D.prototype.clearRect = function (x, y, w, h) {
					if (this.canvas instanceof HTMLCanvasElement && this.canvas.matches('.tree') && w === this.canvas.width) counter.__draws++;
					return clear.call(this, x, y, w, h);
				};
			});
			await openTree(page);
			const draws = () =>
				page.evaluate(async () => {
					const counter = window as unknown as { __draws: number };
					await new Promise((done) => setTimeout(done, 100));
					const before = counter.__draws;
					await new Promise((done) => setTimeout(done, 500));
					return counter.__draws - before;
				});
			expect(await draws()).toBeGreaterThan(0);
			for (const name of ['Search', 'Settings']) {
				await page.getByRole('button', { name, exact: true }).click();
				await expect(page.locator('dialog[open]')).toBeVisible();
				expect(await draws(), name).toBe(0);
				await page.keyboard.press('Escape');
				await expect(page.locator('dialog[open]')).toHaveCount(0);
				expect(await draws(), `${name} closed`).toBeGreaterThan(0);
			}
		});
	});
});

// A double tap on a path (its second tap lands while the camera flies) still frames the path.
test.describe('a double tap on a phone', () => {
	test.use({ viewport: { width: 390, height: 844 }, reducedMotion: 'no-preference', deviceScaleFactor: 1 });

	test('opens the path, framed above its sheet with its labels, however late a busy phone handles the second tap', async ({ page, isMobile }) => {
		test.skip(!isMobile, 'a touch screen gesture');
		await openTree(page);
		// A phone stamps a press when the finger lands. Playwright stamps it when the page gets to it,
		// so the second press is stamped here, 150 ms after the first, and the page is kept busy past
		// the 400 ms in which a second tap does not count.
		await page.evaluate(() => {
			const stamp = Object.getOwnPropertyDescriptor(Event.prototype, 'timeStamp')!.get!;
			let first: number | null = null;
			addEventListener(
				'pointerdown',
				(event) => {
					const landed = first === null ? stamp.call(event) : first + 150;
					first ??= landed;
					Object.defineProperty(event, 'timeStamp', { value: landed });
				},
				true
			);
			addEventListener(
				'click',
				() => {
					const end = performance.now() + 600;
					while (performance.now() < end);
				},
				{ once: true }
			);
		});
		const [x, y] = await spot(page, 'Arrays and strings');
		await page.touchscreen.tap(x, y);
		await page.touchscreen.tap(x, y);
		const sheet = page.getByRole('dialog', { name: 'Arrays and strings' });
		await expect(sheet).toBeVisible();
		await expect(label(page, 'Arrays and strings')).toBeVisible();
		await expect(page.locator('.labels')).not.toHaveClass(/stale/);
		expect((await spot(page, 'Arrays and strings'))[1]).toBeLessThan((await sheet.boundingBox())!.y);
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
