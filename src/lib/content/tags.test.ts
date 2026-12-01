import { describe, expect, it } from 'vitest';
import { tagLabel } from './tags';

describe('tagLabel', () => {
	it('turns a kebab-case tag into a readable label', () => {
		expect(tagLabel('sliding-window')).toBe('Sliding window');
		expect(tagLabel('bfs')).toBe('BFS');
		expect(tagLabel('dfs')).toBe('DFS');
		expect(tagLabel('dp')).toBe('DP');
	});

	it('uses a written-out label where the tag alone reads badly', () => {
		expect(tagLabel('arrays-strings')).toBe('Arrays and strings');
	});
});
