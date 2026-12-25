import { describe, expect, it } from 'vitest';
import { replay } from '#lib/domain/srs.ts';
import { createMemoryRepo } from '#lib/testing/memoryRepo.ts';
import { KEYS, Repository, type KeyValueStore } from '#lib/storage/repository.ts';
import type { Attempt, Flag } from '#lib/storage/types.ts';
import type { SyncApi, SyncResult } from './api';
import { fitRequest, runSync } from './engine';
import { MAX_FLAGS, MAX_SAVES, MAX_SYNC_BODY_BYTES, SYNC_BATCH, SYNC_PAGE, type SyncRequest } from './protocol';

const requestBytes = (request: SyncRequest) => new TextEncoder().encode(JSON.stringify(request)).length;

function memoryStore(initial: Record<string, string> = {}): KeyValueStore {
	const data = new Map<string, string>(Object.entries(initial));
	return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => void data.set(key, value) };
}

/** A device: its own storage and clock, talking to a shared server. */
function device(now: string, counterPrefix: string, history: Attempt[] = []) {
	let n = 0;
	const clock = { now: new Date(now) };
	// A long history is written straight into storage: recording it one answer at a time is quadratic.
	const store = memoryStore(history.length > 0 ? { [KEYS.attempts]: JSON.stringify(history) } : {});
	const repo = new Repository(store, () => clock.now, () => `${counterPrefix}${String(++n).padStart(6, '0')}`);
	return { repo, clock };
}

async function server() {
	const repo = createMemoryRepo();
	let user = await repo.upsertUser('sub', 'me@example.com', null);
	const calls: SyncRequest[] = [];
	const state = { down: false, signedIn: true, dropResponses: false };
	const api: SyncApi = {
		async me() {
			return { kind: 'signedIn', user: { email: 'me@example.com', name: null } };
		},
		async sync(request): Promise<SyncResult> {
			calls.push(structuredClone(request));
			if (state.down) return { kind: 'failed' };
			if (!state.signedIn) return { kind: 'unauthorized' };
			// The caps POST /api/sync enforces with a 400.
			if (
				request.flags.length > MAX_FLAGS ||
				request.saves.length > MAX_SAVES ||
				requestBytes(request) > MAX_SYNC_BODY_BYTES
			) {
				return { kind: 'failed' };
			}
			const response = { ...(await repo.sync(user.id, request)), account: user.id };
			if (state.dropResponses) return { kind: 'failed' };
			return { kind: 'ok', response };
		},
		async signOut() {
			return true;
		}
	};
	/** Signs this browser into another account, as after a sign-out and sign-in. */
	async function signInAs(sub: string) {
		user = await repo.upsertUser(sub, `${sub}@example.com`, null);
		return user.id;
	}
	return { api, calls, state, repo, userId: user.id, signInAs };
}

function bulk(count: number, prefix: string): Attempt[] {
	return Array.from({ length: count }, (_, i) => ({
		id: `${prefix}${String(i).padStart(6, '0')}`,
		at: new Date(Date.UTC(2026, 9, 1, 0, 0, 0, i)).toISOString(),
		day: '2026-10-01',
		deckId: 'deck',
		questionId: `q${i}`,
		pickedId: 'a',
		correct: true
	}));
}

const answer = (questionId: string, correct = true) => ({ deckId: 'deck', questionId, pickedId: 'a', correct, ...(correct ? {} : { followUp: { pickedId: 'f', correct: true } }) });

