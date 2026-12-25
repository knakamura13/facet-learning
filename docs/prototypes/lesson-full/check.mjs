/*
 * Plays index.html from the first step to the last, tries to break it, and exits 1 on a failure.
 *
 *   node docs/prototypes/lesson-full/check.mjs [--only chromium|webkit] [--part right,wrong,keys,taps,truth,players,sizes,rest]
 *
 * right    every step right the first time, by touch, 390x844          wrong    a mistake at every step, by mouse, 1280x800
 * keys     by keyboard alone (Chromium: WebKit skips buttons on Tab)   taps     double taps, quick taps and held keys
 * truth    every wrong move in every state: is its reason true, before and after it is undone?
 * players  scripted players on every solo list                         sizes    what is in view on a phone on its side, and 200% text
 * rest     Back, reload, close, restart, hints in the ending, axe
 *
 * The right moves are worked out here from the lists, never read from the page.
 */
import { readFile } from 'node:fs/promises';
import { chromium, webkit } from '@playwright/test';

const url = process.env.PAGE ?? new URL('index.html', import.meta.url).href;
const arg = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : null);
const only = arg('--only'), parts = arg('--part')?.split(',');
const WORK = [23, 25, 27, 29, 33, 35, 38, 43], HOME = [20, 27, 31, 34, 36, 40, 44, 46, 48], NEAR = [23, 25, 27, 33, 35, 38, 43, 45];
const SOLO = [[[20, 24, 26, 30, 38, 44, 49, 53, 58], 71], [[16, 22, 24, 27, 30, 36, 49, 53, 57], 82], [[23, 28, 30, 35, 40, 42, 45, 52, 54], 74], [[19, 21, 23, 25, 30, 34, 39, 43, 45], 61], [[17, 19, 25, 29, 35, 42, 47, 50, 54], 74], [[19, 21, 23, 26, 32, 35, 40, 43, 45], 57]];
const LINE = { l: 7, r: 5, found: 9 };

/** The moves of a perfect run. With `exact` it stops at the pair, without it when the markers meet. */
function moves(v, target, exact) {
	const out = []; let l = 0, r = v.length - 1;
	while (l < r) { const sum = v[l] + v[r]; if (exact && sum === target) return [...out, 'found']; if (sum <= target) { out.push('l'); l++; } else { out.push('r'); r--; } }
	return out;
}
const failures = new Set(), notes = new Map(), told = new Map(); let checks = 0;
const expect = (who, what, pass, detail = '') => { checks++; if (!pass) failures.add(`${who}: ${what} ${detail}`); };

async function open(browser, who, { width = 390, height = 844, touch = width < 700 || height < 500, hash = '' } = {}) {
	const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch });
	await context.addInitScript(() => { delete window.AudioContext; delete window.webkitAudioContext; });
	const page = await context.newPage(); page.setDefaultTimeout(6000);
	page.on('pageerror', (e) => failures.add(`${who}: page error ${e.message}`));
	page.on('console', (m) => m.type() === 'error' && failures.add(`${who}: console ${m.text()}`));
	page.on('request', (r) => { if (!/^(file|data):/.test(r.url())) failures.add(`${who}: asked for ${r.url()}`); });
	await page.goto(url + hash);
	/** A button that has just appeared takes no press for 0.4 s. A person does not notice, a script does. */
	page.settle = () => page.waitForFunction(() => [...document.querySelectorAll('[data-born]')].every((x) => performance.now() - x.dataset.born >= 400));
	page.go = async (id) => { await page.evaluate((x) => { location.hash = x; }, id); await page.waitForFunction((x) => location.hash === '#' + x && document.querySelector('#main').children.length, id); await page.settle(); };
	page.text = (selector) => page.locator(selector).innerText();
	return page;
}
const at = (selector, i) => `${selector} >> nth=${i}`;
const marks = (page) => page.locator('main .board').evaluate((b) => [...b.querySelectorAll('.mark')].map((m) => m.style.getPropertyValue('--at')).join());

