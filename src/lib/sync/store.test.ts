import { afterEach, describe, expect, it, vi } from 'vitest';

// Each test imports a fresh copy of the store, which is slow on a loaded machine.
describe('firstSyncOrTimeout', { timeout: 30_000 }, () => {
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it('gives up waiting when the account probe never answers', async () => {
		vi.useFakeTimers();
		vi.resetModules();
		vi.stubGlobal('fetch', () => new Promise(() => {}));
		const { firstSyncOrTimeout } = await import('./store.svelte');
		let settled = false;
		void firstSyncOrTimeout(3000).then(() => (settled = true));
		await vi.advanceTimersByTimeAsync(2999);
		expect(settled).toBe(false);
		await vi.advanceTimersByTimeAsync(1);
		expect(settled).toBe(true);
	});

	it('settles as soon as the first sync does', async () => {
		vi.useFakeTimers();
		vi.resetModules();
		// No accounts on this deployment: the probe answers 503 and there is nothing to sync.
		vi.stubGlobal('fetch', async () => new Response('{}', { status: 503 }));
		const { firstSyncOrTimeout } = await import('./store.svelte');
		let settled = false;
		void firstSyncOrTimeout(3000).then(() => (settled = true));
		await vi.advanceTimersByTimeAsync(0);
		expect(settled).toBe(true);
	});
});
