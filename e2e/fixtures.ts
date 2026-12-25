import { test as base } from '@playwright/test';
import { DOUBLE_TAP_MS } from '../src/lib/ui/doubleTap.ts';

export * from '@playwright/test';

/**
 * Runs in the page. The app's answer sounds are real tones, and Playwright can mute Chromium but
 * not WebKit, so nothing may connect to the speakers. Oscillators are still made and started, so a
 * spec can count them.
 */
function silence() {
	if (typeof AudioNode !== 'function') return;
	const connect = AudioNode.prototype.connect as (this: AudioNode, ...args: unknown[]) => AudioNode;
	AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
		return args[0] instanceof AudioDestinationNode ? args[0] : connect.apply(this, args);
	} as typeof AudioNode.prototype.connect;
}

/**
 * Runs in the page. After each screen change a lesson ignores the pointer for `pause` ms, and
 * Playwright then retries a click for up to 700 ms. Only this one timer is cut short.
 */
function skipDoubleTapPause(pause: number) {
	const start = window.setTimeout;
	window.setTimeout = ((run: TimerHandler, delay?: number, ...args: unknown[]) =>
		start(run, delay === pause ? 0 : delay, ...args)) as typeof window.setTimeout;
}

/**
 * Every spec takes its `test` from here, never from '@playwright/test' (mute.spec.ts checks it).
 * The browser itself is patched, so the context of a test's `page` and any context a spec opens
 * with `browser.newContext()` are both silent, and both skip the double-tap pause. A spec that
 * tests the pause keeps it with `test.use({ doubleTapPause: true })`.
 */
export const test = base.extend<object, { doubleTapPause: boolean; muted: void }>({
	doubleTapPause: [false, { scope: 'worker', option: true }],
	muted: [
		async ({ browser, doubleTapPause }, use) => {
			const open = browser.newContext.bind(browser);
			browser.newContext = async (options) => {
				const context = await open(options);
				await context.addInitScript(silence);
				if (!doubleTapPause) await context.addInitScript(skipDoubleTapPause, DOUBLE_TAP_MS);
				return context;
			};
			await use();
			browser.newContext = open;
		},
		{ scope: 'worker', auto: true }
	]
});
