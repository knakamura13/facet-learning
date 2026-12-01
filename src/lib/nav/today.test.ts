import { afterEach, describe, expect, it, vi } from 'vitest';

describe('today', () => {
	afterEach(() => vi.useRealTimers());

	it('moves on at midnight while a page watches it, and stops when none does', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date(2026, 2, 1, 23, 59, 30));
		const { today } = await import('./today.svelte');
		const stop = today.watch();
		expect(today.value).toBe('2026-03-01');
		vi.advanceTimersByTime(60_000);
		expect(today.value).toBe('2026-03-02');
		stop();
		vi.setSystemTime(new Date(2026, 2, 3, 12, 0, 0));
		vi.advanceTimersByTime(120_000);
		expect(today.value).toBe('2026-03-02');
	});
});
