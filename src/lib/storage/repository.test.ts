import { describe, expect, it } from 'vitest';
import { cardKey } from '#lib/domain/srs.ts';
import { KEYS, MAX_ATTEMPTS, Repository, flagId, saveId, type KeyValueStore } from './repository';
import { MAX_NOTE_LENGTH, isSkip, type Attempt, type Flag, type Save, type Skip } from './types';

function memoryStore(initial: Record<string, string> = {}): KeyValueStore & { data: Map<string, string> } {
	const data = new Map(Object.entries(initial));
	return {
		data,
		getItem: (key) => data.get(key) ?? null,
		setItem: (key, value) => void data.set(key, value)
	};
}

const brokenStore: KeyValueStore = {
	getItem() {
		throw new Error('blocked');
	},
	setItem() {
		throw new Error('blocked');
	}
};

const fixedNow = () => new Date(2026, 9, 10, 12, 0, 0, 0);
const AT = fixedNow().toISOString();

/** Ids that sort in creation order, so same-instant attempts keep their order. */
function counter(prefix = 'a') {
	let n = 0;
	return () => `${prefix}${String(++n).padStart(6, '0')}`;
}

const attempt = (questionId: string, correct = true) => ({
	deckId: 'deck',
	questionId,
	pickedId: 'a',
	correct
});

function remote(id: string, at = AT, questionId = 'q1'): Attempt {
	return { id, at, day: '2026-10-10', deckId: 'deck', questionId, pickedId: 'a', correct: true };
}

describe('attempts', () => {
	it('starts empty and records in order with an id, a timestamp, and the local day', () => {
		const repo = new Repository(memoryStore(), fixedNow, counter());
		expect(repo.attempts()).toEqual([]);
		repo.recordAttempt(attempt('q1'));
		repo.recordAttempt({ ...attempt('q2', false), followUp: { pickedId: 'x', correct: true } });
		expect(repo.attempts()).toEqual([
			{ id: 'a000001', at: AT, day: '2026-10-10', deckId: 'deck', questionId: 'q1', pickedId: 'a', correct: true },
			{
				id: 'a000002',
				at: AT,
				day: '2026-10-10',
				deckId: 'deck',
				questionId: 'q2',
				pickedId: 'a',
				correct: false,
				followUp: { pickedId: 'x', correct: true }
			}
		]);
	});

	it('persists to the store so a new repository sees the data', () => {
		const store = memoryStore();
		new Repository(store, fixedNow).recordAttempt(attempt('q1'));
		expect(new Repository(store).attempts()).toHaveLength(1);
	});

	it('gives attempts stored before ids existed a stable id and their local day', () => {
		const legacy = { at: '2026-10-10T12:00:00.000Z', deckId: 'd', questionId: 'q', pickedId: 'a', correct: true };
		const store = memoryStore({ [KEYS.attempts]: JSON.stringify([legacy]) });
		const first = new Repository(store).attempts();
		const second = new Repository(store).attempts();
		expect(first).toEqual(second);
		expect(first[0].id).toBe('legacy:2026-10-10T12:00:00.000Z:d:q');
		expect(first[0].day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
	});

	it('keeps only the newest attempts beyond the cap, whichever device trims', () => {
		const many = Array.from({ length: MAX_ATTEMPTS + 5 }, (_, i) =>
			remote(`r${String(i).padStart(6, '0')}`, new Date(Date.UTC(2026, 0, 1, 0, 0, 0, i)).toISOString(), `q${i}`)
		);
		const repo = new Repository(memoryStore(), fixedNow);
		repo.applySync({ sentFlags: [], sent: [], cursor: 1, attempts: many, flags: [] });
		const attempts = repo.attempts();
		expect(attempts).toHaveLength(MAX_ATTEMPTS);
		expect(attempts[0].questionId).toBe('q5');
		expect(attempts.at(-1)!.questionId).toBe(`q${MAX_ATTEMPTS + 4}`);
	});

	it('never trims an answer to an exam item, so a passed exam stays passed', () => {
		const at = (i: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, 0, i)).toISOString();
		const sitting = Array.from({ length: 5 }, (_, i) => remote(`e${i}`, at(i), `exam-${i}`));
		const old = Array.from({ length: MAX_ATTEMPTS }, (_, i) => remote(`r${String(i).padStart(6, '0')}`, at(i + 10), `q${i}`));
		const store = memoryStore({ [KEYS.attempts]: JSON.stringify([...sitting, ...old]) });
		const repo = new Repository(store, fixedNow, counter(), undefined, new Set(sitting.map((item) => cardKey(item.deckId, item.questionId))));
		const added = repo.recordAttempt(attempt('new'));
		const kept = repo.attempts();
		expect(kept.slice(0, 5)).toEqual(sitting);
		expect(kept.at(-1)).toEqual(added);
		// The cap still holds for everything else.
		expect(kept).toHaveLength(MAX_ATTEMPTS + 5);
		expect(kept[5]!.questionId).toBe('q1');
	});

	it('dates an answer after the held one to the same question, when that was written with the clock ahead', () => {
		let now = new Date(2027, 9, 10, 12);
		const repo = new Repository(memoryStore(), () => now, counter());
		const ahead = repo.recordAttempt(attempt('q1', false));
		now = fixedNow();
		const next = repo.recordAttempt(attempt('q1'));
		expect(next).toMatchObject({ at: new Date(Date.parse(ahead.at) + 1).toISOString(), day: '2026-10-10' });
		expect(repo.attempts().at(-1)).toEqual(next);
		// The same question through a fresh variant, in either direction.
		const variant = repo.recordAttempt({ ...attempt('fresh'), reviewOf: { deckId: 'deck', questionId: 'q1' } });
		expect(variant.at > next.at).toBe(true);
		expect(repo.recordAttempt(attempt('q1')).at > variant.at).toBe(true);
	});

	it('keeps the real time on other questions, so devices that hold a future-dated answer still merge in order', () => {
		const ahead = remote('ahead', '2027-10-10T12:00:00.000Z', 'other');
		const device = (day: number, prefix: string) => {
			const store = memoryStore({ [KEYS.attempts]: JSON.stringify([ahead]) });
			return new Repository(store, () => new Date(2026, 9, day, 12), counter(prefix));
		};
		const laptop = device(9, 'l');
		laptop.recordAttempt(attempt('q2'));
		const miss = laptop.recordAttempt(attempt('q1', false));
		const phone = device(10, 'p');
		const right = phone.recordAttempt(attempt('q1'));
		phone.applySync({ sentFlags: [], sent: [], cursor: 1, attempts: [miss], flags: [] });
		expect(phone.attempts().filter((entry) => entry.questionId === 'q1')).toEqual([miss, right]);
	});

	it('dates an answer to an exam item after every held one, since a sitting is judged on the day of its last answer', () => {
		const ahead = { ...remote('ahead', '2027-10-10T12:00:00.000Z', 'e1'), day: '2027-10-10' };
		const store = memoryStore({ [KEYS.attempts]: JSON.stringify([ahead]) });
		const repo = new Repository(store, fixedNow, counter(), undefined, new Set(['deck/e1', 'deck/e2']));
		const sat = repo.recordAttempt(attempt('e2'));
		expect(repo.attempts().at(-1)).toEqual(sat);
	});

	describe('marked yesterday and saved today', () => {
		const marked = new Date(2026, 9, 9, 21);
		const own = { at: marked.toISOString(), day: '2026-10-09' };
		/** Written while the clock ran a year ahead. */
		const ahead = { ...remote('ahead', '2027-10-10T12:00:00.000Z'), day: '2027-10-10' };
		const afterAhead = '2027-10-10T12:00:00.001Z';
		const bring = (repo: Repository, attempts: Attempt[]) => repo.applySync({ sentFlags: [], sent: [], cursor: 1, attempts, flags: [] });

		it('keeps the time and day it was marked, before a later answer that a sync brought in since', () => {
			const repo = new Repository(memoryStore(), fixedNow, counter());
			const earlier = repo.recordAttempt(attempt('q1'), new Date(2026, 9, 8, 21));
			const later = remote('later', new Date(2026, 9, 10, 8).toISOString());
			bring(repo, [later]);
			const saved = repo.recordAttempt(attempt('q1', false), marked);
			expect(saved).toMatchObject(own);
			expect(repo.attempts()).toEqual([earlier, saved, later]);
		});

		it('is dated after an answer the clock wrote ahead, on the day it was marked', () => {
			const repo = new Repository(memoryStore({ [KEYS.attempts]: JSON.stringify([ahead]) }), fixedNow, counter());
			const saved = repo.recordAttempt(attempt('q1', false), marked);
			expect(saved).toMatchObject({ at: afterAhead, day: own.day });
			expect(repo.attempts()).toEqual([ahead, saved]);
		});

		it('does not pass a later answer from a device that had dated it after the clock-ahead one', () => {
			const repo = new Repository(memoryStore({ [KEYS.attempts]: JSON.stringify([ahead]) }), fixedNow, counter());
			const later = remote('later', afterAhead);
			bring(repo, [later]);
			const saved = repo.recordAttempt(attempt('q1', false), marked);
			expect(saved).toMatchObject(own);
			expect(repo.attempts()).toEqual([saved, ahead, later]);
		});

		it('takes the time it is saved when the clock that marked it ran ahead and was set back', () => {
			const repo = new Repository(memoryStore(), fixedNow, counter());
			expect(repo.recordAttempt(attempt('q1'), new Date(2027, 9, 10, 12))).toMatchObject({ at: AT, day: '2026-10-10' });
		});
	});

	it('ignores corrupted JSON and malformed entries', () => {
		const good = remote('g1');
		const badFollowUp = { ...good, id: 'g2', followUp: { pickedId: 1 } };
		const badTime = { ...good, id: 'g3', at: 'yesterday' };
		const missing = { at: AT };
		expect(new Repository(memoryStore({ [KEYS.attempts]: '{not json' })).attempts()).toEqual([]);
		expect(new Repository(memoryStore({ [KEYS.attempts]: '{"a":1}' })).attempts()).toEqual([]);
		expect(new Repository(memoryStore({ [KEYS.attempts]: '"text"' })).attempts()).toEqual([]);
		expect(
			new Repository(
				memoryStore({ [KEYS.attempts]: JSON.stringify([good, badFollowUp, badTime, missing, null, 7]) })
			).attempts()
		).toEqual([good]);
	});

	it('collapses duplicate ids and returns attempts in time order', () => {
		const late = remote('b', '2026-10-10T13:00:00.000Z');
		const early = remote('a', '2026-10-10T09:00:00.000Z');
		const store = memoryStore({ [KEYS.attempts]: JSON.stringify([late, early, early]) });
		expect(new Repository(store).attempts().map((a) => a.id)).toEqual(['a', 'b']);
	});
});