describe('runSync', () => {
	it('uploads local attempts and flags, then has nothing left to send', async () => {
		const { api, calls } = await server();
		const a = device('2026-10-10T10:00:00.000Z', 'a');
		a.repo.recordAttempt(answer('q1'));
		a.repo.upsertFlag({ deckId: 'deck', questionId: 'q1', stage: 'question', note: 'typo' });

		expect(await runSync(a.repo, api)).toEqual({ status: 'ok', changed: false });
		expect(calls[0].attempts).toHaveLength(1);
		expect(calls[0].flags).toHaveLength(1);
		expect(a.repo.syncState().pending).toEqual([]);

		await runSync(a.repo, api);
		expect(calls.at(-1)!.attempts).toEqual([]);
	});

	it('carries work between two devices and leaves both with the same schedule', async () => {
		const { api } = await server();
		const phone = device('2026-10-10T09:00:00.000Z', 'p');
		const laptop = device('2026-10-10T20:00:00.000Z', 'l');

		phone.repo.recordAttempt(answer('q1'));
		phone.repo.recordAttempt(answer('q2', false));
		await runSync(phone.repo, api);

		// The laptop was offline, meanwhile answered q3 and, a day later, q1 again.
		laptop.repo.recordAttempt(answer('q3'));
		laptop.clock.now = new Date('2026-10-11T08:00:00.000Z');
		laptop.repo.recordAttempt(answer('q1'));
		const outcome = await runSync(laptop.repo, api);
		expect(outcome).toEqual({ status: 'ok', changed: true });

		await runSync(phone.repo, api);
		expect(phone.repo.attempts()).toHaveLength(4);
		expect(laptop.repo.attempts()).toEqual(phone.repo.attempts());
		expect([...replay(laptop.repo.attempts()).entries()]).toEqual([...replay(phone.repo.attempts()).entries()]);
	});

	it('does not duplicate attempts when a response is lost and the request is retried', async () => {
		const { api, state } = await server();
		const a = device('2026-10-10T10:00:00.000Z', 'a');
		a.repo.recordAttempt(answer('q1'));

		state.dropResponses = true;
		expect(await runSync(a.repo, api)).toEqual({ status: 'failed', changed: false });
		expect(a.repo.syncState().pending).toHaveLength(1);

		state.dropResponses = false;
		await runSync(a.repo, api);
		const b = device('2026-10-10T11:00:00.000Z', 'b');
		await runSync(b.repo, api);
		expect(b.repo.attempts()).toHaveLength(1);
	});

	it('keeps working offline and catches up later', async () => {
		const { api, state } = await server();
		const a = device('2026-10-10T10:00:00.000Z', 'a');
		state.down = true;
		a.repo.recordAttempt(answer('q1'));
		expect(await runSync(a.repo, api)).toEqual({ status: 'failed', changed: false });
		a.repo.recordAttempt(answer('q2'));
		state.down = false;
		await runSync(a.repo, api);
		expect(a.repo.syncState().pending).toEqual([]);
	});

	it('reports a lost session without touching local data', async () => {
		const { api, state } = await server();
		const a = device('2026-10-10T10:00:00.000Z', 'a');
		a.repo.recordAttempt(answer('q1'));
		state.signedIn = false;
		expect(await runSync(a.repo, api)).toEqual({ status: 'signedOut' });
		expect(a.repo.attempts()).toHaveLength(1);
		expect(a.repo.syncState().pending).toHaveLength(1);
	});

	it('uploads a long history in batches', async () => {
		const { api, calls } = await server();
		const a = device('2026-10-10T10:00:00.000Z', 'a', bulk(SYNC_BATCH * 2 + 7, 'h'));
		expect(await runSync(a.repo, api)).toMatchObject({ status: 'ok' });
		expect(calls.map((call) => call.attempts.length)).toEqual([SYNC_BATCH, SYNC_BATCH, 7]);
		expect(a.repo.syncState().pending).toEqual([]);
	});

	it('downloads a long history across pages', async () => {
		const { api, calls, repo, userId } = await server();
		const total = SYNC_PAGE + 11;
		await repo.sync(userId, { cursor: 0, attempts: bulk(total, 'h'), flags: [], saves: [] });

		const b = device('2026-10-11T10:00:00.000Z', 'b');
		calls.length = 0;
		await runSync(b.repo, api);
		expect(b.repo.attempts()).toHaveLength(total);
		expect(calls.length).toBeGreaterThanOrEqual(2);
	});

	it('syncs flag edits and deletions between devices', async () => {
		const { api } = await server();
		const a = device('2026-10-10T10:00:00.000Z', 'a');
		const b = device('2026-10-10T10:00:00.000Z', 'b');
		const flag = a.repo.upsertFlag({ deckId: 'deck', questionId: 'q1', stage: 'question', note: 'first' });
		await runSync(a.repo, api);
		await runSync(b.repo, api);
		expect(b.repo.flags()).toHaveLength(1);

		b.clock.now = new Date('2026-10-10T12:00:00.000Z');
		b.repo.removeFlag(flag.id);
		await runSync(b.repo, api);
		await runSync(a.repo, api);
		expect(a.repo.flags()).toEqual([]);
	});

	it('syncs Review-later saves and their clearing between devices', async () => {
		const { api } = await server();
		const a = device('2026-10-10T10:00:00.000Z', 'a');
		const b = device('2026-10-10T10:00:00.000Z', 'b');
		a.repo.save({ deckId: 'deck', questionId: 'q1' });
		a.repo.save({ deckId: 'deck', questionId: 'q2' });
		await runSync(a.repo, api);
		expect(await runSync(b.repo, api)).toEqual({ status: 'ok', changed: true });
		expect(b.repo.saves().map((save) => save.questionId)).toEqual(['q1', 'q2']);

		// Answered in Review on b, removed by hand on a: both clearings reach the other device.
		b.clock.now = new Date('2026-10-10T12:00:00.000Z');
		b.repo.unsave({ deckId: 'deck', questionId: 'q1' });
		a.clock.now = new Date('2026-10-10T12:00:00.000Z');
		a.repo.unsave({ deckId: 'deck', questionId: 'q2' });
		await runSync(b.repo, api);
		await runSync(a.repo, api);
		await runSync(b.repo, api);
		expect(a.repo.saves()).toEqual([]);
		expect(b.repo.saves()).toEqual([]);
		expect(a.repo.pendingSaves()).toEqual([]);
		expect(b.repo.pendingSaves()).toEqual([]);

		// Saving again later wins over the clearing.
		a.clock.now = new Date('2026-10-11T09:00:00.000Z');
		a.repo.save({ deckId: 'deck', questionId: 'q1' });
		await runSync(a.repo, api);
		await runSync(b.repo, api);
		expect(b.repo.saves().map((save) => save.questionId)).toEqual(['q1']);
	});

	it('adopts history recorded before signing in', async () => {
		const { api } = await server();
		const a = device('2026-10-10T10:00:00.000Z', 'a');
		a.repo.recordAttempt(answer('q1'));
		a.repo.recordAttempt(answer('q2'));
		// Nothing has synced yet, so everything counts as pending.
		expect(a.repo.syncState().cursor).toBe(0);
		await runSync(a.repo, api);
		const b = device('2026-10-11T10:00:00.000Z', 'b');
		await runSync(b.repo, api);
		expect(b.repo.attempts().map((attempt) => attempt.questionId)).toEqual(['q1', 'q2']);
	});
});

