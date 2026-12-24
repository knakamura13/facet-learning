/*
 * Plays index.html from the first step to the last and exits 1 on a failure.
 *
 *   node docs/prototypes/lesson-full/check.mjs [--only chromium|webkit]
 *
 * right    every step right the first time, by touch, 390x844
 * wrong    a mistake at every step, then the right answer, by mouse, 1280x800
 * keys     every step right, by keyboard alone, 1280x800 (Chromium only: WebKit skips buttons on Tab)
 *
 * The right moves are worked out here from the lists, never read from the page.
 */
import { chromium, webkit } from '@playwright/test';

const url = new URL('index.html', import.meta.url).href;
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null;
const WORK = [24, 27, 30, 32, 34, 36, 41, 46], HOME = [19, 24, 27, 34, 39, 42, 50, 53, 56];
const SEVEN = [43, 51, 67, 79, 86, 97, 103], TEN = [36, 42, 45, 61, 70, 75, 79, 85, 95, 98];
const LINE = { l: 7, r: 5, found: 9 };

function pairMoves(v, target) {
	const out = []; let l = 0, r = v.length - 1;
	for (;;) { const sum = v[l] + v[r]; if (sum === target) return [...out, 'found']; if (sum < target) { out.push('l'); l++; } else { out.push('r'); r--; } }
}
function cabinMoves(w, limit) {
	const out = []; let l = 0, r = w.length - 1;
	while (l < r) { if (w[l] + w[r] <= limit) { out.push('both'); l++; } else out.push('r'); r--; }
	return out;
}

const failures = [], notes = [];
const expect = (who, what, pass, detail = '') => { if (!pass) failures.push(`${who}: ${what} ${detail}`); };

