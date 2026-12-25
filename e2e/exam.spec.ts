import { expect, test, type Page } from './fixtures';
import { loadCurriculum } from '../src/lib/content/loadCurriculum.ts';
import { addDays, localDay } from '../src/lib/domain/days.ts';
import { isChoiceQuestion } from '../src/lib/content/schema.ts';
import { currentQuestionAny, firstWrongId, pathNode } from './helpers';
import { answerRight, answerWrong, decks, onScreen, optionLabel, panel, pick, primary, violations } from './learn-helpers';
import { seed } from './seed';

const curriculum = loadCurriculum('content/curriculum', 'content/decks');
const PATH = 'arrays-and-strings';
const CHECKPOINT = curriculum.branches.flatMap((branch) => branch.paths).find((path) => path.id === PATH)!.checkpoints[0]!;
const teaching = curriculum.drills.filter((drill) => drill.pathId === PATH && (drill.disposition === 'keep' || drill.disposition === 'rewrite'));
const exam = curriculum.drills.filter((drill) => drill.pathId === PATH && drill.disposition === 'exam');

function attempts(drills: typeof teaching, correct: boolean[] | true, daysAgo = 3) {
	const day = addDays(localDay(new Date()), -daysAgo);
	return drills.map((drill, index) => ({
		id: `seed-${drill.questionId}-${daysAgo}`,
		at: `${day}T12:00:00.000Z`,
		day,
		deckId: drill.deckId,
		questionId: drill.questionId,
		pickedId: 'seeded',
		correct: correct === true ? true : correct[index]!
	}));
}

const masteredPath = () => attempts(teaching, true, 5);
const questionOf = (drill: (typeof exam)[number]) => decks.find((deck) => deck.id === drill.deckId)!.questions.find((question) => question.id === drill.questionId)!;
const teachingQuestions = teaching.map(questionOf);
const examQuestions = exam.map(questionOf);
const skillTitle = (id: string) => curriculum.branches.flatMap((branch) => branch.paths).flatMap((path) => path.skills).find((skill) => skill.id === id)!.title;

const NEXT = 'Pointer scans';
const PATH_TITLE = curriculum.branches.flatMap((branch) => branch.paths).find((path) => path.id === PATH)!.title;

/** The exam page, not sent back to the tree: the checkpoint can be sat. */
async function openExam(page: Page) {
	await page.goto(`/exam/${CHECKPOINT.id}`);
	await expect(page).toHaveURL(`/exam/${CHECKPOINT.id}`);
	await expect(page.getByRole('banner').getByText(CHECKPOINT.title, { exact: true })).toBeVisible();
}

/** Sits the whole exam, missing the items `miss` names by their place in the sitting. Returns the missed questions. */
async function sit(page: Page, miss: (index: number) => boolean = () => false) {
	const missed: string[] = [];
	for (let index = 0; index < exam.length; index++) {
		const question = await onScreen(page, examQuestions);
		if (miss(index)) {
			missed.push(question.id);
			await answerWrong(page, question);
		} else await answerRight(page, question);
	}
	return missed;
}

/** The result's title sits in the top bar. */
// The phone shows the title in the top bar; desktop and landscape in the split's heading (#220).
// Unscoped: the split's flying copy of the title exists only with motion, and the suite runs reduced.
const resultTitle = (page: Page, title: string) => page.getByText(title, { exact: true });

/** Pointer scans waits on this checkpoint: the tree names it Locked until it is passed. */
async function nextPathReads(page: Page, status: 'Locked' | 'Not started') {
	await page.goto('/');
	await expect(pathNode(page, NEXT)).toHaveAccessibleName(new RegExp(`^${NEXT}, ${status}`));
}

