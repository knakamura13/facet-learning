// Relative, so e2e specs can import this file outside Vite.
import { isDepth, type Depth } from '../content/depth.ts';
import { isHintId, type HintId } from '../domain/hints.ts';

/**
 * Device-local preferences. Appearance can differ per device, so this stays
 * out of the synced attempt and flag log.
 */

export const PREFERENCES_KEY = 'facet:v1:preferences';

export const THEME_COLOR = {
	light: '#f6f7fb',
	dark: '#1c1c25'
} as const;

export type ThemeChoice = 'system' | 'light' | 'dark';
export type ResolvedTheme = keyof typeof THEME_COLOR;

export const THEME_CHOICES = [
	{ id: 'system', label: 'System' },
	{ id: 'light', label: 'Light' },
	{ id: 'dark', label: 'Dark' }
] as const satisfies readonly { id: ThemeChoice; label: string }[];

export interface Preferences {
	sound: boolean;
	haptics: boolean;
	/** Default off. When on, tapping a multiple-choice answer checks it at once. Tap-cell and
	 * step-trace always answer on tap; drag-pointers always waits for Check. */
	checkOnTap: boolean;
	theme: ThemeChoice;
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
	theme: 'system',
	hintsSeen: []
};

export interface PreferenceStore {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
}

const THEME_IDS = new Set<string>(THEME_CHOICES.map((choice) => choice.id));

function isThemeChoice(value: unknown): value is ThemeChoice {
	return typeof value === 'string' && THEME_IDS.has(value);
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
			theme: isThemeChoice(record.theme) ? record.theme : DEFAULT_PREFERENCES.theme,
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

export function resolveTheme(choice: ThemeChoice, systemDark: boolean): ResolvedTheme {
	switch (choice) {
		case 'system':
			return systemDark ? 'dark' : 'light';
		case 'light':
			return 'light';
		case 'dark':
			return 'dark';
		default: {
			const never: never = choice;
			return never;
		}
	}
}
