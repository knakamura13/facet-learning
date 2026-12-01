import { error, redirect } from '@sveltejs/kit';
import { curriculum } from 'virtual:curriculum';
import type { LessonEntry } from '$lib/domain/lesson';
import { localDay } from '$lib/domain/days';
import { EXAM_SIZE, begunToday, drawExam } from '$lib/domain/exam';
import type { BranchId } from '$lib/ui/branch';
import { curriculumAt } from '$lib/domain/depth';
import { examDrills, projectCurriculum } from '$lib/domain/mastery';
import { cardKey } from '$lib/domain/srs';
import { learnerDepth } from '$lib/preferences/store.svelte';
import { getRepository } from '$lib/storage';
import { lockedPaths } from '$lib/ui/resultTree';
import type { PageLoad } from './$types';

// Whether the exam is open depends on this device's attempts, and the items are
// drawn at random, so the sitting is chosen in the browser.
export const ssr = false;
export const prerender = false;

export const load: PageLoad = async ({ params }) => {
	const branch = curriculum.branches.find((item) => item.paths.some((one) => one.checkpoints.some((cp) => cp.id === params.checkpointId)));
	const path = branch?.paths.find((item) => item.checkpoints.some((cp) => cp.id === params.checkpointId));
	const checkpoint = path?.checkpoints.find((item) => item.id === params.checkpointId);
	if (!branch || !path || !checkpoint) error(404, 'Checkpoint not found');

	// The pool and mix are the ones the learner's depth level shows (#155). A checkpoint that level
	// hides goes back to the tree, as a locked one does.
	const level = learnerDepth();
	const shown = curriculumAt(curriculum, level);
	const shownPath = shown.branches.flatMap((branch) => branch.paths).find((item) => item.id === path.id);
	const shownCheckpoint = shownPath?.checkpoints.find((item) => item.id === checkpoint.id);
	if (!shownPath || !shownCheckpoint) redirect(307, '/tree');

	const repository = getRepository();
	const attempts = repository.attempts();
	const tree = projectCurriculum(curriculum, repository.log(), level);
	const view = tree.branches
		.flatMap((branch) => branch.paths)
		.flatMap((item) => item.checkpoints)
		.find((item) => item.id === checkpoint.id);
	const pool = examDrills(shownPath, shown.drills).get(checkpoint.id) ?? [];
	if (view?.state === 'locked' || pool.length === 0) redirect(307, '/tree');
	// A sitting begun today is the day's sitting, finished or left partway: a fresh one would mix with
	// it, so the tree's path sheet says when to retake.
	if (begunToday(pool, attempts, localDay(new Date()))) redirect(307, '/tree');

	const { decks } = await import('virtual:decks');
	const questions = new Map(
		decks.flatMap((deck) =>
			deck.questions.map((question): [string, LessonEntry] => [
				cardKey(deck.id, question.id),
				{ deckId: deck.id, heading: deck.heading, question }
			])
		)
	);
	// The sitting is fixed when the page loads, so retrying replays the same items.
	const entries = drawExam(pool, shownCheckpoint.mix, EXAM_SIZE, Math.random).map((drill) => questions.get(cardKey(drill.deckId, drill.questionId))!);
	return {
		title: checkpoint.title,
		checkpointId: checkpoint.id,
		pathId: path.id,
		/** The paths locked before the sitting: a pass opens some of them (#220). */
		locked: lockedPaths(tree),
		branch: branch.id as BranchId,
		entries,
		pool,
		mix: shownCheckpoint.mix,
		/** Skill titles by id, to name the skill each miss tests. */
		skillTitles: Object.fromEntries(path.skills.map((skill) => [skill.id, skill.title]))
	};
};
