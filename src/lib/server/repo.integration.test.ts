import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMemoryRepo } from '#lib/testing/memoryRepo.ts';
import { MAX_FLAGS, SYNC_PAGE, type SyncRequest } from '#lib/sync/protocol.ts';
import { runSync } from '#lib/sync/engine.ts';
import type { SyncApi } from '#lib/sync/api.ts';
import { KEYS, Repository } from '#lib/storage/repository.ts';
import { isSkip, type Attempt, type Flag, type Save, type Skip } from '#lib/storage/types.ts';
import { migrate, type Sql } from './db';
import { createRepo, type Repo, type SessionUser } from './repo';
import { POST as syncRoute } from '../../routes/api/sync/+server';

/**
 * The same contract runs against the in-memory fake and against a real
 * Postgres engine (PGlite behind a socket, so it needs no Docker and no
 * service container). Set TEST_DATABASE_URL to run the SQL half against a
 * server of your choice instead.
 */

const attempt = (id: string, over: Partial<Attempt> = {}): Attempt => ({
	id,
	at: '2026-10-10T12:00:00.000Z',
	day: '2026-10-10',
	deckId: 'deck',
	questionId: 'q1',
	pickedId: 'a',
	correct: true,
	...over
});

const skip = (id: string, over: Partial<Skip> = {}): Skip => ({ id, at: '2026-10-10T12:00:00.000Z', skip: { kind: 'skill', id: 'read-binary' }, ...over });

const flag = (at: string, note: string, over: Partial<Flag> = {}): Flag => ({
	id: 'deck/q1/question',
	at,
	deckId: 'deck',
	questionId: 'q1',
	stage: 'question',
	note,
	...over
});

const save = (at: string, over: Partial<Save> = {}): Save => ({
	id: 'deck/q1',
	at,
	deckId: 'deck',
	questionId: 'q1',
	...over
});

/** Calls `POST /api/sync` as the signed-in user; the handler only reads `locals` and `request`. */
function callSync(repo: Repo, user: SessionUser, body: unknown): Promise<Response> {
	const request = new Request('http://localhost/api/sync', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body)
	});
	return (syncRoute as unknown as (event: unknown) => Promise<Response>)({ locals: { repo, user }, request });
}

async function postSync(repo: Repo, user: SessionUser, body: unknown): Promise<number> {
	return (await callSync(repo, user, body)).status;
}

/** The browser's sync API, answered by the real route instead of fetch. */
function routeApi(repo: Repo, user: SessionUser): SyncApi {
	return {
		async me() {
			return { kind: 'signedIn', user: { email: user.email, name: user.name } };
		},
		async sync(request: SyncRequest) {
			const res = await callSync(repo, user, request);
			return res.ok ? { kind: 'ok', response: await res.json() } : { kind: 'failed' };
		},
		async signOut() {
			return true;
		}
	};
}

/** A device: its own browser storage, already holding these flags. */
function deviceStore(flags: Flag[] = [], now?: () => Date) {
	const data = new Map<string, string>([[KEYS.flags, JSON.stringify(flags)]]);
	return new Repository({ getItem: (key) => data.get(key) ?? null, setItem: (key, value) => void data.set(key, value) }, now);
}

// Strings Postgres refuses inside jsonb: a null character, and half of a surrogate pair.
const UNSTORABLE = [
	['a null character', 'note\u0000'],
	['a lone high surrogate', 'note\ud83d'],
	['a lone low surrogate', '\ude00note']
] as const;