describe('skips (#210)', () => {
	const target = { kind: 'skill', id: 'read-binary' } as const;
	const remoteSkip = (id: string, at = AT): Skip => ({ id, at, skip: target });
	/** The skip above covers `deck/q1`. */
	const covered = (store: KeyValueStore, now: () => Date, prefix?: string) =>
		new Repository(store, now, counter(prefix), undefined, undefined, { 'deck/q1': 'skill:read-binary' });

	it('records a skip as its own event: in the log, never among the answers', () => {
		const repo = new Repository(memoryStore(), fixedNow, counter());
		repo.recordAttempt(attempt('q1'));
		const skip = repo.recordSkip(target);
		expect(skip).toEqual({ id: 'a000002', at: AT, skip: target });
		expect(repo.log().map((entry) => entry.id)).toEqual(['a000001', 'a000002']);
		expect(repo.log().filter(isSkip)).toEqual([skip]);
		expect(repo.attempts().map((entry) => entry.id)).toEqual(['a000001']);
	});

	it('keeps a skip when an answer is recorded after it, and across a new repository on the same store', () => {
		const store = memoryStore();
		const repo = new Repository(store, fixedNow, counter());
		repo.recordSkip({ kind: 'path', id: 'growth-rates' });
		repo.recordAttempt(attempt('q1'));
		expect(new Repository(store).log().filter(isSkip).map((skip) => skip.skip)).toEqual([{ kind: 'path', id: 'growth-rates' }]);
		expect(new Repository(store).attempts()).toHaveLength(1);
	});

	it('dates a skip and the answer that undoes it in the order they were made, with the clock ahead', () => {
		let now = new Date(fixedNow().getTime() + 90_000);
		const repo = covered(memoryStore(), () => now);
		const early = repo.recordAttempt(attempt('q1'));
		now = fixedNow();
		const skip = repo.recordSkip(target);
		const undo = repo.recordAttempt(attempt('q1', false));
		expect(skip.at > early.at).toBe(true);
		expect(undo.at > skip.at).toBe(true);
		// Skipped again after the undo, the latest skip counts.
		expect(repo.recordSkip(target).at > undo.at).toBe(true);
	});

	it('keeps the real time on what a skip does not cover, so a future-dated one does not put other answers out of order', () => {
		const ahead = remote('ahead', '2027-10-10T12:00:00.000Z');
		const device = (day: number, prefix: string) =>
			covered(memoryStore({ [KEYS.attempts]: JSON.stringify([ahead]) }), () => new Date(2026, 9, day, 12), prefix);
		const laptop = device(9, 'l');
		const unrelated = laptop.recordSkip({ kind: 'skill', id: 'push-pop-recent' });
		expect(unrelated.at).toBe(new Date(2026, 9, 9, 12).toISOString());
		const skip = laptop.recordSkip(target);
		expect(skip.at > ahead.at).toBe(true);
		const miss = laptop.recordAttempt(attempt('q2', false));
		const phone = device(10, 'p');
		const right = phone.recordAttempt(attempt('q2'));
		phone.applySync({ sentFlags: [], sent: [], cursor: 1, attempts: [unrelated, skip, miss], flags: [] });
		expect(phone.attempts().filter((entry) => entry.questionId === 'q2')).toEqual([miss, right]);
		expect(phone.recordAttempt(attempt('q1')).at > skip.at).toBe(true);
	});

	it('never trims a skip, however many answers follow it', () => {
		const old = Array.from({ length: MAX_ATTEMPTS }, (_, i) => remote(`b${String(i).padStart(6, '0')}`, '2026-10-11T00:00:00.000Z'));
		const store = memoryStore({ [KEYS.attempts]: JSON.stringify([remoteSkip('s1', '2026-10-09T00:00:00.000Z'), ...old]) });
		const repo = new Repository(store, fixedNow, counter());
		repo.recordAttempt(attempt('q1'));
		expect(repo.attempts()).toHaveLength(MAX_ATTEMPTS);
		expect(repo.log().filter(isSkip)).toEqual([remoteSkip('s1', '2026-10-09T00:00:00.000Z')]);
	});

	it('syncs a skip like an attempt: pending, sent, acknowledged once', () => {
		const repo = new Repository(memoryStore(), fixedNow, counter());
		repo.recordAttempt(attempt('q1'));
		repo.applySync({ sentFlags: [], sent: ['a000001'], cursor: 1, attempts: [], flags: [] });
		const skip = repo.recordSkip(target);
		expect(repo.syncState().pending).toEqual([skip.id]);
		expect(repo.pendingAttempts(10)).toEqual([skip]);
		repo.applySync({ sentFlags: [], sent: [skip.id], cursor: 2, attempts: [skip], flags: [] });
		expect(repo.syncState().pending).toEqual([]);
		expect(repo.log().filter(isSkip)).toEqual([skip]);
	});

	it('takes a skip from another device, once, and counts it as a change', () => {
		const repo = new Repository(memoryStore(), fixedNow, counter());
		expect(repo.applySync({ sentFlags: [], sent: [], cursor: 1, attempts: [remoteSkip('srv1')], flags: [] })).toBe(true);
		expect(repo.log().filter(isSkip)).toEqual([remoteSkip('srv1')]);
		expect(repo.attempts()).toEqual([]);
		expect(repo.applySync({ sentFlags: [], sent: [], cursor: 1, attempts: [remoteSkip('srv1')], flags: [] })).toBe(false);
		expect(repo.syncState().pending).toEqual([]);
	});

	it('drops a malformed skip from the server or storage instead of reading it as an answer', () => {
		const bad = [{ id: 'x1', at: AT, skip: { kind: 'lesson', id: 'a' } }, { id: 'x2', at: AT, skip: {} }, { id: 'x3', at: 'now', skip: target }];
		const repo = new Repository(memoryStore({ [KEYS.attempts]: JSON.stringify(bad) }), fixedNow, counter());
		expect(repo.log()).toEqual([]);
		expect(repo.applySync({ sentFlags: [], sent: [], cursor: 1, attempts: bad as never, flags: [] })).toBe(false);
		expect(repo.log()).toEqual([]);
	});

	it('treats a skip as pending before the first sync, so signing in adopts it', () => {
		const repo = new Repository(memoryStore(), fixedNow, counter());
		const skip = repo.recordSkip(target);
		expect(repo.syncState().pending).toEqual([skip.id]);
	});
});

