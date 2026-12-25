import { expect, test, type Locator, type Page } from './fixtures';
import { loadCurriculum } from '../src/lib/content/loadCurriculum.ts';
import { isChoiceQuestion, type Question } from '../src/lib/content/schema.ts';
import { addDays, localDay } from '../src/lib/domain/days.ts';
import { curriculumAt } from '../src/lib/domain/depth.ts';
import { answerRight, answerWrong, decks, onScreen, playThrough, seenEveryDeck, violations } from './learn-helpers.ts';
import { seed } from './seed.ts';

// The split result screens on desktop and a landscape phone (#220; Lesson decisions log, desktop
// result screens and landscape results; frames 42184 Review, 42719 Exam passed, 43181 Exam not
// passed, 43675 Lesson complete, 47942 landscape): the tree on the left, the column on the right with
// the title and plain score, one card per question with misses expanded, and the footer's buttons.

const curriculum = loadCurriculum('content/curriculum', 'content/decks');
const paths = curriculum.branches.flatMap((branch) => branch.paths);
const question = (deckId: string, questionId: string) => decks.find((deck) => deck.id === deckId)!.questions.find((one) => one.id === questionId)!;
const skillTitle = new Map(paths.flatMap((path) => path.skills.map((skill) => [skill.id, skill.title])));

/** Where the column and footer sit on each screen (frames 42184 and 47942). */
const SIZES = [
	{
		name: 'desktop 1440x900',
		viewport: { width: 1440, height: 900 },
		column: { x: 1000, w: 400, top: 100 },
		footer: { y: 800, h: 100 },
		tree: 1000
	},
	{
		name: 'landscape 844x390',
		viewport: { width: 844, height: 390 },
		column: { x: 456, w: 372, top: 24 },
		footer: { y: 300, h: 90 },
		tree: 440
	}
] as const;
type Size = (typeof SIZES)[number];

const heading = (page: Page) => page.getByRole('heading', { level: 1, name: /right the first time$/ });
const cards = (page: Page) => page.getByRole('list', { name: 'Questions' }).getByRole('listitem');
const tree = (page: Page) => page.getByRole('img', { name: /^Lit on the tree: / });

/** Waits for the arrival motion to end. */
async function settle(page: Page) {
	await page.evaluate(() => Promise.allSettled(document.getAnimations().map((animation) => animation.finished)));
}

/** The column, footer and title as the frame places them, and every label inside the tree's box. */
async function expectSplit(page: Page, size: Size, title: string, score: string, count: number, buttons: string[], note?: string) {
	await expect(heading(page)).toBeFocused();
	await expect(heading(page)).toHaveAccessibleName(`${title} ${score} right the first time`);
	await settle(page);
	const titleBox = (await page.locator('h1 .title').boundingBox())!;
	expect(titleBox.x).toBeCloseTo(size.column.x, 0);
	expect(titleBox.y).toBeCloseTo(size.column.top, 0);
	await expect(page.locator('h1 .title')).toHaveCSS('font-size', '24px');
	await expect(page.locator('h1 .score')).toHaveCSS('font-size', '16px');
	const scoreBox = (await page.locator('h1 .score').boundingBox())!;
	expect(scoreBox.x + scoreBox.width).toBeCloseTo(size.column.x + size.column.w, 0);

	await expect(cards(page)).toHaveCount(count);
	const first = (await cards(page).first().boundingBox())!;
	expect(first.x).toBeCloseTo(size.column.x, 0);
	expect(first.width).toBeCloseTo(size.column.w, 0);
	// 16 under the title, or under the line below it that says why an exam did not pass.
	if (note) await expect(page.locator('.column .note')).toHaveText(note);
	else await expect(page.locator('.column .note')).toHaveCount(0);
	const above = note ? (await page.locator('.column .note').boundingBox())! : titleBox;
	expect(above.y - titleBox.y).toBeCloseTo(note ? titleBox.height + 8 : 0, 0);
	expect(first.y - (above.y + above.height)).toBeCloseTo(16, 0);
	await expect(cards(page).first()).toHaveCSS('border-radius', '16px');
	await expect(cards(page).first()).toHaveCSS('padding-left', '17px');

	const footer = (await page.getByRole('contentinfo').boundingBox())!;
	expect(footer.y).toBeCloseTo(size.footer.y, 0);
	expect(footer.height).toBeCloseTo(size.footer.h, 0);
	for (const [index, name] of buttons.entries()) {
		const box = (await page.getByRole('button', { name, exact: true }).boundingBox())!;
		expect(box.height).toBeCloseTo(52, 0);
		if (index === 0) expect(box.x).toBeCloseTo(size.column.x, 0);
		if (index === buttons.length - 1) expect(box.x + box.width).toBeCloseTo(size.column.x + size.column.w, 0);
	}
	// The tree fills the left up to the column's gap, and its canvas is painted.
	const area = (await page.locator('.tree-area').boundingBox())!;
	expect(area.x + area.width).toBeCloseTo(size.tree, 0);
	// Painted once the label fonts load, so poll.
	const painted = () =>
		page.locator('.tree canvas').evaluate((canvas: HTMLCanvasElement) => {
			const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
			let count = 0;
			for (let index = 3; index < data.length; index += 4) if (data[index]! > 0) count++;
			return count;
		});
	await expect.poll(painted).toBeGreaterThan(1000);
	if (size.viewport.width < 1024) await expect(page.locator('.tree')).toHaveCSS('mask-image', /linear-gradient/);
	// No close control.
	await expect(page.getByRole('button', { name: 'Close' })).toHaveCount(0);

	// Labels stay 8px inside the tree's box (36px more in landscape, where its edge fades out).
	const inner = size.tree - (size.viewport.width < 1024 ? 36 : 0) - 8;
	for (const label of await page.locator('.label[data-key]').all()) {
		const box = (await label.boundingBox())!;
		expect(box.x).toBeGreaterThanOrEqual(8 - 0.5);
		expect(box.x + box.width).toBeLessThanOrEqual(inner + 0.5);
		expect(box.y).toBeGreaterThanOrEqual(8 - 0.5);
	}
	expect(await violations(page)).toEqual([]);
}

