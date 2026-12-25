// Records every exam that changed in content/exams.yaml, so passes already earned are kept.
// Run with `pnpm exams` after any edit to an exam question's mapping or a checkpoint's mix, and commit
// the file with the edit. It refuses when an exam question was deleted or renamed.
import { writeFileSync } from 'node:fs';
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
	const before = load.readExamRecord(file);
	const after = exams.recordExams(load.readCurriculum(folder, `${root}content/decks`), before, days.localDay(new Date()));
	const changed = Object.keys(after).filter((id) => after[id] !== before[id]);
	if (changed.length > 0) writeFileSync(file, exams.examRecordYaml(after));
	console.log(changed.length > 0 ? `Recorded in content/exams.yaml: ${changed.join(', ')}` : 'No exam changed.');
} catch (error) {
	console.error(error instanceof Error ? error.message : error);
	process.exit(1);
}
