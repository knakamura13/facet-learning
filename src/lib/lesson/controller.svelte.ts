import { isChoiceQuestion, isDragPointersQuestion } from '#lib/content/schema.ts';
import {
	advance,
	check,
	isFinished,
	isPristine,
	select,
	summarize,
	unrecorded,
	view,
	type Completed,
	type LessonState
} from '#lib/domain/lesson.ts';
import { movePointer } from '#lib/domain/drag.ts';
import type { Rng } from '#lib/domain/shuffle.ts';
import { plainText } from '#lib/markdown/render.ts';
import { getRepository, type Flag } from '#lib/storage/index.ts';
import { account, syncSoon } from '#lib/sync/store.svelte.ts';

/** Where a lesson's questions come from: one deck, or today's review across decks. */
export interface LessonSource {
	create(rng: Rng): LessonState;
	/**
	 * Whether a plan made now would differ from the last one, because answers arrived since. The
	 * lesson screen asks once, after the first sync, and plans again if the learner has not started.
	 */
	outdated?(): boolean;
	/** A Review session: answering a question saved with 'Review later' clears the save. */
	clearsSaves?: boolean;
}

/**
 * Wraps the pure lesson state machine in Svelte state and writes the side
 * effects the machine does not own: attempts, flags and Review-later saves go
 * to browser storage, and a signed-in device then syncs them.
 */
export function createLessonController(source: LessonSource, rng: Rng = Math.random) {
	let state = $state.raw<LessonState>(source.create(rng));
	let sessionFlags = $state.raw<Flag[]>([]);
	/** Bumps on every save or removal here, so `saved` reads storage again. */
	let saves = $state(0);

	/** The place in the plan of the last answer saved, so one answer is never saved twice. */
	let recordedAt: number | null = null;
	/** When the question's answer was marked. It is saved with this time, however late its follow-up or Continue comes. */
	let markedAt = new Date();

	const screen = $derived(view(state));
	const finished = $derived(isFinished(state));
	const summary = $derived(isFinished(state) ? summarize(state) : null);

	function flagTarget() {
		const planned = state.plan[state.cursor];
		if (!planned) return null;
		const optionId = state.stage === 'followUp' ? (state.mainPick ?? undefined) : undefined;
		return { deckId: planned.deckId, questionId: planned.question.id, stage: state.stage, optionId };
	}

	function savedFlag() {
		const target = flagTarget();
		if (!target) return undefined;
		// Read again after a flag saved here, or a sync that brought a new, changed or removed flag.
		void sessionFlags;
		void account.version;
		return getRepository()
			.flags()
			.find(
				(flag) =>
					flag.deckId === target.deckId &&
					flag.questionId === target.questionId &&
					flag.stage === target.stage &&
					flag.optionId === target.optionId
			);
	}

	/** The question on screen, whichever stage of it. */
	function question() {
		const planned = state.plan[state.cursor];
		return planned ? { deckId: planned.deckId, questionId: planned.question.id } : null;
	}

	// Read again after a save or removal here, a sync, or a move to another question.
	const saved = $derived.by(() => {
		void saves;
		void account.version;
		const ref = question();
		return ref !== null && getRepository().saves().some((save) => save.deckId === ref.deckId && save.questionId === ref.questionId);
	});

	/** Takes the state after a pick or a check, and notes the time when that marked the question's answer. */
	function answer(next: LessonState) {
		if (next.checked && !state.checked && state.stage === 'question') markedAt = new Date();
		state = next;
	}

	function record(answered: Completed, at: number) {
		if (recordedAt === at) return;
		recordedAt = at;
		const repository = getRepository();
		repository.recordAttempt(answered, markedAt);
		if (source.clearsSaves && repository.unsave(answered)) saves += 1;
		syncSoon();
	}

	return {
		get screen() {
			return screen;
		},
		get finished() {
			return finished;
		},
		get summary() {
			return summary;
		},
		get pristine() {
			return isPristine(state);
		},
		get selectedId() {
			return state.selected;
		},
		/** The planned questions in order, one per progress segment. */
		get cards() {
			return state.plan.map((planned) => ({ deckId: planned.deckId, questionId: planned.question.id }));
		},
		/** Changes whenever the learner reaches a new question or follow-up, or a trace's next step. */
		get stepKey() {
			return `${state.cursor}:${state.stage}:${state.picks.length}`;
		},
		/** Like `stepKey`, but a trace's steps share it: they stack on one screen. */
		get questionKey() {
			return `${state.cursor}:${state.stage}`;
		},
		/** A human label for what a flag on the current screen would refer to. */
		get flagLabel() {
			const planned = state.plan[state.cursor];
			if (!planned || state.stage === 'question' || !isChoiceQuestion(planned.question)) return 'The main question';
			const picked = planned.question.options.find((option) => option.id === state.mainPick);
			return `The follow-up shown after picking "${plainText(picked?.text ?? 'an option')}"`;
		},
		/** Whether the current screen was flagged before, here or on another device. */
		get flagged() {
			return savedFlag() !== undefined;
		},
		/** The saved note when the current screen was flagged before. */
		get flagNote() {
			return savedFlag()?.note ?? '';
		},
		/** Whether the question on screen is saved for Review. */
		get saved() {
			return saved;
		},
		/** 'Review later': the question joins the next Review session. */
		saveForReview() {
			const ref = question();
			if (!ref) return;
			getRepository().save(ref);
			saves += 1;
			syncSoon();
		},
		/** 'Remove from Review'. */
		removeFromReview() {
			const ref = question();
			if (!ref || !getRepository().unsave(ref)) return;
			saves += 1;
			syncSoon();
		},
		/** `atOnce`: whether this pick is also the answer (Check on tap, or a format that always answers on tap). */
		select(optionId: string, atOnce: boolean) {
			answer(select(state, optionId, atOnce));
		},
		/** Moves one pointer of a drag question. The answer is every pointer's cell, checked on Check. */
		place(name: string, at: number) {
			const question = state.plan[state.cursor]?.question;
			if (!question || !isDragPointersQuestion(question)) return;
			const pick = movePointer(question, state.selected, name, at);
			if (pick !== null) state = select(state, pick);
		},
		check() {
			answer(check(state));
		},
		advance() {
			const { completed, cursor } = state;
			state = advance(state);
			if (state.completed.length > completed.length) record(state.completed.at(-1)!, cursor);
		},
		/**
		 * The learner is leaving: saves an answer already marked on screen. The lesson can still go on
		 * afterwards, since the browser may bring a left page back; Continue then does not save it again.
		 */
		leave() {
			const answered = unrecorded(state);
			if (answered) record(answered, state.cursor);
		},
		restart() {
			state = source.create(rng);
			recordedAt = null;
			sessionFlags = [];
		},
		flag(note: string): Flag | null {
			const target = flagTarget();
			if (!target) return null;
			const saved = getRepository().upsertFlag({
				deckId: target.deckId,
				questionId: target.questionId,
				stage: target.stage,
				optionId: target.optionId,
				note
			});
			sessionFlags = [...sessionFlags.filter((flag) => flag.id !== saved.id), saved];
			syncSoon();
			return saved;
		}
	};
}

export type LessonController = ReturnType<typeof createLessonController>;