/** Each named node of the tree is labeled. */
async function expectLabeled(page: Page, keys: readonly string[]) {
	for (const key of keys) await expect(page.locator(`.label[data-key="${key}"]`)).toHaveCount(1);
}

// Review: two cards from each of three branches, missed three days ago so they are due.
const reviewCards = ['foundations', 'sequences-and-search', 'trees-and-graphs'].flatMap((branchId) => {
	const own = new Set(curriculum.branches.find((branch) => branch.id === branchId)!.paths.map((path) => path.id));
	return curriculum.drills
		.filter((drill) => own.has(drill.pathId) && drill.depth === 'interview' && drill.skillId && drill.disposition !== 'retire' && drill.disposition !== 'exam')
		.map((drill) => ({
			drill,
			question: question(drill.deckId, drill.questionId)
		}))
		.filter((card) => card.question !== undefined && isChoiceQuestion(card.question))
		.slice(0, 2);
});
function missedEarlier() {
	const day = addDays(localDay(new Date()), -3);
	return reviewCards.map(({ drill }, index) => ({
		id: `review-${index}`,
		at: `${day}T12:00:00.000Z`,
		day,
		deckId: drill.deckId,
		questionId: drill.questionId,
		pickedId: 'seen',
		correct: false
	}));
}

// Exam: Arrays and strings, every skill mastered days ago.
const EXAM_PATH = paths.find((path) => path.id === 'arrays-and-strings')!;
const CHECKPOINT = EXAM_PATH.checkpoints[0]!;
const teaching = curriculum.drills.filter((drill) => drill.pathId === EXAM_PATH.id && (drill.disposition === 'keep' || drill.disposition === 'rewrite'));
const examPool = curriculum.drills.filter((drill) => drill.pathId === EXAM_PATH.id && drill.disposition === 'exam').map((drill) => question(drill.deckId, drill.questionId));
/**
 * Paths the learner sees (Interview, the default level) that wait only on Arrays and strings: passing
 * opens them, in its own branch and in others. The tree moment draws them all (#219, Decisions 1D, 2B).
 */
const EXAM_BRANCH = curriculum.branches.find((branch) => branch.paths.includes(EXAM_PATH))!;
const opens = curriculumAt(curriculum, 'interview')
	.branches.flatMap((branch) => branch.paths)
	.filter((path) => path.after.length === 1 && path.after[0] === EXAM_PATH.id);