/* ---- A whole lesson. */
async function lesson(browser, name, mode) {
	const who = `${name} ${mode}`, slip = mode === 'wrong', phone = mode === 'right', page = await open(browser, who, phone ? {} : { width: 1280, height: 800 });
	/** Taps, clicks, or walks there with Tab and presses Enter. */
	async function hit(selector) {
		await page.settle();
		if (mode !== 'keys') return phone ? page.tap(selector) : page.click(selector);
		const target = await page.locator(selector).elementHandle();
		for (let i = 0; i < 70; i++) { if (await target.evaluate((x) => document.activeElement === x)) return page.keyboard.press('Enter'); await page.keyboard.press('Tab'); }
		throw new Error('Tab never reaches ' + selector);
	}
	const on = (id) => page.waitForFunction((x) => location.hash === '#' + x, id);
	const next = async () => { await page.settle(); return mode === 'keys' ? page.keyboard.press('Enter') : hit('.dock .acts .go'); };
	const move = async (id) => (mode === 'keys' ? page.keyboard.press({ l: 'ArrowRight', r: 'ArrowLeft', found: 'F' }[id]) : phone ? page.tap(`[data-move="${id}"]`) : page.click(`[data-move="${id}"]`));
	const words = async (id) => { if (phone) notes.set(id, await page.evaluate(() => [...document.querySelectorAll('main h1, main .lead, main .stem, main .txt, .dock .say')].map((n) => n.innerText).join(' ').split(/\s+/).filter((w) => /[a-z0-9]/i.test(w)).length)); };
	const fits = async (id) => expect(who, `${id} has no sideways scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.getElementById('main').scrollWidth <= document.getElementById('main').clientWidth));
	const won = async (id) => { await page.waitForSelector('.dock.win .end'); expect(who, `${id} lights the dock`, await page.locator('.go.won').count() === 1); };

	async function walk(id, list, target, exact, slips = Infinity) {
		await on(id); await page.settle(); await words(id); await fits(id);
		const run = moves(list, target, exact); let n = 0;
		for (const [i, right] of run.entries()) {
			const free = !exact && i === run.length - 1; // the last look ends the search either way
			if (slip && !free && n < slips) {
				const before = await marks(page), others = (exact ? ['l', 'found', 'r'] : ['l', 'r']).filter((m) => m !== right);
				await move(others[n % others.length]); n++;
				await page.waitForSelector('.board.bad'); expect(who, `${id} counts ${n}`, (await page.text('.slips')).startsWith(String(n)));
				await page.waitForFunction(() => !document.querySelector('.board.bad'), null, { timeout: 2500 });
				expect(who, `${id} plays the wrong move back`, before === await marks(page)); expect(who, `${id} says it was undone`, (await page.text('.say.slip strong')) === 'Your move, undone');
			}
			await move(right);
		}
		await won(id); const title = await page.text('.dock .end strong');
		expect(who, `${id} is solved`, title === (n ? `Solved with ${n} slip${n > 1 ? 's' : ''}` : 'Solved, no slips'), title);
		await hit('.acts .quiet'); await page.waitForSelector('dialog[open]'); if (mode === 'keys') await page.keyboard.press('Escape'); else await hit('#sheet .go');
		await page.waitForFunction(() => !document.querySelector('dialog[open]')); await fits(id); await hit('.dock .acts .won');
	}

	await on('drive-story'); await next();
	await on('drive-hand'); await words('drive-hand');
	if (slip) { await hit(at('.tile', 0)); await hit(at('.tile', 7)); expect(who, 'a miss marks both tiles', await page.locator('.tile.miss').count() === 2); }
	await hit(at('.tile', 3)); await hit(at('.tile', 5)); await won('drive-hand'); expect(who, 'by hand compares with all pairs', /28 pairs/.test(await page.text('.dock .end'))); await next();
	await walk('drive-guided', WORK, 64, true);
	await on('drive-why'); await words('drive-why'); await page.settle();
	if (slip) for (const i of [6, 2]) { await hit(at('.tile', i)); expect(who, 'a poor partner gets its sum', (await page.text('.say.slip')).includes(`${WORK[i] + 43}`)); }
	await hit(at('.tile', 0)); await won('drive-why'); expect(who, 'the fan shows every partner', await page.locator('.ray').count() === 7); await next();
	await walk('drive-turn', HOME, 78, true);
	await on('close-story'); await words('close-story'); await next();
	await walk('close-guided', NEAR, 64, false);
	await on('close-why'); await words('close-why'); await fits('close-why');
	const choose = async (i) => (mode === 'keys' ? page.keyboard.press('ABCD'[i]) : hit(at('.opt', i)));
	const answer = async (right, wrongs) => {
		await page.settle();
		for (const i of wrongs) { await choose(i); await next(); expect(who, `option ${i} is answered with a question`, (await page.text('.why-not')).endsWith('?')); await next(); expect(who, `option ${i} is struck out`, await page.locator('.opt.gone-out').count() === wrongs.indexOf(i) + 1); }
		await choose(right); await next(); await page.waitForSelector('.opt.right'); await next();
	};
	await answer(3, slip ? [0, 1] : []);
	await walk('close-solo', ...SOLO[0], false, 1);
	await on('code-story'); await next();
	await on('code-run'); await words('code-run'); await fits('code-run'); await page.settle();
	if (slip) for (const i of [0, 1, 2, 3, 4, 6, 8, 10]) { await hit(at('.ln', i)); expect(who, `line ${i + 1} says what it does`, (await page.locator('.say.slip').count()) === 0 && (await page.text('.say')).length > 20); }
	let n = 0;
	for (const id of moves(WORK, 64, true)) {
		if (slip) { const other = ['l', 'r', 'found'].filter((x) => x !== id)[n++ % 2]; await hit(at('.ln', LINE[other])); expect(who, 'a wrong line gets its reason', (await page.text('.say.slip')).length > 20); }
		await hit(at('.ln', LINE[id]));
	}
	await won('code-run'); expect(who, 'the code answers 3, 5', (await page.text('.dock .end strong')).includes('3, 5')); await next();
	await on('code-fill'); await words('code-fill'); await fits('code-fill'); await page.settle();
	const pieces = await page.locator('.piece').allInnerTexts(), put = (p) => hit(at('.piece', pieces.indexOf(p)));
	if (slip) { await put('total < target'); await put('total'); await next(); expect(who, 'both wrong pieces get a reason', await page.locator('.end.bad li').count() === 2); await next(); expect(who, 'wrong pieces go back', await page.locator('.gapbox.full').count() === 0); }
	if (phone) { // by drag
		const a = await page.locator(at('.piece', pieces.indexOf('total > target'))).boundingBox(), z = await page.locator('[data-gap="over"]').boundingBox();
		await page.mouse.move(a.x + 20, a.y + 20); await page.mouse.down(); await page.mouse.move(z.x + 40, z.y + 30, { steps: 6 }); await page.mouse.move(z.x + 30, z.y + 12); await page.mouse.up();
		expect(who, 'a drag puts the piece in the gap', (await page.text('[data-gap="over"]')).trim() === 'total > target');
	} else await put('total > target');
	await put('max(best, total)'); await next(); await won('code-fill'); expect(who, 'the filled code is right', await page.locator('.gapbox.right').count() === 2); await next();
	await on('clues'); await words('clues'); await fits('clues');
	const bits = await page.locator('.bitt').allInnerTexts(), bit = (s) => at('.bitt', bits.findIndex((b) => b.startsWith(s)));
	if (slip) { await hit(bit('The kitchen')); expect(who, 'no clue is named at first', await page.locator('.bitt.look').count() === 0); await hit(bit('All boards')); expect(who, 'the second miss marks a clue', await page.locator('.bitt.look').count() === 1); }
	for (const c of ['Two boards', 'cover as', 'not stick', 'from narrow']) await hit(bit(c));
	await won('clues'); await next();
	if (slip) {
		await on('drive-why-again'); await hit(at('.tile', 3)); await hit(at('.tile', 8)); await won('drive-why-again'); await next();
		await on('close-why-again'); await answer(0, []);
	}
	await on('card'); await fits('card'); await page.settle();
	if (phone) notes.set('card, first screen', await page.evaluate(() => { const end = document.getElementById('dock').getBoundingClientRect().top, walk = document.createTreeWalker(document.getElementById('main'), NodeFilter.SHOW_TEXT); let c = 0; while (walk.nextNode()) { const r = document.createRange(); r.selectNodeContents(walk.currentNode); if (r.getBoundingClientRect().top < end) c += walk.currentNode.data.split(/\s+/).filter((w) => /[a-z0-9]/i.test(w)).length; } return c; }));
	await next(); await on('done'); await page.settle();
	const rows = await page.locator('.slip-list > li').count(), body = await page.text('section.done');
	expect(who, `the end lists ${slip ? 10 : 0} steps`, rows === (slip ? 10 : 0), String(rows));
	expect(who, 'the end is honest', slip ? !/No slips/.test(body) : /No slips and no hints on all 10 steps/.test(body), body.slice(-160)); expect(who, 'the end counts the tries by hand', /By hand it took/.test(body));
	await hit('.keepsake'); await page.waitForSelector('dialog[open] .rules'); if (mode === 'keys') await page.keyboard.press('Escape'); else await hit('#sheet .go');
	if (slip) {
		await hit(at('.slip-list button', 0)); await on('drive-guided'); await page.settle(); for (const id of moves(WORK, 64, true)) await move(id);
		await won('replay'); await next(); await on('done'); expect(who, 'a clean replay is noted', /no slips and no hints/.test(await page.text('.slip-list > li >> nth=0')));
	}
	await hit('.dock .won'); await page.waitForSelector('#home:not([hidden])'); expect(who, 'the end leads on to the lessons', /Binary search/.test(await page.text('#home')));
	await page.context().close();
}

/* ---- Two taps in one place, two quick taps on one key, and a key held down. */
async function taps(browser, name) {
	const who = `${name} taps`, page = await open(browser, who); let gap = 0;
	const twice = async (selector) => { await page.settle(); const [x, y] = await page.locator(selector).evaluate((n) => { const r = n.getClientRects()[0]; return [r.left + r.width / 2, r.top + r.height / 2]; }); await page.evaluate(() => { window.pressed = []; addEventListener('pointerdown', () => pressed.push(performance.now()), true); }); await page.touchscreen.tap(x, y); await page.waitForTimeout(110); await page.touchscreen.tap(x, y); await page.waitForTimeout(60); gap = await page.evaluate(() => Math.round(pressed.at(-1) - pressed.at(-2))); };
	const stays = async (id, seen) => expect(who, `a double tap on ${id} keeps the result`, page.url().endsWith('#' + id) && await page.locator(seen).count() === 1, `${page.url().split('#')[1]}, ${gap} ms apart`);
	await page.go('drive-hand'); await page.tap(at('.tile', 3)); await twice(at('.tile', 5)); await stays('drive-hand', '.end');
	await page.go('drive-guided'); for (const m of moves(WORK, 64, true).slice(0, -1)) await page.tap(`[data-move="${m}"]`); await twice('[data-move="found"]'); await stays('drive-guided', '.dock.win');
	await page.settle(); await page.tap('.won'); await page.waitForTimeout(30); expect(who, 'a later tap goes on', page.url().endsWith('#drive-why'));
	await page.go('drive-why'); await twice(at('.tile', 0)); await stays('drive-why', '.dock.win');
	await page.go('close-why'); await page.tap(at('.opt', 0)); await twice('.acts .go'); await stays('close-why', '.why-not');
	await page.settle(); await page.tap('.acts .go'); await page.settle(); await page.tap(at('.opt', 3)); await twice('.acts .go'); await stays('close-why', '.dock.win');
	await page.go('close-story'); await twice('.acts .go'); await stays('close-guided', '.board'); expect(who, 'a double tap on a story moves no marker', (await marks(page)) === '0,7' && await page.locator('.slips').count() === 0, await marks(page));
	await page.settle(); await twice('[data-move="r"]'); expect(who, 'two quick taps on one key are two moves', (await marks(page)) === '0,5', await marks(page));
	await page.go('code-fill'); const pieces = await page.locator('.piece').allInnerTexts(); await page.tap(at('.piece', pieces.indexOf('total > target'))); await page.tap(at('.piece', pieces.indexOf('max(best, total)'))); await page.settle(); await twice('.acts .go'); await stays('code-fill', '.dock.win');
	await page.go('clues'); for (const i of [1, 2, 3]) await page.tap(at('.bitt', i)); await twice(at('.bitt', 5)); await stays('clues', '.dock.win');
	await page.go('close-solo'); for (let i = 0; i < 2; i++) await page.tap('[data-move="l"]'); await page.waitForSelector('.after'); await twice('.acts .go'); expect(who, 'a double tap on Next list deals one list', /82/.test(await page.text('.lead >> nth=0')) && await page.locator('.slips').count() === 0);
	await page.go('drive-guided'); for (let i = 0; i < 12; i++) await page.keyboard.down('ArrowRight'); await page.keyboard.up('ArrowRight'); expect(who, 'a held key is one slip', (await page.text('.slips')) === '1 slip', await page.text('.slips'));
	await page.go('drive-story'); for (let i = 0; i < 12; i++) await page.keyboard.down('Enter'); await page.keyboard.up('Enter'); expect(who, 'a held Enter is one step', page.url().endsWith('#drive-hand'), page.url());
	await page.context().close();
}

/* ---- Every wrong move in every state. The numbers in its reason are compared with sums made here, while it is shown and after it is undone. */
async function truth(browser, name) {
	const who = `${name} truth`, page = await open(browser, who, { width: 1280, height: 800 }); await page.go('drive-guided');
	for (const [id, list, target, exact] of [['drive-guided', WORK, 64, true], ['drive-turn', HOME, 78, true], ['close-guided', NEAR, 64, false], ['close-solo', ...SOLO[0], false]]) {
		let l = 0, r = list.length - 1;
		const run = moves(list, target, exact);
		for (const [i, right] of run.entries()) {
			const sum = list[l] + list[r], state = `${id} at ${list[l]} + ${list[r]}`;
			for (const m of exact ? ['l', 'r', 'found'] : ['l', 'r']) {
				if (m === right || (!exact && i === run.length - 1)) continue;
				// The solo board changes its list after two slips, so each of its wrong moves gets a fresh page.
				if (id === 'close-solo') { await page.evaluate(() => sessionStorage.clear()); await page.goto('about:blank'); await page.goto(url + '#close-solo'); await page.settle(); for (const x of run.slice(0, i)) await page.click(`[data-move="${x}"]`); }
				await page.click(`[data-move="${m}"]`); await page.waitForSelector('.board.bad');
				const during = await page.locator('.say.slip span').first().evaluate((x) => x.lastChild ? [...x.childNodes].slice(1).map((c) => c.textContent).join('') : ''), out = await page.locator('.tile.out').count();
				await page.waitForFunction(() => !document.querySelector('.board.bad'), null, { timeout: 2500 });
				const after = await page.locator('.say.slip span').first().evaluate((x) => [...x.childNodes].slice(1).map((c) => c.textContent).join('')), eq = (await page.text('.eq')).replace(/\s+/g, '');
				expect(who, `${state}, ${m}: the reason does not change`, during === after); expect(who, `${state}, ${m}: nothing is ruled out`, out === l + list.length - 1 - r - 0 || out === await page.locator('.tile.out').count());
				expect(who, `${state}, ${m}: the board is back`, eq.startsWith(`${list[l]}+${list[r]}=${sum}`), eq);
				const y = m === 'l' ? list[l + 1] + list[r] : m === 'r' ? list[l] + list[r - 1] : null, nums = after.match(/\d+/g).map(Number);
				expect(who, `${state}, ${m}: names the sum`, nums[0] === sum, after); if (y) expect(who, `${state}, ${m}: names the new sum`, nums.at(-1) === y, after);
				expect(who, `${state}, ${m}: right side`, /over|too much|ran|still be playing/.test(after) === sum > target || sum === target, after); expect(who, `${state}, ${m}: no claim about now`, !/\bnow\b/.test(after), after);
				told.set(after.replace(/\d+/g, '#'), after);
			}
			if (id === 'close-solo') { await page.evaluate(() => sessionStorage.clear()); await page.goto('about:blank'); await page.goto(url + '#close-solo'); await page.settle(); for (const x of run.slice(0, i)) await page.click(`[data-move="${x}"]`); }
			await page.click(`[data-move="${right}"]`);
			const did = i < run.length - 1 && right !== 'found' ? await page.text('.say .did') : null; if (did) expect(who, `${state}: says what is out`, did.includes(`${right === 'l' ? list[l] : list[r]} is out`), did);
			right === 'l' ? l++ : right === 'r' && r--;
		}
		await page.go(({ 'drive-guided': 'drive-turn', 'drive-turn': 'close-guided', 'close-guided': 'close-solo', 'close-solo': 'drive-hand' })[id]);
	}
	// By hand: what the second hint says about each episode.
	for (const [i, v] of WORK.entries()) {
		await page.go('drive-story'); await page.go('drive-hand'); await page.click(at('.tile', i)); await page.click('#hint'); await page.click('#hint'); const say = await page.text('.say'), other = WORK.some((x) => x !== v && x + v === 64);
		expect(who, `hint for ${v}`, say.includes(`64 - ${v} = ${64 - v}`) && say.includes(other ? 'is in the list' : 'start with another'), say);
	}
	// No number on the road under the line that ends it.
	for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) if (i !== j) {
		await page.go('drive-story'); await page.go('drive-hand'); await page.click(at('.tile', i)); await page.click(at('.tile', j)); await page.waitForTimeout(30);
		const clear = await page.evaluate(() => new Promise((done) => setTimeout(() => { const n = document.querySelector('.ep.two b').getBoundingClientRect(), g = document.querySelector('.goal-line').getBoundingClientRect(); done(n.right <= g.left || n.left >= g.right); }, 280)));
		expect(who, `${WORK[i]} then ${WORK[j]}: the number is clear of the line`, clear); if (i > 3) break;
	}
	await page.context().close();
}

/* ---- Players who do not think, on the solo board: every list, until they solve one or see all six. */
async function players(browser, name) {
	const who = `${name} players`, page = await open(browser, who, { hash: '#close-solo' }); await page.settle();
	const table = await page.evaluate(async () => {
		const other = { l: 'r', r: 'l' }, P = {
			'always l': () => 'l', 'always r': () => 'r', 'alternates, l first': (t) => 'lr'[t % 2], 'alternates, r first': (t) => 'rl'[t % 2],
			'l, then the other': (t, x) => (x && !x.ok && x.m === 'l' ? 'r' : 'l'), 'r, then the other': (t, x) => (x && !x.ok && x.m === 'r' ? 'l' : 'r'),
			'keeps what worked, l first': (t, x) => (!x ? 'l' : x.ok ? x.m : other[x.m]), 'keeps what worked, r first': (t, x) => (!x ? 'r' : x.ok ? x.m : other[x.m])
		}, out = {}, wake = () => document.querySelectorAll('[data-born]').forEach((x) => { x.dataset.born = -1e6; });
		const play = (pick, lists) => { let dealt = 1, t = 0, last = null; for (let i = 0; i < 400; i++) { wake(); if (document.querySelector('.dock.win')) return `solved list ${dealt}`; if (document.querySelector('.after')) { if (dealt === lists) return `sent back ${dealt} of ${dealt}`; document.querySelector('.dock .go').click(); dealt++; t = 0; last = null; continue; } const m = pick(t++, last), was = document.querySelector('.slips')?.textContent; document.querySelector(`[data-move="${m}"]`).click(); last = { m, ok: document.querySelector('.slips')?.textContent === was }; } return 'no end'; };
		for (const [k, f] of Object.entries(P)) { document.querySelector('#again').click(); out[k] = play(f, 6); }
		let wins = 0; const N = 300; for (let i = 0; i < N; i++) { document.querySelector('#again').click(); if (play(() => (Math.random() < .5 ? 'l' : 'r'), 1).startsWith('solved')) wins++; }
		out['coin flips, share of lists solved'] = `${Math.round(wins / N * 100)}%`; return out;
	});
	for (const [k, v] of Object.entries(table)) if (!k.startsWith('coin')) expect(who, k, v === 'sent back 6 of 6', v);
	if (name === 'chromium') console.log('Solo board:', Object.entries(table).map(([k, v]) => `${k}: ${v}`).join('; '));
	await page.context().close();
}

/* ---- A phone on its side shows the whole board while it is played. At 200% text everything can still be reached and nothing runs off. */
async function sizes(browser, name) {
	const who = `${name} sizes`, side = await open(browser, who, { width: 844, height: 390 });
	const seen = () => side.evaluate(() => { const top = document.querySelector('header').getBoundingClientRect().bottom; return ['.cells', '.road', '.sum', '.notes', ...document.querySelectorAll('[data-move]')].filter((s) => { const x = typeof s === 'string' ? document.querySelector('main ' + s) : s, r = x.getBoundingClientRect(); return r.top < top - 1 || r.bottom > innerHeight || r.right > innerWidth; }).map((x) => x.className ?? x); });
	for (const [id, list, target, exact] of [['drive-guided', WORK, 64, true], ['drive-turn', HOME, 78, true], ['close-guided', NEAR, 64, false], ['close-solo', ...SOLO[0], false]]) {
		await side.go(id); for (const m of moves(list, target, exact).slice(0, -1)) { const hidden = await seen(); expect(who, `${id} is all in view on its side`, !hidden.length, hidden.join()); await side.tap(`[data-move="${m}"]`); }
	}
	await side.go('code-run'); expect(who, 'board, variables and the three lines are in view on its side', await side.evaluate(() => ['.board', '.vars', ...document.querySelectorAll('.ln.big')].every((s) => { const r = (typeof s === 'string' ? document.querySelector(s) : s).getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })));
	await side.context().close();
	for (const [width, height] of [[360, 640], [390, 844], [768, 1024], [1280, 800]]) {
		const page = await open(browser, who, { width, height });
		for (const id of ['drive-hand', 'drive-guided', 'drive-why', 'close-guided', 'close-why', 'close-solo', 'code-run', 'code-fill', 'clues', 'card', 'done']) { await page.go(id); const wide = await page.evaluate(() => { const m = document.getElementById('main'); return document.documentElement.scrollWidth > innerWidth || m.scrollWidth > m.clientWidth; }); expect(who, `${id} at ${width}x${height} has no sideways scroll`, !wide); }
		await page.context().close();
	}
	const big = await open(browser, who); await big.addStyleTag({ content: 'html { font-size: 200% !important; }' });
	for (const id of ['drive-hand', 'drive-guided', 'close-guided', 'close-solo', 'close-why', 'code-run', 'clues', 'card', 'done']) {
		await big.go(id); const off = await big.evaluate(() => [...document.querySelectorAll('main *, .dock *')].filter((x) => x.checkVisibility() && !x.closest('.code, .sr, .proto') && x.getBoundingClientRect().right > innerWidth + 1 && x.textContent.trim()).map((x) => x.className || x.tagName).slice(0, 3)); expect(who, `${id} at 200% text runs off the side`, !off.length, off.join());
	}
	await big.go('code-fill'); const pieces = await big.locator('.piece').allInnerTexts();
	for (const p of ['total > target', 'max(best, total)']) await big.tap(at('.piece', pieces.indexOf(p)));
	await big.settle(); await big.tap('.acts .go'); expect(who, 'the gaps can be filled at 200% text', await big.locator('.gapbox.right').count() === 2); await big.context().close();
}

/* ---- Back, reload, close, restart, the honest ending, small controls, and axe. */
async function rest(browser, name) {
	const who = `${name} rest`, page = await open(browser, who);
	await page.go('done'); expect(who, 'an ending with nothing played says so', /You jumped here/.test(await page.text('section.done')) && !/No slips/.test(await page.text('section.done')));
	await page.go('drive-guided'); for (const m of moves(WORK, 64, true)) { await page.tap('#hint'); await page.tap('#hint'); await page.tap('#hint', { force: true }); await page.tap(`[data-move="${m}"]`); }
	expect(who, 'twelve hints are counted, and a third tap adds none', (await page.text('.end strong')) === 'Solved with 12 hints', await page.text('.end strong'));
	await page.reload(); await page.settle(); await page.go('done'); const end = await page.text('section.done'); expect(who, 'the ending names the hints, also after a reload', /Took 12 hints/.test(end) && /Not played/.test(end) && !/No slips/.test(end), end.slice(0, 200));
	await page.go('drive-guided'); for (const m of ['r', 'l', 'l']) await page.tap(`[data-move="${m}"]`); const was = await marks(page);
	await page.tap('#close'); await page.settle(); await page.tap('#home .go'); expect(who, 'Resume keeps the board', was === '2,6' && (await marks(page)) === was, await marks(page));
	await page.goBack(); expect(who, 'Back goes to the step before', page.url().endsWith('#done'), page.url());
	await page.go('drive-why'); await page.tap(at('.tile', 4)); await page.tap('#again'); await page.settle(); expect(who, 'Restart keeps the count of a question', (await page.text('.slips')) === '1 slip'); await page.tap(at('.tile', 5)); await page.tap(at('.tile', 0)); expect(who, 'two misses bring the question back', /comes back before the end/.test(await page.text('.end')) && await page.locator('#pick option', { hasText: 'drop 20' }).count() === 1);
	await page.reload(); await page.go('drive-why-again'); expect(who, 'the extra question survives a reload', page.url().endsWith('drive-why-again'));
	await page.go('done'); await page.locator('.slip-list button', { hasText: 'Replay' }).nth(1).tap(); await page.settle(); await page.tap(at('.tile', 4)); await page.tap(at('.tile', 5)); await page.tap(at('.tile', 0)); expect(who, 'a replay promises nothing', !/comes back/.test(await page.text('.end')) && /Back to the end/.test(await page.text('.acts')));
	// More kinds of slip than three on one board: the ending lists them all.
	await page.go('drive-guided'); for (const m of ['l', 'found', 'r', 'r', 'found', 'l', 'l', 'r', 'l', 'l', 'r', 'found']) await page.tap(`[data-move="${m}"]`); await page.go('done'); const lines = await page.locator('.slip-list > li >> nth=0').locator('p').allInnerTexts(); expect(who, 'every kind of slip is listed', lines.filter((x) => !/hint/.test(x)).length === 6, lines.join(' / '));
	// A piece in flight does not outlive its step, and the edge of the sheet does not close it.
	await page.go('code-fill'); const a = await page.locator(at('.piece', 0)).boundingBox(); await page.mouse.move(a.x + 9, a.y + 9); await page.mouse.down(); await page.mouse.move(a.x + 60, a.y - 60, { steps: 4 }); await page.evaluate(() => document.querySelector('#again').click()); await page.mouse.up(); await page.waitForTimeout(300); expect(who, 'no piece is left in the air', await page.locator('.flying').count() === 0);
	await page.go('code-fill'); const pieces = await page.locator('.piece').allInnerTexts(); await page.tap('[data-gap="keep"]'); await page.tap(at('.piece', pieces.indexOf('total > target'))); await page.tap('#hint'); await page.tap('#hint'); expect(who, 'the hint rings the gap that holds the piece', await page.locator('[data-gap="keep"].ring').count() === 1 && /other gap/.test(await page.text('.say')));
	await page.go('drive-guided'); for (const m of moves(WORK, 64, true)) await page.tap(`[data-move="${m}"]`); await page.settle(); await page.tap('.acts .quiet'); await page.settle(); const s = await page.locator('#sheet').boundingBox(); await page.touchscreen.tap(s.x + 5, s.y + 90); expect(who, 'the padding of the sheet does not close it', await page.locator('#sheet[open]').count() === 1); await page.touchscreen.tap(s.x + 60, 20); expect(who, 'a tap outside closes it', await page.locator('#sheet[open]').count() === 0);
	let Axe = null; try { Axe = (await import('@axe-core/playwright')).default; } catch { console.log('axe is not installed'); }
	if (Axe) {
		const scan = async (what) => { await page.waitForTimeout(500); const v = (await new Axe({ page }).analyze()).violations; expect(who, `axe, ${what}`, !v.length, v.map((x) => `${x.id} ${x.nodes[0].target}`).join('; ')); };
		await page.go('drive-story'); await scan('story'); await page.go('drive-guided'); await page.tap('[data-move="r"]'); await scan('guided'); await page.tap('[data-move="r"]'); await scan('slip'); for (const m of ['l', 'l', 'r', 'l', 'found']) await page.tap(`[data-move="${m}"]`); await scan('won');
		await page.go('drive-why'); await page.tap(at('.tile', 0)); await scan('best chance'); await page.go('close-guided'); for (const m of ['r', 'r', 'l', 'l']) await page.tap(`[data-move="${m}"]`); await scan('best so far');
		await page.go('close-why'); await page.tap(at('.opt', 0)); await page.tap('.acts .go'); await scan('question'); await page.go('code-run'); for (const id of moves(WORK, 64, true)) await page.tap(at('.ln', LINE[id])); await scan('code'); await page.go('code-fill'); await scan('gaps'); await page.go('clues'); await page.tap(at('.bitt', 0)); await scan('clues'); await page.go('card'); await scan('card'); await page.go('done'); await scan('ending');
	}
	await page.context().close();
}

const PARTS = { right: (b, n) => lesson(b, n, 'right'), wrong: (b, n) => lesson(b, n, 'wrong'), keys: (b, n) => (n === 'chromium' ? lesson(b, n, 'keys') : null), taps, truth, players, sizes, rest };
for (const [name, type, options] of [['chromium', chromium, { channel: 'chrome' }], ['webkit', webkit, {}]]) {
	if (only && only !== name) continue;
	const browser = await type.launch(options), todo = Object.entries(PARTS).filter(([k]) => !parts || parts.includes(k));
	// Taps are about time, so they run alone. The rest go two at a time.
	const groups = [['taps'], ['right', 'wrong'], ['truth', 'players'], ['keys', 'rest'], ['sizes']].map((g) => todo.filter(([k]) => g.includes(k)));
	try { for (const group of groups) await Promise.all(group.map(([k, f]) => Promise.resolve(f(browser, name)).catch((e) => failures.add(`${name} ${k}: stopped, ${e.message.split('\n').slice(0, 8).join(' ')} ${e.stack.match(/check\.mjs:\d+/g)?.slice(0, 3).join(' ')}`)))); } finally { await browser.close(); }
}
// Words and signs that this repository does not use.
const source = await readFile(new URL(url), 'utf8'); for (const bad of ['\u2014', '\u2013', '\u00b7', 'cabin', 'luggage']) expect('source', `has no ${bad}`, !source.includes(bad));
if (notes.size) { console.log('Words before the first move:', [...notes].map(([k, v]) => `${k} ${v}`).join(', ')); for (const [k, v] of notes) expect('words', k, v <= (k.startsWith('card') ? 120 : k === 'close-why' ? 60 : 35), String(v)); }
if (told.size) console.log(`Reasons for wrong moves, one of each kind:\n  ${[...told.values()].join('\n  ')}`);
for (const f of failures) console.log('FAIL', f);
console.log(failures.size ? `${failures.size} of ${checks} failed` : `All ${checks} checks passed`);
process.exit(failures.size ? 1 : 0);
