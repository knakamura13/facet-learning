import { storage } from '#lib/storage/full.svelte.ts';
import { account } from '#lib/sync/store.svelte.ts';

/**
 * The one state behind the offline strip, the desktop box and the ghost button (issue #222), so any
 * screen can drop `OfflineNotice` and `OfflineGhost` in and they agree. It reads `account.offline`,
 * `account.failures` and `storage.full` with their outage counts, and stores only what those cannot
 * know: which outage the learner closed. Everything goes away on reconnect, or once storage takes
 * writes again, because the kind goes back to null.
 */

export type NoticeKind = 'full' | 'offline' | 'failed';

/** Consecutive failed syncs, while online, before the "Can't sync" notice appears. */
export const FAILURES_BEFORE_NOTICE = 2;

export const NOTICE_TEXT: Record<NoticeKind, string> = {
	full: "Storage is full, so new answers aren't saved on this device.",
	offline: 'Offline. Answers save on this device.',
	failed: "Can't sync. Answers save on this device."
};

export const offlineNotice = $state({
	/** The outage (`outage()`) whose notice the learner closed. Later outages open again. */
	closedOutage: null as number | null,
	/** Where focus goes after the close or reopen swapped one control for the other. */
	focus: null as 'ghost' | 'close' | null
});

/**
 * Full storage wins, because the other two say answers save on this device. Offline wins over a
 * failed sync: a sync cannot work offline, and offline is the cause.
 */
export function noticeKind(): NoticeKind | null {
	if (storage.full) return 'full';
	if (account.offline) return 'offline';
	return account.failures >= FAILURES_BEFORE_NOTICE ? 'failed' : null;
}

/** Changes with each new outage of any kind: both counts only go up. */
const outage = () => account.outage + storage.outage;

const closed = () => offlineNotice.closedOutage === outage();

/** The strip or box is showing. */
export function noticeOpen(): boolean {
	return noticeKind() !== null && !closed();
}

/** The ghost button is showing: there is something to say and it was closed. */
export function ghostShown(): boolean {
	return noticeKind() !== null && closed();
}

/**
 * Call when the notice or the ghost goes away. If that was a reconnect and focus was on it, focus
 * would fall to the page; it goes to the screen's heading instead.
 */
export function keepFocus(element: HTMLElement | undefined): void {
	if (!element || noticeKind() !== null || document.activeElement !== element) return;
	document.querySelector<HTMLElement>('h1[tabindex="-1"]')?.focus();
}

export function closeNotice(): void {
	offlineNotice.closedOutage = outage();
	offlineNotice.focus = 'ghost';
}

export function reopenNotice(): void {
	offlineNotice.closedOutage = null;
	offlineNotice.focus = 'close';
}

/**
 * The sign-in notice (#209): what the home says after a Google sign-in that did not finish. The
 * callback redirects with `?auth=denied` (an account outside ALLOWED_EMAILS) or `?auth=failed` (anything
 * else, a misconfigured server included, which logs its cause). The message shows once; closing it
 * leaves nothing behind, since a sign-in can be tried again from Settings.
 */
export type SignInFailure = 'denied' | 'failed';

export const SIGN_IN_TEXT: Record<SignInFailure, string> = {
	denied: "That Google account can't sync here.",
	failed: "Sign-in didn't finish. Try again from Settings."
};

export const signInNotice = $state({ failure: null as SignInFailure | null });

/** Reads `?auth=` from a search string. Anything but the two values the server sends is ignored. */
export function claimSignInNotice(search: string): boolean {
	const value = new URLSearchParams(search).get('auth');
	if (value !== 'denied' && value !== 'failed') return false;
	signInNotice.failure = value;
	return true;
}

export function closeSignInNotice(): void {
	signInNotice.failure = null;
}