const opensElsewhere = opens.filter((path) => !EXAM_BRANCH.paths.some((own) => own.id === path.id));

async function sitExam(page: Page, miss: (index: number) => boolean) {
	const day = addDays(localDay(new Date()), -5);
	await seed(
		page,
		teaching.map((drill) => ({
			id: `seed-${drill.questionId}`,
			at: `${day}T12:00:00.000Z`,
			day,
			deckId: drill.deckId,
			questionId: drill.questionId,
			pickedId: 'seeded',
			correct: true
		}))
	);
	await page.goto(`/exam/${CHECKPOINT.id}`);
	for (let index = 0; index < 5; index++) {
		const shown: Question = await onScreen(page, examPool);
		if (miss(index)) await answerWrong(page, shown);
		else await answerRight(page, shown);
	}
}

// Lesson: Boundary search, every question asked, the first one missed.
const LESSON_DECK = 'boundary-search';
const lessonPath = curriculum.drills.find((drill) => drill.deckId === LESSON_DECK)!.pathId;

for (const size of SIZES) {
	test.describe(size.name, () => {
		test.use({ viewport: size.viewport });
		// Five or six questions and the arrival motion on a busy machine can pass 30 seconds.
		test.slow();

		test('Review: the whole tree with every reviewed skill lit and labeled, then Done and Retry', async ({ page }) => {
			await seed(page, missedEarlier());
			await page.goto('/review');
			for (let index = 0; index < reviewCards.length; index++) {
				const shown = await onScreen(
					page,
					reviewCards.map((card) => card.question)
				);
				if (index % 3 === 1) await answerWrong(page, shown);
				else await answerRight(page, shown);
			}
			await expectSplit(page, size, 'Review complete!', '4 of 6', 6, ['Done', 'Retry']);
			// Misses are expanded on their cards, naming their path.
			await expect(cards(page).locator('.question')).toHaveCount(2);
			await expect(cards(page).locator('.place')).toHaveCount(2);
			const skills = [...new Set(reviewCards.map((card) => card.drill.skillId!))];
			for (const id of skills) await expect(tree(page)).toHaveAccessibleName(new RegExp(skillTitle.get(id)!.replace(/[()]/g, '.')));
			// Every reviewed skill is labeled on desktop; a landscape phone centers the path most cards reviewed.
			if (size.viewport.width >= 1024) await expectLabeled(page, skills.map((id) => `skill:${id}`));
			else expect(await page.locator('.label[data-key^="skill:"]').count()).toBeGreaterThan(0);
		});

		test('Exam not passed: the path zoomed, its route, Review then Done', async ({ page }) => {
			await sitExam(page, (index) => index < 2);
			await expectSplit(page, size, 'Exam not passed', '3 of 5', 5, ['Review', 'Done'], 'You missed 2, and passing allows 1.');
			await expectLabeled(page, [`path:${EXAM_PATH.id}`]);
			// Nothing opens: no other path is lit.
			for (const path of opens) await expect(tree(page)).not.toHaveAccessibleName(new RegExp(path.title));
		});

		test('Exam passed: the tree moment, the path node with every path it opened, then Done', async ({ page }) => {
			await sitExam(page, (index) => index === 0);
			await expectSplit(page, size, 'Exam passed!', '4 of 5', 5, ['Done']);
			// Every path it opened is lit, in its own branch and in the others.
			expect(opensElsewhere.length).toBeGreaterThan(0);
			for (const path of opens) await expect(tree(page)).toHaveAccessibleName(new RegExp(path.title));
			// Only the moment is drawn: no skill or checkpoint of the passed path, no other path.
			await expect(page.locator('.label[data-key^="skill:"], .label[data-key^="checkpoint:"]')).toHaveCount(0);
			const named = await page.locator('.label[data-key]').evaluateAll((labels) => labels.map((label) => label.getAttribute('data-key')));
			const allowed = new Set([`path:${EXAM_PATH.id}`, ...opens.map((path) => `path:${path.id}`)]);
			expect(named.filter((key) => !allowed.has(key!))).toEqual([]);
			expect(named.length).toBeGreaterThan(opens.length / 2);
		});

		test('Lesson complete: the path zoomed with the lesson’s skills lit, Done and Retry', async ({ page }) => {
			await seenEveryDeck(page);
			await playThrough(page, LESSON_DECK, (index) => index === 0);
			const total = decks.find((deck) => deck.id === LESSON_DECK)!.questions.length;
			await expectSplit(page, size, 'Lesson complete!', `${total - 1} of ${total}`, total, ['Done', 'Retry']);
			await expectLabeled(page, [`path:${lessonPath}`]);
			if (size.viewport.width < 1024) {
				// A 1280x1024 window at 400 percent zoom: the column fits, and scrolls to its last card.
				await page.setViewportSize({ width: 320, height: 256 });
				await expect(page.locator('h1 .title')).toBeInViewport({ ratio: 1 });
				await cards(page).last().scrollIntoViewIfNeeded();
				await expect(cards(page).last()).toBeInViewport({ ratio: 1 });
				for (const name of ['Done', 'Retry']) await expect(page.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 });
			}
			await page.getByRole('button', { name: 'Retry', exact: true }).click();
			await expect(page.getByRole('progressbar', { name: 'Lesson progress' })).toBeVisible();
		});
	});
}

