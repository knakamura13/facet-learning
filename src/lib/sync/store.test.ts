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

const HINT_KEY = 'facet:v1:account';

/** A fresh store in a page whose listeners the test can fire, with `fetch` answered by `answer` and `kept` in its storage. */
async function page(answer: (path: string) => Response, kept: Record<string, string> = {}) {
	vi.useFakeTimers();
	vi.resetModules();
	const document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
	vi.stubGlobal('document', document);
	const window = new EventTarget();
	vi.stubGlobal('window', window);
	vi.stubGlobal('navigator', { onLine: true });
	const items = new Map(Object.entries(kept));
	vi.stubGlobal('localStorage', {
		getItem: (key: string) => items.get(key) ?? null,
		setItem: (key: string, value: string) => void items.set(key, value),
		removeItem: (key: string) => void items.delete(key)
	});
	const requests: string[] = [];
	vi.stubGlobal('fetch', async (path: string) => {
		requests.push(path);
		return answer(path);
	});
	const store = await import('./store.svelte');
	const settle = () => vi.advanceTimersByTimeAsync(0);
	await store.firstSync();
	await settle();
	return {
		store,
		requests,
		items,
		settle,
		async reconnect() {
			window.dispatchEvent(new Event('online'));
			await settle();
		},
		async returnToTab() {
			document.dispatchEvent(new Event('visibilitychange'));
			await settle();
		}
	};
}

const signedIn = () => Response.json({ user: { email: 'me@example.com', name: null } });
const synced = () => Response.json({ cursor: 0, attempts: [], flags: [], saves: [], more: false, account: 1 });

describe('the account after a failed request', { timeout: 30_000 }, () => {
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it('asks again when the tab returns after the server said accounts were unavailable', async () => {
		let down = true;
		const { store, requests, returnToTab } = await page((path) =>
			down ? new Response('{}', { status: 503 }) : path === '/api/me' ? signedIn() : synced()
		);
		expect(store.account.status).toBe('unavailable');
		down = false;
		await returnToTab();
		expect(store.account.status).toBe('signedIn');
		expect(requests).toEqual(['/api/me', '/api/me', '/api/sync']);
	});

	it('stays signed in when the server did not sign out, and signs out once it does', async () => {
		let down = true;
		const { store } = await page((path) =>
			path === '/api/me' ? signedIn() : path === '/api/sync' ? synced() : new Response(null, { status: down ? 500 : 204 })
		);
		expect(await store.signOut()).toBe(false);
		expect(store.account.status).toBe('signedIn');
		expect(store.account.user?.email).toBe('me@example.com');
		down = false;
		expect(await store.signOut()).toBe(true);
		expect(store.account.status).toBe('signedOut');
		expect(store.account.user).toBeNull();
	});

	it('still syncs an answer that was waiting when a sign-out failed', async () => {
		const { store, requests } = await page((path) =>
			path === '/api/me' ? signedIn() : path === '/api/sync' ? synced() : new Response(null, { status: 500 })
		);
		store.syncSoon();
		await store.signOut();
		await vi.advanceTimersByTimeAsync(5000);
		expect(requests.filter((path) => path === '/api/sync')).toHaveLength(2);
	});
});

describe('the background sync', { timeout: 30_000 }, () => {
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	const answer = (path: string) => (path === '/api/me' ? signedIn() : path === '/api/sync' ? synced() : new Response(null, { status: 204 }));
	const kept = { [HINT_KEY]: JSON.stringify({ email: 'me@example.com', name: null }) };

	it('syncs again when the connection returns', async () => {
		const { requests, reconnect } = await page(answer);
		expect(requests).toEqual(['/api/me', '/api/sync']);
		await reconnect();
		expect(requests).toEqual(['/api/me', '/api/sync', '/api/sync']);
	});

	it('still knows who was signed in when it starts offline', async () => {
		const { store } = await page(() => {
			throw new TypeError('offline');
		}, kept);
		expect(store.account).toMatchObject({ status: 'signedIn', user: { email: 'me@example.com' } });
	});

	it('forgets who was signed in once the server says nobody is', async () => {
		const { items } = await page(() => Response.json({ user: null }), kept);
		expect(items.has(HINT_KEY)).toBe(false);
	});

	it('forgets who was signed in on signing out', async () => {
		const { store, items } = await page(answer);
		expect(items.has(HINT_KEY)).toBe(true);
		await store.signOut();
		expect(items.has(HINT_KEY)).toBe(false);
	});
});
