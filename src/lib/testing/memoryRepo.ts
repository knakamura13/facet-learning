import type { Repo, SessionUser } from '#lib/server/repo.ts';
import { newestById } from '#lib/server/repo.ts';
import { SYNC_PAGE } from '#lib/sync/protocol.ts';
import type { Flag, LogEntry, Save } from '#lib/storage/types.ts';
import { isStorableText } from '#lib/storage/guards.ts';

/** Whether Postgres can hold the value as jsonb: no string or key in it has unstorable text. */
function storable(value: unknown): boolean {
	if (typeof value === 'string') return isStorableText(value);
	if (Array.isArray(value)) return value.every(storable);
	if (typeof value === 'object' && value !== null) {
		return Object.entries(value).every(([key, item]) => isStorableText(key) && storable(item));
	}
	return true;
}

/**
 * An in-memory `Repo` for tests of the routes and the sync engine. It follows
 * the same contract as the SQL implementation, and `repo.integration.test.ts`
 * runs both through the same suite so they cannot drift apart.
 */
export function createMemoryRepo(): Repo {
	let nextUserId = 1;
	const users = new Map<string, SessionUser & { sub: string }>();
	const sessions = new Map<string, { userId: number; expiresAt: Date }>();
	const attempts = new Map<number, { seq: number; attempt: LogEntry }[]>();
	const flags = new Map<number, Map<string, Flag>>();
	const saves = new Map<number, Map<string, Save>>();
	let seq = 0;

	return {
		async upsertUser(sub, email, name) {
			const held = users.get(sub);
			const user = { id: held?.id ?? nextUserId++, sub, email, name };
			users.set(sub, user);
			return { id: user.id, email, name };
		},
		async createSession(tokenHash, userId, expiresAt) {
			sessions.set(tokenHash, { userId, expiresAt });
		},
		async userForSession(tokenHash, now) {
			const session = sessions.get(tokenHash);
			if (!session || session.expiresAt <= now) return null;
			const user = [...users.values()].find((candidate) => candidate.id === session.userId);
			if (!user) return null;
			return { user: { id: user.id, email: user.email, name: user.name }, expiresAt: session.expiresAt };
		},
		async extendSession(tokenHash, expiresAt) {
			const session = sessions.get(tokenHash);
			if (session) session.expiresAt = expiresAt;
		},
		async deleteSession(tokenHash) {
			sessions.delete(tokenHash);
		},
		async sync(userId, request) {
			// Postgres rejects the jsonb and rolls back the whole transaction, so refuse before changing anything.
			if (!storable(request.attempts) || !storable(request.flags) || !storable(request.saves)) {
				throw new Error('invalid input syntax for type json');
			}
			const mine = attempts.get(userId) ?? [];
			attempts.set(userId, mine);
			const held = new Set(mine.map((entry) => entry.attempt.id));
			for (const attempt of request.attempts) {
				if (held.has(attempt.id)) continue;
				held.add(attempt.id);
				mine.push({ seq: ++seq, attempt });
			}

			const myFlags = flags.get(userId) ?? new Map<string, Flag>();
			flags.set(userId, myFlags);
			for (const flag of newestById(request.flags)) {
				const existing = myFlags.get(flag.id);
				if (!existing || flag.at > existing.at) myFlags.set(flag.id, flag);
			}

			const mySaves = saves.get(userId) ?? new Map<string, Save>();
			saves.set(userId, mySaves);
			for (const save of newestById(request.saves)) {
				const existing = mySaves.get(save.id);
				if (!existing || save.at > existing.at) mySaves.set(save.id, save);
			}

			const after = mine.filter((entry) => entry.seq > request.cursor).sort((a, b) => a.seq - b.seq);
			const more = after.length > SYNC_PAGE;
			const page = more ? after.slice(0, SYNC_PAGE) : after;
			return {
				cursor: page.length > 0 ? page[page.length - 1].seq : request.cursor,
				attempts: page.map((entry) => entry.attempt),
				flags: [...myFlags.values()],
				saves: [...mySaves.values()],
				more
			};
		}
	};
}
