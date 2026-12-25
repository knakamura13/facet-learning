import { expect, test, type Locator, type Page } from './fixtures';
import { loadCurriculum } from '../src/lib/content/loadCurriculum.ts';
import type { Question } from '../src/lib/content/schema.ts';
import { addDays, localDay } from '../src/lib/domain/days.ts';
import { pathNode } from './helpers';
import { answerRight, decks, onScreen, summaryHeading } from './learn-helpers';
import { seed } from './seed';

// The release journey (#9): a learner goes from a first drill to a multi-concept exam through the
// app alone, across days, and an exam stays locked while one skill it needs is not mastered,
// including a skill on another path, then opens once that skill is mastered. Nothing here
// hard-codes the schedule or the mastery rule, which the pilot may still change: the learner
// simply does what the app offers each day.

const curriculum = loadCurriculum('content/curriculum', 'content/decks');
const paths = curriculum.branches.flatMap((branch) => branch.paths);
const pathOf = (id: string) => paths.find((path) => path.id === id)!;
const skillTitle = (id: string) => paths.flatMap((path) => path.skills).find((skill) => skill.id === id)!.title;

/** Every question in the decks a path's drills come from: what its lessons, reviews and exam can show. */
function questionsOf(...pathIds: string[]): Question[] {
	const deckIds = new Set(curriculum.drills.filter((drill) => pathIds.includes(drill.pathId)).map((drill) => drill.deckId));
	return decks.filter((deck) => deckIds.has(deck.id)).flatMap((deck) => deck.questions);
}

const panel = (page: Page, title: string) => page.getByRole('dialog', { name: title });
const primary = (page: Page, title: string) => panel(page, title).locator('.primary');
/** A row of the path panel by its exact title; its glyph is named by the row's state. */
const rowState = (page: Page, pathTitle: string, rowTitle: string) =>
	panel(page, pathTitle)
		.getByRole('listitem')
		.filter({ has: page.getByText(rowTitle, { exact: true }) })
		.getByRole('img');

/**
 * The tree home, once it has read the attempt log. The page is prerendered with no progress and reads
 * the log after it loads, along with the header's Review count, so a path the learner has worked on
 * leaving 'Not started' is the sign both are current.
 */
async function home(page: Page, worked?: string) {
	await page.goto('/');
	if (worked) await expect(pathNode(page, worked)).not.toHaveAccessibleName(new RegExp(`^${worked}, Not started`));
}

async function openPath(page: Page, title: string, worked = false) {
	await home(page, worked ? title : undefined);
	const node = pathNode(page, title);
	await expect(node).toHaveAccessibleName(new RegExp(`^${title}, `));
	await node.dispatchEvent('click');
	await expect(panel(page, title)).toBeVisible();
}

/** Answers right until `done` shows, closing the worked example a first visit opens. Returns how many were answered. */
async function answerUntil(page: Page, pool: Question[], done: Locator): Promise<number> {
	const example = page.getByRole('dialog', { name: 'Worked example' });
	for (let answered = 0; answered < 60; answered++) {
		await expect(done.or(page.locator('fieldset').first())).toBeVisible();
		if (await done.isVisible()) return answered;
		if (await example.isVisible()) await page.keyboard.press('Escape');
		await answerRight(page, await onScreen(page, pool));
	}
	throw new Error('the session never ended');
}

/** Noon on `offset` days from now, so a day never rolls over mid-step. */
function noon(offset: number): Date {
	const date = new Date();
	date.setHours(12, 0, 0, 0);
	date.setDate(date.getDate() + offset);
	return date;
}