function contract(name: string, make: () => Promise<Repo>) {
	describe(name, () => {
		let repo: Repo;
		let userId: number;
		let otherId: number;

		beforeAll(async () => {
			repo = await make();
			userId = (await repo.upsertUser(`sub-${name}-1`, 'me@example.com', 'Me')).id;
			otherId = (await repo.upsertUser(`sub-${name}-2`, 'other@example.com', null)).id;
		});

		it('finds or creates a user by Google id and refreshes the email', async () => {
			const again = await repo.upsertUser(`sub-${name}-1`, 'renamed@example.com', 'Me');
			expect(again).toEqual({ id: userId, email: 'renamed@example.com', name: 'Me' });
		});

		it('resolves a live session, extends it, and forgets it after deletion or expiry', async () => {
			const now = new Date('2026-10-10T00:00:00Z');
			await repo.createSession(`tok-${name}`, userId, new Date('2026-10-11T00:00:00Z'));
			const live = await repo.userForSession(`tok-${name}`, now);
			expect(live?.user.id).toBe(userId);

			await repo.extendSession(`tok-${name}`, new Date('2026-12-01T00:00:00Z'));
			expect((await repo.userForSession(`tok-${name}`, now))?.expiresAt.toISOString()).toBe(
				'2026-12-01T00:00:00.000Z'
			);
			expect(await repo.userForSession(`tok-${name}`, new Date('2026-12-02T00:00:00Z'))).toBeNull();

			await repo.deleteSession(`tok-${name}`);
			expect(await repo.userForSession(`tok-${name}`, now)).toBeNull();
			expect(await repo.userForSession('never-created', now)).toBeNull();
		});

		it('stores attempts once, however often they are sent, and hands them back by cursor', async () => {
			const first = await repo.sync(userId, { cursor: 0, attempts: [attempt('a1'), attempt('a2')], flags: [], saves: [] });
			expect(first.attempts.map((a) => a.id)).toEqual(['a1', 'a2']);
			expect(first.more).toBe(false);

			const repeat = await repo.sync(userId, { cursor: first.cursor, attempts: [attempt('a1'), attempt('a3')], flags: [], saves: [] });
			expect(repeat.attempts.map((a) => a.id)).toEqual(['a3']);

			const fresh = await repo.sync(userId, { cursor: 0, attempts: [], flags: [], saves: [] });
			expect(fresh.attempts.map((a) => a.id)).toEqual(['a1', 'a2', 'a3']);
			expect(fresh.cursor).toBeGreaterThan(first.cursor);

			const caughtUp = await repo.sync(userId, { cursor: fresh.cursor, attempts: [], flags: [], saves: [] });
			expect(caughtUp.attempts).toEqual([]);
			expect(caughtUp.cursor).toBe(fresh.cursor);
		});

		it('round-trips every attempt field', async () => {
			const full = attempt('full', { correct: false, followUp: { pickedId: 'x', correct: true } });
			// A miss the learner left before checking its follow-up.
			const left = attempt('left', { correct: false });
			await repo.sync(userId, { cursor: 0, attempts: [full, left], flags: [], saves: [] });
			const back = await repo.sync(userId, { cursor: 0, attempts: [], flags: [], saves: [] });
			expect(back.attempts.find((a) => a.id === 'full')).toEqual(full);
			expect(back.attempts.find((a) => a.id === 'left')).toEqual(left);
		});

		it('stores a skip once among the attempts, hands it back by cursor, and keeps it with its owner', async () => {
			const user = await repo.upsertUser(`sub-${name}-skips`, 'k@example.com', null);
			const empty = { flags: [], saves: [] };
			const first = await repo.sync(user.id, { cursor: 0, attempts: [attempt('k1'), skip('k2')], ...empty });
			expect(first.attempts).toEqual([attempt('k1'), skip('k2')]);
			const repeat = await repo.sync(user.id, { cursor: first.cursor, attempts: [skip('k2'), skip('k3', { skip: { kind: 'path', id: 'growth-rates' } })], ...empty });
			expect(repeat.attempts).toEqual([skip('k3', { skip: { kind: 'path', id: 'growth-rates' } })]);
			expect((await repo.sync(otherId, { cursor: 0, attempts: [], ...empty })).attempts.some((entry) => entry.id.startsWith('k'))).toBe(false);
		});

		it('stores only the known fields of a skip sent to the route, and refuses a malformed one', async () => {
			const user = await repo.upsertUser(`sub-${name}-route-skips`, 'rs@example.com', null);
			const body = (attempts: unknown[]) => ({ cursor: 0, attempts, flags: [], saves: [] });
			expect(await postSync(repo, user, body([{ ...skip('rs1'), junk: 'x' }]))).toBe(200);
			expect((await repo.sync(user.id, { cursor: 0, attempts: [], flags: [], saves: [] })).attempts).toEqual([skip('rs1')]);
			expect(await postSync(repo, user, body([skip('rs2', { skip: { kind: 'lesson', id: 'a' } as never })]))).toBe(400);
			expect(await postSync(repo, user, body([{ ...skip('rs3'), at: 'now' }]))).toBe(400);
			expect(await postSync(repo, user, body([{ id: 'rs4', at: skip('x').at, skip: 'read-binary' }]))).toBe(400);
		});

		it('carries a skip between two devices through the route, and a later answer there overrides it', async () => {
			const user = await repo.upsertUser(`sub-${name}-skip-devices`, 'sd@example.com', null);
			let now = new Date('2026-10-10T12:00:00.000Z');
			const phone = deviceStore([], () => now);
			const laptop = deviceStore([], () => now);
			phone.recordSkip({ kind: 'skill', id: 'read-binary' });
			await runSync(phone, routeApi(repo, user));
			expect(await runSync(laptop, routeApi(repo, user))).toEqual({ status: 'ok', changed: true });
			expect(laptop.log().filter(isSkip).map((entry) => entry.skip)).toEqual([{ kind: 'skill', id: 'read-binary' }]);
			expect(laptop.attempts()).toEqual([]);

			now = new Date('2026-10-10T13:00:00.000Z');
			laptop.recordAttempt({ deckId: 'deck', questionId: 'q1', pickedId: 'a', correct: false });
			await runSync(laptop, routeApi(repo, user));
			expect(await runSync(phone, routeApi(repo, user))).toEqual({ status: 'ok', changed: true });
			expect(phone.log().map((entry) => entry.id)).toEqual(laptop.log().map((entry) => entry.id));
			expect(phone.syncState().pending).toEqual([]);
		});

		it('keeps each user data separate', async () => {
			await repo.sync(otherId, { cursor: 0, attempts: [attempt('o1')], flags: [flag('2026-10-10T12:00:00.000Z', 'theirs', { id: 'other/flag' })], saves: [] });
			const mine = await repo.sync(userId, { cursor: 0, attempts: [], flags: [], saves: [] });
			expect(mine.attempts.some((a) => a.id === 'o1')).toBe(false);
			expect(mine.flags.some((f) => f.id === 'other/flag')).toBe(false);
			const theirs = await repo.sync(otherId, { cursor: 0, attempts: [], flags: [], saves: [] });
			expect(theirs.attempts.map((a) => a.id)).toEqual(['o1']);
		});

		it('lets the same attempt id exist for two users', async () => {
			await repo.sync(userId, { cursor: 0, attempts: [attempt('shared')], flags: [], saves: [] });
			await repo.sync(otherId, { cursor: 0, attempts: [attempt('shared')], flags: [], saves: [] });
			const theirs = await repo.sync(otherId, { cursor: 0, attempts: [], flags: [], saves: [] });
			expect(theirs.attempts.filter((a) => a.id === 'shared')).toHaveLength(1);
		});

		it('keeps the newest copy of a flag, including a deletion', async () => {
			const older = flag('2026-10-10T10:00:00.000Z', 'old');
			const newer = flag('2026-10-10T11:00:00.000Z', 'new');
			await repo.sync(userId, { cursor: 0, attempts: [], flags: [newer], saves: [] });
			let result = await repo.sync(userId, { cursor: 0, attempts: [], flags: [older], saves: [] });
			expect(result.flags.find((f) => f.id === newer.id)?.note).toBe('new');

			const tombstone = flag('2026-10-10T12:30:00.000Z', '', { removed: true });
			result = await repo.sync(userId, { cursor: 0, attempts: [], flags: [tombstone], saves: [] });
			expect(result.flags.find((f) => f.id === newer.id)).toMatchObject({ removed: true });

			// Duplicate ids within one request must not break the write.
			result = await repo.sync(userId, {
				cursor: 0,
				attempts: [],
				flags: [flag('2026-10-10T13:00:00.000Z', 'a', { id: 'dupe' }), flag('2026-10-10T14:00:00.000Z', 'b', { id: 'dupe' })],
				saves: []
			});
			expect(result.flags.find((f) => f.id === 'dupe')?.note).toBe('b');
		});

		it('keeps the newest copy of a save, including its tombstone, for its own user only', async () => {
			const user = await repo.upsertUser(`sub-${name}-saves`, 's@example.com', null);
			const empty = { cursor: 0, attempts: [], flags: [] };
			const saved = save('2026-10-10T11:00:00.000Z');
			await repo.sync(user.id, { ...empty, saves: [saved] });
			// An older tombstone loses to the save.
			let result = await repo.sync(user.id, { ...empty, saves: [save('2026-10-10T10:00:00.000Z', { removed: true })] });
			expect(result.saves).toEqual([saved]);

			const cleared = save('2026-10-10T12:00:00.000Z', { removed: true });
			result = await repo.sync(user.id, { ...empty, saves: [cleared] });
			expect(result.saves).toEqual([cleared]);
			// Saving it again later wins over the tombstone.
			const again = save('2026-10-10T13:00:00.000Z');
			result = await repo.sync(user.id, { ...empty, saves: [again] });
			expect(result.saves).toEqual([again]);

			// Duplicate ids within one request keep the newest.
			const other = { id: 'deck/q2', questionId: 'q2' };
			result = await repo.sync(user.id, {
				...empty,
				saves: [save('2026-10-10T15:00:00.000Z', { ...other, removed: true }), save('2026-10-10T14:00:00.000Z', other)]
			});
			expect(result.saves.find((s) => s.id === 'deck/q2')).toEqual(save('2026-10-10T15:00:00.000Z', { ...other, removed: true }));
			expect((await repo.sync(otherId, { ...empty, saves: [] })).saves).toEqual([]);
		});

		it('stores only the known fields of a save sent to the route, and refuses a malformed one', async () => {
			const user = await repo.upsertUser(`sub-${name}-route-saves`, 'r@example.com', null);
			const body = (saves: unknown[]) => ({ cursor: 0, attempts: [], flags: [], saves });
			const clean = save('2026-10-10T12:00:00.000Z');
			expect(await postSync(repo, user, body([{ ...clean, junk: 'x' }]))).toBe(200);
			expect((await repo.sync(user.id, { cursor: 0, attempts: [], flags: [], saves: [] })).saves).toEqual([clean]);

			expect(await postSync(repo, user, body([{ ...clean, id: 'deck/other' }]))).toBe(400);
			expect(await postSync(repo, user, body([{ ...clean, removed: false }]))).toBe(400);
			expect(await postSync(repo, user, body([{ ...clean, at: 'now' }]))).toBe(400);
			expect(await postSync(repo, user, { cursor: 0, attempts: [], flags: [] })).toBe(400);
		});

		it('carries a save, and its clearing, between two devices through the route', async () => {
			const user = await repo.upsertUser(`sub-${name}-save-devices`, 'd@example.com', null);
			let now = new Date('2026-10-10T12:00:00.000Z');
			const phone = deviceStore([], () => now);
			const laptop = deviceStore([], () => now);
			phone.save({ deckId: 'deck', questionId: 'q1' });
			await runSync(phone, routeApi(repo, user));
			expect(await runSync(laptop, routeApi(repo, user))).toEqual({ status: 'ok', changed: true });
			expect(laptop.saves()).toEqual([save('2026-10-10T12:00:00.000Z')]);

			now = new Date('2026-10-10T13:00:00.000Z');
			expect(laptop.unsave({ deckId: 'deck', questionId: 'q1' })).toBe(true);
			await runSync(laptop, routeApi(repo, user));
			expect(await runSync(phone, routeApi(repo, user))).toEqual({ status: 'ok', changed: true });
			expect(phone.saves()).toEqual([]);
			expect(phone.pendingSaves()).toEqual([]);
		});

		it.each(UNSTORABLE)('refuses %s in a stored string and keeps nothing from that request', async (_name, bad) => {
			const user = await repo.upsertUser(`sub-${name}-unstorable-${bad.length}-${bad.charCodeAt(bad.length - 1)}`, 'u@example.com', null);
			await expect(
				repo.sync(user.id, { cursor: 0, attempts: [attempt('kept?')], flags: [flag('2026-10-10T12:00:00.000Z', bad)], saves: [] })
			).rejects.toThrow();
			await expect(
				repo.sync(user.id, { cursor: 0, attempts: [attempt('bad', { pickedId: bad })], flags: [], saves: [] })
			).rejects.toThrow();
			const after = await repo.sync(user.id, { cursor: 0, attempts: [], flags: [], saves: [] });
			expect(after).toMatchObject({ attempts: [], flags: [], saves: [] });
		});

		it.each(UNSTORABLE)('answers 400, not a server error, to a sync with %s in any string', async (_name, bad) => {
			const user = { id: userId, email: 'me@example.com', name: 'Me' };
			const note = flag('2026-10-10T12:00:00.000Z', bad, { id: 'deck/q9/question', questionId: 'q9' });
			expect(await postSync(repo, user, { cursor: 0, attempts: [], flags: [note], saves: [] })).toBe(400);
			for (const field of ['id', 'deckId', 'questionId', 'pickedId'] as const) {
				expect(await postSync(repo, user, { cursor: 0, attempts: [attempt('route-bad', { [field]: bad })], flags: [], saves: [] })).toBe(400);
			}
			const followUp = attempt('route-bad', { correct: false, followUp: { pickedId: bad, correct: true } });
			expect(await postSync(repo, user, { cursor: 0, attempts: [followUp], flags: [], saves: [] })).toBe(400);
		});

		it('answers 400 to a cursor past the integer seq column, and accepts the largest one', async () => {
			const user = { id: userId, email: 'me@example.com', name: 'Me' };
			expect(await postSync(repo, user, { cursor: 2 ** 31, attempts: [], flags: [], saves: [] })).toBe(400);
			expect(await postSync(repo, user, { cursor: 2 ** 31 - 1, attempts: [], flags: [], saves: [] })).toBe(200);
		});

		it('stores only the known fields of an attempt or flag sent to the route', async () => {
			const user = await repo.upsertUser(`sub-${name}-extra`, 'x@example.com', null);
			const clean = attempt('extra', { reviewOf: { deckId: 'deck', questionId: 'q0' } });
			const cleanFlag = flag('2026-10-10T12:00:00.000Z', 'a note\twith a tab,\nan emoji 😀 and accents é');
			const status = await postSync(repo, user, {
				cursor: 0,
				attempts: [{ ...clean, junk: 'x'.repeat(50), reviewOf: { ...clean.reviewOf, more: 1 } }],
				flags: [{ ...cleanFlag, junk: true }],
				saves: []
			});
			expect(status).toBe(200);
			const back = await repo.sync(user.id, { cursor: 0, attempts: [], flags: [], saves: [] });
			expect(back.attempts).toEqual([clean]);
			expect(back.flags).toEqual([cleanFlag]);
		});

		it('syncs more than 1,000 flags completely across two devices through the route', async () => {
			const user = await repo.upsertUser(`sub-${name}-many-flags`, 'f@example.com', null);
			const flags = Array.from({ length: MAX_FLAGS + 200 }, (_, i) =>
				flag(new Date(Date.UTC(2026, 9, 1, 0, 0, 0, i)).toISOString(), `note ${i}`, { id: `deck/q${i}/question`, questionId: `q${i}` })
			);
			expect(await runSync(deviceStore(flags), routeApi(repo, user))).toMatchObject({ status: 'ok' });

			const other = deviceStore();
			expect(await runSync(other, routeApi(repo, user))).toEqual({ status: 'ok', changed: true });
			expect(new Set(other.allFlags().map((f) => f.id))).toEqual(new Set(flags.map((f) => f.id)));
		});

		it('pages a large history and reports when more remains', async () => {
			const bulk = Array.from({ length: SYNC_PAGE + 5 }, (_, i) => attempt(`bulk${i}`, { questionId: `bq${i}` }));
			const sent = await repo.sync(userId, { cursor: 0, attempts: bulk, flags: [], saves: [] });
			expect(sent.attempts).toHaveLength(SYNC_PAGE);
			expect(sent.more).toBe(true);

			const seen = new Set(sent.attempts.map((a) => a.id));
			let cursor = sent.cursor;
			let more = sent.more;
			while (more) {
				const next = await repo.sync(userId, { cursor, attempts: [], flags: [], saves: [] });
				next.attempts.forEach((a) => seen.add(a.id));
				cursor = next.cursor;
				more = next.more;
			}
			expect(bulk.every((a) => seen.has(a.id))).toBe(true);
		});
	});
}