describe('sync bookkeeping', () => {
	it('treats the whole local history as pending before the first sync', () => {
		const repo = new Repository(memoryStore(), fixedNow, counter());
		repo.recordAttempt(attempt('q1'));
		repo.recordAttempt(attempt('q2'));
		expect(repo.syncState()).toEqual({ account: null, cursor: 0, pending: ['a000001', 'a000002'], pendingFlags: [], pendingSaves: [] });
		expect(repo.pendingAttempts(1).map((a) => a.id)).toEqual(['a000001']);
	});

	it('stops treating attempts as pending once the server acknowledges them', () => {
		const repo = new Repository(memoryStore(), fixedNow, counter());
		repo.recordAttempt(attempt('q1'));
		repo.applySync({ sentFlags: [], sent: ['a000001'], cursor: 4, attempts: [], flags: [] });
		expect(repo.syncState()).toEqual({ account: null, cursor: 4, pending: [], pendingFlags: [], pendingSaves: [] });
		repo.recordAttempt(attempt('q2'));
		expect(repo.syncState().pending).toEqual(['a000002']);
	});

	it('does not send attempts it just received from the server', () => {
		const repo = new Repository(memoryStore(), fixedNow, counter());
		repo.recordAttempt(attempt('q1'));
		const changed = repo.applySync({ sentFlags: [], sent: ['a000001'], cursor: 2, attempts: [remote('srv1')], flags: [] });
		expect(changed).toBe(true);
		expect(repo.attempts().map((a) => a.id)).toEqual(['a000001', 'srv1']);
		expect(repo.syncState().pending).toEqual([]);
	});

	it('reports no change when the server only repeats what is already held', () => {
		const repo = new Repository(memoryStore(), fixedNow, counter());
		repo.recordAttempt(attempt('q1'));
		const held = repo.attempts();
		expect(repo.applySync({ sentFlags: [], sent: [], cursor: 1, attempts: held, flags: [] })).toBe(false);
		expect(repo.attempts()).toEqual(held);
	});

	it('keeps only well-formed server records, without unknown keys, and counts only those as a change', () => {
		const store = memoryStore();
		const repo = new Repository(store, fixedNow);
		const good = remote('srv1');
		const flag: Flag = { id: 'f', at: AT, deckId: 'd', questionId: 'q', stage: 'question', note: 'n' };
		const response = {
			sent: [],
			sentFlags: [],
			cursor: 2,
			attempts: [{ ...good, junk: 'x' }, { ...remote('bad'), questionId: 'q\u0000' }] as Attempt[],
			flags: [{ ...flag, junk: 1 }, { ...flag, id: 'g', stage: 'later' }] as unknown as Flag[]
		};
		expect(repo.applySync(response)).toBe(true);
		expect(store.data.get(KEYS.attempts)).toBe(JSON.stringify([good]));
		expect(JSON.parse(store.data.get(KEYS.flags)!)).toEqual([flag]);
		expect(repo.applySync(response)).toBe(false);
	});

	it('does not let malformed server attempts push real ones past the cap', () => {
		const many = Array.from({ length: MAX_ATTEMPTS }, (_, i) =>
			remote(`r${String(i).padStart(6, '0')}`, new Date(Date.UTC(2026, 0, 1, 0, 0, 0, i)).toISOString(), `q${i}`)
		);
		const malformed = Array.from({ length: 5 }, (_, i) => ({ ...remote(`m${i}`, '2026-12-01T00:00:00.000Z'), pickedId: '' }));
		const repo = new Repository(memoryStore(), fixedNow);
		repo.applySync({ sentFlags: [], sent: [], cursor: 1, attempts: [...many, ...malformed], flags: [] });
		expect(repo.attempts()).toHaveLength(MAX_ATTEMPTS);
	});

	it('forgets a pending id whose attempt no longer reads back', () => {
		const good = remote('a1');
		const store = memoryStore({
			[KEYS.attempts]: JSON.stringify([good, { ...remote('a2'), questionId: 'q\u0000' }]),
			[KEYS.sync]: JSON.stringify({ cursor: 1, pending: ['a1', 'a2'] })
		});
		const repo = new Repository(store, fixedNow, counter('n'));
		repo.applySync({ sentFlags: [], sent: [], cursor: 1, attempts: [], flags: [] });
		expect(repo.syncState().pending).toEqual(['a1']);

		store.data.set(KEYS.sync, JSON.stringify({ cursor: 1, pending: ['a1', 'ghost'] }));
		repo.recordAttempt(attempt('q2'));
		expect(repo.syncState().pending).toEqual(['a1', 'n000001']);
	});

	it('counts every flag as pending before the first sync, and only edits and deletions after it', () => {
		const repo = new Repository(memoryStore(), fixedNow);
		const one = repo.upsertFlag({ deckId: 'd', questionId: 'q1', stage: 'question', note: 'a' });
		const two = repo.upsertFlag({ deckId: 'd', questionId: 'q2', stage: 'question', note: 'b' });
		expect(repo.syncState().pendingFlags).toEqual([one.id, two.id]);
		repo.applySync({ sent: [], sentFlags: [one, two], cursor: 1, attempts: [], flags: [one, two] });
		expect(repo.pendingFlags()).toEqual([]);
		repo.removeFlag(one.id);
		expect(repo.pendingFlags()).toMatchObject([{ id: one.id, removed: true }]);
	});

	it('keeps a flag pending when it changed after it was sent', () => {
		let now = new Date('2026-10-10T12:00:00.000Z');
		const repo = new Repository(memoryStore(), () => now);
		const sent = repo.upsertFlag({ deckId: 'd', questionId: 'q1', stage: 'question', note: 'a' });
		now = new Date('2026-10-10T12:01:00.000Z');
		const edited = repo.upsertFlag({ deckId: 'd', questionId: 'q1', stage: 'question', note: 'b' });
		repo.applySync({ sent: [], sentFlags: [sent], cursor: 1, attempts: [], flags: [sent] });
		expect(repo.pendingFlags()).toEqual([edited]);
	});

	it('keeps a flag pending when it changed in the same millisecond after it was sent, stamped a millisecond later', () => {
		const repo = new Repository(memoryStore(), fixedNow);
		const sent = repo.upsertFlag({ deckId: 'd', questionId: 'q1', stage: 'question', note: 'a' });
		const edited = repo.upsertFlag({ deckId: 'd', questionId: 'q1', stage: 'question', note: 'b' });
		expect(Date.parse(edited.at)).toBe(Date.parse(sent.at) + 1);
		repo.applySync({ sent: [], sentFlags: [sent], cursor: 1, attempts: [], flags: [sent] });
		expect(repo.pendingFlags()).toEqual([edited]);
	});

	it('stops sending a local flag that a newer copy from the server replaced', () => {
		const repo = new Repository(memoryStore(), fixedNow);
		repo.applySync({ sent: [], sentFlags: [], cursor: 1, attempts: [], flags: [] });
		const local = repo.upsertFlag({ deckId: 'd', questionId: 'q1', stage: 'question', note: 'mine' });
		const newer: Flag = { ...local, at: '2027-01-01T00:00:00.000Z', note: 'theirs' };
		repo.applySync({ sent: [], sentFlags: [], cursor: 2, attempts: [], flags: [newer] });
		expect(repo.flags()).toEqual([newer]);
		expect(repo.pendingFlags()).toEqual([]);
	});

	it.each([-1, 1.5, 2 ** 31])('starts over from cursor 0 when the stored cursor is %s', (cursor) => {
		const store = memoryStore({ [KEYS.sync]: JSON.stringify({ cursor, pending: [], pendingFlags: [], pendingSaves: [] }) });
		expect(new Repository(store).syncState().cursor).toBe(0);
	});

	it('keeps the largest valid stored cursor', () => {
		const store = memoryStore({ [KEYS.sync]: JSON.stringify({ cursor: 2 ** 31 - 1, pending: [], pendingFlags: [], pendingSaves: [] }) });
		expect(new Repository(store).syncState().cursor).toBe(2 ** 31 - 1);
	});

	it('starts over for another account, and forgets the exchange on sign-out', () => {
		const flag: Flag = { id: 'f', at: AT, deckId: 'd', questionId: 'q', stage: 'question', note: 'n' };
		const store = memoryStore({
			[KEYS.attempts]: JSON.stringify([remote('a1')]),
			[KEYS.flags]: JSON.stringify([flag]),
			[KEYS.sync]: JSON.stringify({ account: 1, cursor: 9, pending: [], pendingFlags: [], pendingSaves: [] })
		});
		const repo = new Repository(store);
		expect(repo.adoptAccount(1)).toBe(false);
		expect(repo.syncState().cursor).toBe(9);
		expect(repo.adoptAccount(2)).toBe(true);
		expect(repo.syncState()).toEqual({ account: 2, cursor: 0, pending: ['a1'], pendingFlags: ['f'], pendingSaves: [] });
		repo.resetSync();
		expect(repo.syncState()).toEqual({ account: null, cursor: 0, pending: ['a1'], pendingFlags: ['f'], pendingSaves: [] });
	});

	it('treats every flag as pending when the saved sync state predates pending flags', () => {
		const flag: Flag = { id: 'f', at: AT, deckId: 'd', questionId: 'q', stage: 'question', note: 'n' };
		const store = memoryStore({ [KEYS.flags]: JSON.stringify([flag]), [KEYS.sync]: JSON.stringify({ cursor: 3, pending: [] }) });
		expect(new Repository(store).syncState()).toEqual({ account: null, cursor: 3, pending: [], pendingFlags: ['f'], pendingSaves: [] });
	});

	it('never moves the cursor backwards', () => {
		const repo = new Repository(memoryStore(), fixedNow);
		repo.applySync({ sentFlags: [], sent: [], cursor: 9, attempts: [], flags: [] });
		repo.applySync({ sentFlags: [], sent: [], cursor: 3, attempts: [], flags: [] });
		expect(repo.syncState().cursor).toBe(9);
	});
});

