import { createRawSnippet } from 'svelte';
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { advance, check, createReviewLesson, select, type LessonState } from '#lib/domain/lesson.ts';
import { deck } from '#lib/testing/fixtures.ts';
import LessonScreen from './LessonScreen.svelte';
import ScoreSummary from './ScoreSummary.svelte';

// What a screen reader is told, read from the server-rendered markup.
const snippet = (html: string) => createRawSnippet(() => ({ render: () => html }));
const plain = (html: string) =>
	html
		.replace(/<!--.*?-->|<[^>]+>/gs, '')
		.replace(/\s+/g, ' ')
		.trim();

describe('the portrait score result', () => {
	it.each(['Exam passed!', 'Exam not passed'])('says "%s" in the heading that takes focus', (title) => {
		const { body } = render(ScoreSummary, {
			props: { title, results: [true, true, true, true, false], branches: Array(5).fill(null), misses: [], onclose() {}, actions: snippet('<button>Done</button>') }
		});
		expect(plain(body.match(/<h1.*?<\/h1>/s)![0])).toBe(`${title} 4 of 5 right the first time`);
	});
});

/** The lesson screen as `state` draws it. */
const screen = (state: LessonState) =>
	render(LessonScreen, {
		props: { title: 'Deck', branch: null, source: { create: () => state }, opensExample: () => false, quitSheet: { title: 'Quit this exam?', body: 'This ends the sitting.' } }
	}).body;

describe('the lesson screen', () => {
	const own = deck('deck', [{ id: 'q1' }, { id: 'q2' }]);
	const entries = own.questions.map((question) => ({ deckId: own.id, question: { ...question, heading: 'What does this print?' } }));
	const start = createReviewLesson(entries, () => 0);

	it('describes the quit sheet by its warning, and leaves the long worked example out', () => {
		const dialogs = [...screen(start).matchAll(/<dialog(.*?)>(.*?)<\/dialog>/gs)];
		const quit = dialogs.find(([, , inside]) => inside!.includes('Quit this exam?'))!;
		const id = quit[1]!.match(/aria-describedby="([^"]+)"/)?.[1];
		expect(id).toBeDefined();
		expect(plain(quit[2]!.split(`id="${id}"`)[1]!.replace(/^[^>]*>/, '').split('</div>')[0]!)).toBe('This ends the sitting.');
		const example = dialogs.find(([, , inside]) => inside!.includes('Worked example'))!;
		expect(example[1]).not.toContain('aria-describedby');
	});

	it('starts the focused heading with the question number, or says it is a follow-up', () => {
		const heading = (state: LessonState) => plain(screen(state).match(/<h1.*?<\/h1>/s)![0]);
		expect(heading(start)).toBe('Question 1 of 2: What does this print?');
		const missed = advance(check(select(start, 'wrong')));
		expect(heading(missed)).toBe('Follow-up: f');
		// A question with no heading already says its number, once.
		expect(heading(createReviewLesson([{ deckId: own.id, question: own.questions[0]! }], () => 0))).toBe('Question 1 of 1');
	});
});
