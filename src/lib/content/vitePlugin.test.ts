import { expect, test } from 'vitest';
import { dataModule } from './vitePlugin.ts';

test('a data module evaluates to the value it was given, whatever the text holds', async () => {
	const value = {
		prompt: 'What does `print("a\\nb")` show?\n\tIt\'s ${not} a template.',
		separators: 'line paragraph end',
		markup: '</script><!--',
		nested: [{ ok: true, none: null, count: 0.5 }]
	};
	const source = dataModule('deck', value);
	expect(source).toContain('JSON.parse(');
	const module = await import(/* @vite-ignore */ `data:text/javascript,${encodeURIComponent(source)}`);
	expect(module.deck).toEqual(value);
});
