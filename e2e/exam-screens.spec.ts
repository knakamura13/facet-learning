import { expect, test, type Page } from './fixtures';
import { loadCurriculum } from '../src/lib/content/loadCurriculum.ts';
import { addDays, localDay } from '../src/lib/domain/days.ts';
import { curriculumAt } from '../src/lib/domain/depth.ts';
import { EXAM_SIZE, drawExam } from '../src/lib/domain/exam.ts';
import { examDrills } from '../src/lib/domain/mastery.ts';
import { answerRight, answerWrong, decks, expectMissType, expectScoreRing, onScreen, violations } from './learn-helpers';
import { seed } from './seed';

// The exam on the new lesson screen (#218, Lesson log "Exam flow"): the sitting (frame 31148), not
// passed (31187) and passed with its tree moment (31321, #219), at the phone, landscape and desktop
// sizes the frames use. Landscape and desktop results are the split (#220): result-split.spec.ts
// checks their layout and their tree moment, and here only the flow.

const curriculum = loadCurriculum('content/curriculum', 'content/decks');
const PATH = curriculum.branches.flatMap((branch) => branch.paths).find((path) => path.id === 'arrays-and-strings')!;
const CHECKPOINT = PATH.checkpoints[0]!;
const teaching = curriculum.drills.filter((drill) => drill.pathId === PATH.id && (drill.disposition === 'keep' || drill.disposition === 'rewrite'));
const exam = curriculum.drills.filter((drill) => drill.pathId === PATH.id && drill.disposition === 'exam');
const examQuestions = exam.map((drill) => decks.find((deck) => deck.id === drill.deckId)!.questions.find((question) => question.id === drill.questionId)!);

/** Every skill of the path mastered days ago, so the checkpoint can be sat; `passedBefore` adds an earlier pass. */
async function ready(page: Page, passedBefore = false) {
	const day = addDays(localDay(new Date()), -5);
	const answered = (drills: typeof teaching, on: string) =>
		drills.map((drill) => ({ id: `seed-${on}-${drill.questionId}`, at: `${on}T12:00:00.000Z`, day: on, deckId: drill.deckId, questionId: drill.questionId, pickedId: 'seeded', correct: true }));
	await seed(page, [...answered(teaching, day), ...(passedBefore ? answered(exam, addDays(day, 1)) : [])]);
	await page.goto(`/exam/${CHECKPOINT.id}`);
	await expect(page.getByRole('banner').getByText(CHECKPOINT.title, { exact: true })).toBeVisible();
}

async function sit(page: Page, miss: (index: number) => boolean) {
	for (let index = 0; index < exam.length; index++) {
		const question = await onScreen(page, examQuestions);
		if (miss(index)) await answerWrong(page, question);
		else await answerRight(page, question);
	}
}

const resultTitle = (page: Page, title: string) => page.getByRole('banner').getByText(title, { exact: true });
const misses = (page: Page) => page.getByRole('list', { name: 'Missed questions' }).getByRole('listitem');

