import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// The error page must never print what went wrong: messages and stacks can hold internals.
it('+error.svelte never reads the error', () => {
	expect(readFileSync('src/routes/+error.svelte', 'utf8')).not.toMatch(/page\.error|\$props/);
});
