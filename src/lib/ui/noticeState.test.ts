import { beforeEach, describe, expect, it } from 'vitest';
import { setStorageFull } from '#lib/storage/full.svelte.ts';
import { account } from '#lib/sync/store.svelte.ts';
import { claimSignInNotice, closeNotice, closeSignInNotice, FAILURES_BEFORE_NOTICE, ghostShown, noticeKind, noticeOpen, offlineNotice, reopenNotice, signInNotice } from './noticeState.svelte';

beforeEach(() => {
	account.offline = false;
	account.failures = 0;
	account.outage += 1;
	setStorageFull(false);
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

	it('prefers full storage, since the other notices say answers save on this device', () => {
		account.failures = 5;
		account.offline = true;
		setStorageFull(true);
		expect(noticeKind()).toBe('full');
		setStorageFull(false);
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

describe('closing and full storage', () => {
	it('opens for full storage after an offline notice was closed, and again the next time it fills', () => {
		account.offline = true;
		closeNotice();
		setStorageFull(true);
		expect(noticeOpen()).toBe(true);
		closeNotice();
		expect(ghostShown()).toBe(true);
		setStorageFull(false);
		setStorageFull(true);
		expect(noticeOpen()).toBe(true);
	});
});

describe('the sign-in notice', () => {
	beforeEach(closeSignInNotice);

	it('reads the two values the server sends', () => {
		expect(claimSignInNotice('?auth=denied')).toBe(true);
		expect(signInNotice.failure).toBe('denied');
		expect(claimSignInNotice('?x=1&auth=failed')).toBe(true);
		expect(signInNotice.failure).toBe('failed');
	});

	it('ignores anything else, a retired "misconfigured" included', () => {
		for (const search of ['', '?auth=', '?auth=misconfigured', '?auth=DENIED', '?other=failed']) {
			expect(claimSignInNotice(search)).toBe(false);
		}
		expect(signInNotice.failure).toBeNull();
	});

	it('leaves nothing behind once closed, and does not touch the offline notice', () => {
		account.offline = true;
		claimSignInNotice('?auth=failed');
		closeSignInNotice();
		expect(signInNotice.failure).toBeNull();
		expect(noticeOpen()).toBe(true);
	});
});
