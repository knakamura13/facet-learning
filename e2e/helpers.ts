import type { Locator, Page } from '@playwright/test';
import { loadDecks } from '../src/lib/content/loadDecks.ts';
import { isChoiceQuestion, isDragPointersQuestion, isStepTraceQuestion, isTapCellQuestion, type ChoiceQuestion, type Question } from '../src/lib/content/schema.ts';
import { markdownBlocks, plainText } from '../src/lib/markdown/render.ts';

/** The shipped deck is the fixture, so these tests also guard the content. */
// A review deck of ten multiple-choice cards with no worked examples, so nothing opens over its first card.
export const deck = loadDecks('content/decks').find((candidate) => candidate.id === 'traversal-layers-review')!;

export const allDecks = loadDecks('content/decks');

const text = (markdown: string) => plainText(markdown, 1000);

/** What rendered Markdown shows as text: each paragraph and each numbered step, without its number. */
export const markdownParts = (markdown: string) =>
	markdownBlocks(markdown)
		.flatMap((block) => (block.kind === 'steps' ? block.steps : block.kind === 'paragraph' ? [block.text] : []))
		.map(text);

function asChoice(question: Question): ChoiceQuestion {
	if (!isChoiceQuestion(question)) throw new Error(`${question.id} is not a multiple-choice question`);
	return question;
}

export function firstWrongId(question: Question): string {
	const choice = asChoice(question);
	return choice.options.find((option) => option.id !== choice.correct)!.id;
}

/**
 * Finds which question is on screen across every deck, for sessions that mix them. Questions whose
 * options read the same are told apart by their problem text.
 */
export async function currentQuestionAny(page: Page): Promise<{ question: Question; deckId: string }> {
	const board = page.getByRole('group', { name: /Tap a cell|Drag a pointer|Context for the question/ });
	await board.or(page.getByRole('radio').first()).first().waitFor();
	if (await board.count()) {
		const norm = (value: string) => value.replace(/\s+/g, ' ').trim();
		const pageText = norm(await page.locator('main').innerText());
		const candidates = allDecks.flatMap((candidateDeck) =>
			candidateDeck.questions
				.filter((candidate) => isTapCellQuestion(candidate) || isDragPointersQuestion(candidate) || isStepTraceQuestion(candidate))
				// The whole prompt and every line of the snippet must be on screen. A prefix is not enough:
				// questions in different decks share their opening words.
				// Fenced blocks (ASCII trees, grids) render between the prose, so match each prose part on its own.
				.filter((candidate) =>
					candidate.prompt
						.split(/```[\s\S]*?```/)
						.map((part) => norm(text(part)))
						.filter(Boolean)
						.every((part) => pageText.includes(part))
				)
				.filter((candidate) =>
					candidate.code
						.split('\n')
						.map((line) => line.trim())
						.filter(Boolean)
						.every((line) => pageText.includes(norm(line)))
				)
				.map((question) => ({ question, deckId: candidateDeck.id }))
		);
		if (candidates.length === 0) throw new Error('a sequence is showing but no tap, drag or trace question matched');
		return candidates[0];
	}
	const shown = (await page.locator('fieldset label').allInnerTexts()).map((label) => label.trim()).sort();
	const candidates = allDecks.flatMap((candidateDeck) =>
		candidateDeck.questions
			.filter(isChoiceQuestion)
			.filter((candidate) => JSON.stringify(candidate.options.map((option) => text(option.text)).sort()) === JSON.stringify(shown))
			.map((question) => ({ question, deckId: candidateDeck.id }))
	);
	if (candidates.length === 0) throw new Error(`no question has these options: ${shown.join(' | ')}`);
	if (candidates.length === 1) return candidates[0];
	const page_text = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
	// Code blocks sit between a prompt's prose parts on the page, so each part is matched on its own.
	// Questions can share their prose and differ only in the code (a review variant replays other
	// calls), so every line of each code block must be on screen too.
	const codeLines = (markdown: string) =>
		markdownBlocks(markdown)
			.flatMap((block) => (block.kind === 'code' ? block.code.split('\n') : []))
			.map((line) => line.replace(/\s+/g, ' ').trim())
			.filter(Boolean);
	const match = candidates.find(
		({ question }) =>
			markdownParts(question.prompt ?? '').every((part) => page_text.includes(part.replace(/\s+/g, ' ').slice(0, 40))) &&
			codeLines(question.prompt ?? '').every((line) => page_text.includes(line))
	);
	return match ?? candidates[0];
}

/** A path on the tree, by its title. Its accessible name goes on with its status once progress is read. */
export function pathNode(page: Page, title: string): Locator {
	return page.getByRole('button', { name: new RegExp(`^${title}(,|$)`) });
}

/**
 * The sides on which a scroll box or a clip cuts off the focus ring of what has focus. A visually
 * hidden input shows its ring on its label.
 */
export function cutRing(page: Page): Promise<string[]> {
	return page.evaluate(() => {
		const active = document.activeElement!;
		const node = active.matches('input') ? (active.closest('label') ?? active) : active;
		const style = getComputedStyle(node);
		if (style.outlineStyle === 'none') return [`no ring on ${node.tagName}.${node.className}`];
		const reach = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
		const ring = node.getBoundingClientRect();
		const cut = new Set<string>();
		for (let box = node.parentElement; box; box = box.parentElement) {
			const { overflowX, overflowY } = getComputedStyle(box);
			const at = box.getBoundingClientRect();
			const left = at.left + box.clientLeft;
			const top = at.top + box.clientTop;
			if (overflowX !== 'visible') {
				if (ring.left - reach < left - 0.5) cut.add('left');
				if (ring.right + reach > left + box.clientWidth + 0.5) cut.add('right');
			}
			if (overflowY !== 'visible') {
				if (ring.top - reach < top - 0.5) cut.add('top');
				if (ring.bottom + reach > top + box.clientHeight + 0.5) cut.add('bottom');
			}
			// A dialog is in the top layer, so nothing around it clips it.
			if (box.matches('dialog')) break;
		}
		return [...cut];
	});
}
