import { createRawSnippet } from 'svelte';
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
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
