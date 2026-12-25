import type { Curriculum, CurriculumCheckpoint, CurriculumDrill, CurriculumPath } from './curriculum.ts';
import { DEFAULT_DEPTH, DEPTHS, visibleAt, type Depth } from './depth.ts';

/**
 * What an exam draws from. Pure and without zod, so the client can judge a sitting with it and the
 * build can record it (`examRecord.ts`).
 */

/** One question an exam can ask, and the kinds in the exam's mix it counts toward. */
export interface ExamItem {
	deckId: string;
	questionId: string;
	covers: readonly string[];
	depth: Depth;
}

/** Everything about an exam that decides whether a sitting passes. */
export interface ExamPool {
	/** The shallowest level that shows the exam. */
	depth: Depth;
	mix: readonly string[];
	items: readonly ExamItem[];
}

/** An exam as it was before a recorded change. */
export interface FormerExamPool extends ExamPool {
	/** The day this version was recorded. Absent for the first one. */
	from?: string;
	/** The day the next version was recorded. */
	until: string;
}

/** Pairs `items` with `ids` in order. Further items join the last id. */
export function pairInOrder<T>(ids: readonly string[], items: readonly T[]): Map<string, T[]> {
	const paired = new Map<string, T[]>(ids.map((id) => [id, []]));
	if (ids.length === 0) return paired;
	const last = ids.length - 1;
	items.forEach((item, index) => {
		paired.get(ids[Math.min(index, last)]!)!.push(item);
	});
	return paired;
}

/**
 * The exam drills each of a path's checkpoints draws from. A drill that names
 * its checkpoint goes there. The rest are paired by list position, so a path
 * with one checkpoint gives it every unnamed exam drill.
 */
export function examDrills(path: CurriculumPath, drills: readonly CurriculumDrill[]): Map<string, CurriculumDrill[]> {
	const exams = drills.filter((drill) => drill.pathId === path.id && drill.disposition === 'exam');
	const paired = pairInOrder(
		path.checkpoints.map((checkpoint) => checkpoint.id),
		exams.filter((drill) => !drill.checkpointId)
	);
	for (const drill of exams) {
		if (drill.checkpointId) paired.get(drill.checkpointId)?.push(drill);
	}
	return paired;
}

/** An exam as the unfiltered curriculum holds it today. Null when no level shows it. */
export function examPool(full: Curriculum, path: CurriculumPath, checkpoint: CurriculumCheckpoint): ExamPool | null {
	const depthOf = new Map(full.branches.flatMap((branch) => branch.paths.flatMap((one) => one.skills.map((skill) => [skill.id, skill.depth] as const))));
	const depth = DEPTHS.find(
		(level) =>
			visibleAt(path.depth, level) &&
			path.skills.some((skill) => visibleAt(skill.depth, level)) &&
			checkpoint.requires.some((id) => visibleAt(depthOf.get(id) ?? DEFAULT_DEPTH, level))
	);
	return depth ? { depth, mix: checkpoint.mix, items: examDrills(path, full.drills).get(checkpoint.id) ?? [] } : null;
}

/** What a sitting draws from at `level`: the items it shows, and the kinds in the mix that they still cover. */
export function poolAt<T extends ExamItem>(items: readonly T[], mix: readonly string[], level: Depth): { items: T[]; mix: string[] } {
	const shown = items.filter((item) => visibleAt(item.depth, level));
	const covered = new Set(shown.flatMap((item) => item.covers));
	return { items: shown, mix: mix.filter((kind) => covered.has(kind)) };
}
