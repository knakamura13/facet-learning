import { DEFAULT_LEVEL, type Depth } from '#lib/content/depth.ts';
import type { HintId } from '#lib/domain/hints.ts';
import { DEFAULT_PREFERENCES, loadPreferences, savePreferences, type PreferenceStore, type Preferences } from './preferences';

export const preferences = $state<Preferences>({ ...DEFAULT_PREFERENCES });

function browserStore(): PreferenceStore | null {
	try {
		if (typeof localStorage === 'undefined') return null;
		return localStorage;
	} catch {
		return null;
	}
}

function snapshot(): Preferences {
	return {
		sound: preferences.sound,
		haptics: preferences.haptics,
		checkOnTap: preferences.checkOnTap,
		hintsSeen: preferences.hintsSeen,
		// Written only once the learner picked a level, so saving another preference never pins the default.
		...(preferences.depth ? { depth: preferences.depth } : {})
	};
}

/**
 * The curriculum level this learner sees (#155). Read from localStorage on each call, not from
 * `preferences`, because loaders and child effects run before the layout's `initPreferences()`.
 * `DEFAULT_LEVEL` during prerendering and when nothing valid is stored.
 */
export function learnerDepth(): Depth {
	return loadPreferences(browserStore()).depth ?? DEFAULT_LEVEL;
}

export function initPreferences(): void {
	const stored = loadPreferences(browserStore());
	preferences.sound = stored.sound;
	preferences.haptics = stored.haptics;
	preferences.checkOnTap = stored.checkOnTap;
	preferences.hintsSeen = stored.hintsSeen;
	preferences.depth = stored.depth;
}

export function setPreference<K extends keyof Preferences>(key: K, value: Preferences[K]): void {
	preferences[key] = value;
	// The level is read from storage on every use (`learnerDepth`): another tab may have changed it,
	// so carry the stored one over rather than write this tab's copy back.
	if (key !== 'depth') preferences.depth = loadPreferences(browserStore()).depth;
	savePreferences(browserStore(), snapshot());
}

/** Records that this device showed a first-time hint, so it never shows again. */
export function markHintSeen(hint: HintId): void {
	if (!preferences.hintsSeen.includes(hint)) setPreference('hintsSeen', [...preferences.hintsSeen, hint]);
}
