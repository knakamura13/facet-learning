import { redirect } from '@sveltejs/kit';
import { localDay } from '#lib/domain/days.ts';
import { curriculum } from 'virtual:curriculum';
import { curriculumAt } from '#lib/domain/depth.ts';
import { teachingBySkill } from '#lib/domain/mastery.ts';
import { cardKey } from '#lib/domain/srs.ts';
import { learnerDepth } from '#lib/preferences/store.svelte.ts';
import { decksAtLearnerLevel } from '#lib/review/level.ts';
import { reviewStatus } from '#lib/review/queue.ts';
import { getRepository } from '#lib/storage/index.ts';
import { firstSyncOrTimeout } from '#lib/sync/store.svelte.ts';
import type { PageLoad } from './$types';

// Which questions are due depends on this device's attempts and today's date,
// so the sitting is chosen in the browser. A sitting can mix decks, so this
// route loads every deck in full.
export const ssr = false;
export const prerender = false;

export const load: PageLoad = async ({ url }) => {
	// The sitting is fixed once planned, so a cold load waits for this page load's first sync:
	// answers and saves made on another device arrive with it. It settles at once when signed out,
	// after a failed sync, and after a few seconds on a connection that hangs.
	const [{ decks: allDecks }] = await Promise.all([import('virtual:decks'), firstSyncOrTimeout()]);
	// Only what the learner's level shows (#155): a deeper question is never due here, and a
	// deeper drill is never offered as a fresh variant.
	const level = learnerDepth();
	const decks = decksAtLearnerLevel(allDecks, level);
	const shown = curriculumAt(curriculum, level);
	// `?skill=<id>` limits the sitting to what is due on one skill (#207). A missed question is
	// always due, so a skill's Review works on the day of the miss. An unknown skill, or one deeper than the level, is ignored.
	const skill = url.searchParams.get('skill');
	const bySkill = new Map(
		shown.branches.flatMap((branch) => branch.paths.flatMap((path) => [...teachingBySkill(path, shown.drills)]))
	);
	const drills = (skill && bySkill.get(skill)) || [];
	const only = drills.length > 0 ? new Set(drills.map((drill) => cardKey(drill.deckId, drill.questionId))) : undefined;
	const repository = getRepository();
	const { entries } = reviewStatus(decks, repository.attempts(), localDay(new Date()), {
		only,
		bySkill,
		saved: repository.saves()
	});
	if (entries.length === 0) redirect(307, '/');
	return { entries };
};
