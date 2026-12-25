import { expect, test, type Page } from './fixtures';
import { isChoiceQuestion } from '../src/lib/content/schema.ts';
import { plainText } from '../src/lib/markdown/render.ts';
import { deck, firstWrongId } from './helpers';
import { answerRight, answerWrong, current, next, optionLabel, panel, pick, primary, summaryHeading, violations } from './learn-helpers';
import { ATTEMPTS_KEY, forgetAnswers } from './seed';

// Follow-ups, the attempt log and follow-up flags on the lesson screen (/play/<deck>). The rest of the
// loop is in learn.spec.ts, the '...' menu in lesson-menu.spec.ts.

// Every card is multiple choice with no worked example, so a fresh device opens on its first card.
const URL = `/play/${deck.id}`;
const pool = deck.questions.filter(isChoiceQuestion);
const first = pool[0]!;
const text = (markdown: string) => plainText(markdown, 1000);

const followUpLabel = (page: Page) => page.getByText('Follow-up', { exact: true });
const progress = (page: Page) => page.getByRole('progressbar', { name: 'Lesson progress' });

/** Opens the lesson on its first card and answers it wrong with `wrongId`, then Continues to its follow-up. */
async function toFollowUp(page: Page, wrongId: string) {
	await page.goto(URL);
	expect((await current(page, pool)).id).toBe(first.id);
	await pick(page, optionLabel(first, wrongId));
	await primary(page).click();
	await primary(page).click();
	await expect(followUpLabel(page)).toBeVisible();
}

test.describe('follow-ups', () => {
	test('each wrong option leads to its own follow-up', async ({ page }) => {
		const wrongs = first.options.filter((option) => option.id !== first.correct);
		const prompts = new Set<string>();
		for (const option of wrongs) {
			// The last round's miss was saved on the way out, and a lesson plays unanswered questions first.
			await forgetAnswers(page);
			await toFollowUp(page, option.id);
			const heading = page.getByRole('heading', { level: 1 });
			await expect(heading).toHaveText(`Follow-up: ${text(first.followUps[option.id]!.prompt)}`);
			prompts.add((await heading.innerText()).trim());
		}
		expect(prompts.size).toBe(wrongs.length);
	});

	test('a right follow-up says so with its explanation, then moves on', async ({ page }) => {
		const wrongId = firstWrongId(first);
		const followUp = first.followUps[wrongId]!;
		await toFollowUp(page, wrongId);
		await pick(page, text(followUp.options.find((option) => option.id === followUp.correct)!.text));
		await primary(page).click();

		await expect(panel(page)).toHaveAccessibleName('Correct');
		await expect(panel(page)).toContainText(text(followUp.explanation));
		await expect(page.getByRole('status')).toHaveText(`Correct. ${text(followUp.explanation)}`);
		expect(await violations(page)).toEqual([]);
		await next(page);
		await expect(followUpLabel(page)).toHaveCount(0);
		await expect(progress(page)).toHaveAttribute('aria-valuenow', '1');
	});

	test('a wrong follow-up marks the right answer and explains, with no further follow-up', async ({ page }) => {
		const wrongId = firstWrongId(first);
		const followUp = first.followUps[wrongId]!;
		const right = followUp.options.find((option) => option.id === followUp.correct)!;
		await toFollowUp(page, wrongId);
		await pick(page, text(followUp.options.find((option) => option.id !== followUp.correct)!.text));
		await primary(page).click();

		await expect(panel(page)).toHaveAccessibleName('Not quite');
		await expect(page.getByRole('radio', { name: `${text(right.text)} , the right answer`, exact: true })).toBeDisabled();
		await expect(panel(page)).toContainText(text(followUp.explanation));
		await expect(page.getByRole('status')).toHaveText(`Not quite. The right answer: ${text(right.text)}. ${text(followUp.explanation)}`);
		expect(await violations(page)).toEqual([]);
		await next(page);
		await expect(followUpLabel(page)).toHaveCount(0);
		await expect(progress(page)).toHaveAttribute('aria-valuenow', '1');
	});
});

