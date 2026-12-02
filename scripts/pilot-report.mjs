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
// The export and the report are personal data, and the repo is public. Keep both under
// `.reference/` (git-ignored): the script refuses to write a report anywhere in the repo that git
// would track. The domain modules import through `$lib`, so they load through Vite's module runner.

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));

/** Whether git would track `path`: inside the repo and not ignored. */
function tracked(path) {
	const inside = relative(root, resolve(path));
	if (inside === '' || inside.startsWith('..')) return false;
	try {
		execFileSync('git', ['check-ignore', '-q', inside], { cwd: root, stdio: 'ignore' });
		return false;
	} catch {
		// 1: not ignored. Anything else (no git, not a repository) gives no answer, so stay safe.
		return true;
	}
}

function fail(message, code = 1) {
	console.error(message);
	process.exit(code);
}

const [input, output] = process.argv.slice(2);
if (!input) fail('Usage: pnpm pilot:report <export.json> [report.md]', 2);
if (output && resolve(output) === resolve(input)) fail('The report would overwrite the export. Name another file.');
if (output && tracked(output)) fail(`${output} is in the repo and not git-ignored. Write the report under .reference/ instead.`);
if (tracked(input)) console.error(`Note: ${input} is in the repo and not git-ignored. Move the export under .reference/ so it is never committed.`);

try {
	const config = { root, configFile: false, logLevel: 'error', resolve: { alias: { $lib: `${root}src/lib` } } };
	const [{ module: report }, { module: content }] = await Promise.all([
		runnerImport('/src/lib/pilot/report.ts', config),
		runnerImport('/src/lib/content/loadCurriculum.ts', config)
	]);
	const exported = report.readExport(JSON.parse(readFileSync(input, 'utf8')));
	const curriculum = content.loadCurriculum(`${root}content/curriculum`, `${root}content/decks`);
	const markdown = report.renderReport(report.pilotReport(curriculum, exported));
	if (output) {
		writeFileSync(output, markdown);
		console.error(`Wrote ${output}`);
	} else process.stdout.write(markdown);
} catch (error) {
	fail(`Could not write the report from ${input}: ${error instanceof Error ? error.message : error}`);
}