describe('flags', () => {
	const base = { deckId: 'deck', questionId: 'q1', stage: 'question' as const, note: '  Wrong claim.  ' };

	it('creates a flag with a deterministic id and a trimmed note', () => {
		const repo = new Repository(memoryStore(), fixedNow);
		const flag = repo.upsertFlag(base);
		expect(flag).toEqual({
			id: 'deck/q1/question',
			at: AT,
			deckId: 'deck',
			questionId: 'q1',
			stage: 'question',
			note: 'Wrong claim.'
		});
		expect(repo.flags()).toEqual([flag]);
	});

	it('replaces the note when the same target is flagged again', () => {
		const repo = new Repository(memoryStore(), fixedNow);
		repo.upsertFlag(base);
		repo.upsertFlag({ ...base, note: 'Better note.' });
		expect(repo.flags()).toHaveLength(1);
		expect(repo.flags()[0].note).toBe('Better note.');
	});

	it('keeps separate flags for the question and for each follow-up', () => {
		const repo = new Repository(memoryStore(), fixedNow);
		repo.upsertFlag(base);
		repo.upsertFlag({ ...base, stage: 'followUp', optionId: 'a' });
		repo.upsertFlag({ ...base, stage: 'followUp', optionId: 'b' });
		expect(repo.flags().map((flag) => flag.id)).toEqual([
			'deck/q1/question',
			'deck/q1/followUp:a',
			'deck/q1/followUp:b'
		]);
	});

	it('truncates very long notes', () => {
		const repo = new Repository(memoryStore(), fixedNow);
		expect(repo.upsertFlag({ ...base, note: 'x'.repeat(MAX_NOTE_LENGTH + 50) }).note).toHaveLength(
			MAX_NOTE_LENGTH
		);
	});

	it('saves a note the server can store, whatever was typed or pasted', () => {
		const repo = new Repository(memoryStore(), fixedNow);
		const flag = repo.upsertFlag({ ...base, note: 'pasted\u0000 text\ud83d\nsecond line' });
		expect(flag.note).toBe('pasted text�\nsecond line');
		expect(repo.flags()).toEqual([flag]);
	});

	it('removes a flag by id but keeps a tombstone so the deletion can sync', () => {
		const repo = new Repository(memoryStore(), fixedNow);
		const flag = repo.upsertFlag(base);
		repo.removeFlag(flag.id);
		expect(repo.flags()).toEqual([]);
		expect(repo.allFlags()).toEqual([{ ...flag, at: new Date(Date.parse(AT) + 1).toISOString(), note: '', removed: true }]);
	});

	it('stamps an edit or a removal after the copy it holds, even when this clock is behind', () => {
		const repo = new Repository(memoryStore(), fixedNow);
		// Written on a device whose clock runs a year ahead.
		const ahead: Flag = { id: 'deck/q1/question', at: '2027-10-10T12:00:00.000Z', ...base, note: 'seen' };
		repo.applySync({ sent: [], sentFlags: [], cursor: 1, attempts: [], flags: [ahead] });
		const edited = repo.upsertFlag({ ...base, note: 'edited' });
		expect(edited.at).toBe('2027-10-10T12:00:00.001Z');
		repo.removeFlag(edited.id);
		expect(repo.allFlags()).toEqual([{ ...edited, at: '2027-10-10T12:00:00.002Z', note: '', removed: true }]);
		// Flagging again over a removal written on that clock brings the flag back, stamped after it.
		repo.removeFlag(edited.id);
		const back = repo.upsertFlag({ ...base, note: 'again' });
		expect(back).toEqual({ ...edited, at: '2027-10-10T12:00:00.003Z', note: 'again' });
		expect(repo.flags()).toEqual([back]);
		// With nothing held, or a held copy older than the clock, the clock's time stands.
		const fresh = new Repository(memoryStore(), fixedNow);
		expect(fresh.upsertFlag(base).at).toBe(AT);
		const older = new Repository(memoryStore(), fixedNow);
		const behind: Flag = { id: 'deck/q1/question', at: new Date(fixedNow().getTime() - 3_600_000).toISOString(), ...base, note: 'old' };
		older.applySync({ sent: [], sentFlags: [], cursor: 1, attempts: [], flags: [behind] });
		expect(older.upsertFlag(base).at).toBe(AT);
	});

	it('ignores removing a flag that does not exist', () => {
		const repo = new Repository(memoryStore(), fixedNow);
		repo.removeFlag('nope');
		expect(repo.allFlags()).toEqual([]);
	});

	it('drops malformed stored flags', () => {
		const good = { id: 'i', at: AT, deckId: 'd', questionId: 'q', stage: 'question', note: '' };
		const badStage = { ...good, stage: 'later' };
		const badOption = { ...good, optionId: 3 };
		const raw = JSON.stringify([good, badStage, badOption, 'x']);
		expect(new Repository(memoryStore({ [KEYS.flags]: raw })).flags()).toEqual([good]);
	});

	it('builds ids from the stage and option', () => {
		expect(flagId('d', 'q', 'question')).toBe('d/q/question');
		expect(flagId('d', 'q', 'followUp', 'a')).toBe('d/q/followUp:a');
		expect(flagId('d', 'q', 'followUp')).toBe('d/q/followUp:');
	});

	describe('merging from the server', () => {
		const older: Flag = { id: 'f', at: '2026-10-10T10:00:00.000Z', deckId: 'd', questionId: 'q', stage: 'question', note: 'old' };
		const newer: Flag = { ...older, at: '2026-10-10T11:00:00.000Z', note: 'new' };

		function withFlag(flag: Flag) {
			return new Repository(memoryStore({ [KEYS.flags]: JSON.stringify([flag]) }));
		}

		it('takes the newer copy', () => {
			const repo = withFlag(older);
			expect(repo.applySync({ sentFlags: [], sent: [], cursor: 0, attempts: [], flags: [newer] })).toBe(true);
			expect(repo.flags()[0].note).toBe('new');
		});

		it('keeps the local copy when it is newer or equal', () => {
			const repo = withFlag(newer);
			expect(repo.applySync({ sentFlags: [], sent: [], cursor: 0, attempts: [], flags: [older, newer] })).toBe(false);
			expect(repo.flags()[0].note).toBe('new');
		});

		it("takes the server's copy over a different one stamped at the same time", () => {
			const repo = withFlag({ ...older, note: 'mine' });
			expect(repo.applySync({ sentFlags: [], sent: [], cursor: 0, attempts: [], flags: [{ ...older, note: 'theirs' }] })).toBe(true);
			expect(repo.flags()[0].note).toBe('theirs');
			// The same copy again is not a change.
			expect(repo.applySync({ sentFlags: [], sent: [], cursor: 0, attempts: [], flags: [{ ...older, note: 'theirs' }] })).toBe(false);
		});

		it('applies a remote deletion that is newer than the local edit', () => {
			const repo = withFlag(older);
			const tombstone: Flag = { ...newer, note: '', removed: true };
			repo.applySync({ sentFlags: [], sent: [], cursor: 0, attempts: [], flags: [tombstone] });
			expect(repo.flags()).toEqual([]);
		});

		it('adds flags created on another device', () => {
			const repo = new Repository(memoryStore());
			repo.applySync({ sentFlags: [], sent: [], cursor: 0, attempts: [], flags: [older] });
			expect(repo.flags()).toEqual([older]);
		});
	});
});

