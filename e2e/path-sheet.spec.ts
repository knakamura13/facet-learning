import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from './fixtures';
import { loadCurriculum } from '../src/lib/content/loadCurriculum.ts';
import { addDays, localDay } from '../src/lib/domain/days.ts';
import { cutRing, pathNode } from './helpers';
import { seed } from './seed';

// The path sheet and card (UI build slice 5, #207) at the three screens the design covers.
const SCREENS = [
	{ name: 'phone', width: 390, height: 844 },
	{ name: 'landscape', width: 844, height: 390 },
	{ name: 'desktop', width: 1440, height: 900 }
] as const;

const curriculum = loadCurriculum('content/curriculum', 'content/decks');
const PATH = 'arrays-and-strings';
const path = curriculum.branches.flatMap((branch) => branch.paths).find((one) => one.id === PATH)!;
const CHECKPOINT = path.checkpoints[0]!;
const teaching = curriculum.drills.filter((drill) => drill.pathId === PATH && (drill.disposition === 'keep' || drill.disposition === 'rewrite'));
const exam = curriculum.drills.filter((drill) => drill.pathId === PATH && drill.disposition === 'exam');

type Drill = (typeof curriculum.drills)[number];
function answers(drills: readonly Drill[], correct: (index: number) => boolean, daysAgo: number, tag: string) {
	const day = addDays(localDay(new Date()), -daysAgo);
	return drills.map((drill, index) => ({
		id: `${tag}-${drill.questionId}`,
		at: `${day}T12:00:00.000Z`,
		day,
		deckId: drill.deckId,
		questionId: drill.questionId,
		pickedId: 'seeded',
		correct: correct(index)
	}));
}
const mastered = () => answers(teaching, () => true, 5, 'teach');

const panel = (page: Page) => page.getByRole('dialog', { name: path.title });
const primary = (page: Page) => panel(page).locator('.primary');
const highlighted = (page: Page) => panel(page).locator('[aria-current="true"]');

async function openPath(page: Page, title = path.title) {
	await page.goto('/');
	const node = pathNode(page, title);
	await expect(node).toHaveAccessibleName(new RegExp(`^${title}, `));
	await node.dispatchEvent('click');
	await expect(page.getByRole('dialog', { name: title })).toBeVisible();
}

