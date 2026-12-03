import { decks as allDecks } from 'virtual:deck-index';
import { localDay } from '#lib/domain/days.ts';
import { decksAtLearnerLevel } from '#lib/review/level.ts';
import { scheduleCounts } from '#lib/review/queue.ts';
import { getRepository } from '#lib/storage/index.ts';

/**
 * The tree header's Review count, derived from the local attempt log. The tree
 * home reads it on arrival, when a sync brings new data, and when the date
 * moves on. It reads the deck index only, never question text, and counts the
 * questions at the learner's depth level only (#155). Browser only: call
 * `refreshStatus` from mounted code.
 */
export interface NavStatus {
	/**
	 * Questions due today, missed questions and questions saved with 'Review later'. Null until the
	 * first `refreshStatus`: the prerendered home has no progress, so it must not claim nothing is due.
	 */
	dueCount: number | null;
}

let current = $state.raw<NavStatus>({ dueCount: null });

export const status = {
	get snapshot(): NavStatus {
		return current;
	}
};

export function refreshStatus(): void {
	const repository = getRepository();
	// The level is read again on every refresh, so a change made in another tab shows on the next visit.
	current = scheduleCounts(decksAtLearnerLevel(allDecks), repository.attempts(), localDay(new Date()), repository.saves());
}