describe('records stored before #158', () => {
	it('syncs to completion instead of failing on every run, cleaning a bad note and dropping an unusable attempt', async () => {
		const { api, repo: server_, userId } = await server();
		const good = bulk(1, 'g')[0];
		const store = memoryStore({
			[KEYS.attempts]: JSON.stringify([good, { ...bulk(1, 'bad')[0], questionId: 'q\u0000' }]),
			[KEYS.flags]: JSON.stringify([
				{ id: 'deck/q0/question', at: '2026-10-01T00:00:00.000Z', deckId: 'deck', questionId: 'q0', stage: 'question', note: 'see\u0000 this\ud83d' }
			])
		});
		const repo = new Repository(store, () => new Date('2026-10-02T00:00:00.000Z'));

		expect(await runSync(repo, api)).toEqual({ status: 'ok', changed: false });
		expect(repo.pendingAttempts(10)).toEqual([]);
		const held = await server_.sync(userId, { cursor: 0, attempts: [], flags: [], saves: [] });
		expect(held.attempts).toEqual([good]);
		expect(held.flags.map((flag) => flag.note)).toEqual(['see this\uFFFD']);
	});
});

function manyFlags(count: number, note = 'n'): Flag[] {
	return Array.from({ length: count }, (_, i) => ({
		id: `deck/q${i}/question`,
		at: new Date(Date.UTC(2026, 9, 1, 0, 0, 0, i)).toISOString(),
		deckId: 'deck',
		questionId: `q${i}`,
		stage: 'question',
		note
	}));
}

/** A device whose storage already holds these flags. */
function deviceWithFlags(flags: Flag[]) {
	return new Repository(memoryStore({ [KEYS.flags]: JSON.stringify(flags) }), () => new Date('2026-10-02T00:00:00.000Z'));
}

describe('two devices behind the same flag', () => {
	// Both clocks are a year behind the device that wrote the held copy, so each edit is stamped a
	// millisecond after it: the same time, with different content.
	const ahead: Flag = { id: 'deck/q1/question', at: '2027-10-10T12:00:00.000Z', deckId: 'deck', questionId: 'q1', stage: 'question', note: 'seen' };

	it('end with the same copy when both edit it, the one the server kept', async () => {
		const { api } = await server();
		const first = device('2026-10-01T00:00:00.000Z', 'a');
		const second = device('2026-10-01T00:00:00.000Z', 'b');
		first.repo.applySync({ sent: [], sentFlags: [], cursor: 0, attempts: [], flags: [ahead] });
		second.repo.applySync({ sent: [], sentFlags: [], cursor: 0, attempts: [], flags: [ahead] });
		first.repo.upsertFlag({ deckId: 'deck', questionId: 'q1', stage: 'question', note: 'first' });
		second.repo.removeFlag(ahead.id);
		expect(first.repo.allFlags()[0].at).toBe(second.repo.allFlags()[0].at);

		await runSync(first.repo, api);
		await runSync(second.repo, api);
		await runSync(first.repo, api);
		// Settled: neither device has anything new to hear.
		expect(await runSync(second.repo, api)).toEqual({ status: 'ok', changed: false });
		expect(await runSync(first.repo, api)).toEqual({ status: 'ok', changed: false });
		expect(second.repo.flags().map((flag) => flag.note)).toEqual(['first']);
		expect(second.repo.allFlags()).toEqual(first.repo.allFlags());
		expect(second.repo.pendingFlags()).toEqual([]);
	});
});

