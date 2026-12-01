import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { loadCurriculum } from '../src/lib/content/loadCurriculum.ts';
import { addDays, localDay } from '../src/lib/domain/days.ts';
import { createAccount, serverState, signIn } from './account';
import { ATTEMPTS_KEY, seed } from './seed';
import { pathNode } from './helpers';
import { decks, onScreen } from './learn-helpers';

// Skip a primer (UI build slice 8, #210): 'I know this' on a primer skill and on a whole path, the
// outlined check on the rows, and undo by starting the skipped row. Frames 19559, 20608, 21400,
// 22140 and 22536.
const SCREENS = [
	{ name: 'phone', width: 390, height: 844 },
	{ name: 'landscape', width: 844, height: 390 },
	{ name: 'desktop', width: 1440, height: 900 }
] as const;

const curriculum = loadCurriculum('content/curriculum', 'content/decks');
const paths = curriculum.branches.flatMap((branch) => branch.paths);
const pathOf = (id: string) => paths.find((one) => one.id === id)!;

type Drill = (typeof curriculum.drills)[number];
function answers(drills: readonly Drill[], correct: boolean, daysAgo: number, tag: string) {
	const day = addDays(localDay(new Date()), -daysAgo);
	return drills.map((drill) => ({
		id: `${tag}-${drill.questionId}`,
		at: `${day}T12:00:00.000Z`,
		day,
		deckId: drill.deckId,
		questionId: drill.questionId,
		pickedId: 'seeded',
		correct
	}));
}
const drillsOf = (pathId: string, ...dispositions: string[]) => curriculum.drills.filter((drill) => drill.pathId === pathId && dispositions.includes(drill.disposition));
/** Arrays and strings finished, which opens Growth rates and Stack matching. */
const arraysDone = () => [...answers(drillsOf('arrays-and-strings', 'keep', 'rewrite'), true, 5, 'teach'), ...answers(drillsOf('arrays-and-strings', 'exam'), true, 2, 'pass')];

const growth = pathOf('growth-rates');
const stack = pathOf('stack-matching');

const panel = (page: Page, title: string) => page.getByRole('dialog', { name: title });
const iKnow = (page: Page, title: string) => panel(page, title).getByRole('button', { name: 'I know this' });
const primary = (page: Page, title: string) => panel(page, title).locator('.primary');
const skippedRows = (page: Page, title: string) => panel(page, title).getByRole('img', { name: 'Skipped' });

async function openPath(page: Page, title: string) {
	await page.goto('/tree');
	const node = pathNode(page, title);
	await expect(node).toHaveAccessibleName(new RegExp(`^${title}, `));
	await node.dispatchEvent('click');
	await expect(panel(page, title)).toBeVisible();
	await settled(page);
}

/** The camera and the sheet move on open and after a skip; a row is only tappable once they stop. */
const settled = (page: Page) => page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished)));

