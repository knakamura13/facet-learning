import { examItems } from 'virtual:exam-items';
import { Repository, type KeyValueStore } from './repository';

function browserStore(): KeyValueStore | null {
	try {
		if (typeof localStorage === 'undefined') return null;
		const probe = 'facet:probe';
		localStorage.setItem(probe, '1');
		localStorage.removeItem(probe);
		return localStorage;
	} catch {
		return null;
	}
}

let repository: Repository | undefined;

/** The browser-backed repository. Call from the client only. */
export function getRepository(): Repository {
	repository ??= new Repository(browserStore(), undefined, undefined, new Set(examItems));
	return repository;
}

export type { Attempt, Flag, FlagStage, LogEntry, Save, Skip, SkipTarget } from './types';
export { Repository, flagId, saveId } from './repository';