test.describe('checkpoint exam', () => {
	test('a locked checkpoint sends the learner back to the tree', async ({ page }) => {
		await page.goto(`/exam/${CHECKPOINT.id}`);
		await expect(page).toHaveURL(/\/$/);
	});

	test('an unknown checkpoint shows the not-found page', async ({ page }) => {
		await page.goto('/exam/not-a-checkpoint');
		await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
	});

	test('once its skills are mastered the exam opens, and sitting it right passes it', async ({ page }) => {
		await seed(page, masteredPath());
		await openExam(page);

		await sit(page);
		await expect(resultTitle(page, 'Exam passed!')).toBeVisible();
		await nextPathReads(page, 'Not started');
	});

	test('a sitting with too many first-try misses leaves the exam available', async ({ page }) => {
		const missed = attempts(exam, exam.map((_, index) => index > 1));
		await seed(page, [...masteredPath(), ...missed]);
		await openExam(page);
		await nextPathReads(page, 'Locked');
	});

	test('a passed exam stays passed when a skill is later missed', async ({ page }) => {
		const day = (daysAgo: number) => addDays(localDay(new Date()), -daysAgo);
		const miss = { ...attempts(teaching.slice(0, 1), [false], 0)[0]!, id: 'later-miss', day: day(0) };
		await seed(page, [...masteredPath(), ...attempts(exam, true, 2), miss]);
		await nextPathReads(page, 'Not started');
	});

	test('the path after a checkpoint stays locked until that checkpoint is passed', async ({ page }) => {
		// Mastering every skill of Arrays and strings is not enough to open Pointer scans.
		await seed(page, masteredPath());
		await nextPathReads(page, 'Locked');
	});

	test('passing the checkpoint opens the next path', async ({ page }) => {
		await seed(page, [...masteredPath(), ...attempts(exam, true, 2)]);
		await nextPathReads(page, 'Not started');
	});

	test('a failed sitting names the skill each miss tests, and Review opens a review of them', async ({ page }) => {
		await seed(page, masteredPath());
		await openExam(page);
		// Two misses are one too many.
		const missed = await sit(page, (index) => index < 2);
		await expect(resultTitle(page, 'Exam not passed')).toBeVisible();
		await expect(page.getByText('You missed 2, and passing allows 1.')).toBeVisible();
		// The phone's misses list, or the split's cards that hold a miss.
		const misses = page.getByRole('listitem').filter({ has: page.locator('.question') });
		await expect(misses).toHaveCount(2);
		for (const [index, id] of missed.entries()) {
			const tests = exam.find((drill) => drill.questionId === id)!.tests ?? [];
			if (tests.length > 0) await expect(misses.nth(index)).toContainText(tests.map(skillTitle).join(', '));
		}
		// The path sheet's State 3 says when a retake counts, so the result does not.
		await expect(page.getByText(/tomorrow|another day/i).filter({ visible: true })).toHaveCount(0);

		await page.getByRole('button', { name: 'Review', exact: true }).click();
		await expect(page).toHaveURL(new RegExp(`/exam/${CHECKPOINT.id}/review`));
		await expect(page.getByRole('banner').getByText('Review', { exact: true })).toBeVisible();
		await onScreen(page, teachingQuestions);

		// A second sitting today would not count, so the exam sends the learner to the tree, whose
		// path sheet says to retake tomorrow.
		await page.goto(`/exam/${CHECKPOINT.id}`);
		await expect(page).toHaveURL(/\/$/);
	});

	// Codex on PR 248, Kyle's rule (2026-12-01): a sitting begun today is the day's sitting, and
	// leaving it partway ends it. A fresh sitting the same day would mix with its answers.
	test('quitting partway ends today\'s sitting: no fresh sitting, and the path sheet says retake tomorrow', async ({ page }) => {
		await seed(page, masteredPath());
		await openExam(page);
		for (let index = 0; index < 2; index++) await answerRight(page, await onScreen(page, examQuestions));
		await page.getByRole('button', { name: 'Quit lesson' }).click();
		const sheet = page.getByRole('dialog', { name: 'Quit this exam?' });
		await expect(sheet).toContainText("ends today's sitting");
		await sheet.getByRole('button', { name: 'Quit', exact: true }).click();
		await expect(page).toHaveURL(/\/$/);

		await page.goto(`/exam/${CHECKPOINT.id}`);
		await expect(page).toHaveURL(/\/$/);
		const node = pathNode(page, PATH_TITLE);
		await expect(node).toHaveAccessibleName(new RegExp(`^${PATH_TITLE}, `));
		await node.dispatchEvent('click');
		const panel = page.getByRole('dialog', { name: PATH_TITLE });
		await expect(panel).toContainText('Retake tomorrow');
		await expect(panel.locator('.primary')).toHaveText('Review');
	});

	test('quitting on a marked first item ends the sitting too', async ({ page }) => {
		await seed(page, masteredPath());
		await openExam(page);
		const question = await onScreen(page, examQuestions);
		if (!isChoiceQuestion(question)) throw new Error(`${question.id} is not the multiple-choice item this test expects`);
		await pick(page, optionLabel(question, firstWrongId(question)));
		await primary(page).click();
		await expect(panel(page)).toBeVisible();
		await page.getByRole('button', { name: 'Quit lesson' }).click();
		await page.getByRole('dialog', { name: 'Quit this exam?' }).getByRole('button', { name: 'Quit', exact: true }).click();
		await expect(page).toHaveURL(/\/$/);
		await page.goto(`/exam/${CHECKPOINT.id}`);
		await expect(page).toHaveURL(/\/$/);
	});

	test('quitting with every item marked can still pass, and the quit sheet does not say otherwise', async ({ page }) => {
		await seed(page, masteredPath());
		await openExam(page);
		for (let index = 0; index < exam.length - 1; index++) await answerRight(page, await onScreen(page, examQuestions));
		const last = await onScreen(page, examQuestions);
		if (!isChoiceQuestion(last)) throw new Error(`${last.id} is not a multiple-choice item`);
		await pick(page, optionLabel(last, last.correct));
		await primary(page).click();
		await expect(panel(page)).toHaveAccessibleName('Correct');
		await page.getByRole('button', { name: 'Quit lesson' }).click();
		const sheet = page.getByRole('dialog', { name: 'Quit this exam?' });
		await expect(sheet).toContainText("can't pass with items left unanswered");
		await sheet.getByRole('button', { name: 'Quit', exact: true }).click();
		await expect(page).toHaveURL(/\/$/);
		await nextPathReads(page, 'Not started');
	});

	// Kyle, 2026-12-01: exam items are answered only on the exam page, so Review never begins the day's sitting.
	test('the day after a failed sitting, Review holds no exam item, and the exam still opens', async ({ page }) => {
		test.slow();
		const failed = attempts(exam, exam.map((_, index) => index > 1), 1);
		await seed(page, [...masteredPath(), ...failed]);
		await page.goto('/review');
		const total = Number(await page.getByRole('progressbar').getAttribute('aria-valuemax'));
		expect(total).toBeGreaterThan(0);
		// Every card is a teaching question: `onScreen` throws on any question outside the pool.
		for (let index = 0; index < total; index++) await answerRight(page, await onScreen(page, teachingQuestions));
		await expect(page.getByText('Review complete!', { exact: true })).toBeVisible();
		await openExam(page);
	});

	test('a review with no usable skills falls back to the whole path, and an unknown checkpoint is not found', async ({ page }) => {
		await seed(page, masteredPath());
		await page.goto(`/exam/${CHECKPOINT.id}/review?skills=nonsense`);
		await onScreen(page, teachingQuestions);
		await page.goto('/exam/not-a-checkpoint/review');
		await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
	});

	test('a path with drills due says how many, and a review sitting holds only one skill', async ({ page }) => {
		const drill = teaching.find((item) => item.skillId)!;
		await seed(page, attempts(teaching, true, 10));
		await page.goto('/');
		await expect(pathNode(page, 'Arrays and strings')).toHaveAccessibleName(/^Arrays and strings, Started, \d+ to review$/);
		await page.goto('/review');
		await expect(page.getByRole('progressbar')).toBeVisible();
		const everything = Number(await page.getByRole('progressbar').getAttribute('aria-valuemax'));
		await page.goto(`/review?skill=${drill.skillId}`);
		await expect(page).toHaveURL(/\/review\?skill=/);
		await expect(page.getByRole('progressbar')).toBeVisible();
		const one = Number(await page.getByRole('progressbar').getAttribute('aria-valuemax'));
		expect(one).toBeGreaterThan(0);
		expect(one).toBeLessThan(everything);
	});

	test('a review limited to an unknown skill shows the usual queue', async ({ page }) => {
		await seed(page, attempts(teaching, true, 10));
		await page.goto('/review');
		const everything = await page.getByRole('progressbar').getAttribute('aria-valuemax');
		await page.goto('/review?skill=nonsense');
		await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuemax', everything!);
	});

	test('the exam page has no accessibility violations', async ({ page }) => {
		await seed(page, masteredPath());
		await openExam(page);
		await onScreen(page, examQuestions);
		expect(await violations(page)).toEqual([]);
	});
});
