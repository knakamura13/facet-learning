// The pilot report (#9): reads an export of a learner's browser storage and prints, as Markdown,
// each day's answers, each skill's misses and days to mastery, every exam sitting, the most-missed
// questions and open flags.
//
//   pnpm pilot:report <export.json> [report.md]
//
// To export, open the deployed app in a desktop browser signed in to the same account as the phone
// (so its storage holds both devices' answers after a sync), then run this in the devtools console.
// It copies the attempt log, flags and preferences to the clipboard:
//
//   copy(JSON.stringify(Object.fromEntries(['attempts', 'flags', 'preferences'].map((key) => [key, JSON.parse(localStorage.getItem(`facet:v1:${key}`) ?? 'null')]))))
//
// Save it under `.reference/` (git-ignored): the export is personal data and never belongs in the
// repo. The domain modules import through `$lib`, so they load through Vite's module runner.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

const [input, output] = process.argv.slice(2);
if (!input) {
	console.error('Usage: pnpm pilot:report <export.json> [report.md]');
	process.exit(2);
}

const root = fileURLToPath(new URL('..', import.meta.url));
const config = { root, configFile: false, logLevel: 'error', resolve: { alias: { $lib: `${root}src/lib` } } };
const [{ module: report }, { module: content }] = await Promise.all([
	runnerImport('/src/lib/pilot/report.ts', config),
	runnerImport('/src/lib/content/loadCurriculum.ts', config)
]);

let exported;
try {
	exported = report.readExport(JSON.parse(readFileSync(input, 'utf8')));
} catch (error) {
	console.error(`Could not read ${input}: ${error instanceof Error ? error.message : error}`);
	process.exit(1);
}
const curriculum = content.loadCurriculum(`${root}content/curriculum`, `${root}content/decks`);
const markdown = report.renderReport(report.pilotReport(curriculum, exported));
if (output) {
	writeFileSync(output, markdown);
	console.log(`Wrote ${output}`);
} else process.stdout.write(markdown);
