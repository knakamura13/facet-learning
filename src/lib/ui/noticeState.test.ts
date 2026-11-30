import { beforeEach, describe, expect, it } from 'vitest';
import { account } from '$lib/sync/store.svelte';
import { closeNotice, FAILURES_BEFORE_NOTICE, ghostShown, noticeKind, noticeOpen, offlineNotice, reopenNotice } from './noticeState.svelte';

beforeEach(() => {
	account.offline = false;
	account.failures = 0;
	account.outage += 1;
});

describe('which notice shows', () => {
	it('shows nothing online with no failures, or with one', () => {
		expect(noticeKind()).toBeNull();
		account.failures = FAILURES_BEFORE_NOTICE - 1;
		expect(noticeKind()).toBeNull();
		expect(noticeOpen()).toBe(false);
		expect(ghostShown()).toBe(false);
	});

	it('shows "can\'t sync" after two failures in a row', () => {
		account.failures = FAILURES_BEFORE_NOTICE;
		expect(noticeKind()).toBe('failed');
		expect(noticeOpen()).toBe(true);
	});

	it('prefers offline over a failed sync', () => {
		account.failures = 5;
		account.offline = true;
		expect(noticeKind()).toBe('offline');
	});
});

describe('closing', () => {
	it('swaps the notice for the ghost, and the ghost for the notice', () => {
		account.offline = true;
		closeNotice();
		expect(noticeOpen()).toBe(false);
		expect(ghostShown()).toBe(true);
		expect(offlineNotice.focus).toBe('ghost');
		reopenNotice();
		expect(noticeOpen()).toBe(true);
		expect(ghostShown()).toBe(false);
	});

	it('does not carry a closed offline notice over to a failed sync', () => {
		account.offline = true;
		closeNotice();
		account.offline = false;
		account.outage += 1;
		account.failures = FAILURES_BEFORE_NOTICE;
		expect(noticeOpen()).toBe(true);
	});

	it('goes away on reconnect, and the next outage opens the notice again', () => {
		account.offline = true;
		closeNotice();
		account.offline = false;
		expect(ghostShown()).toBe(false);
		// The offline event starts the next outage.
		account.outage += 1;
		account.offline = true;
		expect(noticeOpen()).toBe(true);
	});
});