test.describe('release journey', () => {
	test('a new learner goes from the first lesson to a passed exam over several days, and the exam opens only once every skill is mastered', async ({
		page
	}) => {
		test.setTimeout(240_000);
		const path = pathOf(paths[0]!.id);
		const checkpoint = path.checkpoints[0]!;
		// Pointer scans waits on this path alone.
		const next = paths.find((candidate) => candidate.title === 'Pointer scans')!;
		expect(next.after).toEqual([path.id]);
		const pool = questionsOf(path.id);

		// Day 0: a fresh install. The first path is open, the one after it is not. The clock runs on
		// its own, as a real one does, so each answer gets its own time.
		await page.clock.install({ time: noon(0) });
		await openPath(page, path.title);
		await expect(pathNode(page, next.title)).toHaveAccessibleName(new RegExp(`^${next.title}, Locked`));
		await expect(primary(page, path.title)).toHaveText('Start');
		await primary(page, path.title).click();
		await expect(page).toHaveURL(/\/play\//);
		await answerUntil(page, pool, summaryHeading(page));

		// Every lesson question is answered right, but the exam waits for spaced review.
		await openPath(page, path.title, true);
		await expect(rowState(page, path.title, checkpoint.title)).toHaveAccessibleName('Locked');
		await expect(panel(page, path.title)).toContainText('More in Review tomorrow');
		await expect(primary(page, path.title)).toHaveText('Practice');

		// Each later day: do the review the home screen offers, then look at the path again.
		let opened: number | null = null;
		const reviewed: number[] = [];
		for (let day = 1; day <= 14 && opened === null; day++) {
			await page.clock.setSystemTime(noon(day));
			// The path stays open when the page loads again, and Review is out of the way while it is.
			await panel(page, path.title).getByRole('button', { name: 'Close' }).click();
			await expect(panel(page, path.title)).toHaveCount(0);
			await home(page, path.title);
			const due = page.getByRole('link', { name: /^Review, \d+ due$/ });
			await expect(due.or(page.getByRole('button', { name: 'Review, nothing due' }))).toBeVisible();
			if (await due.isVisible()) {
				await due.click();
				await expect(page).toHaveURL(/\/review/);
				expect(await answerUntil(page, pool, summaryHeading(page))).toBeGreaterThan(0);
				reviewed.push(day);
			}
			await openPath(page, path.title, true);
			if ((await primary(page, path.title).innerText()).trim() === 'Take exam') opened = day;
			else await expect(rowState(page, path.title, checkpoint.title)).toHaveAccessibleName('Locked');
		}
		test.info().annotations.push({ type: 'schedule', description: `reviewed on days ${reviewed.join(', ')}; exam opened on day ${opened}` });
		expect(opened, 'the exam never opened within two weeks of right answers').not.toBeNull();
		await expect(rowState(page, path.title, checkpoint.title)).toHaveAccessibleName('Ready');

		// The exam: pass it, and the next path opens.
		await primary(page, path.title).click();
		await expect(page).toHaveURL(`/exam/${checkpoint.id}`);
		await answerUntil(page, pool, page.getByText('Exam passed!', { exact: true }));
		await page.goto('/');
		await expect(pathNode(page, next.title)).toHaveAccessibleName(new RegExp(`^${next.title}, Not started`));
		await page.reload();
		await expect(pathNode(page, next.title)).toHaveAccessibleName(new RegExp(`^${next.title}, Not started`));
	});

	test('an exam waits on a skill from another path, and opens once that skill is mastered again', async ({ page }) => {
		// Prefix counts' checkpoint lists skills from Hash lookups and Arrays and strings as well as its own.
		const target = pathOf('prefix-counts');
		const checkpoint = target.checkpoints[0]!;
		const skillPath = pathOf('hash-lookups');
		const skill = 'maintain-seen';
		expect(checkpoint.requires).toContain(skill);
		expect(skillPath.skills.map((one) => one.id)).toContain(skill);

		// Every lesson drill answered right and every other exam passed, days ago. Then yesterday one
		// drill of the outside skill was missed, so only that skill is not mastered.
		const today = localDay(new Date());
		const answer = (drill: (typeof curriculum.drills)[number], daysAgo: number, correct: boolean, tag: string) => {
			const day = addDays(today, -daysAgo);
			return { id: `${tag}-${drill.deckId}-${drill.questionId}`, at: `${day}T12:00:00.000Z`, day, deckId: drill.deckId, questionId: drill.questionId, pickedId: 'seeded', correct };
		};
		const lessons = curriculum.drills.filter((drill) => drill.disposition === 'keep' || drill.disposition === 'rewrite');
		const exams = curriculum.drills.filter((drill) => drill.disposition === 'exam' && drill.pathId !== target.id);
		const missed = lessons.find((drill) => drill.pathId === skillPath.id && drill.skillId === skill)!;
		await seed(page, [...lessons.map((drill) => answer(drill, 5, true, 'learn')), ...exams.map((drill) => answer(drill, 4, true, 'pass')), answer(missed, 1, false, 'miss')]);

		// The exam is locked, though every skill on its own path is done. Its row names the skill it
		// still needs, and the panel's button leads there: Review, since that skill was missed.
		await openPath(page, target.title);
		for (const own of target.skills) await expect(rowState(page, target.title, own.title)).toHaveAccessibleName('Done');
		await expect(rowState(page, target.title, checkpoint.title)).toHaveAccessibleName('Locked');
		await expect(
			panel(page, target.title)
				.getByRole('listitem')
				.filter({ has: page.getByText(checkpoint.title, { exact: true }) })
		).toContainText(`Needs 1 more: ${skillTitle(skill)}`);
		await expect(primary(page, target.title)).toHaveText('Review');
		await expect(primary(page, target.title)).toHaveAttribute('href', `/review?skill=${skill}`);

		// Following it reviews the missed skill today, which brings it back.
		await primary(page, target.title).click();
		await expect(page).toHaveURL(/\/review\?skill=/);
		await answerUntil(page, questionsOf(skillPath.id), summaryHeading(page));

		await openPath(page, skillPath.title);
		await expect(rowState(page, skillPath.title, skillTitle(skill))).toHaveAccessibleName('Done');
		await openPath(page, target.title);
		await expect(rowState(page, target.title, checkpoint.title)).toHaveAccessibleName('Ready');
		await expect(primary(page, target.title)).toHaveText('Take exam');
		await expect(primary(page, target.title)).toHaveAttribute('href', `/exam/${checkpoint.id}`);
	});
});
