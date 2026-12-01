import { isRedirect } from '@sveltejs/kit';
import { describe, expect, it, vi } from 'vitest';

vi.mock('$app/env', () => ({ dev: false }));
vi.mock('$app/env/private', () => ({ GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '', ALLOWED_EMAILS: 'me@example.com' }));

const { GET } = await import('./+server');

describe('GET /api/auth/google/callback on a server without Google credentials', () => {
	it('logs the cause and sends the learner home with the failed message', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		const cookies = { get: vi.fn(), delete: vi.fn() };
		const thrown = await Promise.resolve()
			.then(() => GET({ cookies, locals: { repo: {} }, url: new URL('https://facetlearning.app/api/auth/google/callback?code=x&state=y') } as never))
			.catch((error: unknown) => error);

		expect(isRedirect(thrown)).toBe(true);
		expect((thrown as { location: string }).location).toBe('/tree?auth=failed');
		expect(log).toHaveBeenCalledWith(expect.stringContaining('credentials are not set'));
		log.mockRestore();
	});

	it('names the database when that is what is missing', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		const thrown = await Promise.resolve()
			.then(() => GET({ cookies: { get: vi.fn(), delete: vi.fn() }, locals: { repo: null }, url: new URL('https://facetlearning.app/api/auth/google/callback') } as never))
			.catch((error: unknown) => error);

		expect((thrown as { location: string }).location).toBe('/tree?auth=failed');
		expect(log).toHaveBeenCalledWith(expect.stringContaining('database is unavailable'));
		log.mockRestore();
	});
});
