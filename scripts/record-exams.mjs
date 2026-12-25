// Records every exam that changed since `main` in content/exams.yaml, so passes already earned are kept.
// Run with `pnpm exams` after any edit to an exam question's mapping or a checkpoint's mix, and commit
// the file with the edit. It refuses when an exam question that `main` has was deleted or renamed.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const config = { root, configFile: false, logLevel: 'error' };

try {
	const [{ module: load }, { module: exams }, { module: days }] = await Promise.all([
		runnerImport('/src/lib/content/loadCurriculum.ts', config),
		runnerImport('/src/lib/content/examRecord.ts', config),
		runnerImport('/src/lib/domain/days.ts', config)
	]);
	const folder = `${root}content/curriculum`;
	const file = load.examsFile(folder);
	const after = exams.examRecordYaml(exams.recordExams(load.readCurriculum(folder, `${root}content/decks`), load.mainExamRecord(root), days.localDay(new Date())));
	const changed = after !== readFileSync(file, 'utf8');
	if (changed) writeFileSync(file, after);
	console.log(changed ? 'Updated content/exams.yaml. Commit it with the edit.' : 'content/exams.yaml is up to date.');
} catch (error) {
	console.error(error instanceof Error ? error.message : error);
	process.exit(1);
}