test('finishing records every attempt, with each miss and how its follow-up went', async ({ page }) => {
	await page.goto(URL);
	// The first card missed with its follow-up right, the second with it wrong, the rest right.
	for (let index = 0; index < pool.length; index++) {
		const question = await current(page, pool);
		if (index < 2) await answerWrong(page, question, index === 0);
		else await answerRight(page, question);
	}
	await expect(summaryHeading(page)).toHaveAccessibleName(new RegExp(`${pool.length - 2} of ${pool.length} right the first time$`));

	const attempts = await page.evaluate(
		(key) => JSON.parse(localStorage.getItem(key) ?? '[]') as { deckId: string; correct: boolean; followUp?: { correct: boolean } }[],
		ATTEMPTS_KEY
	);
	expect(attempts).toHaveLength(pool.length);
	expect(attempts.every((attempt) => attempt.deckId === deck.id)).toBe(true);
	// Only a miss has a follow-up; one was answered right and one wrong.
	for (const attempt of attempts) expect(Boolean(attempt.followUp)).toBe(!attempt.correct);
	expect(attempts.filter((attempt) => attempt.followUp).map((attempt) => attempt.followUp!.correct).sort()).toEqual([false, true]);
});

const savedAttempts = (page: Page) =>
	page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '[]') as { questionId: string; correct: boolean; followUp?: unknown }[], ATTEMPTS_KEY);

test.describe('a marked answer is saved when the learner leaves before moving past it', () => {
	const miss = { questionId: first.id, pickedId: firstWrongId(first), correct: false };

	test('quitting in the follow-up saves the miss, and the home counts it for Review', async ({ page }) => {
		await toFollowUp(page, miss.pickedId);
		await page.getByRole('button', { name: 'Quit lesson' }).click();
		await page.getByRole('dialog', { name: 'Quit this lesson?' }).getByRole('button', { name: 'Quit' }).click();
		await expect(page).toHaveURL(/\/$/);
		expect(await savedAttempts(page)).toMatchObject([miss]);
		expect((await savedAttempts(page))[0]).not.toHaveProperty('followUp');
		// Read from the log as the home opens, so the miss was saved before that.
		await expect(page.getByRole('link', { name: 'Review, 1 due' })).toBeVisible();
	});

	test('a reload on the feedback saves the miss, once', async ({ page }) => {
		await page.goto(URL);
		await pick(page, optionLabel(await current(page, pool), miss.pickedId));
		await primary(page).click();
		await expect(panel(page)).toHaveAccessibleName('Not quite');
		await page.reload();
		await current(page, pool);
		expect(await savedAttempts(page)).toMatchObject([miss]);
	});

	test('a page the browser brings back goes on without saving the answer twice', async ({ page }) => {
		await toFollowUp(page, miss.pickedId);
		await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
		expect(await savedAttempts(page)).toMatchObject([miss]);
		const followUp = first.followUps[miss.pickedId]!;
		await pick(page, text(followUp.options.find((option) => option.id === followUp.correct)!.text));
		await primary(page).click();
		await next(page);
		await expect(progress(page)).toHaveAttribute('aria-valuenow', '1');
		expect(await savedAttempts(page)).toHaveLength(1);
	});
});

test('a follow-up is flagged apart from its question, and Settings lists both', async ({ page }) => {
	const more = page.getByRole('button', { name: 'More options' });
	const menu = page.getByRole('menu', { name: 'Question options' });
	const sheet = page.getByRole('dialog', { name: 'Flag this question' });
	async function flag(note: string) {
		await more.click();
		await menu.getByRole('menuitem', { name: 'Flag this question' }).click();
		await sheet.getByRole('textbox', { name: /What looks wrong/ }).fill(note);
		await sheet.getByRole('button', { name: 'Save' }).click();
		await expect(sheet).toBeHidden();
	}

	await page.goto(URL);
	expect((await current(page, pool)).id).toBe(first.id);
	await flag('The question is unclear.');
	await pick(page, optionLabel(first, firstWrongId(first)));
	await primary(page).click();
	await primary(page).click();
	await expect(followUpLabel(page)).toBeVisible();
	// The question's flag does not carry over: the follow-up is not flagged yet.
	await flag('The follow-up is unclear.');

	await page.goto('/settings');
	const settings = page.getByRole('dialog', { name: 'Settings' });
	await settings.getByRole('button', { name: 'Flagged questions' }).click();
	const flags = page.locator('dialog:not(.sheet)');
	await expect(flags.getByRole('button', { name: /The question is unclear\./ })).toBeVisible();
	await expect(flags.getByRole('button', { name: /The follow-up is unclear\./ })).toBeVisible();
	expect(await violations(page)).toEqual([]);
});
