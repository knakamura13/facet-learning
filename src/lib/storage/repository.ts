import { localDay } from '#lib/domain/days.ts';
import { cardKey } from '#lib/domain/srs.ts';
import { cleanNote, compareAttempts, parseLogEntry, parseSave, readFlag, readLogEntry } from './guards';
import { MAX_CURSOR } from '#lib/sync/protocol.ts';
import { isAnswer, type Attempt, type Flag, type FlagStage, type LogEntry, type QuestionRef, type Save, type Skip, type SkipTarget } from './types';

/** The slice of the Web Storage API this app uses. */
export interface KeyValueStore {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
}

export const KEYS = {
	attempts: 'facet:v1:attempts',
	flags: 'facet:v1:flags',
	saves: 'facet:v1:saves',
	sync: 'facet:v1:sync'
} as const;

/**
 * Oldest attempts are dropped beyond this, so storage cannot grow without bound.
 * Devices keep the same newest slice of the same history, so they still agree
 * on the schedule after trimming. Skips and answers to exam items are never
 * dropped: there are few, and one lost would lock paths the learner skipped or
 * opened by passing an exam.
 */
export const MAX_ATTEMPTS = 10_000;

/** What a device remembers about its last exchange with the server. */
export interface SyncState {
	/** The server user id this state belongs to, or null before the first sync with an account. */
	account: number | null;
	/** The newest server position this device has received. */
	cursor: number;
	/** Ids of local log events (attempts and skips) the server has not acknowledged yet. */
	pending: string[];
	/** Ids of local flags (edits and deletions) the server has not acknowledged yet. */
	pendingFlags: string[];
	/** Ids of local saves (and their tombstones) the server has not acknowledged yet. */
	pendingSaves: string[];
}

export function flagId(deckId: string, questionId: string, stage: FlagStage, optionId?: string): string {
	return [deckId, questionId, stage === 'followUp' ? `followUp:${optionId ?? ''}` : 'question'].join('/');
}

