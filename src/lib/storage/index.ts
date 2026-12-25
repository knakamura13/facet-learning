import { examItems } from 'virtual:exam-items';
import { skipOf } from 'virtual:skip-of';
import { setStorageFull } from './full.svelte';
import { Repository, type KeyValueStore } from './repository';

function browserStore(): KeyValueStore | null {
	try {
		if (typeof localStorage === 'undefined') return null;
		// Blocked storage throws on a read. A write would also throw when storage is full, and what a
		// full store holds can still be read.
		localStorage.getItem('facet:probe');
		return localStorage;
	} catch {
		return null;
	}
}

let repository: Repository | undefined;

/** The browser-backed repository. Call from the client only. */
export function getRepository(): Repository {
	repository ??= new Repository(browserStore(), undefined, undefined, setStorageFull, new Set(examItems), skipOf);
	return repository;
}

export type { Attempt, Flag, FlagStage, LogEntry, Save, Skip, SkipTarget } from './types';
export { Repository, flagId, saveId } from './repository';
