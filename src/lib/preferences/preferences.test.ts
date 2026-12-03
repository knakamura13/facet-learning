import { describe, expect, it } from 'vitest';
import {
	DEFAULT_PREFERENCES,
	PREFERENCES_KEY,
	loadPreferences,
	readPreferences,
	savePreferences,
	type PreferenceStore
} from './preferences';

function memoryStore(initial?: string): PreferenceStore & { raw: string | null } {
	const box = { raw: initial ?? null };
	return {
		get raw() {
			return box.raw;
		},
		set raw(value: string | null) {
			box.raw = value;
		},
		getItem() {
			return box.raw;
		},
		setItem(_key: string, value: string) {
			box.raw = value;
		}
	};
}

describe('readPreferences', () => {
	it('uses the defaults when nothing is stored', () => {
		expect(readPreferences(null)).toEqual(DEFAULT_PREFERENCES);
		expect(DEFAULT_PREFERENCES).toEqual({
			sound: false,
			haptics: false,
			checkOnTap: false,
			hintsSeen: []
		});
	});

	it('keeps valid fields and drops the rest', () => {
		expect(
			readPreferences(
				// `theme` was a preference until the old pages went (#224). A stored one is dropped.
				JSON.stringify({ sound: true, haptics: 'yes', checkOnTap: true, theme: 'dark', extra: 1 })
			)
		).toEqual({
			sound: true,
			haptics: false,
			checkOnTap: true,
			hintsSeen: []
		});
	});

	it('keeps known, distinct hints and drops the rest', () => {
		expect(readPreferences(JSON.stringify({ hintsSeen: ['tapToCheck', 'tapToCheck', 'nope', 3] })).hintsSeen).toEqual(['tapToCheck']);
		expect(readPreferences(JSON.stringify({ hintsSeen: 'tapToCheck' })).hintsSeen).toEqual([]);
	});

	it('falls back when the stored value is not preferences', () => {
		expect(readPreferences('not json')).toEqual(DEFAULT_PREFERENCES);
		expect(readPreferences('[]')).toEqual(DEFAULT_PREFERENCES);
		expect(readPreferences(JSON.stringify({ theme: 'sepia' }))).toEqual(DEFAULT_PREFERENCES);
	});
});

describe('the depth preference', () => {
	it('is absent until the learner picks a level, and an invalid value is dropped', () => {
		expect(readPreferences(JSON.stringify({ sound: true }))).not.toHaveProperty('depth');
		expect(readPreferences(JSON.stringify({ depth: 'shallow' }))).not.toHaveProperty('depth');
		expect(readPreferences(JSON.stringify({ depth: 3 }))).not.toHaveProperty('depth');
		expect(readPreferences(JSON.stringify({ depth: 'interview' })).depth).toBe('interview');
		expect(readPreferences(JSON.stringify({ depth: 'deep', theme: 'sepia' }))).toEqual({ ...DEFAULT_PREFERENCES, depth: 'deep' });
	});

	it('round-trips through a store, and is not written when it was never set', () => {
		const store = memoryStore();
		savePreferences(store, { ...DEFAULT_PREFERENCES, depth: 'interview' });
		expect(loadPreferences(store).depth).toBe('interview');
		savePreferences(store, DEFAULT_PREFERENCES);
		expect(store.raw).not.toContain('depth');
	});
});

describe('loadPreferences and savePreferences', () => {
	it('round-trips through a store', () => {
		const store = memoryStore();
		const saved = { sound: true, haptics: true, checkOnTap: true, hintsSeen: ['tapToCheck' as const] };
		savePreferences(store, saved);
		expect(store.getItem(PREFERENCES_KEY)).toContain('"checkOnTap":true');
		expect(loadPreferences(store)).toEqual(saved);
	});

	it('returns defaults when the store is missing or throws', () => {
		expect(loadPreferences(null)).toEqual(DEFAULT_PREFERENCES);
		const broken: PreferenceStore = {
			getItem() {
				throw new Error('blocked');
			},
			setItem() {
				throw new Error('blocked');
			}
		};
		expect(loadPreferences(broken)).toEqual(DEFAULT_PREFERENCES);
		expect(() => savePreferences(broken, DEFAULT_PREFERENCES)).not.toThrow();
	});
});
