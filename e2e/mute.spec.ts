import { readdirSync, readFileSync } from 'node:fs';
import { expect, test, type Page } from './fixtures';

/** Renders a tone the way the app plays one, into memory, and returns its loudest sample. */
const loudest = (page: Page) =>
	page.evaluate(async () => {
		const offline = new OfflineAudioContext(1, 4410, 44100);
		const oscillator = offline.createOscillator();
		const gain = offline.createGain();
		oscillator.connect(gain);
		gain.connect(offline.destination);
		oscillator.start();
		const samples = (await offline.startRendering()).getChannelData(0);
		return samples.reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0);
	});

test('no tone reaches the speakers, in the page of a test or in a context a spec opens', async ({ page, browser }) => {
	await page.goto('/settings');
	expect(await loudest(page)).toBe(0);

	const other = await browser.newContext();
	expect(await loudest(await other.newPage())).toBe(0);
	await other.close();
});

test('every spec takes its test from the muted fixtures', () => {
	const loud = readdirSync('e2e').filter(
		(file) => file.endsWith('.spec.ts') && /import (?!type )[^;]*from '@playwright\/test'/.test(readFileSync(`e2e/${file}`, 'utf8'))
	);
	expect(loud).toEqual([]);
});
