// Relative, so e2e specs can import this file outside Vite.
import { isDepth, type Depth } from '../content/depth.ts';
import { isHintId, type HintId } from '../domain/hints.ts';

/**
 * Device-local preferences. They can differ per device, so they stay
 * out of the synced attempt and flag log.
 */

export const PREFERENCES_KEY = 'facet:v1:preferences';

export interface Preferences {
	sound: boolean;
	haptics: boolean;
	/** Default off. When on, tapping a multiple-choice answer checks it at once. Tap-cell and
	 * step-trace always answer on tap; drag-pointers always waits for Check. */
	checkOnTap: boolean;
	/**
	 * First-time hints this device has shown (#214). Kept here, not derived from the attempt log:
	 * a log entry does not record whether Check on tap was on, and a hint can be seen without
	 * finishing the question. Device-local, so it never syncs.
	 */
	hintsSeen: HintId[];
	/**
	 * How deep the curriculum goes (#155). Present only once the learner picks a level, so a
	 * learner who never picked follows `DEFAULT_LEVEL` when it changes. Read it through
	 * `learnerDepth()`.
	 */
	depth?: Depth;
}

export const DEFAULT_PREFERENCES: Preferences = {
	sound: false,
	haptics: false,
	checkOnTap: false,
	hintsSeen: []
};

export interface PreferenceStore {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
}

export function readPreferences(raw: string | null): Preferences {
	if (!raw) return { ...DEFAULT_PREFERENCES, hintsSeen: [] };
	try {
		const parsed: unknown = JSON.parse(raw);
		if (typeof parsed !== 'object' || parsed === null) return { ...DEFAULT_PREFERENCES };
		const record = parsed as Partial<Record<keyof Preferences, unknown>>;
		return {
			sound: typeof record.sound === 'boolean' ? record.sound : DEFAULT_PREFERENCES.sound,
			haptics: typeof record.haptics === 'boolean' ? record.haptics : DEFAULT_PREFERENCES.haptics,
			checkOnTap:
				typeof record.checkOnTap === 'boolean'
					? record.checkOnTap
					: DEFAULT_PREFERENCES.checkOnTap,
			hintsSeen: Array.isArray(record.hintsSeen) ? [...new Set(record.hintsSeen.filter(isHintId))] : [],
			...(isDepth(record.depth) ? { depth: record.depth } : {})
		};
	} catch {
		return { ...DEFAULT_PREFERENCES };
	}
}

export function loadPreferences(store: PreferenceStore | null): Preferences {
	if (!store) return { ...DEFAULT_PREFERENCES };
	try {
		return readPreferences(store.getItem(PREFERENCES_KEY));
	} catch {
		return { ...DEFAULT_PREFERENCES };
	}
}

export function savePreferences(store: PreferenceStore | null, preferences: Preferences): void {
	if (!store) return;
	try {
		store.setItem(PREFERENCES_KEY, JSON.stringify(preferences));
	} catch {
		// A private window can reject the write. The choice still applies for this visit.
	}
}