async function violations(page: Page) {
	await settled(page);
	return (await new AxeBuilder({ page }).analyze()).violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target).join(', ')}`);
}

for (const screen of SCREENS) {
	test.describe(`${screen.name} ${screen.width}x${screen.height}`, () => {
		test.use({ viewport: { width: screen.width, height: screen.height } });
		// An iPhone is never 1440 wide, and headless WebKit paints that size in software, past the test
		// timeout. The desktop layout is covered by the Chromium projects.
		test.skip(({ browserName }) => browserName === 'webkit' && screen.width >= 1024, 'WebKit at a desktop width is only slow');

		test('a primer offers I know this beside Start; skipping outlines its row and moves on to the next skill', async ({ page }) => {
			await seed(page, arraysDone());
			await openPath(page, stack.title);
			await expect(iKnow(page, stack.title)).toBeVisible();
			await expect(primary(page, stack.title)).toHaveText('Start');
			// Two equal-height buttons side by side.
			const [left, right] = await Promise.all([iKnow(page, stack.title).boundingBox(), primary(page, stack.title).boundingBox()]);
			expect(left!.x).toBeLessThan(right!.x);
			expect(Math.abs(left!.height - right!.height)).toBeLessThan(1);
			expect(await violations(page)).toEqual([]);

			await iKnow(page, stack.title).click();
			await settled(page);
			await expect(skippedRows(page, stack.title)).toHaveCount(1);
			await expect(iKnow(page, stack.title)).toHaveCount(0);
			// The path counts as started, so the next skill is the one the button continues.
			await expect(primary(page, stack.title)).toHaveText('Continue');
			await expect(panel(page, stack.title).locator('[aria-current="true"]')).toContainText(stack.skills[1]!.title);
			expect(await violations(page)).toEqual([]);
			// The skip is an event in the attempt log, and it survives a reload.
			const log = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), ATTEMPTS_KEY);
			expect(log.filter((entry: { skip?: unknown }) => entry.skip)).toEqual([expect.objectContaining({ skip: { kind: 'skill', id: stack.skills[0]!.id } })]);
		});

		test('tapping a skipped primer highlights it, and Start opens its lesson: the undo', async ({ page }) => {
			await seed(page, arraysDone());
			await openPath(page, stack.title);
			await iKnow(page, stack.title).click();
			await settled(page);
			const row = panel(page, stack.title).locator('button.row').first();
			await row.click();
			await expect(row).toHaveAttribute('aria-current', 'true');
			await expect(primary(page, stack.title)).toHaveText('Start');
			await expect(iKnow(page, stack.title)).toHaveCount(0);
			const first = curriculum.drills.find((drill) => drill.pathId === stack.id && drill.skillId === stack.skills[0]!.id);
			await expect(primary(page, stack.title)).toHaveAttribute('href', `/play/${first!.deckId}?skill=${stack.skills[0]!.id}`);
		});

		test('carrying on after a primer skip opens on the next skill, and the skipped row starts its own questions', async ({ page }) => {
			await seed(page, arraysDone());
			await openPath(page, stack.title);
			await iKnow(page, stack.title).click();
			await settled(page);
			const primerIds = new Set(curriculum.drills.filter((drill) => drill.pathId === stack.id && drill.skillId === stack.skills[0]!.id).map((drill) => drill.questionId));
			expect(primerIds.size).toBeGreaterThan(0);
			// The deck the sheet's Continue opens: the next skill's, which also holds the primer's questions.
			const opened = (await primary(page, stack.title).getAttribute('href'))!.replace('/play/', '');
			const deck = decks.find((candidate) => candidate.id === opened)!;
			expect(deck.questions.some((question) => primerIds.has(question.id))).toBe(true);

			// Continue, on the next skill: the lesson does not open on the skipped primer's question.
			await primary(page, stack.title).click();
			await expect(page).toHaveURL(new RegExp(`/play/${deck.id}$`));
			expect(primerIds.has((await onScreen(page, deck.questions)).id)).toBe(false);

			// Back on the tree, the skipped row's own Start opens the primer's questions first (the undo).
			await openPath(page, stack.title);
			await panel(page, stack.title).locator('button.row').first().click();
			await primary(page, stack.title).click();
			await expect(page).toHaveURL(new RegExp(`/play/${deck.id}\\?skill=${stack.skills[0]!.id}$`));
			expect(primerIds.has((await onScreen(page, deck.questions)).id)).toBe(true);
		});

		test('Growth rates skips as a whole: every row outlined, Practice, and the paths after it open', async ({ page }) => {
			await seed(page, arraysDone());
			await openPath(page, growth.title);
			await expect(iKnow(page, growth.title)).toBeVisible();
			await expect(primary(page, growth.title)).toHaveText('Start');
			await expect(pathNode(page, 'Operation costs')).toHaveAccessibleName(/Locked/);

			await iKnow(page, growth.title).click();
			await settled(page);
			await expect(skippedRows(page, growth.title)).toHaveCount(growth.skills.length + growth.checkpoints.length);
			await expect(panel(page, growth.title).locator('[aria-current="true"]')).toHaveCount(0);
			await expect(primary(page, growth.title)).toHaveText('Practice');
			await expect(iKnow(page, growth.title)).toHaveCount(0);
			await expect(pathNode(page, growth.title)).toHaveAccessibleName(`${growth.title}, Skipped`);
			// The paths after it unlock.
			await expect(pathNode(page, 'Operation costs')).not.toHaveAccessibleName(/Locked/);
			expect(await violations(page)).toEqual([]);

			// Any row can be tapped and started: the undo follows the skipped-skill rule.
			const rows = panel(page, growth.title).locator('button.row');
			await rows.nth(1).click();
			await expect(rows.nth(1)).toHaveAttribute('aria-current', 'true');
			await expect(primary(page, growth.title)).toHaveText('Start');
		});

		test('a skip made on this device is a log entry that a later answer on the skill overrides', async ({ page }) => {
			const skipAt = new Date(Date.now() - 3600_000).toISOString();
			const firstSkill = growth.skills[0]!;
			const answered = drillsOf('growth-rates', 'keep', 'rewrite').filter((drill) => !drill.skillId || drill.skillId === firstSkill.id).slice(0, 1);
			await seed(page, [
				...arraysDone(),
				{ id: 'skip-growth', at: skipAt, skip: { kind: 'path', id: 'growth-rates' } },
				...answers(answered, false, 0, 'later').map((entry) => ({ ...entry, at: new Date().toISOString() }))
			]);
			await openPath(page, growth.title);
			// The answer came after the skip, so the first skill is practicing again and the rest stay skipped.
			await expect(skippedRows(page, growth.title)).toHaveCount(growth.skills.length - 1 + growth.checkpoints.length);
			await expect(pathNode(page, growth.title)).not.toHaveAccessibleName(`${growth.title}, Skipped`);
		});
	});
}

test.describe('across devices', () => {
	test.use({ viewport: { width: 1440, height: 900 } });
	test.skip(({ browserName }) => browserName === 'webkit', 'headless WebKit paints 1440x900 in software, past the test timeout; Chromium covers sync');

	test('a skip made on one device shows on another signed in to the account, with no save step', async ({ browser, page, request, baseURL }) => {
		const account = await createAccount(request);
		await seed(page, arraysDone());
		await signIn(page.context(), account, baseURL!);
		await openPath(page, growth.title);
		await iKnow(page, growth.title).click();
			await settled(page);
		// The skip syncs as an event of the attempt log, next to the answers.
		await expect
			.poll(async () => ((await serverState(request, account, baseURL!)).attempts as unknown as { skip?: unknown }[]).filter((entry) => entry.skip).length)
			.toBe(1);

		// Device B has never seen this data. Once its first sync lands, the tree re-reads the log.
		const other = await browser.newContext({ baseURL });
		await signIn(other, account, baseURL!);
		const phone = await other.newPage();
		await phone.goto('/tree');
		await expect(pathNode(phone, growth.title)).toHaveAccessibleName(`${growth.title}, Skipped`);
		await expect(pathNode(phone, 'Operation costs')).not.toHaveAccessibleName(/Locked/);
		await other.close();
	});
});
