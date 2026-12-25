import { test as base } from '@playwright/test';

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
 * Every spec takes its `test` from here, never from '@playwright/test' (mute.spec.ts checks it).
 * The browser itself is patched, so the context of a test's `page` and any context a spec opens
 * with `browser.newContext()` are both silent.
 */
export const test = base.extend<object, { muted: void }>({
	muted: [
		async ({ browser }, use) => {
			const open = browser.newContext.bind(browser);
			browser.newContext = async (options) => {
				const context = await open(options);
				await context.addInitScript(silence);
				return context;
			};
			await use();
			browser.newContext = open;
		},
		{ scope: 'worker', auto: true }
	]
});
