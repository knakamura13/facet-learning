import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Repo } from '#lib/server/repo.ts';
import { SESSION_COOKIE, newSessionToken } from '#lib/server/session.ts';
import { createMemoryRepo } from '#lib/testing/memoryRepo.ts';

const env = vi.hoisted(() => ({ ALLOWED_EMAILS: '' as string | undefined }));
const server = vi.hoisted(() => ({ repo: null as unknown }));

vi.mock('$app/env', () => ({ building: false, dev: false }));
vi.mock('$app/env/private', () => env);
vi.mock('#lib/server/db.ts', () => ({ getDb: () => Promise.resolve({}) }));
vi.mock('#lib/server/repo.ts', () => ({ createRepo: () => server.repo }));

const { handle } = await import('./hooks.server');

const DAY_MS = 86_400_000;

describe('the session on an API request', () => {
	let repo: Repo;
	let token: string;
	let hash: string;

	beforeEach(async () => {
		repo = createMemoryRepo();
		server.repo = repo;
		({ token, hash } = newSessionToken());
		const user = await repo.upsertUser('sub', 'me@example.com', null);
		// Ten days left, so a request that keeps the session also extends it.
		await repo.createSession(hash, user.id, new Date(Date.now() + 10 * DAY_MS));
	});

	/** Runs one request through the hook. Returns who it ran as and the cookies it set. */
	async function request(path = '/api/me') {
		const url = new URL(path, 'http://localhost');
		const set = vi.fn();
		const event = {
			url,
			request: new Request(url),
			locals: {} as App.Locals,
			cookies: { get: (name: string) => (name === SESSION_COOKIE ? token : undefined), set }
		};
		await handle({ event, resolve: async () => new Response() } as unknown as Parameters<typeof handle>[0]);
		return { user: event.locals.user, hash: event.locals.sessionTokenHash, set };
	}
	const daysLeft = async () => Math.round(((await repo.userForSession(hash, new Date()))!.expiresAt.getTime() - Date.now()) / DAY_MS);

	it('signs in an allowed account and extends its session', async () => {
		env.ALLOWED_EMAILS = 'other@example.com, Me@example.com';
		const { user, set } = await request();
		expect(user?.email).toBe('me@example.com');
		expect(set).toHaveBeenCalledOnce();
		expect(await daysLeft()).toBe(30);
	});

	// A learner whose old session cookie is still there must reach the callback, which answers with a reason.
	it.each(['/api/auth/google', '/api/auth/google/callback?code=c&state=s'])('leaves the session alone on %s, so a database failure does not stop sign-in', async (path) => {
		repo.userForSession = () => Promise.reject(new Error('connect ECONNREFUSED'));
		expect(await request(path)).toMatchObject({ user: null, hash: null });
		await expect(request()).rejects.toThrow('ECONNREFUSED');
	});

	it.each([
		['is no longer on the list', 'other@example.com'],
		['was on a list that is now empty', ''],
		['was on a list that is now unset', undefined]
	])('treats an account that %s as signed out, and does not extend its session', async (_name, list) => {
		env.ALLOWED_EMAILS = list;
		const result = await request();
		expect(result.user).toBeNull();
		// Signing out still finds the session to delete.
		expect(result.hash).toBe(hash);
		expect(result.set).not.toHaveBeenCalled();
		// The session stays, so a mistyped list signs nobody out for good.
		expect(await daysLeft()).toBe(10);
	});
});
