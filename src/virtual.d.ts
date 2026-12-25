/** Compiled from `content/decks/*.yaml` by `src/lib/content/vitePlugin.ts`. */

declare module 'virtual:decks' {
	import type { Deck } from '#lib/content/schema.ts';
	/** Every deck in full. Only the routes that mix decks, and the server, load this. */
	export const decks: Deck[];
}

declare module 'virtual:deck-index' {
	import type { DeckSummary } from '#lib/content/schema.ts';
	/** Every deck's id, title and question ids: all that the tree's titles and its Review count need. */
	export const decks: DeckSummary[];
}

declare module 'virtual:deck-loaders' {
	import type { Deck } from '#lib/content/schema.ts';
	/** One lazy import per deck id. A lesson awaits its own deck only. */
	export const loaders: Record<string, () => Promise<{ deck: Deck }>>;
}

declare module 'virtual:deck/*' {
	import type { Deck } from '#lib/content/schema.ts';
	export const deck: Deck;
}

/** Compiled from `content/curriculum/*.yaml`. The client bundle gets the data only, not the parser. */
declare module 'virtual:curriculum' {
	import type { Curriculum } from '#lib/content/curriculum.ts';
	export const curriculum: Curriculum;
}

/**
 * Question id to depth, only for questions deeper than `DEFAULT_DEPTH` (a few KB), so deck-shaped
 * views can filter at a level without loading `virtual:curriculum`. Question ids are unique across decks.
 */
declare module 'virtual:depths' {
	import type { DepthMap } from '#lib/content/depth.ts';
	export const depths: DepthMap;
}

/** The exam items' `deckId/questionId` card keys (a few KB). Review leaves them out (#218). */
declare module 'virtual:exam-items' {
	export const examItems: string[];
}

/** The skip (`skill:<id>` or `path:<id>`) that covers each question 'I know this' can skip, by card key. */
declare module 'virtual:skip-of' {
	export const skipOf: Record<string, string>;
}
