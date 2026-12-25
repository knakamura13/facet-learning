/**
 * Whether the browser's storage has refused a write that is still only in memory. The repository
 * reports it (`index.ts`) and the notice reads it (`#lib/ui/noticeState.svelte.ts`).
 */
export const storage = $state({
	full: false,
	/** Counts the times storage ran out, so closing the notice applies to one only. */
	outage: 0
});

export function setStorageFull(full: boolean): void {
	storage.full = full;
	if (full) storage.outage += 1;
}
