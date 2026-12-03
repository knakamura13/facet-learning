import { DEPTHS, type Depth } from '#lib/content/depth.ts';

/** What each level is called on the Depth row and sheet (lesson decisions log, 2026-11-26). */
const COPY: Record<Depth, { title: string; description: string }> = {
	interview: { title: 'Interview', description: 'What coding interviews ask' },
	deep: { title: 'Deeper fundamentals', description: 'Adds algorithms-course topics' }
};

/** The choices in the order of `DEPTHS`, shallowest first, so a new level lands where it belongs. */
export const DEPTH_LEVELS: readonly { id: Depth; title: string; description: string }[] = DEPTHS.map((id) => ({ id, ...COPY[id] }));

export function depthTitle(level: Depth): string {
	return COPY[level].title;
}