/** `crypto.randomUUID` only exists in secure contexts, and the dev server is served over the LAN. */
function randomId(): string {
	if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
	return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

function parseJson(raw: string | null): unknown {
	try {
		return raw === null ? null : JSON.parse(raw);
	} catch {
		return null;
	}
}

/**
 * Whether `held` was given after an answer that was marked at `marked` and is saved only `now`: a
 * sync or another tab added it in between, so it must stay the later of the two. A time after `now`
 * comes from a fast clock or was dated after one, so there the learner's day decides.
 */
function givenSince(held: LogEntry, marked: Date, now: Date): boolean {
	const at = Date.parse(held.at);
	if (at <= now.getTime()) return at > marked.getTime();
	return isAnswer(held) && held.day > localDay(marked) && held.day <= localDay(now);
}

/** A save's id is its question's card key, so the Review queue matches it to its card. */
export const saveId = cardKey;

/**
 * Records kept one per id, where the newest copy wins across devices and a
 * deletion is a tombstone: flags, and questions saved for Review.
 */
interface Records<T extends { id: string; at: string; removed?: true }> {
	key: string;
	pending: 'pendingFlags' | 'pendingSaves';
	read: (raw: unknown) => T | null;
	/** Whether two copies with the same id say the same thing. */
	same: (a: T, b: T) => boolean;
}

const FLAGS: Records<Flag> = {
	key: KEYS.flags,
	pending: 'pendingFlags',
	read: readFlag,
	same: (a, b) => a.at === b.at && a.note === b.note && a.removed === b.removed
};

const SAVES: Records<Save> = {
	key: KEYS.saves,
	pending: 'pendingSaves',
	read: parseSave,
	same: (a, b) => a.at === b.at && a.removed === b.removed
};

/**
 * Attempts, flags, and sync bookkeeping, stored as JSON in the browser. When
 * storage is missing or throws (private windows, blocked site data, a full
 * quota), data lives in memory for the session so the lesson still works.
 */
export class Repository {
	readonly #store: KeyValueStore | null;
	readonly #now: () => Date;
	readonly #newId: () => string;
	readonly #onFull: (full: boolean) => void;
	readonly #examItems: ReadonlySet<string>;
	readonly #skipOf: Readonly<Record<string, string>>;
	readonly #memory = new Map<string, string>();
	/** Keys whose newest value the store did not take. It is in `#memory`, and the next write of any key tries again. */
	readonly #unsaved = new Set<string>();
	/** While the sync state is only in memory: every copy it already covers (`#copies`), sent or pending. */
	#covered = new Set<string>();
	/** Records this tab added while the store refused their list, by id, until that list is stored. */
	#unstored: { key: string; list: 'pending' | 'pendingFlags' | 'pendingSaves'; id: string }[] = [];

	constructor(
		store: KeyValueStore | null,
		now: () => Date = () => new Date(),
		newId: () => string = randomId,
		/** Told when the store starts refusing writes, and when it holds everything again. */
		onFull: (full: boolean) => void = () => {},
		/** The card keys of every exam item, whose answers the cap never drops. */
		examItems: ReadonlySet<string> = new Set(),
		/** For the card key of each question a skip can cover: that skip, as `skill:<id>` or `path:<id>`. */
		skipOf: Readonly<Record<string, string>> = {}
	) {
		this.#store = store;
		this.#now = now;
		this.#newId = newId;
		this.#onFull = onFull;
		this.#examItems = examItems;
		this.#skipOf = skipOf;
	}

	#readStore(key: string): string | null {
		try {
			return this.#store?.getItem(key) ?? null;
		} catch {
			return null;
		}
	}

	#readJson(key: string): unknown {
		const held = this.#memory.get(key) ?? null;
		return parseJson(this.#unsaved.has(key) ? held : (this.#readStore(key) ?? held));
	}

	/**
	 * The stored list under `key`. While this device's newest copy is only in memory, both copies, the
	 * stored one first: another tab may have stored something since.
	 */
	#readList(key: string): unknown[] {
		const copies = this.#unsaved.has(key) ? [parseJson(this.#readStore(key)), this.#readJson(key)] : [this.#readJson(key)];
		return copies.filter((copy) => Array.isArray(copy)).flat();
	}

	/** Stores the value, and with it whatever an earlier write had no room for. */
	#write(key: string, value: unknown): void {
		const wasFull = this.#unsaved.size > 0;
		// Before this write, so that what another tab stored is not mistaken for what this one is storing.
		if (key !== KEYS.sync && this.#unsaved.has(KEYS.sync)) this.#takeInStored(KEYS.sync);
		this.#memory.set(key, JSON.stringify(value));
		this.#unsaved.add(key);
		for (const waiting of [KEYS.attempts, KEYS.flags, KEYS.saves, KEYS.sync]) {
			if (!this.#unsaved.has(waiting)) continue;
			if (waiting !== key && waiting !== KEYS.sync) this.#takeInStored(waiting);
			// The server sends each event once, by cursor. While the log is only in memory, the stored cursor
			// stays where it was, so the next session asks again for what this one could not store.
			const ahead = waiting === KEYS.sync && this.#unsaved.has(KEYS.attempts) ? this.#readSyncMeta() : null;
			try {
				this.#store?.setItem(waiting, ahead ? JSON.stringify({ ...ahead, cursor: this.#storedCursor(ahead.account) }) : this.#memory.get(waiting)!);
				if (!ahead) this.#unsaved.delete(waiting);
			} catch {
				// Quota or blocked storage: the in-memory copy still serves this session.
				if (waiting === KEYS.sync) this.#clearStoredSync();
			}
		}
		this.#covered = new Set(this.#unsaved.has(KEYS.sync) ? this.#copies().map((copy) => copy.key) : []);
		const full = this.#unsaved.size > 0;
		if (full !== wasFull) this.#onFull(full);
		this.#markStoredLate();
	}

	/**
	 * A record held only in memory is stored now. Another tab may have written a sync state since that
	 * does not know it, so it is marked for sending again.
	 */
	#markStoredLate(): void {
		const late = this.#unstored.filter((record) => !this.#unsaved.has(record.key));
		if (late.length === 0) return;
		this.#unstored = this.#unstored.filter((record) => this.#unsaved.has(record.key));
		const meta = this.#readSyncMeta();
		if (!meta) return;
		const next = { ...meta };
		for (const { list, id } of late) if (!next[list].includes(id)) next[list] = [...next[list], id];
		this.#write(KEYS.sync, next);
	}

	/**
	 * The stored sync state does not know the newest records, which may be stored already. Without one,
	 * the next session sends everything again: harmless, where a record left out would never be sent.
	 * Shorter than any state, so it fits where a state was.
	 */
	#clearStoredSync(): void {
		try {
			this.#store?.setItem(KEYS.sync, 'null');
		} catch {
			// No state was stored, or storage is blocked: nothing to clear.
		}
	}

	/** Every record this device holds, keyed by id and time, so an edited flag counts as a new copy. */
	#copies() {
		const lists = { pending: this.log(), pendingFlags: this.allFlags(), pendingSaves: this.allSaves() };
		return (Object.keys(lists) as (keyof typeof lists)[]).flatMap((list) => lists[list].map(({ id, at }) => ({ list, id, key: `${list} ${id} ${at}` })));
	}

	/** Adds what another tab stored to a value that is waiting in memory, so storing it loses nothing. */
	#takeInStored(key: string): void {
		const merged =
			key === KEYS.attempts ? this.log() : key === KEYS.flags ? this.#all(FLAGS) : key === KEYS.saves ? this.#all(SAVES) : this.#mergedSyncMeta();
		if (merged) this.#memory.set(key, JSON.stringify(merged));
	}

	/**
	 * The held sync state with the unsent ids of the stored one, or with none stored (`#clearStoredSync`),
	 * the ids of what another tab stored since. Sending an acknowledged id again is harmless.
	 */
	#mergedSyncMeta(): SyncState | null {
		const held = this.#readSyncMeta();
		const stored = this.#storedSyncMeta();
		if (!held || (stored && held.account !== stored.account)) return null;
		const added = stored ? [] : this.#copies().filter((copy) => !this.#covered.has(copy.key));
		const union = (list: 'pending' | 'pendingFlags' | 'pendingSaves') => [
			...new Set([...(stored?.[list] ?? added.filter((copy) => copy.list === list).map((copy) => copy.id)), ...held[list]])
		];
		return { ...held, pending: union('pending'), pendingFlags: union('pendingFlags'), pendingSaves: union('pendingSaves') };
	}

	#storedCursor(account: number | null): number {
		const stored = this.#storedSyncMeta();
		return stored?.account === account ? stored.cursor : 0;
	}

	/** Every event in the attempt log, answers and skips, in replay order. */
	log(): LogEntry[] {
		const byId = new Map<string, LogEntry>();
		for (const raw of this.#readList(KEYS.attempts)) {
			const entry = readLogEntry(raw);
			if (entry && !byId.has(entry.id)) byId.set(entry.id, entry);
		}
		return [...byId.values()].sort(compareAttempts);
	}

	/** The answers in the log. A skip is not one: the schedule and statistics never see it. */
	attempts(): Attempt[] {
		return this.log().filter(isAnswer);
	}

	#writeLog(entries: LogEntry[]): void {
		const sorted = [...entries].sort(compareAttempts);
		const capped = (entry: LogEntry) => isAnswer(entry) && !this.#examItems.has(cardKey(entry.deckId, entry.questionId));
		let excess = sorted.filter(capped).length - MAX_ATTEMPTS;
		const kept = sorted.filter((entry) => !capped(entry) || excess-- <= 0);
		this.#write(KEYS.attempts, kept);
		// A pending id whose event was trimmed or dropped can never be sent, so forget it.
		const meta = this.#readSyncMeta();
		if (!meta) return;
		const held = new Set(kept.map((entry) => entry.id));
		const pending = meta.pending.filter((id) => held.has(id));
		if (pending.length !== meta.pending.length) this.#write(KEYS.sync, { ...meta, pending });
	}

	/**
	 * `answeredAt` sets the attempt's time and day, since an answer can be saved after it was given.
	 * One later than now was read from a clock since set back, so now stands in for it.
	 */
	recordAttempt(input: Omit<Attempt, 'id' | 'at' | 'day'>, answeredAt = this.#now()): Attempt {
		const log = this.log();
		const now = this.#now();
		const marked = answeredAt > now ? now : answeredAt;
		const newest = log.findLast((held) => this.#outranks(input, held));
		const attempt: Attempt = {
			...input,
			id: this.#newId(),
			at: this.#stampAfter(newest && !givenSince(newest, marked, now) ? newest : undefined, marked),
			day: localDay(marked)
		};
		this.#append(log, attempt);
		return attempt;
	}

	/**
	 * Whether a new answer must replay after `held`: a skip it undoes, an answer to the same question
	 * (or to a fresh variant of it), or, for an exam item, any exam answer, since a sitting is judged on
	 * the day of its last one. Every other answer keeps its real time: dating it after a far-future
	 * entry would put it out of order with the answers of a device not yet synced.
	 */
	#outranks(input: Pick<Attempt, 'deckId' | 'questionId' | 'reviewOf'>, held: LogEntry): boolean {
		if (!isAnswer(held)) return this.#covers(held.skip, input);
		const keysOf = (entry: typeof input) => [entry, entry.reviewOf].flatMap((ref) => (ref ? [cardKey(ref.deckId, ref.questionId)] : []));
		const isExamItem = (entry: typeof input) => this.#examItems.has(cardKey(entry.deckId, entry.questionId));
		const heldKeys = keysOf(held);
		return keysOf(input).some((key) => heldKeys.includes(key)) || (isExamItem(input) && isExamItem(held));
	}

	/** Whether an answer to the question undoes a skip of `target` (`standing` in mastery.ts). */
	#covers(target: SkipTarget, { deckId, questionId }: QuestionRef): boolean {
		return this.#skipOf[cardKey(deckId, questionId)] === `${target.kind}:${target.id}`;
	}

	/** 'I know this': records the skip as its own event in the log, to sync like an attempt. */
	recordSkip(target: SkipTarget): Skip {
		const log = this.log();
		const newest = log.findLast((held) => isAnswer(held) && this.#covers(target, held));
		const skip: Skip = { id: this.#newId(), at: this.#stampAfter(newest), skip: { kind: target.kind, id: target.id } };
		this.#append(log, skip);
		return skip;
	}

	#append(log: readonly LogEntry[], entry: LogEntry): void {
		this.#writeLog([...log, entry]);
		if (this.#unsaved.has(KEYS.attempts)) this.#unstored.push({ key: KEYS.attempts, list: 'pending', id: entry.id });
		// Before the first sync every event counts as pending, so there is nothing to add.
		const meta = this.#readSyncMeta();
		if (meta) this.#write(KEYS.sync, { ...meta, pending: [...meta.pending, entry.id] });
	}

	#all<T extends { id: string; at: string; removed?: true }>(records: Records<T>): T[] {
		const newest = new Map<string, T>();
		for (const record of this.#readList(records.key).map(records.read)) {
			if (!record) continue;
			const held = newest.get(record.id);
			if (!held || record.at >= held.at) newest.set(record.id, record);
		}
		return [...newest.values()];
	}

	/** Writes one record in place of any held copy with its id, and marks it for sending. */
	#put<T extends { id: string; at: string; removed?: true }>(records: Records<T>, record: T): void {
		this.#write(records.key, [...this.#all(records).filter((held) => held.id !== record.id), record]);
		if (this.#unsaved.has(records.key)) this.#unstored.push({ key: records.key, list: records.pending, id: record.id });
		// Before the first sync every record counts as pending, so there is nothing to add.
		const meta = this.#readSyncMeta();
		if (meta && !meta[records.pending].includes(record.id)) {
			this.#write(KEYS.sync, { ...meta, [records.pending]: [...meta[records.pending], record.id] });
		}
	}

	/** Records, deletions included, that the server has not acknowledged. */
	#pending<T extends { id: string; at: string; removed?: true }>(records: Records<T>): T[] {
		const pending = new Set(this.syncState()[records.pending]);
		return this.#all(records).filter((record) => pending.has(record.id));
	}

	/**
	 * A change to a flag or a save is stamped later than the copy this device holds, a skip later than
	 * the answers on what it skips and an answer later than what it outranks (`#outranks`), even when this
	 * clock is behind the one that wrote it, so the learner's latest action wins the merge and the replay.
	 * An answer's `day` stays the real one. `time` is when the change was made, if that was not now.
	 */
	#stampAfter(held: { at: string } | undefined, time = this.#now()): string {
		return new Date(held ? Math.max(time.getTime(), Date.parse(held.at) + 1) : time).toISOString();
	}

	/** Every flag including deletions, which sync needs. */
	allFlags(): Flag[] {
		return this.#all(FLAGS);
	}

	flags(): Flag[] {
		return this.allFlags().filter((flag) => !flag.removed);
	}

	/** Creates the flag, or replaces the note on an existing flag for the same target. */
	upsertFlag(input: Omit<Flag, 'id' | 'at' | 'removed'>): Flag {
		const id = flagId(input.deckId, input.questionId, input.stage, input.optionId);
		const flag: Flag = {
			...input,
			id,
			at: this.#stampAfter(this.allFlags().find((held) => held.id === id)),
			note: cleanNote(input.note)
		};
		this.#put(FLAGS, flag);
		return flag;
	}

	removeFlag(id: string): void {
		const existing = this.allFlags().find((flag) => flag.id === id);
		if (!existing || existing.removed) return;
		this.#put(FLAGS, { ...existing, at: this.#stampAfter(existing), note: '', removed: true });
	}

	/** Every save including tombstones, which sync needs. */
	allSaves(): Save[] {
		return this.#all(SAVES);
	}

	/** Questions saved for the next Review session, oldest save first (ties by id), the same on every device. */
	saves(): Save[] {
		return this.allSaves()
			.filter((save) => !save.removed)
			.sort((a, b) => (a.at === b.at ? (a.id < b.id ? -1 : 1) : a.at < b.at ? -1 : 1));
	}

	/** Saves the question for the next Review session. Saving a saved question changes nothing. */
	save({ deckId, questionId }: QuestionRef): void {
		const id = saveId(deckId, questionId);
		const held = this.allSaves().find((save) => save.id === id);
		if (held && !held.removed) return;
		this.#put(SAVES, { id, at: this.#stampAfter(held), deckId, questionId });
	}

	/** Clears a save, after it is answered in Review or removed. Returns whether one was cleared. */
	unsave({ deckId, questionId }: QuestionRef): boolean {
		const id = saveId(deckId, questionId);
		const existing = this.saves().find((save) => save.id === id);
		if (!existing) return false;
		this.#put(SAVES, { ...existing, at: this.#stampAfter(existing), removed: true });
		return true;
	}

	#storedSyncMeta(): SyncState | null {
		return this.#readSyncMeta(parseJson(this.#readStore(KEYS.sync)));
	}

	#readSyncMeta(meta: unknown = this.#readJson(KEYS.sync)): SyncState | null {
		if (
			typeof meta === 'object' &&
			meta !== null &&
			typeof (meta as SyncState).cursor === 'number' &&
			Array.isArray((meta as SyncState).pending)
		) {
			const { account, cursor, pending, pendingFlags, pendingSaves } = meta as Partial<SyncState> &
				Pick<SyncState, 'cursor' | 'pending'>;
			return {
				account: typeof account === 'number' ? account : null,
				// A corrupt cursor would get a 400 on every sync; starting over only re-reads what is held.
				cursor: Number.isInteger(cursor) && cursor >= 0 && cursor <= MAX_CURSOR ? cursor : 0,
				pending: pending.filter((id) => typeof id === 'string'),
				// State saved before flags had a pending list: send every flag once, as the old client did on every sync.
				pendingFlags: Array.isArray(pendingFlags)
					? pendingFlags.filter((id) => typeof id === 'string')
					: this.allFlags().map((flag) => flag.id),
				pendingSaves: Array.isArray(pendingSaves)
					? pendingSaves.filter((id) => typeof id === 'string')
					: this.allSaves().map((save) => save.id)
			};
		}
		return null;
	}

	/** Never synced means the whole local history is pending: signing in adopts it. */
	syncState(): SyncState {
		return this.#readSyncMeta() ?? this.#neverSynced(null);
	}

	#neverSynced(account: number | null): SyncState {
		return {
			account,
			cursor: 0,
			pending: this.log().map((entry) => entry.id),
			pendingFlags: this.allFlags().map((flag) => flag.id),
			pendingSaves: this.allSaves().map((save) => save.id)
		};
	}

	/** Forgets the exchange with the server, as on sign-out: the next account adopts the whole local history. */
	resetSync(): void {
		this.#write(KEYS.sync, null);
	}

	/**
	 * Ties the sync state to the account the server answered for. State saved for
	 * another account (or before accounts were recorded) starts over from cursor 0
	 * with everything pending, because that server never acknowledged it. Returns
	 * true when it started over, so the caller discards this response.
	 */
	adoptAccount(account: number): boolean {
		const meta = this.#readSyncMeta();
		if (meta?.account === account) return false;
		this.#write(KEYS.sync, this.#neverSynced(account));
		return meta !== null;
	}

	/** Log events, skips included, that the server has not acknowledged. */
	pendingAttempts(limit: number): LogEntry[] {
		const pending = new Set(this.syncState().pending);
		return this.log()
			.filter((entry) => pending.has(entry.id))
			.slice(0, limit);
	}

	/** Flags, deletions included, that the server has not acknowledged. */
	pendingFlags(): Flag[] {
		return this.#pending(FLAGS);
	}

	/** Saves, tombstones included, that the server has not acknowledged. */
	pendingSaves(): Save[] {
		return this.#pending(SAVES);
	}

	/**
	 * Folds one server response into local data. `sent` are the attempt ids, and
	 * `sentFlags` and `sentSaves` the records, the server just acknowledged.
	 * Returns whether anything the UI shows changed.
	 *
	 * An inbound attempt the parser drops is skipped for good once the cursor
	 * passes it. The server only stores parsed attempts and no users exist yet,
	 * so this is accepted (see `readAttempt`).
	 */
	applySync(result: {
		sent: string[];
		sentFlags: readonly Flag[];
		/** Absent when the request carried none. */
		sentSaves?: readonly Save[];
		cursor: number;
		attempts: LogEntry[];
		flags: Flag[];
		/** Absent when the response carried none. */
		saves?: Save[];
	}): boolean {
		if (this.#unsaved.has(KEYS.sync)) this.#takeInStored(KEYS.sync);
		const before = this.syncState();
		const acknowledged = new Set(result.sent);
		const local = this.log();
		const known = new Set(local.map((entry) => entry.id));
		this.#write(KEYS.sync, {
			account: before.account,
			// Moved on last, once what came with it is written.
			cursor: before.cursor,
			// An id whose attempt no longer reads back (dropped as malformed) can never be sent.
			pending: before.pending.filter((id) => !acknowledged.has(id) && known.has(id)),
			pendingFlags: this.#undelivered(FLAGS, before.pendingFlags, result.sentFlags),
			pendingSaves: this.#undelivered(SAVES, before.pendingSaves, result.sentSaves ?? [])
		});

		let changed = false;

		// The server's records go through the same checks as local storage, so only what
		// the readers keep is written, and only that counts as a change.
		const incoming = result.attempts
			.map(parseLogEntry)
			.filter((entry) => entry !== null)
			.filter((entry) => !known.has(entry.id));
		if (incoming.length > 0) {
			this.#writeLog([...local, ...incoming]);
			changed = true;
		}

		if (this.#merge(FLAGS, result.flags)) changed = true;
		if (this.#merge(SAVES, result.saves ?? [])) changed = true;
		this.#write(KEYS.sync, { ...this.syncState(), cursor: Math.max(before.cursor, result.cursor) });
		return changed;
	}

	/** Delivered means the held record is what was sent. One changed while its request was in flight stays pending. */
	#undelivered<T extends { id: string; at: string; removed?: true }>(
		records: Records<T>,
		pending: readonly string[],
		sent: readonly T[]
	): string[] {
		const held = new Map(this.#all(records).map((record) => [record.id, record]));
		const sentById = new Map(sent.map((record) => [record.id, record]));
		return pending.filter((id) => {
			const mine = held.get(id);
			const delivered = sentById.get(id);
			return mine !== undefined && (delivered === undefined || !records.same(mine, delivered));
		});
	}

	/**
	 * Keeps the newer copy of each record. Two devices can stamp different edits with the same time
	 * (each one a millisecond after the same held copy), and the server keeps the first to arrive, so
	 * on a tie the server's copy wins and every device ends up with it. Returns whether any changed.
	 */
	#merge<T extends { id: string; at: string; removed?: true }>(records: Records<T>, remote: readonly unknown[]): boolean {
		const held = new Map(this.#all(records).map((record) => [record.id, record]));
		const superseded = new Set<string>();
		for (const copy of remote.map(records.read).filter((record) => record !== null)) {
			const mine = held.get(copy.id);
			if (mine && (mine.at > copy.at || (mine.at === copy.at && records.same(mine, copy)))) continue;
			held.set(copy.id, copy);
			superseded.add(copy.id);
		}
		if (superseded.size === 0) return false;
		this.#write(records.key, [...held.values()]);
		// A local change that lost to a newer copy from the server has nothing left to send.
		const meta = this.#readSyncMeta();
		if (meta && meta[records.pending].some((id) => superseded.has(id))) {
			this.#write(KEYS.sync, { ...meta, [records.pending]: meta[records.pending].filter((id) => !superseded.has(id)) });
		}
		return true;
	}
}
