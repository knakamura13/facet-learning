import { describe, expect, it } from 'vitest';
import { loadDecks } from '../content/loadDecks.ts';
import { isChoiceQuestion } from '../content/schema.ts';
import { LONG_CODE_CHARS, escapeHtml, plainText, renderInline, markdownBlocks } from './render';

describe('escapeHtml', () => {
	it('escapes the five HTML-significant characters', () => {
		expect(escapeHtml(`<a href="x">Tom & 'Jerry'</a>`)).toBe(
			'&lt;a href=&quot;x&quot;&gt;Tom &amp; &#39;Jerry&#39;&lt;/a&gt;'
		);
	});
});

describe('renderInline', () => {
	it('renders code, bold, and italics', () => {
		expect(renderInline('Use `k` with **care** and *thought*.')).toBe(
			'Use <code>k</code> with <strong>care</strong> and <em>thought</em>.'
		);
	});

	it('escapes HTML in text and inside code spans', () => {
		expect(renderInline('<script>alert(1)</script>')).toBe('&lt;script&gt;alert(1)&lt;/script&gt;');
		expect(renderInline('`a < b && c`')).toBe('<code>a &lt; b &amp;&amp; c</code>');
	});

	it('leaves emphasis markers inside code alone', () => {
		expect(renderInline('`2 ** 3` and `a * b * c`')).toBe(
			'<code>2 ** 3</code> and <code>a * b * c</code>'
		);
	});

	it('does not treat spaced asterisks as italics', () => {
		expect(renderInline('n * m * k')).toBe('n * m * k');
	});

	it('leaves an unmatched backtick literal', () => {
		expect(renderInline('a ` b')).toBe('a ` b');
	});

	it('keeps formulas with brackets and colons intact', () => {
		expect(renderInline('`nums[i:j + 1]`')).toBe('<code>nums[i:j + 1]</code>');
	});
});

describe('plainText', () => {
	it('strips code fences, backticks, and asterisks', () => {
		expect(plainText('Let `n = len(nums)`.\n\n```python\nx = 1\n```')).toBe('Let n = len(nums).');
		expect(plainText('Find the **maximum** sum.')).toBe('Find the maximum sum.');
		expect(plainText('A *careful* reader.')).toBe('A careful reader.');
	});

	it('keeps asterisks that are not emphasis, matching what the renderer shows', () => {
		expect(plainText('DFS is O(R*C) here')).toBe('DFS is O(R*C) here');
		expect(plainText('Use `a*b` and **bold**')).toBe('Use a*b and bold');
		expect(plainText('2 * 3 * 4')).toBe('2 * 3 * 4');
	});

	it('truncates long text with an ellipsis', () => {
		const result = plainText('word '.repeat(60), 40);
		expect(result.length).toBeLessThanOrEqual(40);
		expect(result.endsWith('…')).toBe(true);
	});

	it('drops an unterminated fence', () => {
		expect(plainText('Intro ```python\nx = 1')).toBe('Intro');
	});
});

describe('plainText and renderInline agree on every shipped option', () => {
	// Screen-reader announcements and the e2e suite use plainText, while the page shows renderInline.
	// If they disagree, an option reads one way and is announced another.
	const decks = loadDecks('content/decks');
	const visible = (html: string) =>
		html
			.replace(/<[^>]+>/g, '')
			.replace(/&lt;/g, '<')
			.replace(/&gt;/g, '>')
			.replace(/&quot;/g, '"')
			.replace(/&#39;/g, "'")
			.replace(/&amp;/g, '&');

	it.each(decks.map((deck) => [deck.id, deck] as const))('%s', (_id, deck) => {
		for (const question of deck.questions) {
			if (!isChoiceQuestion(question)) continue;
			const options = [
				...question.options.map((option) => option.text),
				...Object.values(question.followUps).flatMap((followUp) => followUp.options.map((option) => option.text))
			];
			for (const text of options) expect(plainText(text, 1000), text).toBe(visible(renderInline(text)));
		}
	});
});

describe('long inline code', () => {
	it('marks spans past the limit so they can wrap, and leaves short ones as single-line chips', () => {
		const long = 'x'.repeat(LONG_CODE_CHARS + 1);
		expect(renderInline(`\`${long}\``)).toBe(`<code class="long">${long}</code>`);
		expect(renderInline(`\`${'x'.repeat(LONG_CODE_CHARS)}\``)).toBe(`<code>${'x'.repeat(LONG_CODE_CHARS)}</code>`);
	});
});

describe('markdownBlocks', () => {
	it('splits paragraphs and fenced code, keeping code lines and indentation', () => {
		const blocks = markdownBlocks('The list is\nsorted.\n\n```python\ndef f(a):\n    return a\n```\n\nWhat does it return?');
		expect(blocks).toEqual([
			{ kind: 'paragraph', text: 'The list is sorted.' },
			{ kind: 'code', language: 'python', code: 'def f(a):\n    return a' },
			{ kind: 'paragraph', text: 'What does it return?' }
		]);
	});

	it('closes an unterminated fence at the end', () => {
		expect(markdownBlocks('```\nx = 1')).toEqual([{ kind: 'code', language: '', code: 'x = 1' }]);
	});

	it('reads numbered steps, joining wrapped lines, and keeps blank-separated steps in one list', () => {
		const source = 'Consider `a`.\n\n1. First step\n   wraps here.\n2. Second step.\n\n3. Third step.\n\nAfter.';
		expect(markdownBlocks(source)).toEqual([
			{ kind: 'paragraph', text: 'Consider `a`.' },
			{ kind: 'steps', steps: ['First step wraps here.', 'Second step.', 'Third step.'], numbers: [1, 2, 3] },
			{ kind: 'paragraph', text: 'After.' }
		]);
	});

	it('lets only a `1.` line interrupt a paragraph', () => {
		expect(markdownBlocks('The probe reads\n25. Which part?')).toEqual([{ kind: 'paragraph', text: 'The probe reads 25. Which part?' }]);
		expect(markdownBlocks('Setup.\n1. Step.')).toEqual([
			{ kind: 'paragraph', text: 'Setup.' },
			{ kind: 'steps', steps: ['Step.'], numbers: [1] }
		]);
	});

	it('ends a list at a fence', () => {
		expect(markdownBlocks('1. Step.\n```\nx\n```')).toEqual([
			{ kind: 'steps', steps: ['Step.'], numbers: [1] },
			{ kind: 'code', language: '', code: 'x' }
		]);
	});

	it('reads CRLF input, and blank input as no blocks', () => {
		expect(markdownBlocks('a\r\n\r\nb')).toEqual([
			{ kind: 'paragraph', text: 'a' },
			{ kind: 'paragraph', text: 'b' }
		]);
		expect(markdownBlocks('  \n ')).toEqual([]);
	});
});
