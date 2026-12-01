import { isRedirect } from '@sveltejs/kit';
import { describe, expect, it, vi } from 'vitest';

// e2e runs with a malformed client ID, so only this test reaches the hop to Google.
vi.mock('$app/env', () => ({ dev: false }));
vi.mock('$app/env/private', () => ({
	GOOGLE_CLIENT_ID: '123-abc.apps.googleusercontent.com',
	GOOGLE_CLIENT_SECRET: 'test-secret'
}));

const { GET } = await import('./+server');

describe('GET /api/auth/google', () => {
	it('redirects to Google with the callback on the request origin', async () => {
		const cookies = { set: vi.fn() };
		const event = { cookies, url: new URL('https://facetlearning.app/api/auth/google') };
		const thrown = await Promise.resolve()
			.then(() => GET(event as never))
			.catch((error: unknown) => error);

		expect(isRedirect(thrown)).toBe(true);
		expect((thrown as { status: number }).status).toBe(302);
		const location = new URL((thrown as { location: string }).location);
		expect(location.origin).toBe('https://accounts.google.com');
		expect(location.searchParams.get('redirect_uri')).toBe(
			'https://facetlearning.app/api/auth/google/callback'
		);
		expect(cookies.set.mock.calls.map(([name]) => name)).toEqual(['oauth_state', 'oauth_verifier']);
		for (const [, , options] of cookies.set.mock.calls) {
			expect(options).toMatchObject({ httpOnly: true, secure: true, sameSite: 'lax', path: '/' });
		}
	});
});

describe('GET /api/auth/google when the server cannot start the hop', () => {
	it('logs the cause and sends the learner home with the failed message, never "misconfigured"', async () => {
		vi.resetModules();
		vi.doMock('$app/env/private', () => ({ GOOGLE_CLIENT_ID: 'a-client-secret-pasted-in-the-wrong-slot', GOOGLE_CLIENT_SECRET: 'test-secret' }));
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		const { GET: misconfigured } = await import('./+server');
		const thrown = await Promise.resolve()
			.then(() => misconfigured({ cookies: { set: vi.fn() }, url: new URL('https://facetlearning.app/api/auth/google') } as never))
			.catch((error: unknown) => error);

		expect((thrown as { location: string }).location).toBe('/tree?auth=failed');
		expect(log).toHaveBeenCalledWith(expect.stringContaining('GOOGLE_CLIENT_ID'));
		// The value itself is never logged.
		expect(JSON.stringify(log.mock.calls)).not.toContain('pasted-in-the-wrong-slot');
		log.mockRestore();
		vi.doUnmock('$app/env/private');
	});
});