describe('saves for Review', () => {
	const q1 = { deckId: 'deck', questionId: 'q1' };

	it('saves a question once under its card key', () => {
		const repo = new Repository(memoryStore(), fixedNow);
		repo.save(q1);
		repo.save(q1);
		expect(repo.saves()).toEqual([{ id: 'deck/q1', at: AT, ...q1 }]);
		expect(saveId('deck', 'q1')).toBe(cardKey('deck', 'q1'));
	});

	it('lists saves oldest first, then by id, whatever order storage holds them in', () => {
		const late: Save = { id: 'deck/a', at: '2026-10-10T13:00:00.000Z', deckId: 'deck', questionId: 'a' };
		const early: Save = { id: 'deck/z', at: '2026-10-10T12:00:00.000Z', deckId: 'deck', questionId: 'z' };
		const tie: Save = { ...early, id: 'deck/b', questionId: 'b' };
		const repo = new Repository(memoryStore({ [KEYS.saves]: JSON.stringify([late, early, tie]) }));
		expect(repo.saves()).toEqual([tie, early, late]);
	});

	it('stamps a change after the copy it holds, even when this clock is behind or in the same millisecond', () => {
		const repo = new Repository(memoryStore(), fixedNow);
		// Cleared on a device whose clock runs a year ahead.
		const ahead: Save = { id: 'deck/q1', at: '2027-10-10T12:00:00.000Z', ...q1, removed: true };
		repo.applySync({ sent: [], sentFlags: [], cursor: 1, attempts: [], flags: [], saves: [ahead] });
		repo.save(q1);
		expect(repo.saves()).toEqual([{ id: 'deck/q1', at: '2027-10-10T12:00:00.001Z', ...q1 }]);
		repo.unsave(q1);
		expect(repo.allSaves()).toEqual([{ id: 'deck/q1', at: '2027-10-10T12:00:00.002Z', ...q1, removed: true }]);
		// A held copy older than the clock leaves the clock's time.
		const fresh = new Repository(memoryStore(), fixedNow);
		fresh.save(q1);
		expect(fresh.saves()[0].at).toBe(AT);
	});

	it('clears a save with a tombstone, so the clearing can sync, and says whether it cleared one', () => {
		let now = new Date('2026-10-10T12:00:00.000Z');
		const repo = new Repository(memoryStore(), () => now);
		expect(repo.unsave(q1)).toBe(false);
		repo.save(q1);
		now = new Date('2026-10-10T12:05:00.000Z');
		expect(repo.unsave(q1)).toBe(true);
		expect(repo.unsave(q1)).toBe(false);
		expect(repo.saves()).toEqual([]);
		expect(repo.allSaves()).toEqual([{ id: 'deck/q1', at: '2026-10-10T12:05:00.000Z', ...q1, removed: true }]);

		// Saving again replaces the tombstone.
		now = new Date('2026-10-10T12:10:00.000Z');
		repo.save(q1);
		expect(repo.allSaves()).toEqual([{ id: 'deck/q1', at: '2026-10-10T12:10:00.000Z', ...q1 }]);
	});

	it('counts every save as pending before the first sync, and only changes after it', () => {
		let now = new Date('2026-10-10T12:00:00.000Z');
		const repo = new Repository(memoryStore(), () => now);
		repo.save(q1);
		repo.save({ deckId: 'deck', questionId: 'q2' });
		expect(repo.syncState().pendingSaves).toEqual(['deck/q1', 'deck/q2']);
		const sent = repo.pendingSaves();
		repo.applySync({ sent: [], sentFlags: [], sentSaves: sent, cursor: 1, attempts: [], flags: [], saves: sent });
		expect(repo.pendingSaves()).toEqual([]);

		now = new Date('2026-10-10T12:05:00.000Z');
		repo.unsave(q1);
		expect(repo.pendingSaves()).toMatchObject([{ id: 'deck/q1', removed: true }]);
	});

	it('keeps a save pending when it was cleared in the same millisecond after it was sent', () => {
		const repo = new Repository(memoryStore(), fixedNow);
		repo.applySync({ sent: [], sentFlags: [], cursor: 1, attempts: [], flags: [] });
		repo.save(q1);
		const sent = repo.pendingSaves();
		repo.unsave(q1);
		repo.applySync({ sent: [], sentFlags: [], sentSaves: sent, cursor: 1, attempts: [], flags: [], saves: sent });
		expect(repo.pendingSaves()).toMatchObject([{ id: 'deck/q1', removed: true }]);
	});

	it('takes the newer copy from the server, and stops sending a local change it replaced', () => {
		const repo = new Repository(memoryStore(), fixedNow);
		repo.applySync({ sent: [], sentFlags: [], cursor: 1, attempts: [], flags: [] });
		repo.save(q1);
		const cleared: Save = { id: 'deck/q1', at: '2027-01-01T00:00:00.000Z', ...q1, removed: true };
		expect(repo.applySync({ sent: [], sentFlags: [], cursor: 2, attempts: [], flags: [], saves: [cleared] })).toBe(true);
		expect(repo.saves()).toEqual([]);
		expect(repo.pendingSaves()).toEqual([]);

		const older: Save = { id: 'deck/q1', at: '2026-01-01T00:00:00.000Z', ...q1 };
		expect(repo.applySync({ sent: [], sentFlags: [], cursor: 2, attempts: [], flags: [], saves: [older, cleared] })).toBe(false);
		expect(repo.saves()).toEqual([]);
	});

	it('drops malformed stored and incoming saves', () => {
		const good: Save = { id: 'deck/q1', at: AT, ...q1 };
		const raw = JSON.stringify([good, { ...good, id: 'other' }, { ...good, removed: false }, 'x']);
		const repo = new Repository(memoryStore({ [KEYS.saves]: raw }));
		expect(repo.saves()).toEqual([good]);
		const junk = { id: 'deck/q2', at: AT, deckId: 'deck', questionId: 'q2', extra: 1 };
		expect(repo.applySync({ sent: [], sentFlags: [], cursor: 0, attempts: [], flags: [], saves: [junk, { id: 3 }] as Save[] })).toBe(true);
		expect(repo.saves()).toEqual([good, { id: 'deck/q2', at: AT, deckId: 'deck', questionId: 'q2' }]);
	});

	it('sends every save again after signing in to another account', () => {
		const repo = new Repository(memoryStore(), fixedNow);
		repo.applySync({ sent: [], sentFlags: [], cursor: 3, attempts: [], flags: [] });
		repo.adoptAccount(1);
		repo.save(q1);
		const sent = repo.pendingSaves();
		repo.applySync({ sent: [], sentFlags: [], sentSaves: sent, cursor: 3, attempts: [], flags: [], saves: sent });
		expect(repo.pendingSaves()).toEqual([]);
		expect(repo.adoptAccount(2)).toBe(true);
		expect(repo.syncState().pendingSaves).toEqual(['deck/q1']);
	});
});

