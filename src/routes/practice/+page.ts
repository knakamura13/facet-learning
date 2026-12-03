import { error } from '@sveltejs/kit';
import { curriculum } from 'virtual:curriculum';
import { learnerDepth } from '#lib/preferences/store.svelte.ts';
import { decksAtLearnerLevel } from '#lib/review/level.ts';
import { practiceEntries, practiceSession, type PracticeScope } from '#lib/review/practice.ts';
import { getRepository } from '#lib/storage/index.ts';
import type { BranchId } from '#lib/ui/branch.ts';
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
	const session = practiceSession(curriculum, scope, level);
	if (!session) error(404, 'Not found');

	const { decks: allDecks } = await import('virtual:decks');
	const decks = decksAtLearnerLevel(allDecks, level);
	const attempts = getRepository().attempts();
	const entries = practiceEntries(session.bySkill, decks, attempts);
	if (entries.length === 0) error(404, 'Not found');

	return { entries, drawnWith: attempts.length, bySkill: session.bySkill, decks, scope, level, title: session.title, branch: session.branchId as BranchId };
};
