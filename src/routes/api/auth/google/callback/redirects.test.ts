import { isRedirect } from '@sveltejs/kit';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SESSION_COOKIE, hashSessionToken } from '#lib/server/session.ts';
import { createMemoryRepo } from '#lib/testing/memoryRepo.ts';

vi.mock('$app/env', () => ({ dev: false }));
vi.mock('$app/env/private', () => ({ GOOGLE_CLIENT_ID: '1-a.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'secret', ALLOWED_EMAILS: 'me@example.com' }));
const exchange = vi.fn();
vi.mock('#lib/server/googleOauth.ts', async (original) => ({ ...(await original<typeof import('#lib/server/googleOauth.ts')>()), exchangeGoogleCode: exchange }));

const { GET } = await import('./+server');
const { POST: logout } = await import('../../logout/+server');

/** Where a callback request with these cookies and query ends up. */
async function landing(cookies: Record<string, string>, query: string, failing: Record<string, () => Promise<never>> = {}) {
	const jar = { get: (name: string) => cookies[name], delete: vi.fn() };
	const repo = { upsertUser: vi.fn(async () => ({ id: 1 })), createSession: vi.fn(), ...failing };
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
		expect(await landing(cookies, '?state=s')).toBe('/?auth=failed');
		expect(await landing({}, '?code=c&state=s')).toBe('/?auth=failed');
		expect(await landing(cookies, '?code=c&state=other')).toBe('/?auth=failed');
		expect(exchange).not.toHaveBeenCalled();
	});

	it('sends a failed exchange to the failed message', async () => {
		exchange.mockResolvedValue(null);
		expect(await landing(cookies, '?code=c&state=s')).toBe('/?auth=failed');
	});

	it('sends an account outside ALLOWED_EMAILS, or an unverified one, to the denied message', async () => {
		exchange.mockResolvedValue({ sub: 'x', email: 'someone@example.com', emailVerified: true, name: null });
		expect(await landing(cookies, '?code=c&state=s')).toBe('/?auth=denied');
		exchange.mockResolvedValue({ sub: 'x', email: 'me@example.com', emailVerified: false, name: null });
		expect(await landing(cookies, '?code=c&state=s')).toBe('/?auth=denied');
	});

	it.each(['upsertUser', 'createSession'])('sends a database that fails in %s to the failed message, and logs why', async (call) => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		exchange.mockResolvedValue({ sub: 'x', email: 'me@example.com', emailVerified: true, name: null });
		expect(await landing(cookies, '?code=c&state=s', { [call]: () => Promise.reject(new Error('connect ECONNREFUSED')) })).toBe('/?auth=failed');
		expect(log).toHaveBeenCalledWith(expect.any(String), 'connect ECONNREFUSED');
		log.mockRestore();
	});

	it('signs an allowed account in and goes home', async () => {
		exchange.mockResolvedValue({ sub: 'x', email: 'me@example.com', emailVerified: true, name: null });
		expect(await landing(cookies, '?code=c&state=s')).toBe('/');
	});
});

it('makes a session its cookie can find again and scripts cannot read, and signing out deletes it', async () => {
	exchange.mockResolvedValue({ sub: 'x', email: 'me@example.com', emailVerified: true, name: null });
	const repo = createMemoryRepo();
	const jar: Record<string, string> = { ...cookies };
	const set = vi.fn((name: string, value: string) => void (jar[name] = value));
	const event = { cookies: { get: (name: string) => jar[name], set, delete: vi.fn() }, url: new URL('https://facetlearning.app/api/auth/google/callback?code=c&state=s') };
	const thrown = await Promise.resolve()
		.then(() => GET({ ...event, locals: { repo } } as never))
		.catch((error: unknown) => error);
	expect(isRedirect(thrown)).toBe(true);

	const sessionTokenHash = hashSessionToken(jar[SESSION_COOKIE]!);
	expect((await repo.userForSession(sessionTokenHash, new Date()))?.user.email).toBe('me@example.com');
	expect(set).toHaveBeenCalledWith(SESSION_COOKIE, expect.any(String), expect.objectContaining({ httpOnly: true, secure: true, sameSite: 'lax' }));

	await logout({ ...event, locals: { repo, sessionTokenHash } } as never);
	expect(await repo.userForSession(sessionTokenHash, new Date())).toBeNull();
});
