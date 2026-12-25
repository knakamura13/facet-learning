import type { Flag, LogEntry, Save } from '#lib/storage/types.ts';

/** The wire format of `POST /api/sync`, shared by the browser and the server. */

/** Attempts per request. Larger histories sync over several rounds. */
export const SYNC_BATCH = 500;
/** Attempts the server returns per response. */
export const SYNC_PAGE = 2000;
/** Flags per request. More sync over several rounds. */
export const MAX_FLAGS = 1000;
/** Review-later saves per request. More sync over several rounds. */
export const MAX_SAVES = 1000;
/** Ceiling on a request body, in bytes. The production server (adapter-node) refuses any body over 512 KiB. */
export const MAX_SYNC_BODY_BYTES = 500_000;
/** The largest cursor: `attempts.seq` is a Postgres `integer`. */
export const MAX_CURSOR = 2_147_483_647;

export interface SyncRequest {
	/** The newest server position this device has received. */
	cursor: number;
	/** Attempt-log events (answers and skips) the server has not acknowledged yet. */
	attempts: LogEntry[];
	/** Flags, deletions included, the server has not acknowledged, batched under `MAX_FLAGS` and the body cap. */
	flags: Flag[];
	/** Review-later saves, tombstones included, the server has not acknowledged, batched like flags. */
	saves: Save[];
}

/** What the store returns for one request. */
export interface SyncPage {
	/** Pass back as `cursor` on the next request. */
	cursor: number;
	/** Attempt-log events the server holds past the request's cursor. May include ones this device just sent. */
	attempts: LogEntry[];
	flags: Flag[];
	/** Every save the server holds, tombstones included. */
	saves: Save[];
	/** True when more attempts remain past this page. */
	more: boolean;
}

export interface SyncResponse extends SyncPage {
	/** The signed-in user's id. A device's sync state saved for another account starts over. */
	account: number;
}

export interface Me {
	email: string;
	name: string | null;
}
