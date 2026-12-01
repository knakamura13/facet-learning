import { error } from '@sveltejs/kit';
import { curriculum } from 'virtual:curriculum';
import { curriculumAt } from '$lib/domain/depth';
import { learnerDepth } from '$lib/preferences/store.svelte';
import { decksAtLearnerLevel } from '$lib/review/level';
import { practiceDrills, practiceEntries, type PracticeScope } from '$lib/review/practice';
import { getRepository } from '$lib/storage';
import type { BranchId } from '$lib/ui/branch';
import type { PageLoad } from './$types';

// The draw depends on this device's attempts and is random, so it is chosen in the browser. A
// sitting can mix decks, so this route loads every deck in full.
export const ssr = false;
export const prerender = false;

/**
 * Practice for one path (`?path=<id>`, the finished path sheet's Practice) or one branch
 * (`?branch=<id>`, the branch bar's Practice). A missing or unknown id, or one deeper than the
 * learner's level (#155), is a page that does not exist.
 */
export const load: PageLoad = async ({ url }) => {
	const pathId = url.searchParams.get('path');
	const branchId = url.searchParams.get('branch');
	const scope: PracticeScope | null = pathId ? { kind: 'path', id: pathId } : branchId ? { kind: 'branch', id: branchId } : null;
	if (!scope) error(404, 'Not found');

	const level = learnerDepth();
	const shown = curriculumAt(curriculum, level);
	const bySkill = practiceDrills(shown, scope);
	const branch =
		scope.kind === 'branch'
			? shown.branches.find((candidate) => candidate.id === scope.id)
			: shown.branches.find((candidate) => candidate.paths.some((path) => path.id === scope.id));
	if (!bySkill || !branch) error(404, 'Not found');

	const { decks: allDecks } = await import('virtual:decks');
	const decks = decksAtLearnerLevel(allDecks, level);
	const attempts = getRepository().attempts();
	const entries = practiceEntries(bySkill, decks, attempts);
	if (entries.length === 0) error(404, 'Not found');

	const title = scope.kind === 'branch' ? branch.title : branch.paths.find((path) => path.id === scope.id)!.title;
	return { entries, drawnWith: attempts.length, bySkill, decks, scope, level, title, branch: branch.id as BranchId };
};
