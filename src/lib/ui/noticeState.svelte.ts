import { account } from '$lib/sync/store.svelte';

/**
 * The one state behind the offline strip, the desktop box and the ghost button (issue #222), so any
 * screen can drop `OfflineNotice` and `OfflineGhost` in and they agree. It reads `account.offline`
 * `account.failures` and `account.outage`, and stores only what the account cannot know: which outage
 * the learner closed. Everything goes away on reconnect because the kind goes back to null.
 */

export type NoticeKind = 'offline' | 'failed';

/** Consecutive failed syncs, while online, before the "Can't sync" notice appears. */
export const FAILURES_BEFORE_NOTICE = 2;

export const NOTICE_TEXT: Record<NoticeKind, string> = {
	offline: 'Offline. Answers save on this device.',
	failed: "Can't sync. Answers save on this device."
};

export const offlineNotice = $state({
	/** The outage (`account.outage`) whose notice the learner closed. Later outages open again. */
	closedOutage: null as number | null,
	/** Where focus goes after the close or reopen swapped one control for the other. */
	focus: null as 'ghost' | 'close' | null
});

/** Offline wins over a failed sync: a sync cannot work offline, and offline is the cause. */
export function noticeKind(): NoticeKind | null {
	if (account.offline) return 'offline';
	return account.failures >= FAILURES_BEFORE_NOTICE ? 'failed' : null;
}

const closed = () => offlineNotice.closedOutage === account.outage;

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
	offlineNotice.closedOutage = account.outage;
	offlineNotice.focus = 'ghost';
}

export function reopenNotice(): void {
	offlineNotice.closedOutage = null;
	offlineNotice.focus = 'close';
}
