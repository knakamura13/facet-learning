import { getRepository } from '#lib/storage/index.ts';
import { createSyncApi } from './api';
import { runSync } from './engine';
import type { Me } from './protocol';

/**
 * Account and sync state for the page. Signed out, the app is fully local and
 * nothing here runs against the server. Signed in, attempts and flags sync in
 * the background: on load, shortly after each answer, when the tab becomes
 * visible again, and when the connection returns.
 */

export type AccountStatus = 'unknown' | 'unavailable' | 'signedOut' | 'signedIn';

export const account = $state({
	status: 'unknown' as AccountStatus,
	user: null as Me | null,
	/** The browser reports no connection. Answers are saved here and sync later. */
	offline: false,
	syncing: false,
	/** The last sync attempt failed. It retries on the next trigger. */
	failed: false,
	/** Sync attempts in a row that failed while online. Two raise the "Can't sync" notice. */
	failures: 0,
	/** Counts outages (a spell offline, or a run of failed syncs) so closing a notice applies to one only. */
	outage: 0,
	/** Bumps whenever a sync changes local data, so views can re-read it. */
	version: 0
});

const api = createSyncApi();
const DEBOUNCE_MS = 1500;
const HINT_KEY = 'facet:v1:account';

/** Who was signed in last time, so an offline start still knows. The server remains the authority. */
function readHint(): Me | null {
	try {
		const raw = localStorage.getItem(HINT_KEY);
		const parsed: unknown = raw ? JSON.parse(raw) : null;
		if (typeof parsed === 'object' && parsed !== null && typeof (parsed as Me).email === 'string') {
			return parsed as Me;
		}
	} catch {
		// Blocked or corrupt storage: behave as if there was no hint.
	}
	return null;
}

function writeHint(user: Me | null): void {
	try {
		if (user) localStorage.setItem(HINT_KEY, JSON.stringify(user));
		else localStorage.removeItem(HINT_KEY);
	} catch {
		// Not remembering the account only costs the offline label.
	}
}

let initPromise: Promise<void> | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let running = false;
let again = false;

async function probe(): Promise<void> {
	const me = await api.me();
	if (me.kind === 'signedIn') {
		account.status = 'signedIn';
		account.user = me.user;
		writeHint(me.user);
	} else if (me.kind === 'signedOut') {
		account.status = 'signedOut';
		account.user = null;
		writeHint(null);
	} else if (me.kind === 'unavailable') {
		account.status = 'unavailable';
		account.user = null;
	} else if (account.status === 'unknown') {
		// Offline or unreachable: trust the last known account until the server says otherwise.
		const hint = readHint();
		if (hint) {
			account.status = 'signedIn';
			account.user = hint;
		}
	}
}

export async function syncNow(): Promise<void> {
	await initSync();
	// 'unavailable' can be a server that was still starting, so a returning tab or connection asks again.
	if (account.status === 'unknown' || account.status === 'unavailable') await probe();
	if (account.status !== 'signedIn') return;
	if (running) {
		again = true;
		return;
	}
	running = true;
	account.syncing = true;
	try {
		do {
			again = false;
			const outcome = await runSync(getRepository(), api);
			if (outcome.status === 'signedOut') {
				getRepository().resetSync();
				account.status = 'signedOut';
				account.user = null;
				account.failed = false;
				account.failures = 0;
				return;
			}
			account.failed = outcome.status === 'failed';
			// An offline failure is expected and shown as Offline, so it does not count toward "Can't sync".
			if (account.failed && !account.offline) {
				if (account.failures === 0) account.outage += 1;
				account.failures += 1;
			} else {
				account.failures = 0;
			}
			// A failed run may still have applied changes from earlier rounds.
			if (outcome.changed) account.version += 1;
		} while (again);
	} finally {
		running = false;
		account.syncing = false;
	}
}

/** Syncs shortly from now, so a burst of answers becomes one request. */
export function syncSoon(): void {
	if (account.status === 'signedOut' || account.status === 'unavailable') return;
	clearTimeout(timer);
	timer = setTimeout(() => void syncNow(), DEBOUNCE_MS);
}

/** Probes the account once per page load, starts the background triggers, and runs the first sync. */
export function initSync(): Promise<void> {
	initPromise ??= (async () => {
		await probe();
		if (typeof window === 'undefined') return;
		account.offline = navigator.onLine === false;
		if (account.offline) account.outage += 1;
		window.addEventListener('offline', () => {
			if (!account.offline) account.outage += 1;
			account.offline = true;
		});
		window.addEventListener('online', () => {
			account.offline = false;
			account.failures = 0;
			void syncNow();
		});
		document.addEventListener('visibilitychange', () => {
			if (document.visibilityState === 'visible') void syncNow();
		});
		void firstSync();
	})();
	return initPromise;
}

let firstSyncPromise: Promise<void> | null = null;

/**
 * Settles once this page load's first sync has run: right after the account probe when not signed
 * in, after the first sync when signed in, whether it worked or not. Until then a fresh device's
 * attempt log may be missing answers made on another device.
 */
export function firstSync(): Promise<void> {
	firstSyncPromise ??= initSync()
		.then(() => (account.status === 'signedIn' ? syncNow() : undefined))
		// A failed sync leaves the local log as all there is; callers only need to know it is over.
		.catch(() => undefined);
	return firstSyncPromise;
}

/** How long a page that plans from the log waits for the first sync before planning without it. */
export const FIRST_SYNC_WAIT_MS = 3000;

/**
 * `firstSync`, or `FIRST_SYNC_WAIT_MS`, whichever comes first. Requests have no timeout of their
 * own, so a hung connection must not hold a page that waits on this.
 */
export function firstSyncOrTimeout(ms = FIRST_SYNC_WAIT_MS): Promise<void> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const waited = new Promise<void>((resolve) => {
		timer = setTimeout(resolve, ms);
	});
	return Promise.race([firstSync(), waited]).finally(() => clearTimeout(timer));
}

/**
 * Signs out on the server, then here. Returns false, and stays signed in, when the server could not
 * be reached or failed: only it can end the session, so the next page load would be signed in again.
 */
export async function signOut(): Promise<boolean> {
	clearTimeout(timer);
	if (!(await api.signOut())) {
		syncSoon();
		return false;
	}
	getRepository().resetSync();
	account.status = 'signedOut';
	account.user = null;
	account.failed = false;
	account.failures = 0;
	writeHint(null);
	return true;
}