describe('flags beyond one request', () => {
	it('syncs more than MAX_FLAGS flags to another device, never over the flag cap', async () => {
		const { api, calls } = await server();
		const flags = manyFlags(MAX_FLAGS + 500);
		expect(await runSync(deviceWithFlags(flags), api)).toMatchObject({ status: 'ok' });
		expect(calls.every((call) => call.flags.length <= MAX_FLAGS)).toBe(true);

		const other = device('2026-10-03T00:00:00.000Z', 'b');
		expect(await runSync(other.repo, api)).toEqual({ status: 'ok', changed: true });
		expect(other.repo.allFlags()).toHaveLength(flags.length);
	});

	it('keeps every request under the body cap when notes are long', async () => {
		const { api, calls } = await server();
		const flags = manyFlags(600, 'é'.repeat(1000));
		expect(await runSync(deviceWithFlags(flags), api)).toMatchObject({ status: 'ok' });
		expect(calls.length).toBeGreaterThan(1);
		expect(calls.every((call) => requestBytes(call) <= MAX_SYNC_BODY_BYTES)).toBe(true);

		const other = device('2026-10-03T00:00:00.000Z', 'b');
		await runSync(other.repo, api);
		expect(other.repo.allFlags()).toHaveLength(flags.length);
	});

	it('sends a flag until the server holds it, then only edits and deletions', async () => {
		const { api, calls } = await server();
		const one = device('2026-10-01T00:00:00.000Z', 'a');
		const flag = one.repo.upsertFlag({ deckId: 'deck', questionId: 'q1', stage: 'question', note: 'unclear' });
		await runSync(one.repo, api);
		await runSync(one.repo, api);
		expect(calls.map((call) => call.flags.length)).toEqual([1, 0]);

		one.clock.now = new Date('2026-10-01T01:00:00.000Z');
		one.repo.removeFlag(flag.id);
		await runSync(one.repo, api);
		expect(calls.at(-1)!.flags).toEqual([{ ...flag, at: '2026-10-01T01:00:00.000Z', note: '', removed: true }]);

		const other = device('2026-10-02T00:00:00.000Z', 'b');
		await runSync(other.repo, api);
		expect(other.repo.allFlags()).toMatchObject([{ id: flag.id, removed: true }]);
		expect(other.repo.flags()).toEqual([]);
	});

	it('sends a flag again when it was edited while its request was in flight', async () => {
		const backend = await server();
		const one = device('2026-10-01T00:00:00.000Z', 'a');
		one.repo.upsertFlag({ deckId: 'deck', questionId: 'q1', stage: 'question', note: 'first' });
		let edited = false;
		const api: SyncApi = {
			...backend.api,
			async sync(request) {
				const result = await backend.api.sync(request);
				if (!edited) {
					edited = true;
					one.clock.now = new Date('2026-10-01T00:05:00.000Z');
					one.repo.upsertFlag({ deckId: 'deck', questionId: 'q1', stage: 'question', note: 'second' });
				}
				return result;
			}
		};
		expect(await runSync(one.repo, api)).toMatchObject({ status: 'ok' });
		const held = await backend.repo.sync(backend.userId, { cursor: 0, attempts: [], flags: [], saves: [] });
		expect(held.flags.map((flag) => flag.note)).toEqual(['second']);
	});

	it('sends every flag once from a device whose saved sync state predates pending flags', async () => {
		const { api, calls, userId } = await server();
		const flags = manyFlags(3);
		const repo = new Repository(
			memoryStore({
				[KEYS.flags]: JSON.stringify(flags),
				[KEYS.sync]: JSON.stringify({ account: userId, cursor: 0, pending: [] })
			})
		);
		await runSync(repo, api);
		await runSync(repo, api);
		expect(calls.map((call) => call.flags.length)).toEqual([3, 0]);
	});
});

