/** The first-time hints (Welcome C and Check on tap, #214). Each shows once per device. */
export const HINT_TEXT = {
	pickThenCheck: 'Pick one, then Check',
	placeThenCheck: 'Place each pointer, then Check',
	tapToCheck: 'Tap an answer to check it',
	followUpChecksWhy: 'A follow-up checks why'
} as const;

export type HintId = keyof typeof HINT_TEXT;

export const HINT_IDS = Object.keys(HINT_TEXT) as HintId[];

export function isHintId(value: unknown): value is HintId {
	return typeof value === 'string' && value in HINT_TEXT;
}
