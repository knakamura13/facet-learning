import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { parse } from 'yaml';
import { branchSchema, compileCurriculum, type Curriculum } from './curriculum.ts';
import { ContentError } from './contentError.ts';
import { examRecordSchema, withExamRecord, type ExamRecord } from './examRecord.ts';
import { loadDecks } from './loadDecks.ts';
import { formatIssues, isChoiceQuestion } from './schema.ts';

/** Node-only. Reads, parses, and validates the curriculum at build and test time. */

export function curriculumFiles(dir: string): string[] {
	return readdirSync(dir)
		.filter((name) => /\.ya?ml$/.test(name))
		.sort()
		.map((name) => join(dir, name));
}

/** The exam record sits beside the curriculum folder, not in it, since every file in there is a branch. */
export const examsFile = (curriculumDir: string) => join(dirname(curriculumDir), 'exams.yaml');

export function readExamRecord(file: string, read = () => readFileSync(file, 'utf8')): ExamRecord {
	let raw: unknown;
	try {
		raw = parse(read());
	} catch (error) {
		throw new ContentError(`${file}: ${(error as Error).message}`);
	}
	const result = examRecordSchema.safeParse(raw ?? {});
	if (!result.success) throw new ContentError(formatIssues(file, result.error.issues));
	return result.data;
}

/**
 * The exam record as this branch got it from `main`, which `pnpm exams` builds on. A branch then adds
 * at most one version per exam, however often it runs. A draft recorded along the way would otherwise
 * judge real sittings, although no learner could sit it.
 */
export function mainExamRecord(root: string): ExamRecord {
	const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
	// While a merge waits for its commit, what it brings in counts too.
	const merging = existsSync(resolve(root, git('rev-parse', '--git-path', 'MERGE_HEAD')));
	const base = git('merge-base', 'origin/main', 'HEAD', ...(merging ? ['MERGE_HEAD'] : []));
	const file = 'content/exams.yaml';
	if (!git('ls-tree', '--name-only', base, '--', file)) return {};
	return readExamRecord(file, () => git('show', `${base}:${file}`));
}

/** The curriculum, checked against the exam record. */
export function loadCurriculum(curriculumDir: string, decksDir: string): Curriculum {
	const curriculum = readCurriculum(curriculumDir, decksDir);
	return withExamRecord(curriculum, readExamRecord(examsFile(curriculumDir)));
}

/** The curriculum files alone, for `scripts/record-exams.mjs`. Everything else uses `loadCurriculum`. */
export function readCurriculum(curriculumDir: string, decksDir: string): Curriculum {
	const files = curriculumFiles(curriculumDir);
	if (files.length === 0) throw new ContentError(`${curriculumDir}: no curriculum files`);
	const branches = files.map((file) => {
		let raw: unknown;
		try {
			raw = parse(readFileSync(file, 'utf8'));
		} catch (error) {
			throw new ContentError(`${file}: invalid YAML: ${(error as Error).message}`);
		}
		const result = branchSchema.safeParse(raw);
		if (!result.success) {
			const issue = result.error.issues[0];
			const where = issue && issue.path.length > 0 ? issue.path.join('.') : '(root)';
			throw new ContentError(`${file}: ${where}: ${issue?.message ?? 'invalid curriculum file'}`);
		}
		const stem = basename(file, extname(file));
		if (result.data.id !== stem) {
			throw new ContentError(`${file}: branch id "${result.data.id}" must match the file name "${stem}"`);
		}
		return result.data;
	});

	const questions = loadDecks(decksDir).flatMap((deck) =>
		deck.questions.map((question) => ({
			deckId: deck.id,
			questionId: question.id,
			followUpIds: isChoiceQuestion(question) ? Object.keys(question.followUps) : []
		}))
	);
	return compileCurriculum(branches, questions);
}