test.describe('motion', () => {
	// The suite runs with reduced motion; these two set it themselves.
	test.use({
		viewport: { width: 1440, height: 900 },
		reducedMotion: 'no-preference'
	});
	test.slow();

	const delay = (locator: Locator) => locator.evaluate((element) => getComputedStyle(element).animationDelay);

	test('cards rise 500 ms apart after the title lands, and the buttons follow the last card', async ({ page }) => {
		await sitExam(page, (index) => index === 0);
		await expect(heading(page)).toBeFocused();
		// The title flies in: 500 in, 500 held, 400 to rest.
		await expect(page.locator('.ghost')).toHaveCount(1);
		// The buttons are out of reach until they show.
		await expect(page.getByRole('contentinfo')).toHaveAttribute('inert', '');
		for (let index = 0; index < 5; index++) expect(await delay(cards(page).nth(index))).toBe(`${1.4 + index * 0.5}s`);
		expect(await delay(page.locator('h1 .score'))).toBe('1.4s');
		expect(await delay(page.getByRole('contentinfo'))).toBe('3.9s');
		// The passed path lights after the last card: its label waits at the route's 60%.
		const pathLabel = page.locator(`.label[data-key="path:${EXAM_PATH.id}"]`);
		await expect(pathLabel).toHaveCSS('opacity', '0.6');
		await settle(page);
		await expect(page.locator('.ghost')).toHaveCount(0);
		await expect(pathLabel).toHaveCSS('opacity', '1');
		await expect(page.getByRole('contentinfo')).not.toHaveAttribute('inert');

		// Turning to portrait and back shows the result at rest: the arrival plays once.
		await page.setViewportSize({ width: 390, height: 844 });
		await expect(page.locator('svg.ring')).toBeVisible();
		await page.setViewportSize({ width: 1440, height: 900 });
		await expect(heading(page)).toBeVisible();
		await expect(page.locator('.ghost')).toHaveCount(0);
		expect(await cards(page).first().evaluate((element) => getComputedStyle(element).animationName)).toBe('none');
		await expect(page.getByRole('contentinfo')).not.toHaveAttribute('inert');
	});

	test('Reduce effects: the screen fades in over 150 ms, and nothing else moves', async ({ page }) => {
		await page.addInitScript(() => localStorage.setItem('facet:v1:reduce-effects', '1'));
		await sitExam(page, (index) => index === 0);
		await expect(heading(page)).toBeFocused();
		const split = page.locator('.split');
		const [name, duration] = await split.evaluate((element) => [getComputedStyle(element).animationName, getComputedStyle(element).animationDuration]);
		expect(name).toMatch(/fade$/);
		expect(duration).toBe('0.15s');
		await expect(page.locator('.ghost')).toHaveCount(0);
		for (const one of await cards(page).all()) expect(await one.evaluate((element) => getComputedStyle(element).animationName)).toBe('none');
		expect(await page.getByRole('contentinfo').evaluate((element) => getComputedStyle(element).animationName)).toBe('none');
		// Every lit label shows at once, at full brightness, and the buttons can be reached.
		for (const label of await page.locator('.label[data-key]').all()) await expect(label).toHaveCSS('opacity', '1');
		await expect(page.getByRole('contentinfo')).not.toHaveAttribute('inert');
		expect(await violations(page)).toEqual([]);
	});
});