for (const viewport of [
	{ width: 390, height: 844 },
	{ width: 844, height: 390 },
	{ width: 1440, height: 900 }
]) {
	test.describe(`exam at ${viewport.width}x${viewport.height}`, () => {
		test.use({ viewport });
		// Five questions on a busy machine can pass 30 seconds.
		test.slow();

		test('a sitting shows the checkpoint title, five segments and no worked-example link', async ({ page }) => {
			await ready(page);
			await onScreen(page, examQuestions);
			await expect(page.getByRole('progressbar', { name: 'Lesson progress' })).toHaveAttribute('aria-valuemax', '5');
			await expect(page.getByRole('button', { name: 'Walk through a worked example' })).toHaveCount(0);
			expect(await violations(page)).toEqual([]);
			// An exam item never joins Review, so the menu offers only the flag.
			await page.getByRole('button', { name: 'More options' }).click();
			await expect(page.getByRole('menuitem', { name: 'Flag this question' })).toBeVisible();
			await expect(page.getByRole('menuitem', { name: /Review/ })).toHaveCount(0);
		});

		test('not passed: the score, each miss with its skill, then Review and Done', async ({ page }) => {
			test.skip(viewport.width > viewport.height, 'the split result has its own spec');
			await ready(page);
			await sit(page, (index) => index < 2);
			await expect(resultTitle(page, 'Exam not passed')).toBeVisible();
			await expect(page.getByRole('heading', { level: 1, name: 'Exam not passed 3 of 5 right the first time' })).toBeFocused();
			await expect(misses(page)).toHaveCount(2);
			// Each miss names the skills it tests, under its title.
			for (const index of [0, 1]) await expect(misses(page).nth(index)).toContainText(/Read a zero-based index|Trace a scan|Read a slice/);
			await expectScoreRing(page);
			await expectMissType(page);
			await expect(page.getByRole('button', { name: 'Review', exact: true })).toBeVisible();
			await expect(page.getByRole('button', { name: 'Done', exact: true })).toBeVisible();
			expect(await violations(page)).toEqual([]);
		});

		test('not passed at 4 of 5: says the miss was the only question of its kind', async ({ page }) => {
			// Every kind has two items in this pool of six, so any draw of five holds one kind once. With
			// Math.random fixed, the draw is known here too.
			const shown = curriculumAt(curriculum, 'interview');
			const path = shown.branches.flatMap((branch) => branch.paths).find((one) => one.id === 'tree-answers')!;
			const checkpoint = path.checkpoints[0]!;
			const drawn = drawExam(examDrills(path, shown.drills).get(checkpoint.id)!, checkpoint.mix, EXAM_SIZE, () => 0);
			const only = drawn.find((drill) => drill.covers.some((kind) => checkpoint.mix.includes(kind) && drawn.filter((one) => one.covers.includes(kind)).length === 1))!;
			const day = addDays(localDay(new Date()), -5);
			const known = curriculum.drills.filter((drill) => drill.disposition !== 'retire' && !(drill.pathId === path.id && drill.disposition === 'exam'));
			await page.addInitScript(() => (Math.random = () => 0));
			await seed(page, known.map((drill) => ({ id: `seed-${drill.questionId}`, at: `${day}T12:00:00.000Z`, day, deckId: drill.deckId, questionId: drill.questionId, pickedId: 'seeded', correct: true })));
			await page.goto(`/exam/${checkpoint.id}`);
			const pool = drawn.map((drill) => decks.find((deck) => deck.id === drill.deckId)!.questions.find((question) => question.id === drill.questionId)!);
			for (let index = 0; index < drawn.length; index++) {
				const question = await onScreen(page, pool);
				if (question.id === only.questionId) await answerWrong(page, question);
				else await answerRight(page, question);
			}
			await expect(page.getByText('Exam not passed', { exact: true })).toBeVisible();
			await expect(page.getByText('You can miss one, but this was the only question of its kind.')).toBeVisible();
			await expect(page.getByRole('heading', { level: 1, name: /4 of 5 right the first time$/ })).toBeVisible();
			expect(await violations(page)).toEqual([]);
		});

		test('passed: the score, the miss, then Done', async ({ page }) => {
			await ready(page);
			// One miss still passes, and sits on the card.
			await sit(page, (index) => index === 0);
			if (viewport.width < viewport.height) {
				await expect(resultTitle(page, 'Exam passed!')).toBeVisible();
				await expect(page.getByRole('heading', { level: 1, name: 'Exam passed! 4 of 5 right the first time' })).toBeFocused();
				await expect(misses(page)).toHaveCount(1);
				await expectScoreRing(page);
				await expectMissType(page);
				// The tree moment: the passed path, then every path it opened, between the ring and the card.
				const tree = page.getByRole('img', { name: /^Arrays and strings, then the paths it opened: / });
				await expect(tree).toBeVisible();
				await expect(tree).toHaveAccessibleName(/Names and objects/);
				await expect(tree).toHaveAccessibleName(/Exact search/);
				const [ring, area, card] = await Promise.all([page.locator('svg.ring').boundingBox(), tree.boundingBox(), page.locator('section.misses').boundingBox()]);
				expect(area!.y).toBeGreaterThanOrEqual(ring!.y + ring!.height - 0.5);
				expect(area!.y + area!.height).toBeLessThanOrEqual(card!.y + 0.5);
				expect(area!.height).toBeGreaterThanOrEqual(219);
				await expect(page.getByRole('button', { name: 'Review', exact: true })).toHaveCount(0);
				expect(await violations(page)).toEqual([]);
			} else await expect(page.getByRole('heading', { level: 1, name: 'Exam passed! 4 of 5 right the first time' })).toBeFocused();
			await page.getByRole('button', { name: 'Done', exact: true }).click();
			await expect(page).toHaveURL(/\/$/);
			// Sat today: the exam page sends a second sitting back to the tree.
			await page.goto(`/exam/${CHECKPOINT.id}`);
			await expect(page).toHaveURL(/\/$/);
		});
	});
}

test.describe('exam at 390x844, a retake', () => {
	test.use({ viewport: { width: 390, height: 844 } });
	test.slow();

	test('a pass that opens nothing new has no tree: the score, then Done', async ({ page }) => {
		await ready(page, true);
		await sit(page, () => false);
		await expect(resultTitle(page, 'Exam passed!')).toBeVisible();
		await expect(page.getByRole('img', { name: /then the paths it opened/ })).toHaveCount(0);
		await expectScoreRing(page);
		expect(await violations(page)).toEqual([]);
	});
});