async function violations(page: Page) {
	await page.evaluate(() => Promise.allSettled(document.getAnimations().map((animation) => animation.finished)));
	return (await new AxeBuilder({ page }).analyze()).violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target).join(', ')}`);
}

for (const screen of SCREENS) {
	test.describe(`${screen.name} ${screen.width}x${screen.height}`, () => {
		test.use({ viewport: { width: screen.width, height: screen.height } });

		test('a fresh path starts on its first skill, with the controls stepping aside', async ({ page }) => {
			await openPath(page);
			await expect(primary(page)).toHaveText('Start');
			await expect(primary(page)).toHaveAttribute('href', `/play/${teaching[0]!.deckId}`);
			await expect(highlighted(page)).toHaveCount(1);
			await expect(page.getByRole('button', { name: 'Show the whole tree' })).toBeHidden();
			await expect(page.getByRole('heading', { level: 1 })).toBeHidden();
			// The panel stays on screen, and labels keep out of it.
			const box = (await panel(page).boundingBox())!;
			expect(box.x).toBeGreaterThanOrEqual(0);
			expect(box.y).toBeGreaterThanOrEqual(0);
			expect(box.x + box.width).toBeLessThanOrEqual(screen.width + 0.5);
			expect(box.y + box.height).toBeLessThanOrEqual(screen.height + 0.5);
			if (screen.name === 'phone') expect(box.height).toBeLessThanOrEqual(screen.height * 0.55 + 1);
			// Labels are placed once the camera settles on the path, keeping out of the panel.
			await expect(page.locator('.labels')).not.toHaveClass(/stale/);
			await expect(page.locator('.labels .label:not(.measure)', { hasText: new RegExp(`^${path.title}$`) })).toBeVisible();
			const labels = await page.locator('.labels .label:not(.measure)').evaluateAll((all) => all.map((label) => label.getBoundingClientRect().toJSON()));
			for (const label of labels) {
				const apart = label.right <= box.x || label.left >= box.x + box.width || label.bottom <= box.y || label.top >= box.y + box.height;
				expect(apart).toBe(true);
			}
			expect(await violations(page)).toEqual([]);
		});

		test('Escape and the close button close the panel, and focus returns to the path', async ({ page }) => {
			await openPath(page);
			await page.keyboard.press('Escape');
			await expect(panel(page)).toHaveCount(0);
			await expect(pathNode(page, path.title)).toBeFocused();
			await pathNode(page, path.title).dispatchEvent('click');
			await panel(page).getByRole('button', { name: 'Close' }).click();
			await expect(panel(page)).toHaveCount(0);
			await expect(page.getByRole('button', { name: 'Show the whole tree' })).toBeVisible();
		});
	});
}

test.describe('path sheet states', () => {
	test.use({ viewport: { width: 390, height: 844 } });

	test('state 1: a missed skill is highlighted and Review goes to it', async ({ page }) => {
		const miss = answers([teaching[1]!], () => false, 1, 'miss');
		await seed(page, [...mastered(), ...miss]);
		await openPath(page);
		await expect(primary(page)).toHaveText('Review');
		await expect(primary(page)).toHaveAttribute('href', /^\/review\?skill=/);
		await expect(highlighted(page).getByRole('img')).toHaveAccessibleName('Missed');
	});

	test('state 2: a ready checkpoint is highlighted and Take exam opens it', async ({ page }) => {
		await seed(page, mastered());
		await openPath(page);
		await expect(primary(page)).toHaveText('Take exam');
		await expect(primary(page)).toHaveAttribute('href', `/exam/${CHECKPOINT.id}`);
		await expect(highlighted(page)).toContainText(CHECKPOINT.title);
		await expect(highlighted(page)).toContainText('You can miss 1 of 5 questions');
	});

	test('state 3: a sitting failed today says Retake tomorrow and Review retests the skills', async ({ page }) => {
		await seed(page, [...mastered(), ...answers(exam, (index) => index > 1, 0, 'sat')]);
		await openPath(page);
		await expect(panel(page)).toContainText('Retake tomorrow');
		await expect(primary(page)).toHaveText('Review');
		await expect(primary(page)).toHaveAttribute('href', new RegExp(`^/exam/${CHECKPOINT.id}/review\\?skills=`));
	});

	test('state 4: a finished path offers Practice with nothing highlighted', async ({ page }) => {
		await seed(page, [...mastered(), ...answers(exam, () => true, 2, 'pass')]);
		await openPath(page);
		await expect(primary(page)).toHaveText('Practice');
		await expect(highlighted(page)).toHaveCount(0);
	});

	test('a finished lesson with nothing due says when Review goes on and offers Practice, and the list agrees', async ({ page }) => {
		await seed(page, answers(teaching.filter((drill) => !drill.variant), () => true, 0, 'lesson'));
		await openPath(page);
		const row = panel(page).getByRole('listitem').filter({ hasText: CHECKPOINT.title });
		await expect(row).toContainText('More in Review tomorrow');
		await expect(panel(page)).not.toContainText(/Needs \d/);
		await expect(primary(page)).toHaveText('Practice');
		await expect(primary(page)).toHaveAttribute('href', `/practice?path=${path.id}`);
		await expect(highlighted(page)).toHaveCount(0);
		expect(await violations(page)).toEqual([]);

		await page.keyboard.press('Escape');
		await page.getByRole('button', { name: 'Search', exact: true }).click();
		const next = page.getByRole('dialog', { name: 'Paths and skills' }).getByRole('link', { name: /next step/ });
		await expect(next).toHaveAccessibleName(/more in review tomorrow, next step$/);
		await expect(next).toHaveAttribute('href', `/practice?path=${path.id}`);
	});

	test('a finished lesson with cards due offers Review', async ({ page }) => {
		await seed(page, answers(teaching.filter((drill) => !drill.variant), () => true, 1, 'lesson'));
		await openPath(page);
		await expect(primary(page)).toHaveText('Review');
		await expect(primary(page)).toHaveAttribute('href', `/review?skill=${path.skills[0]!.id}`);
		await primary(page).click();
		await expect(page.getByRole('progressbar')).toBeVisible();
	});

	test('a lesson left halfway still offers Continue on a day when its cards are due', async ({ page }) => {
		const lesson = teaching.filter((drill) => !drill.variant);
		await seed(page, answers(lesson.slice(0, -1), () => true, 1, 'half'));
		await openPath(page);
		await expect(primary(page)).toHaveText('Continue');
		await expect(primary(page)).toHaveAttribute('href', `/play/${lesson[0]!.deckId}`);
	});

	test('a checkpoint still sealed by skills says what it needs', async ({ page }) => {
		await openPath(page);
		const first = path.skills.find((skill) => skill.id === CHECKPOINT.requires[0])!;
		const row = panel(page).getByRole('listitem').filter({ hasText: CHECKPOINT.title });
		await expect(row).toContainText(`Needs ${CHECKPOINT.requires.length} more: ${first.title}`);
		await expect(row.getByRole('img')).toHaveAccessibleName('Locked');
	});

	test('a locked path names its prerequisite, locks its rows, and continues there', async ({ page }) => {
		await openPath(page, 'Pointer scans');
		const locked = page.getByRole('dialog', { name: 'Pointer scans' });
		await expect(locked).toContainText(`Needs ${path.title}`);
		await expect(locked.getByRole('img', { name: 'Locked' }).first()).toBeVisible();
		await expect(locked.locator('button.row')).toHaveCount(0);
		await expect(locked.locator('.primary')).toHaveText('Continue');
		await expect(locked.locator('.primary')).toHaveAttribute('href', `/play/${teaching[0]!.deckId}`);
	});

	test('a path locked behind a ready exam says what passing takes above the button that opens it', async ({ page }) => {
		await seed(page, mastered());
		await openPath(page, 'Pointer scans');
		const locked = page.getByRole('dialog', { name: 'Pointer scans' });
		await expect(locked.locator('.primary')).toHaveText('Continue');
		await expect(locked.locator('.primary')).toHaveAttribute('href', `/exam/${CHECKPOINT.id}`);
		await expect(locked.locator('.rule')).toHaveText('The exam is next. You can miss 1 of 5 questions');
		await expect(locked.locator('.rule')).toBeInViewport({ ratio: 1 });
		expect(await violations(page)).toEqual([]);
	});

	test('a locked list longer than its sheet scrolls from the keyboard, and fades while rows remain below', async ({ page }) => {
		await page.setViewportSize({ width: 360, height: 640 });
		await openPath(page, 'Boundary search');
		const sheet = page.getByRole('dialog', { name: 'Boundary search' });
		await expect(sheet.locator('button.row')).toHaveCount(0);
		const list = sheet.getByRole('list', { name: 'Skills and checkpoints' });
		// Safari's Tab reaches a scroll box only through a tab stop of its own.
		await expect(list).toHaveAttribute('tabindex', '0');
		await expect(list).toHaveClass(/\bmore\b/);
		expect(await violations(page)).toEqual([]);
		await list.focus();
		await page.keyboard.press('End');
		await expect(list.getByRole('listitem').last()).toBeInViewport({ ratio: 1 });
		await expect(list).not.toHaveClass(/\bmore\b/);
	});

	test('a list that fits is not a tab stop, and its rows show their whole focus ring', async ({ page }) => {
		await openPath(page);
		const list = panel(page).getByRole('list');
		await expect(list).not.toHaveAttribute('tabindex');
		await page.keyboard.press('Tab');
		for (const row of [list.locator('button.row').first(), list.locator('button.row').last()]) {
			await row.focus();
			expect(await cutRing(page)).toEqual([]);
		}
	});

	test('in a list longer than its sheet, the fade and the edges leave the focused row clear', async ({ page }) => {
		await page.setViewportSize({ width: 360, height: 640 });
		await openPath(page);
		const list = panel(page).getByRole('list');
		await expect(list).toHaveClass(/\bmore\b/);
		const rows = list.locator('button.row');
		const count = await rows.count();
		// A key press first: the ring shows only for the keyboard. Then focus by script, because WebKit's Tab skips buttons.
		await page.keyboard.press('Tab');
		const down = Array.from({ length: count }, (_, index) => index);
		for (const index of [...down, ...down.toReversed()]) {
			await rows.nth(index).focus();
			expect(await cutRing(page), `row ${index + 1}`).toEqual([]);
			// The fade is a 32px pseudo-element at the bottom edge, there only while rows remain below.
			const covered = () =>
				rows.nth(index).evaluate((row) => {
					const box = row.closest('ul')!;
					return Math.max(0, row.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom + (box.matches('.more') ? 32 : 0));
				});
			await expect.poll(covered, { message: `row ${index + 1} under the fade` }).toBe(0);
		}
	});

	test('tapping a row moves the highlight and the button with it', async ({ page }) => {
		await seed(page, answers(teaching.slice(0, 1), () => true, 3, 'one'));
		await openPath(page);
		const rows = panel(page).locator('button.row');
		const first = rows.first();
		await first.click();
		await expect(first).toHaveAttribute('aria-current', 'true');
		await expect(primary(page)).toHaveText('Continue');
	});
});

test('at 400 percent zoom the path card is all on screen, and scrolls to its last row', async ({ page }) => {
	// A 1280x1024 window at 400 percent.
	await page.setViewportSize({ width: 320, height: 256 });
	await openPath(page);
	await expect(panel(page)).toBeInViewport({ ratio: 1 });
	await panel(page).getByRole('listitem').last().scrollIntoViewIfNeeded();
	await expect(panel(page).getByRole('listitem').last()).toBeInViewport();
	await panel(page).getByRole('button', { name: 'Close' }).click();
	await expect(panel(page)).toHaveCount(0);
});

test.describe('opening paths one after another', () => {
	test.use({ viewport: { width: 1440, height: 900 } });

	test('a second path is framed and its card placed for its own size, clear of every label', async ({ page }) => {
		// Arrays and strings finished, so Pointer scans after it is open.
		await seed(page, [...mastered(), ...answers(exam, () => true, 2, 'pass')]);
		await openPath(page);
		await page.keyboard.press('Escape');
		await pathNode(page, 'Pointer scans').dispatchEvent('click');
		const card = page.getByRole('dialog', { name: 'Pointer scans' });
		await expect(card).toBeVisible();
		await expect(page.locator('.labels')).not.toHaveClass(/stale/);
		await expect(page.locator('.labels .label:not(.measure)', { hasText: /^Pointer scans$/ })).toBeVisible();
		const box = (await card.boundingBox())!;
		const labels = await page.locator('.labels .label:not(.measure)').evaluateAll((all) => all.map((label) => label.getBoundingClientRect().toJSON()));
		for (const label of labels) expect(label.right <= box.x || label.left >= box.x + box.width || label.bottom <= box.y || label.top >= box.y + box.height).toBe(true);
	});

	for (const reducedMotion of ['reduce', 'no-preference'] as const) {
		test.describe(`with prefers-reduced-motion: ${reducedMotion}`, () => {
			test.use({ reducedMotion });

			// A card that moves while a finger is down on Close takes the button from under it, and nothing closes.
			test('a card shows where it will stay, so a quick press on Close is not lost', async ({ page }) => {
				for (const [width, height] of [[1440, 900], [844, 390]] as const) {
					await page.setViewportSize({ width, height });
					await page.goto('/');
					const node = pathNode(page, path.title);
					await expect(node).toHaveAccessibleName(new RegExp(`^${path.title}, `));
					// Labels show once the camera has come to rest on the whole tree.
					await expect(page.locator('.labels .label:not(.measure)').first()).toBeVisible();
					// Every place the card is seen in, over the flight to its path (at most 900 ms) and the rest after it.
					const places = await node.evaluate(async (button: HTMLElement) => {
						const seen = new Set<string>();
						button.click();
						const start = performance.now();
						while (performance.now() - start < 1500) {
							await new Promise(requestAnimationFrame);
							const card = document.querySelector('.map [role="dialog"]');
							if (!card || getComputedStyle(card).visibility === 'hidden') continue;
							const { x, y } = card.getBoundingClientRect();
							seen.add(`${Math.round(x)},${Math.round(y)}`);
						}
						return [...seen];
					});
					expect.soft(places, `${width}x${height}`).toHaveLength(1);
					await panel(page).getByRole('button', { name: 'Close' }).click();
					await expect(panel(page)).toHaveCount(0);
				}
			});
		});
	}

	test('a path behind a chain of locked prerequisites opens the first unlocked one on the tree', async ({ page }) => {
		// For a new learner Hidden work waits on Operation costs, which waits on Growth rates, which
		// waits on Arrays and strings: the first path that is open.
		await openPath(page, 'Hidden work');
		await expect(page.getByRole('dialog', { name: 'Hidden work' })).toContainText('Needs Operation costs');
		await expect(page.locator('.labels')).not.toHaveClass(/stale/);
		await expect(page.locator('.labels .label:not(.measure)', { hasText: new RegExp(`^${path.title}$`) })).toBeVisible();
		await expect(page.getByRole('dialog', { name: 'Hidden work' }).locator('.primary')).toHaveAttribute('href', `/play/${teaching[0]!.deckId}`);
	});
});

