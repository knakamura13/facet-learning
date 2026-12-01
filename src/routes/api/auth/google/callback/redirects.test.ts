import { isRedirect } from '@sveltejs/kit';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$app/env', () => ({ dev: false }));
vi.mock('$app/env/private', () => ({ GOOGLE_CLIENT_ID: '1-a.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'secret', ALLOWED_EMAILS: 'me@example.com' }));
const exchange = vi.fn();
vi.mock('$lib/server/googleOauth', async (original) => ({ ...(await original<typeof import('$lib/server/googleOauth')>()), exchangeGoogleCode: exchange }));

const { GET } = await import('./+server');

/** Where a callback request with these cookies and query ends up. */
async function landing(cookies: Record<string, string>, query: string) {
	const jar = { get: (name: string) => cookies[name], delete: vi.fn() };
	const repo = { upsertUser: vi.fn(async () => ({ id: 1 })), createSession: vi.fn() };
	const thrown = await Promise.resolve()
		.then(() => GET({ cookies: { ...jar, set: vi.fn() }, locals: { repo }, url: new URL(`https://facetlearning.app/api/auth/google/callback${query}`) } as never))
		.catch((error: unknown) => error);
	expect(isRedirect(thrown)).toBe(true);
	return (thrown as { location: string }).location;
}

const cookies = { oauth_state: 's', oauth_verifier: 'v' };

beforeEach(() => exchange.mockReset());

describe('GET /api/auth/google/callback lands on the home with a reason', () => {
	it('sends a missing code, a missing cookie and a state mismatch to the failed message', async () => {
		expect(await landing(cookies, '?state=s')).toBe('/tree?auth=failed');
		expect(await landing({}, '?code=c&state=s')).toBe('/tree?auth=failed');
		expect(await landing(cookies, '?code=c&state=other')).toBe('/tree?auth=failed');
		expect(exchange).not.toHaveBeenCalled();
	});

	it('sends a failed exchange to the failed message', async () => {
		exchange.mockResolvedValue(null);
		expect(await landing(cookies, '?code=c&state=s')).toBe('/tree?auth=failed');
	});

	it('sends an account outside ALLOWED_EMAILS, or an unverified one, to the denied message', async () => {
		exchange.mockResolvedValue({ sub: 'x', email: 'someone@example.com', emailVerified: true, name: null });
		expect(await landing(cookies, '?code=c&state=s')).toBe('/tree?auth=denied');
		exchange.mockResolvedValue({ sub: 'x', email: 'me@example.com', emailVerified: false, name: null });
		expect(await landing(cookies, '?code=c&state=s')).toBe('/tree?auth=denied');
	});

	it('signs an allowed account in and goes to the old home', async () => {
		exchange.mockResolvedValue({ sub: 'x', email: 'me@example.com', emailVerified: true, name: null });
		expect(await landing(cookies, '?code=c&state=s')).toBe('/');
	});
});
