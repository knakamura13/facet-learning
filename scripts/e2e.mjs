// Runs the end-to-end suite, one whole run at a time per machine.
//
//   pnpm test:e2e [playwright test arguments]
//
// Several checkouts, of this and other projects, can start a suite on one computer. Two whole runs at
// once take far longer than one after the other, and tests fail because they run out of time. So a
// whole run waits for its turn. A run limited to some specs or test names starts at once, and so does CI.
//
// The turn is a port: whoever listens on 127.0.0.1:5189 has it, and it is free again when that program
// ends or crashes. Every project in the queue uses the same port. The turn is taken here because
// Playwright starts its web servers before `globalSetup`, so a waiting run would already have built the
// app, or reused the server of the run before it.

import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { constants } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';

const PORT = 5189;
const RETRY_MS = 3000;

/** Options that make a run short, that keep it open for a person, or that run no tests at all. */
const LIMITS = ['-g', '--grep', '--last-failed', '--only-changed', '--test-list', '--list', '--ui', '--debug', '-h', '--help'];
/** Options followed by a value. An argument after one of these is no spec filter. */
const TAKES_VALUE = [
	'--add-reporter', '--browser', '-c', '--config', '--global-timeout', '-G', '--grep-invert', '-j', '--workers', '--last-failed-file',
	'--max-failures', '--output', '--project', '--repeat-each', '--reporter', '--retries', '--run-agents', '--shard', '--shuffle',
	'--test-list-invert', '--timeout', '--trace', '--tsconfig', '--ui-host', '--ui-port', '-u', '--update-snapshots', '--update-source-method'
];

/**
 * A run with no spec filter and no limit. `--project` takes several values, so what follows it is not a filter.
 *
 * @param {string[]} args
 */
function isWholeRun(args) {
	return !args.some((arg, i) => {
		if (arg.startsWith('-')) return LIMITS.includes(arg.split('=')[0]);
		const option = args.slice(0, i).findLast((before) => before.startsWith('-'));
		return !(TAKES_VALUE.includes(args[i - 1]) || option === '--project');
	});
}

/** Resolves once this process holds the port. It keeps it until it exits. */
async function takeTurn() {
	for (let waiting = false; ; waiting = true) {
		const server = createServer().listen(PORT, '127.0.0.1');
		try {
			await once(server, 'listening');
			return;
		} catch (error) {
			if (error.code !== 'EADDRINUSE') throw error;
		}
		if (!waiting) console.log('Another whole end-to-end run is going on. This one starts after it.');
		await sleep(RETRY_MS);
	}
}

const args = process.argv.slice(2);
if (!process.env.CI && isWholeRun(args)) await takeTurn();

const child = spawn('playwright', ['test', ...args], { stdio: 'inherit' });
// Pass a stop on, and stay until Playwright has stopped its servers, so the next run does not start early.
// Ctrl+C reaches Playwright directly as well. It ignores a second SIGINT within a second.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => child.kill(signal));
const [code, signal] = await once(child, 'exit');
process.exit(code ?? 128 + constants.signals[signal]);
