import type { Curriculum } from '#lib/content/curriculum.ts';
import type { Deck } from '#lib/content/schema.ts';
import { plainText } from '#lib/markdown/render.ts';
import type { Flag } from '#lib/storage/types.ts';

/** A flag as the Flagged questions list shows it: the question, and the path it belongs to. */
export interface FlagEntry {
	flag: Flag;
	/** The question's heading, else its prompt as one line. The question id while its deck has not loaded. */
	title: string;
	/** The path that teaches or tests the question. Null when the curriculum no longer maps it. */
	pathTitle: string | null;
	/** The path's branch, for its hue. */
	branchId: string | null;
}

/** What the lesson summary shows for a question: its own heading, else its prompt on one line. */
export function questionTitle(deck: Deck | undefined, questionId: string): string {
	const question = deck?.questions.find((candidate) => candidate.id === questionId);
	if (!question) return questionId;
	return question.heading ?? plainText(question.prompt, 90);
}

/** The path and branch of a question, from the curriculum's mapping. */
export function pathOfQuestion(curriculum: Curriculum, questionId: string): { pathTitle: string; branchId: string } | null {
	const drill = curriculum.drills.find((candidate) => candidate.questionId === questionId);
	if (!drill) return null;
	for (const branch of curriculum.branches) {
		const path = branch.paths.find((candidate) => candidate.id === drill.pathId);
		if (path) return { pathTitle: path.title, branchId: branch.id };
	}
	return null;
}

/** The learner's flags, newest first, each with its question and path. `decks` holds the decks loaded so far. */
export function flagEntries(flags: readonly Flag[], curriculum: Curriculum, decks: ReadonlyMap<string, Deck>): FlagEntry[] {
	return [...flags]
		.sort((a, b) => (a.at === b.at ? a.id.localeCompare(b.id) : a.at < b.at ? 1 : -1))
		.map((flag) => {
			const path = pathOfQuestion(curriculum, flag.questionId);
			return {
				flag,
				title: questionTitle(decks.get(flag.deckId), flag.questionId),
				pathTitle: path?.pathTitle ?? null,
				branchId: path?.branchId ?? null
			};
		});
}