contract('memory', async () => createMemoryRepo());

describe('postgres', () => {
	let server: PGLiteSocketServer | null = null;
	let db: PGlite | null = null;
	let sql: Sql;
	let repo: Repo;

	beforeAll(async () => {
		let url = process.env.TEST_DATABASE_URL;
		if (!url) {
			db = await PGlite.create();
			server = new PGLiteSocketServer({ db, port: 0, host: '127.0.0.1' });
			await server.start();
			const address = server.getServerConn?.() ?? '';
			url = `postgres://postgres:postgres@${address}/postgres`;
		}
		// PGlite serves one connection at a time.
		sql = postgres(url, { max: 1, onnotice: () => {} });
		await migrate(sql);
		repo = createRepo(sql);
	}, 60_000);

	afterAll(async () => {
		await sql?.end({ timeout: 1 });
		await server?.stop();
		await db?.close();
	});

	it('runs the bootstrap twice without error', async () => {
		await migrate(sql);
		await migrate(sql);
	});

	contract('sql', async () => repo);
});

// The SQL half runs on one connection, where two syncs can never overlap. This pins the statement, not the race.
it('sends the lock for one sync per user before any other statement', async () => {
	const sent: string[] = [];
	const tx = Object.assign(async (parts: TemplateStringsArray) => (sent.push(parts.join('?')), []), { json: (value: unknown) => value });
	const sql = { begin: (run: (tx: unknown) => unknown) => run(tx) } as unknown as Sql;
	await createRepo(sql).sync(1, { cursor: 0, attempts: [attempt('a')], flags: [], saves: [] });
	expect(sent.length).toBeGreaterThan(1);
	expect(sent[0]).toContain('pg_advisory_xact_lock');
});
