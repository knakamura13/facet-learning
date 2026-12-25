export interface QuestionRef {
	deckId: string;
	questionId: string;
}

/**
 * One answered question, written when the learner moves past it or leaves it. Attempts are
 * immutable events: devices exchange them by id and never edit one.
 */
export interface Attempt extends QuestionRef {
	/** Unique across devices. Syncing the same attempt twice stores it once. */
	id: string;
	/** ISO timestamp of when the answer was marked, or just after a later-dated event it must outrank (`Repository.recordAttempt`). */
	at: string;
	/** The learner's calendar day (`YYYY-MM-DD`) when it happened. Stored so every device groups attempts identically. */
	day: string;
	/** The due drill this fresh example reviewed. */
	reviewOf?: QuestionRef;
	/**
	 * The option picked on a multiple-choice question, or the cell index for a
	 * tap-cell question (`"0"`, `"1"`, …).
	 */
	pickedId: string;
	correct: boolean;
	/**
	 * Only on a wrong multiple-choice answer whose follow-up was checked. A wrong tap has none, nor does a
	 * miss the learner left before checking its follow-up. Every reader treats such a miss as `again`.
	 */
	followUp?: { pickedId: string; correct: boolean };
}

/**
 * What a skip covers: one skill the curriculum marks `skippable` (an approved primer), or a whole
 * path it marks `skippable` (#210).
 */
export interface SkipTarget {
	kind: 'skill' | 'path';
	/** The skill or path id. */
	id: string;
}

/**
 * 'I know this' (#152, #210): the learner skips a primer, or a whole path, without answering. Like an
 * attempt it is an immutable event in the attempt log that devices exchange by id. It counts as done
 * for gating until a later attempt on the same material, which lets the log decide again
 * (`projectCurriculum`). Never read as an answer: the schedule and every statistic ignore it.
 */
export interface Skip {
	/** Unique across devices. Syncing the same skip twice stores it once. */
	id: string;
	/** ISO timestamp. An attempt on the skipped material with a later `at` overrides the skip. */
	at: string;
	skip: SkipTarget;
}

/** One event in the attempt log: an answer or a skip. */
export type LogEntry = Attempt | Skip;

export const isSkip = (entry: LogEntry): entry is Skip => 'skip' in entry;
export const isAnswer = (entry: LogEntry): entry is Attempt => !('skip' in entry);

export type FlagStage = 'question' | 'followUp';

/** A question the learner marked as wrong or confusing. */
export interface Flag {
	/** Deterministic per target, so flagging the same thing again updates the note. */
	id: string;
	/** ISO timestamp of the latest update. The newest copy wins when devices disagree. */
	at: string;
	deckId: string;
	questionId: string;
	stage: FlagStage;
	/** For a follow-up flag: the wrong option whose follow-up this is. */
	optionId?: string;
	note: string;
	/** A tombstone: the flag was deleted. Kept so the deletion reaches other devices. */
	removed?: true;
}

/**
 * A question saved with 'Review later': it joins the next Review session until
 * it is answered there or removed. Answering it in Review, and removing it,
 * both write a tombstone, so either one reaches other devices.
 */
export interface Save extends QuestionRef {
	/** The question's card key (`deck/question`), so saving the same question again updates one record. */
	id: string;
	/** ISO timestamp of the latest change. The newest copy wins when devices disagree. */
	at: string;
	/** A tombstone: answered in Review or removed. */
	removed?: true;
}

export const MAX_NOTE_LENGTH = 1000;
