import { DAY_PATTERN } from '../domain/days.ts';
import { ContentError } from './contentError.ts';
import type { Curriculum } from './curriculum.ts';
import { DEFAULT_DEPTH, DEPTHS } from './depth.ts';
import { examPool, type ExamPool } from './examPool.ts';
import { z } from './zod.ts';

/**
 * The record of every exam in `content/exams.yaml`: which questions each one draws from and the kinds
 * it requires, with a new version for each change.
 *
 * Passing is derived from the attempt log, so an old sitting has to be measured against the exam as
 * it was on its day. Without the record, any edit to an exam could take away a pass already earned:
 * retiring or moving a question, a larger pool, a new kind in a mix, or a kind taken off a question.
 * `checkpointPassed` (depth.ts) reads it.
 */

const version = z
	.object({
		/** The day this version was recorded. The first version has none. */
		from: z.string().regex(DAY_PATTERN).optional(),
		depth: z.enum(DEPTHS).default(DEFAULT_DEPTH),
		mix: z.array(z.string()).default([]),
		items: z.array(z.object({ deck: z.string(), id: z.string(), covers: z.array(z.string()).default([]), depth: z.enum(DEPTHS).default(DEFAULT_DEPTH) }).strict())
	})
	.strict();

/** Each checkpoint's versions, oldest first. */
export const examRecordSchema = z.record(
	z.string(),
	z
		.array(version)
		.min(1)
		.refine((versions) => versions.every((one, index) => (index === 0 ? !one.from : one.from !== undefined && one.from >= (versions[index - 1]!.from ?? ''))), 'versions need rising from days, with none on the first')
);

export type ExamRecord = z.infer<typeof examRecordSchema>;
type Version = ExamRecord[string][number];

const COMMAND = 'pnpm exams';

/** What decides a pass, in a fixed order, so moving a line in the curriculum is no change. */
function versionOf(pool: ExamPool): Version {
	return {
		depth: pool.depth,
		mix: [...pool.mix].sort(),
		items: pool.items
			.map((item) => ({ deck: item.deckId, id: item.questionId, covers: item.covers.filter((kind) => pool.mix.includes(kind)).sort(), depth: item.depth }))
			.sort((a, b) => (a.id < b.id ? -1 : 1))
	};
}

const poolOf = (one: Version): ExamPool => ({
	depth: one.depth,
	mix: one.mix,
	items: one.items.map((item) => ({ deckId: item.deck, questionId: item.id, covers: item.covers, depth: item.depth }))
});

/** Every exam as it is today. One with no question is left out unless the record holds it, so losing its last question is a change too. */
function currentVersions(curriculum: Curriculum, record: ExamRecord): Map<string, Version> {
	const current = new Map<string, Version>();
	for (const path of curriculum.branches.flatMap((branch) => branch.paths)) {
		for (const checkpoint of path.checkpoints) {
			const pool = examPool(curriculum, path, checkpoint);
			if (pool && (pool.items.length > 0 || Object.hasOwn(record, checkpoint.id))) current.set(checkpoint.id, versionOf(pool));
		}
	}
	return current;
}

const same = (version: Version | undefined, pool: Version) => version !== undefined && JSON.stringify({ ...version, from: undefined }) === JSON.stringify({ ...pool, from: undefined });

/** Throws when a recorded exam question or checkpoint is gone, or a question went back to teaching. */
function assertKept(curriculum: Curriculum, record: ExamRecord): void {
	const drills = new Map(curriculum.drills.map((drill) => [drill.questionId, drill]));
	const checkpoints = new Set(curriculum.branches.flatMap((branch) => branch.paths.flatMap((path) => path.checkpoints.map((checkpoint) => checkpoint.id))));
	for (const [checkpointId, versions] of Object.entries(record)) {
		if (!checkpoints.has(checkpointId)) {
			throw new ContentError(`checkpoint "${checkpointId}" is in content/exams.yaml but no longer on the tree. If it never reached main, run \`${COMMAND}\`. If it did, keep its id: a pass belongs to it`);
		}
		for (const { id } of versions.flatMap((one) => one.items)) {
			const drill = drills.get(id);
			if (!drill) {
				throw new ContentError(`exam question "${id}" is in content/exams.yaml but no longer in content/decks. If it never reached main, run \`${COMMAND}\`. If it did, keep it under its id and set its mapping to retire`);
			}
			if (drill.disposition !== 'exam' && drill.disposition !== 'retire') {
				throw new ContentError(`exam question "${id}" is mapped as ${drill.disposition}. An exam question can only be retired: write the teaching drill under a new id. If it never reached main as an exam question, run \`${COMMAND}\``);
			}
		}
	}
}

/** `record`, as `main` has it, with a new version for every exam that changed since its last one. Never drops anything. */
export function recordExams(curriculum: Curriculum, record: ExamRecord, today: string): ExamRecord {
	assertKept(curriculum, record);
	const next: ExamRecord = { ...record };
	for (const [id, pool] of currentVersions(curriculum, record)) {
		const held = record[id];
		if (!same(held?.at(-1), pool)) next[id] = held ? [...held, { from: today, ...pool }] : [pool];
	}
	return next;
}

/** The curriculum with each changed exam's former versions, once the record is up to date with it. */
export function withExamRecord(curriculum: Curriculum, record: ExamRecord): Curriculum {
	assertKept(curriculum, record);
	for (const [id, pool] of currentVersions(curriculum, record)) {
		if (!same(record[id]?.at(-1), pool)) {
			throw new ContentError(`the exam "${id}" is not as content/exams.yaml has it. Run \`${COMMAND}\` and commit the file, so passes already earned are kept`);
		}
	}
	return {
		...curriculum,
		branches: curriculum.branches.map((branch) => ({
			...branch,
			paths: branch.paths.map((path) => ({
				...path,
				checkpoints: path.checkpoints.map((checkpoint) => {
					const versions = record[checkpoint.id] ?? [];
					if (versions.length < 2) return checkpoint;
					return {
						...checkpoint,
						since: versions.at(-1)!.from!,
						former: versions.slice(0, -1).map((one, index) => ({ ...poolOf(one), ...(one.from ? { from: one.from } : {}), until: versions[index + 1]!.from! }))
					};
				})
			}))
		}))
	};
}

/** The record as YAML, one question a line so a change reads as one in a diff. */
export function examRecordYaml(record: ExamRecord): string {
	const list = (ids: readonly string[]) => `[${ids.join(', ')}]`;
	const deep = (depth: string) => (depth === DEFAULT_DEPTH ? '' : `, depth: ${depth}`);
	const lines = [
		`# What every exam draws from, with a version for each change. Written by \`${COMMAND}\`: never edit it by hand.`,
		'# It keeps passes already earned. See "Changing an exam" in content/README.md.'
	];
	for (const id of Object.keys(record).sort()) {
		lines.push(`${id}:`);
		for (const one of record[id]!) {
			const fields = [
				...(one.from ? [`from: ${one.from}`] : []),
				...(one.depth === DEFAULT_DEPTH ? [] : [`depth: ${one.depth}`]),
				...(one.mix.length > 0 ? [`mix: ${list(one.mix)}`] : []),
				// A key with nothing under it reads back as null.
				one.items.length > 0 ? 'items:' : 'items: []'
			];
			fields.forEach((field, index) => lines.push(`${index === 0 ? '  - ' : '    '}${field}`));
			for (const item of one.items) lines.push(`      - { deck: ${item.deck}, id: ${item.id}${item.covers.length > 0 ? `, covers: ${list(item.covers)}` : ''}${deep(item.depth)} }`);
		}
	}
	return `${lines.join('\n')}\n`;
}