describe('without usable storage', () => {
	it('keeps data in memory when there is no store', () => {
		const repo = new Repository(null, fixedNow);
		repo.recordAttempt(attempt('q1'));
		repo.upsertFlag({ deckId: 'd', questionId: 'q', stage: 'question', note: '' });
		expect(repo.attempts()).toHaveLength(1);
		expect(repo.flags()).toHaveLength(1);
	});

	it('keeps data in memory when the store throws', () => {
		const repo = new Repository(brokenStore, fixedNow);
		repo.recordAttempt(attempt('q1'));
		repo.upsertFlag({ deckId: 'd', questionId: 'q', stage: 'question', note: '' });
		expect(repo.attempts()).toHaveLength(1);
		expect(repo.flags()).toHaveLength(1);
	});
});

/** Storage with a quota in characters, keys included, like the browser's. */
function limitedStore(limit: number) {
	const store = memoryStore();
	const room = { limit };
	return Object.assign(store, {
		room,
		used: () => [...store.data].reduce((sum, [key, value]) => sum + key.length + value.length, 0),
		setItem(key: string, value: string) {
			const others = [...store.data].filter(([held]) => held !== key).reduce((sum, [held, text]) => sum + held.length + text.length, 0);
			if (others + key.length + value.length > room.limit) throw new DOMException('full', 'QuotaExceededError');
			store.data.set(key, value);
		}
	});
}

