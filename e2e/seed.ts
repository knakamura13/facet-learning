import type { Page } from '@playwright/test';
import { addDays, localDay } from '../src/lib/domain/days.ts';
import { isChoiceQuestion } from '../src/lib/content/schema.ts';
import { deck } from './helpers';

export const ATTEMPTS_KEY = 'facet:v1:attempts';

/** One attempt per deck question on `daysAgo` days before today, the first one missed. */
export function history(daysAgo: number, allRight = false) {
	const day = addDays(localDay(new Date()), -daysAgo);
	return deck.questions.map((question, index) => {
		if (!isChoiceQuestion(question)) throw new Error(`${question.id} is not the multiple-choice card the seed expects`);
		const wrong = !allRight && index === 0;
		const wrongId = question.options.find((option) => option.id !== question.correct)!.id;
		return {
			id: `seed-${daysAgo}-${question.id}`,
			at: `${day}T12:00:00.000Z`,
			day,
			deckId: deck.id,
			questionId: question.id,
			pickedId: wrong ? wrongId : question.correct,
			correct: !wrong,
			...(wrong ? { followUp: { pickedId: 'x', correct: false } } : {})
		};
	});
}

/**
 * Leaves the page and deletes every saved answer, so the next load starts from the seed again. An
 * answer marked before leaving is saved on the way out, so it is deleted from the next page.
 */
export async function forgetAnswers(page: Page) {
	await page.goto('/');
	await page.evaluate((key) => localStorage.removeItem(key), ATTEMPTS_KEY);
}

/** Seeds localStorage once, before the app loads, so a reload keeps what the test later writes. */
export async function seed(page: Page, attempts: unknown[]) {
	await page.addInitScript(
		([key, value]) => {
			if (!localStorage.getItem(key)) localStorage.setItem(key, value);
		},
		[ATTEMPTS_KEY, JSON.stringify(attempts)]
	);
}