async function play(browser, name, mode) {
	const who = `${name} ${mode}`, slip = mode === 'wrong', phone = mode === 'right';
	const context = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 }, hasTouch: phone });
	await context.addInitScript(() => { delete window.AudioContext; delete window.webkitAudioContext; });
	const page = await context.newPage(); page.setDefaultTimeout(5000);
	page.on('pageerror', (e) => failures.push(`${who}: page error ${e.message}`));
	page.on('console', (m) => m.type() === 'error' && failures.push(`${who}: console ${m.text()}`));
	page.on('request', (r) => { if (!/^(file|data):/.test(r.url())) failures.push(`${who}: asked for ${r.url()}`); });
	await page.goto(url);

	/** Taps, clicks, or walks there with Tab and presses Enter. */
	async function hit(selector) {
		if (mode !== 'keys') return phone ? page.tap(selector) : page.click(selector);
		for (let i = 0; i < 60; i++) {
			if (await page.evaluate((s) => document.activeElement === document.querySelector(s), selector)) return page.keyboard.press('Enter');
			await page.keyboard.press('Tab');
		}
		throw new Error('Tab never reaches ' + selector);
	}
	const on = (id) => page.waitForFunction((x) => location.hash === '#' + x, id);
	const text = (selector) => page.locator(selector).innerText();
	const go = () => (mode === 'keys' ? page.keyboard.press('Enter') : hit('.dock .acts .go'));
	const slips = async (n, where) => expect(who, `${where} counts ${n}`, (await page.locator('.slips').innerText().catch(() => '')).startsWith(String(n)));
	const move = (id) => (mode === 'keys' ? page.keyboard.press({ l: 'ArrowRight', r: page.url().includes('cabins') ? 'r' : 'ArrowLeft', found: 'f', both: 'b' }[id]) : hit(`[data-move="${id}"]`));
	const words = async (id) => { if (phone) notes.push([id, await page.evaluate(() => [...document.querySelectorAll('main h1, main .lead, .dock .say')].map((n) => n.innerText).join(' ').split(/\s+/).filter((w) => /[a-z0-9]/i.test(w)).length)]); };
	const fits = async (id) => expect(who, `${id} has no sideways scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.getElementById('main').scrollWidth <= document.getElementById('main').clientWidth));

	async function walk(id, moves, wrongs) {
		await on(id); await words(id); await fits(id);
		let n = 0;
		for (const right of moves) {
			if (slip) {
				const before = await page.locator('main .board').evaluate((b) => [...b.querySelectorAll('.mark')].map((m) => m.style.getPropertyValue('--at')).join());
				const other = wrongs.filter((m) => m !== right)[n % (wrongs.length - 1)];
				await move(other); n++;
				await page.waitForSelector('.board.bad'); expect(who, `${id} says why ${other} is wrong`, (await text('.say.slip')).length > 20); await slips(n, id);
				await page.waitForFunction(() => !document.querySelector('.board.bad'), null, { timeout: 2500 });
				const after = await page.locator('main .board').evaluate((b) => [...b.querySelectorAll('.mark')].map((m) => m.style.getPropertyValue('--at')).join());
				expect(who, `${id} plays the wrong move back`, before === after, `${before} ${after}`);
			}
			await move(right);
		}
		await page.waitForSelector('.dock .end'); expect(who, `${id} is solved`, (await text('.dock .end strong')).startsWith('Solved'));
		await hit('.acts .quiet'); await page.waitForSelector('dialog[open]'); mode === 'keys' ? await page.keyboard.press('Escape') : await hit('#sheet .go');
		await page.waitForSelector('dialog[open]', { state: 'detached' }).catch(() => failures.push(`${who}: the sheet stays open`));
		await fits(id); mode === 'keys' ? await hit('.dock .acts .go') : await go();
	}
	async function answer(id, right, wrongs) {
		await on(id); await fits(id);
		const choose = (i) => (mode === 'keys' ? page.keyboard.press('abcd'[i]) : hit(`.opt >> nth=${i}`));
		if (slip) for (const i of wrongs) { await choose(i); await go(); expect(who, `${id} answers option ${i}`, (await text('.why-not.bad')).endsWith('?')); await go(); expect(who, `${id} strikes option ${i}`, await page.locator('.opt.gone-out').count() === wrongs.indexOf(i) + 1); }
		await choose(right); await go(); await page.waitForSelector('.opt.right'); await go();
	}
	const nth = (selector, i) => (mode === 'keys' ? `${selector}[data-i="${i}"]` : `${selector} >> nth=${i}`);
	const number = (selector) => page.evaluate((s) => document.querySelectorAll(s).forEach((n, i) => { n.dataset.i = i; }), selector);

	await on('drive-story'); await go();
	await on('drive-hand'); await words('drive-hand'); await number('.tile');
	if (slip) { await hit(nth('.tile', 0)); await hit(nth('.tile', 7)); expect(who, 'a miss marks both tiles', await page.locator('.tile.miss').count() === 2); }
	await hit(nth('.tile', WORK.indexOf(30))); await hit(nth('.tile', WORK.indexOf(34)));
	expect(who, 'by hand compares with all pairs', /28 pairs/.test(await text('.dock .end'))); await go();
	await walk('drive-guided', pairMoves(WORK, 64), ['l', 'found', 'r']);
	await answer('drive-why', 1, [0, 3]);
	await walk('drive-turn', pairMoves(HOME, 76), ['l', 'found', 'r']);
	await on('cabins-story'); await go();
	await walk('cabins-guided', cabinMoves(SEVEN, 140), ['both', 'r']);
	await answer('cabins-why', 2, [0, 3]);
	await walk('cabins-solo', cabinMoves(TEN, 135), ['both', 'r']);
	await on('code-story'); await go();

	await on('code-run'); await words('code-run'); await fits('code-run'); await number('.ln');
	if (slip) { await hit(nth('.ln', 2)); expect(who, 'an automatic line says so', /by itself/.test(await text('.say'))); }
	let n = 0;
	for (const id of pairMoves(WORK, 64)) {
		if (slip) { const other = ['l', 'r', 'found'].filter((x) => x !== id)[n++ % 2]; await hit(nth('.ln', LINE[other])); expect(who, 'a wrong line gets its reason', (await text('.say.slip')).length > 20); await slips(n, 'code-run'); }
		await hit(nth('.ln', LINE[id]));
	}
	expect(who, 'the code returns (2, 4)', (await text('.dock .end')).includes('(2, 4)')); await go();

	await on('code-fill'); await words('code-fill'); await fits('code-fill'); await number('.piece');
	const pieces = await page.locator('.piece').allInnerTexts(), put = (p) => hit(nth('.piece', pieces.indexOf(p)));
	if (slip) { await put('l < r'); await put('pair > limit'); await go(); expect(who, 'both wrong pieces get a reason', await page.locator('.end.bad li').count() === 2); await go(); expect(who, 'wrong pieces go back', await page.locator('.gapbox.full').count() === 0); }
	if (phone) { // by drag
		const a = await page.locator(nth('.piece', pieces.indexOf('l <= r'))).boundingBox(), z = await page.locator('[data-gap="loop"]').boundingBox();
		await page.mouse.move(a.x + 20, a.y + 20); await page.mouse.down(); await page.mouse.move(z.x + 40, z.y + 30, { steps: 6 }); await page.mouse.move(z.x + 30, z.y + 12); await page.mouse.up();
		expect(who, 'a drag puts the piece in the gap', (await text('[data-gap="loop"]')).trim() === 'l <= r');
	} else await put('l <= r');
	await put('pair <= limit'); await go(); expect(who, 'the filled code is right', await page.locator('.gapbox.right').count() === 2); await go();

	await on('clues'); await words('clues'); await fits('clues'); await number('.bitt');
	const bits = await page.locator('.bitt').allInnerTexts(), at = (s) => bits.findIndex((b) => b.startsWith(s));
	if (slip) { await hit(nth('.bitt', at('A running'))); expect(who, 'no clue is named at first', await page.locator('.bitt.look').count() === 0); await hit(nth('.bitt', at('For Sunday'))); expect(who, 'the second miss marks a clue', await page.locator('.bitt.look').count() === 1); }
	for (const c of ['from shortest', 'two different', 'add up', 'Checking']) await hit(nth('.bitt', at(c)));
	await page.waitForSelector('.dock .end'); await go();
	if (slip) { await answer('drive-why-again', 3, []); await answer('cabins-why-again', 0, []); }
	await on('card'); await fits('card');
	if (phone) notes.push(['card, first screen', await page.evaluate(() => { const end = document.getElementById('dock').getBoundingClientRect().top, walk = document.createTreeWalker(document.getElementById('main'), NodeFilter.SHOW_TEXT); let n = 0; while (walk.nextNode()) { const r = document.createRange(); r.selectNodeContents(walk.currentNode); if (r.getBoundingClientRect().top < end) n += walk.currentNode.data.split(/\s+/).filter((w) => /[a-z0-9]/i.test(w)).length; } return n; })]);
	await go(); await on('done');
	const rows = await page.locator('.slip-list > li').count(); expect(who, `the end lists ${slip ? 9 : 0} steps with slips`, rows === (slip ? 9 : 0), String(rows));
	if (slip) {
		await hit('.slip-list button >> nth=0'); await on('drive-guided'); for (const id of pairMoves(WORK, 64)) await move(id);
		await go(); await on('done'); expect(who, 'a clean replay is noted', /no slips/.test(await text('.slip-list > li >> nth=0')));
		await hit('#close'); expect(who, 'close leaves the lesson', (await page.locator('.home').count()) === 1); await go(); await on('done');
	}
	mode === 'keys' ? await hit('.dock .acts .go') : await go(); await on('drive-story');
	await context.close();
}

for (const [name, type, options] of [['chromium', chromium, { channel: 'chrome' }], ['webkit', webkit, {}]]) {
	if (only && only !== name) continue;
	const browser = await type.launch(options);
	try {
		await Promise.all(['right', 'wrong', ...(name === 'chromium' ? ['keys'] : [])].map((mode) => play(browser, name, mode).catch((e) => failures.push(`${name} ${mode}: stopped, ${e.message.split('\n').slice(0, 3).join(' ')}`))));
	} finally { await browser.close(); }
	console.log(`${name} played`);
}
const seen = new Map(notes); console.log('Words before the first move:', [...seen].map(([k, v]) => `${k} ${v}`).join(', '));
for (const [k, v] of seen) if (v > (k.startsWith('card') ? 120 : 35)) failures.push(`${k} has ${v} words`);
for (const f of failures) console.log('FAIL', f);
console.log(failures.length ? `${failures.length} failed` : 'All good');
process.exit(failures.length ? 1 : 0);