describe('when storage is full', () => {
	const PLENTY = 1_000_000;
	const synced = (attempts: Attempt[], cursor: number) => ({ sent: [], sentFlags: [], cursor, attempts, flags: [] });

	it('keeps new answers, flags and saves for the session, beside the history already stored', () => {
		const store = limitedStore(PLENTY);
		const repo = new Repository(store, fixedNow, counter());
		repo.recordAttempt(attempt('q1'));
		repo.upsertFlag({ deckId: 'd', questionId: 'q1', stage: 'question', note: 'old' });
		store.room.limit = store.used();
		repo.recordAttempt(attempt('q2'));
		repo.recordAttempt(attempt('q3'));
		repo.upsertFlag({ deckId: 'd', questionId: 'q1', stage: 'question', note: 'a longer note' });
		repo.save({ deckId: 'd', questionId: 'q1' });
		expect(repo.attempts().map((one) => one.questionId)).toEqual(['q1', 'q2', 'q3']);
		expect(repo.flags().map((flag) => flag.note)).toEqual(['a longer note']);
		expect(repo.saves()).toHaveLength(1);
		// The stored copy is untouched, so a reload still has the old history.
		expect(new Repository(store, fixedNow).attempts().map((one) => one.questionId)).toEqual(['q1']);
	});

	it('stores what was waiting with the next answer once there is room', () => {
		const store = limitedStore(0);
		const repo = new Repository(store, fixedNow, counter());
		repo.recordAttempt(attempt('q1'));
		store.room.limit = PLENTY;
		repo.recordAttempt(attempt('q2'));
		expect(new Repository(store, fixedNow).attempts().map((one) => one.questionId)).toEqual(['q1', 'q2']);
	});

	it('does not write over an answer another tab stored while this one was waiting for room', () => {
		const store = limitedStore(0);
		const repo = new Repository(store, fixedNow, counter('a'));
		repo.recordAttempt(attempt('q1'));
		store.room.limit = PLENTY;
		new Repository(store, fixedNow, counter('b')).recordAttempt(attempt('q2'));
		repo.recordAttempt(attempt('q3'));
		expect(new Repository(store, fixedNow).attempts().map((one) => one.questionId)).toEqual(['q1', 'q3', 'q2']);
	});

	it.each<[string, (repo: Repository) => unknown]>([
		['a save', (repo) => repo.save({ deckId: 'deck', questionId: 'q1' })],
		['an answer', (repo) => repo.recordAttempt(attempt('q3'))],
		['a sync', (repo) => repo.applySync(synced([], 5))]
	])('keeps and still sends what another tab stored when %s stores what was waiting', (_name, act) => {
		const store = limitedStore(PLENTY);
		const repo = new Repository(store, fixedNow, counter('a'));
		repo.adoptAccount(1);
		store.room.limit = store.used();
		const mine = repo.recordAttempt(attempt('q1'));
		store.room.limit = PLENTY;
		const theirs = new Repository(store, fixedNow, counter('b')).recordAttempt(attempt('q2'));
		act(repo);
		const reloaded = new Repository(store, fixedNow);
		expect(reloaded.attempts()).toEqual(expect.arrayContaining([mine, theirs]));
		expect(reloaded.pendingAttempts(10)).toEqual(expect.arrayContaining([mine, theirs]));
	});

	it('still sends a flag and a save that were stored while an answer was not', () => {
		const store = limitedStore(PLENTY);
		const repo = new Repository(store, fixedNow, counter());
		repo.adoptAccount(1);
		const flag = repo.upsertFlag({ deckId: 'deck', questionId: 'q1', stage: 'question', note: 'a note' });
		repo.save({ deckId: 'deck', questionId: 'q1' });
		repo.applySync({ ...synced([remote('r1')], 5), sentFlags: repo.pendingFlags(), sentSaves: repo.pendingSaves() });
		// Room for the two deletions, not for the answer.
		store.room.limit = store.used() + 100;
		repo.recordAttempt(attempt('q2'));
		repo.removeFlag(flag.id);
		repo.unsave({ deckId: 'deck', questionId: 'q1' });
		const reloaded = new Repository(store, fixedNow);
		expect(reloaded.attempts()).toEqual([remote('r1')]);
		expect(reloaded.pendingFlags()).toMatchObject([{ id: flag.id, removed: true }]);
		expect(reloaded.pendingSaves()).toMatchObject([{ id: 'deck/q1', removed: true }]);
		expect(reloaded.syncState()).toMatchObject({ account: 1, cursor: 5 });
	});

	it('says when it runs out of room, and when everything is stored again', () => {
		const store = limitedStore(0);
		const heard: boolean[] = [];
		const repo = new Repository(store, fixedNow, counter(), (full) => heard.push(full));
		repo.recordAttempt(attempt('q1'));
		repo.recordAttempt(attempt('q2'));
		repo.save({ deckId: 'd', questionId: 'q1' });
		expect(heard).toEqual([true]);
		store.room.limit = PLENTY;
		// The next write of anything stores all that was waiting.
		repo.save({ deckId: 'd', questionId: 'q2' });
		expect(heard).toEqual([true, false]);
		const reloaded = new Repository(store, fixedNow);
		expect(reloaded.attempts()).toHaveLength(2);
		expect(reloaded.saves()).toHaveLength(2);
	});

	it('asks the server again for answers it could not store', () => {
		// Room for the sync state, not for the answers.
		const store = limitedStore(400);
		const repo = new Repository(store, fixedNow);
		repo.adoptAccount(1);
		repo.applySync(synced(Array.from({ length: 20 }, (_, i) => remote(`r${i}`)), 20));
		// This session has them and goes on from there.
		expect(repo.attempts()).toHaveLength(20);
		expect(repo.syncState().cursor).toBe(20);
		// The next one starts from what was stored.
		const reloaded = new Repository(store, fixedNow);
		expect(reloaded.attempts()).toEqual([]);
		expect(reloaded.syncState().cursor).toBe(0);

		store.room.limit = PLENTY;
		reloaded.applySync(synced(Array.from({ length: 20 }, (_, i) => remote(`r${i}`)), 20));
		expect(new Repository(store, fixedNow).attempts()).toHaveLength(20);
		expect(new Repository(store, fixedNow).syncState().cursor).toBe(20);
	});

	it('asks the server again for its own answer that it sent but could not store', () => {
		const store = limitedStore(PLENTY);
		const repo = new Repository(store, fixedNow, counter());
		repo.adoptAccount(1);
		// Room for one more id in the sync state, not for the answer.
		store.room.limit = store.used() + 40;
		const mine = repo.recordAttempt(attempt('q1'));
		expect(repo.pendingAttempts(10)).toEqual([mine]);
		repo.applySync({ ...synced([mine], 1), sent: [mine.id] });
		expect(repo.pendingAttempts(10)).toEqual([]);
		expect(new Repository(store, fixedNow).syncState().cursor).toBe(0);
	});

	it('stores the answers with the sync state once a sync finds room', () => {
		const store = limitedStore(400);
		const repo = new Repository(store, fixedNow);
		repo.adoptAccount(1);
		repo.applySync(synced(Array.from({ length: 20 }, (_, i) => remote(`r${i}`)), 20));
		store.room.limit = PLENTY;
		repo.applySync(synced([], 20));
		const reloaded = new Repository(store, fixedNow);
		expect(reloaded.attempts()).toHaveLength(20);
		expect(reloaded.syncState().cursor).toBe(20);
	});

	describe('at the answer cap', () => {
		const at = (i: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, 0, i)).toISOString();
		const exam = remote('exam', at(0), 'e1');
		const old = Array.from({ length: MAX_ATTEMPTS }, (_, i) => remote(`r${String(i).padStart(6, '0')}`, at(i + 1), `q${i}`));
		const ids = (repo: Repository) => new Set(repo.log().map((entry) => entry.id));
		const open = (store: KeyValueStore, prefix: string) => new Repository(store, fixedNow, counter(prefix), undefined, new Set(['deck/e1']));

		/** A signed-in device at the cap that has sent everything but its oldest entry, an exam answer. */
		function capped() {
			const store = limitedStore(PLENTY * 10);
			store.data.set(KEYS.attempts, JSON.stringify([exam, ...old]));
			const repo = open(store, 'a');
			repo.adoptAccount(1);
			repo.applySync({ ...synced([], 5), sent: old.map((entry) => entry.id) });
			return { store, repo };
		}

		it('keeps the exam answer, a late save and what a sync brings in, and trims the oldest others once there is room', () => {
			const { store, repo } = capped();
			store.room.limit = 0;
			const mine = repo.recordAttempt(attempt('new'), new Date(2026, 9, 9, 21));
			const later = remote('later', AT, 'new');
			repo.applySync(synced([later], 6));
			expect(repo.attempts().slice(-2)).toEqual([mine, later]);
			expect(repo.pendingAttempts(10)).toEqual([exam, mine]);
			// Nothing was stored, so a reload has the old history and asks for the later answer again.
			expect(ids(open(store, 'b'))).toEqual(new Set([exam.id, ...old.map((entry) => entry.id)]));
			expect(open(store, 'b').syncState().cursor).toBe(5);

			store.room.limit = PLENTY * 10;
			const next = repo.recordAttempt(attempt('next'));
			const reloaded = open(store, 'b');
			expect(ids(reloaded)).toEqual(new Set([exam, ...old.slice(3), mine, later, next].map((entry) => entry.id)));
			expect(reloaded.pendingAttempts(10)).toEqual([exam, mine, next]);
			expect(reloaded.syncState().cursor).toBe(6);
		});

		it('keeps and still sends the exam answer and the unsent answers of two tabs, with a sync in between', () => {
			const { store, repo } = capped();
			store.room.limit = 0;
			const mine = repo.recordAttempt(attempt('mine'));
			store.room.limit = PLENTY * 10;
			const theirs = open(store, 'b').recordAttempt(attempt('theirs'));
			const later = remote('later', new Date(fixedNow().getTime() + 1000).toISOString(), 'mine');
			repo.applySync(synced([later], 6));
			const next = repo.recordAttempt(attempt('next'));
			const reloaded = open(store, 'c');
			expect(ids(reloaded)).toEqual(new Set([exam, ...old.slice(4), mine, theirs, next, later].map((entry) => entry.id)));
			expect(reloaded.pendingAttempts(10)).toEqual([exam, mine, next, theirs]);
		});
	});

	/** Adds a record, lists what is stored of its kind, and lists what of it waits to be sent. */
	const KINDS: [string, (repo: Repository) => unknown, (repo: Repository) => unknown[], (repo: Repository) => unknown[]][] = [
		['answer', (repo) => repo.recordAttempt(attempt('q1')), (repo) => repo.attempts(), (repo) => repo.pendingAttempts(10)],
		['flag', (repo) => repo.upsertFlag({ deckId: 'deck', questionId: 'q1', stage: 'question', note: 'a note' }), (repo) => repo.flags(), (repo) => repo.pendingFlags()],
		['save', (repo) => repo.save({ deckId: 'deck', questionId: 'q1' }), (repo) => repo.saves(), (repo) => repo.pendingSaves()]
	];

	it.each(KINDS)('still sends a stored %s after a reload, whatever room was left', (_name, act, stored, pending) => {
		const outcomes = new Set<number>();
		for (let free = 0; free <= 400; free++) {
			const store = limitedStore(PLENTY);
			const repo = new Repository(store, fixedNow, counter());
			repo.adoptAccount(1);
			store.room.limit = store.used() + free;
			act(repo);
			const reloaded = new Repository(store, fixedNow);
			expect(pending(reloaded), `${free} characters free`).toEqual(stored(reloaded));
			outcomes.add(stored(reloaded).length);
		}
		// The range covers both no room at all and room for everything.
		expect(outcomes).toEqual(new Set([0, 1]));
	});

	it.each(KINDS)('still sends the %s that was only in memory while another tab synced', (_name, act, stored, pending) => {
		const store = limitedStore(0);
		const repo = new Repository(store, fixedNow, counter());
		act(repo);
		store.room.limit = PLENTY;
		new Repository(store, fixedNow).adoptAccount(1);
		// The next write of anything stores what was waiting.
		repo.save({ deckId: 'deck', questionId: 'q2' });
		const reloaded = new Repository(store, fixedNow);
		expect(stored(reloaded)).not.toEqual([]);
		expect(pending(reloaded)).toEqual(expect.arrayContaining(stored(reloaded)));
	});

	it('does not send again what the server has while the sync state has no room', () => {
		const store = limitedStore(0);
		const repo = new Repository(store, fixedNow, counter());
		const [one, two, three] = ['q1', 'q2', 'q3'].map((id) => repo.recordAttempt(attempt(id)));
		repo.adoptAccount(1);
		repo.applySync({ ...synced([], 1), sent: [one!.id] });
		// The server's own answer has nothing left to send either.
		repo.applySync({ ...synced([remote('r1')], 3), sent: [two!.id] });
		repo.save({ deckId: 'deck', questionId: 'q1' });
		expect(repo.pendingAttempts(10)).toEqual([three]);
	});

	it('still forgets the account on sign-out', () => {
		const store = limitedStore(PLENTY);
		const repo = new Repository(store, fixedNow, counter());
		repo.adoptAccount(1);
		repo.applySync(synced([], 5));
		store.room.limit = store.used();
		repo.recordAttempt(attempt('q1'));
		repo.resetSync();
		expect(new Repository(store, fixedNow).syncState()).toMatchObject({ account: null, cursor: 0 });
	});
});