describe('sync state per account', () => {
	it('sends every attempt and flag again after signing in to another account on the same device', async () => {
		const backend = await server();
		const one = device('2026-10-01T00:00:00.000Z', 'a');
		const attempt = one.repo.recordAttempt(answer('q1'));
		const flag = one.repo.upsertFlag({ deckId: 'deck', questionId: 'q1', stage: 'question', note: 'unclear' });
		await runSync(one.repo, backend.api);

		const second = await backend.signInAs('sub-b');
		expect(await runSync(one.repo, backend.api)).toMatchObject({ status: 'ok' });
		const held = await backend.repo.sync(second, { cursor: 0, attempts: [], flags: [], saves: [] });
		expect(held.attempts).toEqual([attempt]);
		expect(held.flags).toEqual([flag]);
	});
});

describe('rounds that make progress', () => {
	const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;
	const empty = { cursor: 0, attempts: [], flags: [], saves: [] };

	it('fits exactly SYNC_BATCH attempts, exactly MAX_FLAGS flags and exactly MAX_SAVES saves', () => {
		const saves = Array.from({ length: MAX_SAVES + 1 }, (_, i) => ({
			id: `deck/q${i}`,
			at: '2026-10-10T12:00:00.000Z',
			deckId: 'deck',
			questionId: `q${i}`
		}));
		const request = fitRequest(0, bulk(SYNC_BATCH + 1, 'a'), manyFlags(MAX_FLAGS + 1), saves);
		expect(request.attempts).toHaveLength(SYNC_BATCH);
		expect(request.flags).toHaveLength(MAX_FLAGS);
		expect(request.saves).toHaveLength(MAX_SAVES);
	});

	it('sends more than MAX_SAVES saves over several rounds', async () => {
		const { api, calls, repo, userId } = await server();
		const a = device('2026-10-10T10:00:00.000Z', 'a');
		for (let i = 0; i < MAX_SAVES + 5; i++) a.repo.save({ deckId: 'deck', questionId: `q${i}` });
		expect(await runSync(a.repo, api)).toMatchObject({ status: 'ok' });
		expect(calls.length).toBeGreaterThan(1);
		expect((await repo.sync(userId, { cursor: 0, attempts: [], flags: [], saves: [] })).saves).toHaveLength(MAX_SAVES + 5);
	});

	it('fills the body to exactly the byte cap, and leaves out a record that cannot fit', () => {
		const [blank] = manyFlags(1, '');
		const room = MAX_SYNC_BODY_BYTES - bytes(empty) - bytes(blank);
		const exact = fitRequest(0, [], [{ ...blank, note: 'x'.repeat(room) }]);
		expect(exact.flags).toHaveLength(1);
		expect(bytes(exact)).toBe(MAX_SYNC_BODY_BYTES);
		expect(fitRequest(0, [], [{ ...blank, note: 'x'.repeat(room + 1) }]).flags).toEqual([]);
	});

	it('sends long attempts and flags in rounds that each fit the body cap', async () => {
		const { api, calls, repo: backend, userId } = await server();
		const long = (n: number) => 'é'.repeat(n);
		const history = bulk(SYNC_BATCH, 'x').map((attempt) => ({
			...attempt,
			id: `${attempt.id}${long(180)}`,
			deckId: long(200),
			questionId: `${attempt.questionId}${long(150)}`,
			pickedId: long(200),
			correct: false,
			followUp: { pickedId: long(200), correct: true },
			reviewOf: { deckId: long(200), questionId: long(200) }
		}));
		expect(bytes({ ...empty, attempts: history })).toBeGreaterThan(MAX_SYNC_BODY_BYTES);
		const one = device('2026-10-02T00:00:00.000Z', 'a', history);
		one.repo.upsertFlag({ deckId: 'deck', questionId: 'q1', stage: 'question', note: 'unclear' });

		expect(await runSync(one.repo, api)).toMatchObject({ status: 'ok' });
		expect(calls.every((call) => bytes(call) <= MAX_SYNC_BODY_BYTES)).toBe(true);
		const held = await backend.sync(userId, { cursor: 0, attempts: [], flags: [], saves: [] });
		expect(held.attempts).toHaveLength(SYNC_BATCH);
		expect(held.flags).toHaveLength(1);
	});

	it('reports changes from earlier rounds when a later round fails', async () => {
		const backend = await server();
		const other = device('2026-10-01T00:00:00.000Z', 'b');
		other.repo.recordAttempt(answer('q1'));
		await runSync(other.repo, backend.api);

		let round = 0;
		const api: SyncApi = {
			...backend.api,
			async sync(request) {
				return ++round === 2 ? { kind: 'failed' } : backend.api.sync(request);
			}
		};
		expect(await runSync(deviceWithFlags(manyFlags(MAX_FLAGS + 1)), api)).toEqual({ status: 'failed', changed: true });
	});
});
