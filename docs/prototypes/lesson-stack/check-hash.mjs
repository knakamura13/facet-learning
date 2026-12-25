/*
 * Plays the hash map lesson of index.html from the lesson list to its end, tries to break it, and exits 1 on a failure.
 *
 *   node docs/prototypes/lesson-stack/check-hash.mjs [--only chromium|webkit] [--part right,wrong,keys,truth,players,sizes,rest,axe,flat]
 *
 * right    every step right the first time, by touch, 390x844       wrong    mistakes at every step, by mouse, 1280x800
 * keys     by keyboard alone (Chromium: WebKit skips buttons on Tab)
 * truth    every sentence for every drive and every episode: true for the wrong move, false for the right one. And all 24 orders of the four lines
 * players  players with a habit instead of an idea on the six solo lists, and what a second hint costs there
 * sizes    five sizes: what must be in view while there is a decision to make, nothing beside the board, and 200% text
 * rest     double taps, held keys, a slide over the sheet, dragged lines, reload, Back, reduced motion, small controls
 * axe      every step, with a slip and with a win      flat     buttons as agreed: neutral, no shadow, nothing moves
 *
 * The right moves are worked out here from the lists, never read from the page.
 */
import { chromium, webkit } from '@playwright/test';

const url = process.env.PAGE ?? new URL('index.html', import.meta.url).href;
const arg = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : null);
const only = arg('--only'), parts = arg('--part')?.split(',');
const HAND = [41, 23, 45, 28, 34, 31, 38, 26], GUIDED = [[40, 37, 27, 44, 30, 41, 46, 29], 68], WHERE = [[46, 26, 31, 47, 39, 44, 32, 41, 49], 71], RUN = [[28, 24, 40, 36, 43, 35, 20, 26], 67], LINES = [[26, 41, 37, 30, 43], 63];
const SOLO = [[[32, 41, 33, 43, 25, 29, 39, 36, 22], 66], [[41, 21, 35, 25, 44, 48, 35, 27, 46], 70], [[44, 34, 42, 35, 29, 34, 46, 32, 41], 68], [[31, 28, 39, 46, 38, 44, 32, 29, 37], 73], [[34, 40, 36, 45, 33, 28, 37, 25, 43], 69], [[47, 41, 36, 24, 46, 27, 31, 44, 32], 72]];
const STEPS = ['hash-story', 'hash-hand', 'hash-ends', 'hash-box', 'hash-guided', 'hash-later', 'hash-where', 'hash-twin', 'hash-solo', 'hash-python', 'hash-lines', 'hash-run', 'hash-fill', 'hash-order', 'hash-clues', 'hash-card', 'hash-done'];
const SIZES = [[360, 640], [390, 844], [844, 390], [768, 1024], [1280, 800]];
/** Every look of a perfect run: the episode, what it needs, and where the partner was. */
function looks(list, T) { const out = []; for (let i = 0; i < list.length; i++) { const need = T - list[i], says = list.slice(0, i).lastIndexOf(need); out.push({ i, now: list[i], need, says, move: says < 0 ? 'note' : 'found' }); if (says >= 0) return out; } throw new Error('no pair in ' + list); }
const other = (m) => (m === 'note' ? 'found' : 'note');

const failures = new Set(), notes = new Map(), told = new Map(); let checks = 0;
const expect = (who, what, pass, detail = '') => { checks++; if (!pass) failures.add(`${who}: ${what} ${detail}`); };
const at = (selector, i) => `${selector} >> nth=${i}`, bx = (n) => at('.bx', n - 20);

async function open(browser, who, { width = 390, height = 844, touch = width < 700 || height < 500, hash = '#hash-map' } = {}) {
	const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch });
	await context.addInitScript(() => { delete window.AudioContext; delete window.webkitAudioContext; HTMLMediaElement.prototype.play = () => Promise.resolve(); });
	const page = await context.newPage(); page.setDefaultTimeout(6000);
	page.on('pageerror', (e) => failures.add(`${who}: page error ${e.message}`));
	page.on('console', (m) => m.type() === 'error' && failures.add(`${who}: console ${m.text()}`));
	page.on('request', (r) => { if (!/^(file|data):/.test(r.url())) failures.add(`${who}: asked for ${r.url()}`); });
	await page.goto(url + hash);
	page.settle = () => page.waitForFunction(() => [...document.querySelectorAll('[data-born]')].every((x) => performance.now() - x.dataset.born >= 400));
	page.go = async (id) => { await page.evaluate((x) => { location.hash = x; }, id); await page.waitForFunction((x) => location.hash === '#' + x && document.querySelector('#main').children.length, id); await page.settle(); };
	page.text = (selector) => page.locator(selector).innerText();
	page.press = async (selector) => { await page.settle(); await (touch ? page.tap(selector) : page.click(selector)); };
	page.move = (m) => page.press(`[data-move="${m}"]`);
	/** A box is chosen by the finger on the sheet, so the tap goes to its middle. */
	page.box = async (n) => { await page.settle(); const b = await page.locator(bx(n)).boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2; await (touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y)); };
	page.back = () => page.waitForFunction(() => !document.querySelector('.board.bad'), null, { timeout: 2800 });
	return page;
}
/** What the sheet says, as { box: note }. */
const sheetOf = (page) => page.locator('.bx').evaluateAll((a) => Object.fromEntries(a.map((b) => b.getAttribute('aria-label')).filter((t) => !/empty/.test(t)).map((t) => [t.match(/\d+/)[0], t.split(', ')[1]])));
const noted = (list, i, ticks) => JSON.stringify(Object.fromEntries(list.slice(0, i).map((x, k) => [x, ticks ? 'ticked' : `position ${k}`])));
const marker = (page) => page.locator('main .sheet .mark').evaluate((m) => +m.style.getPropertyValue('--at'));

/* ---- A whole lesson, from the list of lessons to its end. */
async function lesson(browser, name, mode) {
	const who = `${name} ${mode}`, slip = mode === 'wrong', phone = mode === 'right', keys = mode === 'keys', page = await open(browser, who, { hash: '#drive-story', ...(phone ? {} : { width: 1280, height: 800 }) });
	async function hit(selector) {
		await page.settle(); if (!keys) return page.press(selector);
		const target = await page.locator(selector).elementHandle();
		for (let i = 0; i < 80; i++) { if (await target.evaluate((x) => document.activeElement === x)) return page.keyboard.press('Enter'); await page.keyboard.press('Tab'); }
		throw new Error('Tab never reaches ' + selector);
	}
	const words = async (id) => { if (phone) notes.set(id, await page.evaluate(() => [...document.querySelectorAll('main h1, main .lead, main .stem, main .txt, .dock .say')].map((n) => n.innerText).join(' ').split(/\s+/).filter((w) => /[a-z0-9]/i.test(w)).length)); };
	const on = async (id) => { await page.waitForFunction((x) => location.hash === '#' + x, id); await page.settle(); await words(id); expect(who, `${id} has no sideways scroll`, await page.evaluate(() => { const m = document.getElementById('main'); return document.documentElement.scrollWidth <= innerWidth && m.scrollWidth <= m.clientWidth; })); };
	const next = async () => { await page.settle(); return keys ? page.keyboard.press('Enter') : hit('.dock .acts .go'); };
	const won = async (id) => { await page.waitForSelector('.dock.win .end'); expect(who, `${id} has one way on`, await page.locator('.dock.win .acts .go').count() === 1); };
	const KEY = { note: 'ArrowRight', found: 'f', l: 'ArrowRight', r: 'ArrowLeft' }, move = async (m) => { await page.settle(); return keys ? page.keyboard.press(KEY[m]) : page.move(m); };

	await hit('#close'); await page.waitForSelector('#home:not([hidden])'); await hit('.lessons li:has-text("Hash maps") button');
	await on('hash-story'); await next();
	await on('hash-hand'); let tries = 1; if (slip) for (const k of [0, 7]) await hit(at('.tile', k)); if (slip) tries++; for (const k of [3, 6]) await hit(at('.tile', k)); await won('hash-hand');
	expect(who, 'by hand compares with all pairs', new RegExp(`${tries === 1 ? '1 try' : tries + ' tries'}. There are 28 pairs to choose from. For every episode, only one length will do.`).test(await page.text('.dock .end')), await page.text('.dock .end')); await next();

	// Two markers on a list without order: the old rule makes the sum bigger, and then drops one half of the pair.
	await on('hash-ends'); let l = 0, r = 7, sum = HAND[l] + HAND[r];
	while (r > 5) {
		expect(who, 'the old rule says r', sum > 66 && (await page.text('.eq')).replace(/\s/g, '') === `${HAND[l]}+${HAND[r]}=${sum}>66`, await page.text('.eq'));
		if (slip) { await move('l'); await page.waitForSelector('.board.bad'); expect(who, 'the old rule has a reason', (await page.text('.say.slip')).includes(`${sum} is over 66`)); await page.back(); }
		await move('r'); r--; const was = sum; sum = HAND[l] + HAND[r]; if (r > 5) expect(who, 'the sum went up, and the words say so', sum > was && (await page.text('.say .did')).includes(`went up from ${was} to ${sum}`));
	}
	await won('hash-ends'); expect(who, 'the pair that was driven past is marked', (await page.locator('.tile.miss').allInnerTexts()).join() === '28,38'); expect(who, 'and named', /Two markers need an order[\s\S]*dropped 38, and 28 \+ 38 was the pair/.test(await page.text('.dock .end'))); await next();

	const ask = async (id, right, now, T, wrongs, ticked) => {
		await on(id); expect(who, `${id}: only the episode on the road has a number`, (await page.locator('main .tile').allInnerTexts()).filter((x) => x.trim()).join() === String(now));
		for (const w of wrongs) {
			if (keys) { await page.locator(bx(w)).focus(); await page.keyboard.press('Enter'); } else await page.box(w);
			const said = await page.text('.say.slip'); expect(who, `${id}, box ${w}`, w === now ? said.includes('belongs to the episode on the road') : said.includes(`${w} + ${now} is ${w + now}`) && said.includes(ticked.includes(w) ? `says that ${w} went by` : `no ${w} has come by`), said);
		}
		if (keys) { await page.locator(bx(right - 1)).focus(); await page.keyboard.press('ArrowRight'); await page.keyboard.press('Enter'); } else await page.box(right);
		await won(id); expect(who, `${id}: the box lights up`, (await page.locator('.bx.got b').allInnerTexts()).join() === String(right)); expect(who, `${id}: no wrong box stays struck`, await page.locator('.bx:is(.tried, .lost)').count() === 0); await next();
	};
	await ask('hash-box', 35, 29, 64, slip ? [25, 29, 34] : [], [43, 36, 25, 27]);

	async function walk(id, [list, T], ticks, most = Infinity) {
		await on(id); let n = 0; expect(who, `${id}: both buttons are there from the start`, await page.locator('[data-move]').count() === 2);
		for (const s of looks(list, T)) {
			const where = `${id} at ${s.now}`, solo = id === 'hash-solo';
			expect(who, `${where}: the sheet holds what went by`, JSON.stringify(await sheetOf(page)) === noted(list, s.i, ticks), JSON.stringify(await sheetOf(page)));
			expect(who, `${where}: one number is in view, and \`i\` is under it`, (await page.locator('main .tile b').allInnerTexts()).filter(Boolean).join() === String(s.now) && await marker(page) === s.i);
			expect(who, `${where}: the sum`, (await page.text('.eq')).replace(/\s/g, '') === `${T}-${s.now}=${solo ? '?' : s.need}`, await page.text('.eq')); expect(who, `${where}: a ring only on the guided board`, (await page.locator('.bx.want b').allInnerTexts()).join() === (id === 'hash-guided' ? String(s.need) : ''));
			if (solo && s.i) expect(who, `${where}: the last sum`, (await page.text('.before')) === `Before: ${T} - ${list[s.i - 1]} = ${T - list[s.i - 1]}`);
			if (slip && n < most) {
				await move(other(s.move)); n++; await page.waitForSelector('.board.bad'); const said = await page.text('.say.slip');
				expect(who, `${where}: the reason`, s.move === 'found' ? said.includes(`${s.need} + ${s.now} is ${T}`) : said.includes(`Box ${s.need} is empty`), said); expect(who, `${where}: the needed box turns rose`, (await page.locator('.bx.lost b').allInnerTexts()).join() === String(s.need));
				if (s.move === 'note') expect(who, `${where}: the open minutes are silent`, (await page.text('.ep.two')).trim() === `${s.need} silent`); else expect(who, `${where}: \`i\` drove on`, await marker(page) === s.i + 1);
				await page.back(); expect(who, `${where}: and all is undone`, await marker(page) === s.i && JSON.stringify(await sheetOf(page)) === noted(list, s.i, ticks) && (await page.text('.say.slip strong')) === (s.move === 'note' ? 'Not there yet' : 'Your move, undone'));
			}
			await move(s.move);
		}
		const last = looks(list, T).at(-1); await won(id); expect(who, `${id} is solved`, (await page.text('.dock .end strong')) === (n ? `Solved with ${n} slip${n > 1 ? 's' : ''}` : 'Solved, no slips'));
		expect(who, `${id}: both episodes are lit`, (await page.locator('.tile.pair b').allInnerTexts()).join() === [last.need, last.now].join() && (await page.locator('.bx.got b').allInnerTexts()).join() === String(last.need));
		expect(who, `${id}: the answer`, (await page.text('.dock .end p')).startsWith(ticks ? `${last.i + 1} looks` : `Positions ${last.says} and ${last.i}.`));
		await hit('.dock .acts .quiet'); await page.waitForSelector('dialog[open] .looks'); expect(who, `${id}: one row for each look`, await page.locator('.looks tbody tr').count() === last.i + 1); if (keys) await page.keyboard.press('Escape'); else await hit('#sheet .go');
		await page.waitForFunction(() => !document.querySelector('dialog[open]')); await hit('.dock .acts .go');
	}
	await walk('hash-guided', GUIDED, true);
	const choose = (i) => (keys ? page.keyboard.press('ABCD'[i]) : hit(at('.opt', i)));
	const answer = async (id, right, wrongs) => {
		await on(id); for (const i of wrongs) { await choose(i); await next(); expect(who, `${id}, answer ${i} gets a question`, (await page.text('.why-not')).endsWith('?')); await next(); }
		expect(who, `${id}: the board gives nothing away`, await page.locator('.sheet .eq, .sheet .road').count() === 0); await choose(right); await next(); await page.waitForSelector('.opt.right'); await page.waitForSelector('.board.pair'); await next();
	};
	await answer('hash-later', 1, slip ? [0, 2, 3] : []);
	await walk('hash-where', WHERE);
	await answer('hash-twin', 1, slip ? [0, 2, 3] : []);
	if (slip) { await on('hash-solo'); await move('found'); await page.waitForSelector('.after'); expect(who, 'one slip ends the list', (await page.text('.after')) === 'One slip, so you get another list.'); await next(); await page.waitForFunction(() => /70 minutes/.test(document.querySelector('.lead').textContent)); await walk('hash-solo', SOLO[1], false, 0); } else await walk('hash-solo', SOLO[0]);
	await on('hash-python'); expect(who, 'the names hold the values', (await page.text('.vars')).replace(/\s+/g, ' ').trim() === 'i = 0 now = 28 need = 39' && JSON.stringify(await sheetOf(page)) === '{"28":"position 0"}'); await next();

	await on('hash-lines'); const [list, T] = LINES;
	for (const s of looks(list, T)) {
		expect(who, `the ${s.move} button is lit`, await page.locator(`.lit[data-row="${s.move}"]`).count() === 1);
		if (slip) for (const w of ['partner', 'lengths', 'found', 'note'].filter((x) => x !== s.move)) {
			await hit(`[data-line="${w}"]`); await page.waitForSelector('.board.bad'); expect(who, `${w} at ${s.now} says what it does`, /^That line, played out\s+This line/.test(await page.text('.say.slip'))); expect(who, `${w} at ${s.now} is seen on the board`, await page.locator('.bx.lost, .tile.miss').count() > 0);
			await page.back(); expect(who, 'the values are back', (await page.text('.vars')).replace(/\s+/g, ' ').trim() === `i = ${s.i} now = ${s.now} need = ${s.need}` && JSON.stringify(await sheetOf(page)) === noted(list, s.i));
		}
		await hit(`[data-line="${s.move}"]`); if (s.move === 'note') expect(who, 'a right line says what it wrote', (await page.text('.say .did')).includes(`wrote ${s.i} in box ${s.now}`));
	}
	await won('hash-lines'); expect(who, 'each button has its line', (await page.locator('.line-slot').allInnerTexts()).map((x) => x.trim()).join('; ') === 'notes[now] = i; return notes[need], i'); await next();

	await on('hash-run'); const LN = { found: 5, note: 6 }, dict = (i) => `{${RUN[0].slice(0, i).map((x, k) => `${x}: ${k}`).join(', ')}}`;
	if (slip) for (const i of [0, 1, 2, 3, 4, 7]) { await hit(at('.ln', i)); expect(who, `line ${i + 1} is no slip`, await page.locator('.say.slip').count() === 0 && (await page.text('.say')).length > 20); }
	for (const s of looks(...RUN)) {
		await page.waitForFunction((x) => document.querySelector('.vars').textContent.includes('now = ' + x), s.now); expect(who, `the values at ${s.now}`, (await page.text('.vars')).replace(/\s+/g, ' ').trim() === `i = ${s.i} now = ${s.now} need = ${s.need} notes = ${dict(s.i)}`, await page.text('.vars'));
		if (slip) { await hit(at('.ln', LN[other(s.move)])); expect(who, 'a wrong line gets its reason', (await page.text('.say.slip')).includes(`${s.need} in notes`) && (await page.text('.say.slip')).includes(s.says < 0 ? 'False' : 'True')); } await hit(at('.ln', LN[s.move]));
	}
	await won('hash-run'); expect(who, 'the code answers', (await page.text('.dock .end')).startsWith('The answer is 1, 4') && /Positions 1 and 4 hold 24 and 43 minutes/.test(await page.text('.dock .end')), await page.text('.dock .end')); await next();

	await on('hash-fill'); const pieces = await page.locator('.piece').allInnerTexts(), put = (p) => hit(at('.piece', pieces.indexOf(p)));
	if (slip) for (const [a, b, bad] of [['now', 'need', 2], ['i', 'target', 2], ['target', 'i', 2], ['need', 'i', 1]]) { await put(a); await put(b); await next(); expect(who, `${a} and ${b}: ${bad} reasons`, await page.locator('.end.bad li').count() === bad && !/undefined/.test(await page.text('.end.bad'))); await next(); }
	if (!slip) await put('need'); await put('now'); await next(); await won('hash-fill'); expect(who, 'the filled code is right', (await page.locator('.gapbox.right').allInnerTexts()).map((x) => x.trim()).join() === 'need,now'); await next();

	await on('hash-order'); const tray = (await page.locator('.piece').allInnerTexts()).map((x) => x.trim()), RIGHT = ['need = target - now', 'if need in notes:', 'return notes[need], i', 'notes[now] = i'], place = (p) => (keys ? page.keyboard.press(String(tray.indexOf(p) + 1)) : hit(at('.piece', tray.indexOf(p))));
	const placed = async () => (await page.locator('.lineslot').allInnerTexts()).map((x) => x.trim());
	if (slip) {
		for (const p of [RIGHT[0], RIGHT[3], RIGHT[1], RIGHT[2]]) await place(p); await next(); let said = await page.text('.end.bad'); expect(who, 'the first wrong line gets the reason', said.includes('notes[now] = i fills the box before anyone has looked') && said.includes('it returns 1, 1'), said);
		expect(who, 'the right line stays, the rest is dim', (await page.locator('.lineslot').evaluateAll((a) => a.map((x) => ['right', 'wrong', 'below'].find((c) => x.classList.contains(c))).join())) === 'right,wrong,below,below'); await next(); expect(who, 'the wrong lines go back', String(await placed()) === String([RIGHT[0], '', '', '']));
		for (const p of [RIGHT[2], RIGHT[1], RIGHT[3]]) await place(p); await next(); said = await page.text('.end.bad'); expect(who, 'the same place wrong twice brings the first hint', said.includes('Which line asks the sheet?') && said.includes('You know what you need') && await page.locator('.tally span').count() === 1, said); await hit(at('.lineslot', 3)); expect(who, 'a tap on a line sends them back too', String(await placed()) === String([RIGHT[0], '', '', '']));
		for (const p of RIGHT.slice(1)) await place(p);
	} else for (const p of RIGHT) await place(p);
	expect(who, 'the four lines stand in order', String(await placed()) === String(RIGHT), String(await placed())); await next(); await won('hash-order'); expect(who, 'all eight lines light up', await page.locator('.ln.ran').count() === 8); await next();

	await on('hash-clues'); const bits = await page.locator('.bitt').allInnerTexts(), bit = (s) => at('.bitt', bits.findIndex((b) => b.startsWith(s)));
	if (slip) { await hit(bit('The scarf')); await hit(bit('Every ball')); expect(who, 'the second miss marks a clue', await page.locator('.bitt.look').count() === 1); } for (const c of ['exactly', 'in no', 'only once', 'the numbers']) await hit(bit(c)); await won('hash-clues'); await next();
	if (slip) { await ask('hash-box-again', 28, 42, 70, [26], [33, 28, 45, 26]); await answer('hash-later-again', 3, [0]); await answer('hash-twin-again', 0, [1]); }
	await on('hash-card'); if (phone) notes.set('card, first screen', await page.evaluate(() => { const end = document.getElementById('dock').getBoundingClientRect().top, walk = document.createTreeWalker(document.getElementById('main'), NodeFilter.SHOW_TEXT); let c = 0; while (walk.nextNode()) { const r = document.createRange(); r.selectNodeContents(walk.currentNode); if (r.getBoundingClientRect().top < end) c += walk.currentNode.data.split(/\s+/).filter((w) => /[a-z0-9]/i.test(w)).length; } return c; }));
	await hit(at('.tabs button', 1)); expect(who, 'the card keeps both functions', /can_fill/.test(await page.text('.card .code')) && await page.locator('.card .fresh-line').count() === 5); await hit('.dock .acts .go');
	// The solo board is not on the list: its second drive was clean.
	await on('hash-done'); const rows = await page.locator('.slip-list > li').count(), body = await page.text('section.done'); expect(who, 'the end lists what slipped', rows === (slip ? 14 : 0), String(rows)); expect(who, 'the end is honest', slip ? !/No slips/.test(body) : /No slips and no hints on all 13 steps/.test(body), body.slice(-200)); expect(who, 'the end counts the tries', body.includes(tries === 1 ? 'By hand it took 1 try' : `By hand it took ${tries} tries`));
	if (slip) { await hit('.slip-list li:has-text("Build the loop") button'); await on('hash-order'); for (const p of RIGHT) await place(p); await next(); await won('replay'); await next(); await on('hash-done'); expect(who, 'a clean replay leaves the list', await page.locator('.slip-list > li').count() === 13); }
	await hit('.dock .acts .go'); await page.waitForSelector('#home:not([hidden])'); expect(who, 'the list says finished', /Hash maps\s+Finished/.test(await page.text('#home')), await page.text('#home')); await page.context().close();
}

/* ---- Every sentence for every episode and drive, and every order of the lines. The orders are run here, as Python would run them. */
async function truth(browser, name) {
	const who = `${name} truth`, page = await open(browser, who); let n = 0;
	const said = await page.evaluate(() => { const out = []; for (const ticks of [true, false]) for (let now = 20; now < 50; now++) for (let need = 20; need < 50; need++) for (const list of [[need, now], [21, now], [need, 21, need, now]]) { const i = list.length - 1, d = { list, target: now + need, ticks }, s = { i, found: false }, P = ticks ? hashTicks : hashPlaces, r = P.right(s, d), w = r === 'note' ? 'found' : 'note', t = P.apply(s, r); out.push([ticks, list, now, need, r, P.wrong(s, w, d), P.prompt(s, d), P.hint(s, d, 1), P.hint(s, d, 2), P.slip(s, w, d), P.did(s, r, t, d), r === 'found' ? P.solved(t, d, [1, 2]).text : '']); } return out; });
	for (const [ticks, list, now, need, right, wrong, prompt, hint1, hint2, slip, did, solved] of said) {
		const says = list.slice(0, -1).lastIndexOf(need), where = `${list} for ${now + need}`; n++; checks += 6;
		if ((says < 0) !== (right === 'note')) failures.add(`${who}: ${where}: ${right}`);
		if (says >= 0 ? !wrong.startsWith(ticks ? `Box ${need} is ticked: ${need} + ${now} is ${need + now}` : `Box ${need} says ${says}: ${need} + ${now} is ${need + now}`) : !wrong.startsWith(`Box ${need} is empty`) || wrong.includes('first') !== (need === now)) failures.add(`${who}: ${where}: ${wrong}`);
		if (/\bnow\b/.test(wrong)) failures.add(`${who}: ${where}: a claim about now: ${wrong}`); if (prompt !== `${now} needs ${need}. Look in box ${need}.` || !hint1.includes(`${need} minutes are open`)) failures.add(`${who}: ${where}: ${prompt} ${hint1}`);
		if (hint2.endsWith('Tap Note it.') !== says < 0) failures.add(`${who}: ${where}: ${hint2}`); if (says < 0 && !did.startsWith(`Box ${need} was empty, so box ${now}`)) failures.add(`${who}: ${where}: ${did}`); if (says >= 0 && !ticks && !solved.startsWith(`Positions ${says} and ${list.length - 1}.`)) failures.add(`${who}: ${where}: ${solved}`);
		for (const t of [wrong, hint1, hint2, slip, did ?? '', solved]) if (/undefined|null|NaN/.test(t)) failures.add(`${who}: ${where}: ${t}`); told.set(wrong.replace(/\d+/g, '#'), wrong);
	}
	// By hand, on the board itself: what the second hint says about each episode.
	for (const [i, v] of HAND.entries()) { await page.go('hash-story'); await page.go('hash-hand'); await page.press(at('.tile', i)); await page.tap('#hint'); await page.tap('#hint'); const say = await page.text('.say'); expect(who, `hint for ${v}`, say.includes(`66 - ${v} = ${66 - v}`) && say.includes(HAND.includes(66 - v) && 66 - v !== v ? 'is in the list' : 'start with another'), say); }
	// Every order of the four lines. `run` does what Python does with them: a value that is missing, a return in the wrong place and an empty box stop it.
	const NOTE = 'notes[now] = i', IF = 'if need in notes:', NEED = 'need = target - now', RET = 'return notes[need], i', TRAY = [NOTE, IF, NEED, RET], RIGHT = [NEED, IF, RET, NOTE];
	const run = (order) => { const list = [26, 35, 29, 43, 28, 41], box = new Map(); if (order.indexOf(RET) !== order.indexOf(IF) + 1) return null; for (let i = 0; i < list.length; i++) { let need = null; for (const x of order) { if (x === NEED) need = 70 - list[i]; if (x === NOTE) box.set(list[i], i); if (x === IF) { if (need === null) return null; if (box.has(need)) return [box.get(need), i].join(', '); } } } return 'None'; };
	const all = (a) => (a.length < 2 ? [a] : a.flatMap((x, i) => all([...a.slice(0, i), ...a.slice(i + 1)]).map((r) => [x, ...r]))); let valid = 0;
	for (const order of all(TRAY)) {
		if (String(order) === String(RIGHT)) continue; const first = order.findIndex((x, i) => x !== RIGHT[i]), gives = run(order);
		await page.go('hash-story'); await page.go('hash-order'); for (const x of order) await page.tap(at('.piece', TRAY.indexOf(x))); await page.press('.acts .go'); const text = await page.text('.end.bad');
		expect(who, `${order.join(' / ')}: the first wrong line is named`, text.startsWith(order[first]) && /\?/.test(text) && (await page.locator('.lineslot.right').count()) === first, text); expect(who, `${order.join(' / ')}: ${gives ? 'it runs, and the result is told' : 'no result is claimed'}`, gives ? text.includes(`returns ${gives}`) : !text.includes('returns'), text); if (gives) valid++;
	}
	expect(who, 'two wrong orders are valid Python', valid === 2, String(valid)); expect(who, 'the right order finds the pair', run(RIGHT) === '2, 5', run(RIGHT));
	await page.context().close();
}

/* ---- Players with a habit, on all six lists. Two of them read the sheet, but not the right box. */
async function players(browser, name) {
	const who = `${name} players`, page = await open(browser, who, { hash: '#hash-solo' });
	const HABITS = { 'always Note it': () => 'note', 'always Found it': () => 'found', 'in turn, Note it first': (t) => ['note', 'found'][t % 2], 'in turn, Found it first': (t) => ['found', 'note'][t % 2], 'Found it beside a filled box': (t, s, list) => (list.slice(0, s.i).some((x) => Math.abs(x - s.need) === 1 || Math.abs(x - s.need) === 10) ? 'found' : 'note') };
	let before = SOLO.at(-1); const table = {};
	for (const [k, f] of Object.entries({ ...HABITS, 'counts the looks of the last list': null })) { let solved = 0; before = SOLO.at(-1); for (const s of SOLO) { const all = looks(...s), n = looks(...before).length; if (all.every((x, t) => (f ? f(t, x, s[0]) : t === n - 1 ? 'found' : 'note') === x.move)) solved++; before = s; } table[k] = solved; expect(who, `${k} solves no list`, solved === 0, String(solved)); }
	// The same on the page, which has to agree about every list.
	const seen = await page.evaluate(() => { const wake = () => document.querySelectorAll('[data-born]').forEach((x) => { x.dataset.born = -1e6; }), out = {}; for (const [k, f] of Object.entries({ note: () => 'note', found: () => 'found', turn: (t) => ['note', 'found'][t % 2], hints: null })) { log['hash-solo'].deal = -1; wake(); document.querySelector('#again').click(); const drives = []; let t = 0; for (let i = 0; i < 300 && drives.length < 6; i++) { wake(); if (document.querySelector('.dock.win')) { drives.push('solved'); break; } if (document.querySelector('.after')) { drives.push(document.querySelector('.lead').textContent.match(/\d+/)[0]); document.querySelector('.dock .go').click(); t = 0; continue; } if (f) document.querySelector(`[data-move="${f(t++)}"]`).click(); else { document.querySelector('#hint').click(); document.querySelector('#hint').click(); } } out[k] = drives.join(); } return out; });
	for (const [k, v] of Object.entries(seen)) expect(who, `${k} is sent back by every list`, v === SOLO.map((s) => s[1]).join(), v); if (name === 'chromium') console.log('Solo lists solved out of 6:', Object.entries(table).map(([k, v]) => `${k}: ${v}`).join('; '));
	// The first hint is free and says what the second one costs.
	await page.evaluate(() => sessionStorage.clear()); await page.goto('about:blank'); await page.goto(url + '#hash-solo'); await page.settle(); await page.tap('#hint'); expect(who, 'the first hint is free and warns', await page.locator('.slips').count() === 0 && /The next hint names the move and counts as a slip/.test(await page.text('.say')) && /counts as a slip/.test(await page.getAttribute('#hint', 'title'))); await page.tap('#hint'); expect(who, 'the second one ends the list', (await page.text('.slips')) === '1 slip' && /The hint named the move/.test(await page.text('.after')));
	await page.go('hash-where'); await page.tap('#hint'); await page.tap('#hint'); expect(who, 'on the other boards it is only a hint', await page.locator('.slips').count() === 0 && await page.locator('[data-move="note"].ring').count() === 1); await page.context().close();
}

/* ---- Five sizes. While there is a decision to make, the episode, the sum, the whole sheet and the buttons are in view. */
async function sizes(browser, name) {
	await Promise.all(SIZES.map(async ([width, height]) => {
		const who = `${name} ${width}x${height}`, page = await open(browser, who, { width, height }); await page.emulateMedia({ reducedMotion: 'reduce' });
		const hidden = (list) => page.evaluate((list) => { const main = document.getElementById('main').getBoundingClientRect(), out = []; for (const q of list) for (const x of document.querySelectorAll(q)) { if (!x.checkVisibility()) continue; const r = x.getBoundingClientRect(), m = x.closest('main') ? main : { top: 0, bottom: innerHeight, left: 0, right: innerWidth }; if (r.top < m.top - 1 || r.bottom > m.bottom + 1 || r.left < -1 || r.right > innerWidth + 1) out.push(q); } const m = document.getElementById('main'); if (document.documentElement.scrollWidth > innerWidth || m.scrollWidth > m.clientWidth) out.push('sideways scroll'); return [...new Set(out)].join(); }, list);
		const spill = () => page.evaluate(() => { const b = document.querySelector('main .sheet'); if (!b) return ''; const q = b.getBoundingClientRect(), out = []; for (const x of b.querySelectorAll('.tile, .mark span, .ep, .eq, .before, .bx, .bx b, .bx em, .goal-name')) { const r = x.getBoundingClientRect(); if (r.width && (r.left < q.left - 1 || r.right > q.right + 1 || r.bottom > q.bottom + 1)) out.push(x.className); } for (const x of b.querySelectorAll('.bx.full')) { const [a, z] = [x.querySelector('b'), x.querySelector('em')].map((y) => y?.getBoundingClientRect()); if (z && a.right > z.left + 3 && a.bottom > z.top + 6) out.push('a number covers its position'); } const e = b.querySelector('.eq')?.getBoundingClientRect(), f = b.querySelector('.before')?.getBoundingClientRect(); if (e && f?.width && e.right > f.left && b.querySelector('.before').textContent) out.push('the sums touch'); return [...new Set(out)].join(); });
		for (const id of STEPS) { await page.go(id); const bad = await hidden([]); expect(who, `${id} has no sideways scroll`, !bad, bad); const s = await spill(); expect(who, `${id}: nothing leaves the board`, !s, s); }
		await page.go('hash-ends'); expect(who, 'the two markers are in view', !(await hidden(['.cells', '.road', '.sum', '[data-move]']))); await page.go('hash-box'); let bad = await hidden(['.cells', '.eq', '.bxs']); expect(who, 'the sheet to tap is in view', !bad, bad);
		const target = await page.locator('.bx').first().boundingBox(); expect(who, 'a box to tap is 44 px high', target.height >= 43.5, String(target.height));
		for (const id of ['hash-later', 'hash-twin']) { await page.go(id); bad = await hidden(['.bxs', '.opt', '.acts .go']); expect(who, `${id}: sheet and answers are in view`, !bad, bad); }
		for (const [id, game] of [['hash-guided', GUIDED], ['hash-where', WHERE], ...SOLO.map((s) => ['hash-solo', s])]) {
			if (id === 'hash-solo') { await page.evaluate((k) => { log = { 'hash-solo': { name: '', lines: [], misses: 0, hints: 0, deal: k - 1 } }; go('hash-solo'); }, SOLO.indexOf(game)); await page.settle(); } else await page.go(id);
			for (const s of looks(...game)) { bad = [await hidden(['.cells', '.eq', '.bxs', '[data-move]']), await spill()].filter(Boolean).join(); expect(who, `${id} at ${s.now}`, !bad, bad); if (s.i > 4 && id !== 'hash-solo') { await page.move(other(s.move)); bad = await hidden(['.bxs', '[data-move]']); expect(who, `${id} at ${s.now}, a wrong move`, !bad, bad); } await page.move(s.move); }
			if (id === 'hash-where' && height > 700) { bad = await hidden(['.growth']); expect(who, 'the chart is in view', !bad, bad); }
		}
		await page.go('hash-lines'); bad = await hidden(['.bxs', '.vars', '.lit .move-name', '.piece']); expect(who, 'the lines and the lit button are in view', !bad, bad);
		await page.go('hash-run'); for (const s of looks(...RUN).slice(0, -1)) { await page.press(at('.ln', 6)); await page.waitForTimeout(360); if (height > 700) { bad = await hidden(['.vars', '.ln.big']); expect(who, `the run at ${s.now}`, !bad, bad); } }
		await page.go('hash-order'); for (const k of [2, 1, 3, 0]) { bad = await hidden(['.lineslot.next', '.piece:not(.used)', '.acts .go']); expect(who, 'the next place and the lines are in view', !bad, bad); await page.press(at('.piece', k)); } await page.press('.acts .go'); await page.waitForSelector('.dock.win');
		await page.context().close();
	}));
	const who = `${name} 200% text`, big = await open(browser, who); await big.addStyleTag({ content: 'html { font-size: 200% !important; }' });
	for (const id of STEPS) { await big.go(id); const off = await big.evaluate(() => [...document.querySelectorAll('main *, .dock *')].filter((x) => x.checkVisibility() && !x.closest('.code, .sr, .sheet') && x.getBoundingClientRect().right > innerWidth + 1 && x.textContent.trim()).map((x) => x.className || x.tagName).slice(0, 3)); expect(who, `${id} stays inside`, !off.length, off.join()); }
	await big.go('hash-guided'); for (const s of looks(...GUIDED)) await big.move(s.move); await big.waitForSelector('.dock.win'); await big.go('hash-order'); for (const k of [2, 1, 3, 0]) await big.press(at('.piece', k)); await big.press('.acts .go'); expect(who, 'the loop can be built', await big.locator('.dock.win').count() === 1); await big.context().close();
}

/* ---- Fingers, held keys, dragged lines, and the way back. */
async function rest(browser, name) {
	const who = `${name} rest`, page = await open(browser, who);
	const middle = async (selector) => { const b = await page.locator(selector).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; }, twice = async (selector) => { await page.settle(); const p = await middle(selector); await page.touchscreen.tap(...p); await page.waitForTimeout(110); await page.touchscreen.tap(...p); await page.waitForTimeout(80); };
	await page.go('hash-guided'); await twice('[data-move="note"]'); expect(who, 'a double tap on Note it is one note', JSON.stringify(await sheetOf(page)) === '{"40":"ticked"}'); for (const s of looks(...GUIDED).slice(1, -1)) await page.move(s.move); await twice('[data-move="found"]'); expect(who, 'a double tap on Found it keeps the result', page.url().endsWith('#hash-guided') && await page.locator('.dock.win').count() === 1);
	await page.go('hash-where'); for (const m of ['note', 'note', 'note']) { await page.tap(`[data-move="${m}"]`); await page.waitForTimeout(370); } expect(who, 'quick taps all count, while the notes still fly', Object.keys(await sheetOf(page)).length === 3); await page.waitForTimeout(350); expect(who, 'nothing is left in the air', await page.locator('.flying').count() === 0);
	await page.go('hash-guided'); for (let i = 0; i < 12; i++) await page.keyboard.down('f'); await page.keyboard.up('f'); expect(who, 'a held key is one slip', (await page.text('.slips')) === '1 slip'); await page.back(); await page.keyboard.press('n'); expect(who, 'N notes too', Object.keys(await sheetOf(page)).length === 1);
	// The sheet takes the finger: a slide moves the choice, letting go beside it chooses nothing, and a box that was tried is not asked twice.
	await page.go('hash-box'); const [ax, ay] = await middle(bx(22)), [zx, zy] = await middle(bx(35)); await page.mouse.move(ax, ay); await page.mouse.down(); await page.mouse.move(zx, zy, { steps: 6 }); expect(who, 'a slide lights one box and chooses nothing yet', (await page.locator('.bx.up b').allInnerTexts()).join() === '35' && await page.locator('.dock.win').count() === 0); await page.mouse.move(zx, zy + 260, { steps: 5 }); await page.mouse.up(); expect(who, 'letting go beside the sheet chooses nothing', await page.locator('.slips').count() === 0 && await page.locator('.dock.win').count() === 0);
	await twice(bx(36)); expect(who, 'a double tap on a box is one slip', (await page.text('.slips')) === '1 slip'); await page.tap('#hint'); expect(who, 'the first hint rings the road', await page.locator('.road.ring').count() === 1); await page.tap('#hint'); expect(who, 'the second one rings the box', (await page.locator('.bx.ring b').allInnerTexts()).join() === '35'); await page.box(36); expect(who, 'a box that was tried costs nothing', (await page.text('.slips')) === '1 slip'); await twice(bx(35)); expect(who, 'a double tap on the answer keeps it', page.url().endsWith('#hash-box') && await page.locator('.dock.win').count() === 1);
	const ringed = () => page.evaluate(() => { const r = document.querySelector('.ring'); return !!r && r.checkVisibility() && r.getBoundingClientRect().width > 10; });
	for (const id of ['hash-ends', 'hash-guided', 'hash-lines', 'hash-run', 'hash-fill', 'hash-order']) { await page.go(id); for (const k of [1, 2]) { await page.tap('#hint'); expect(who, `hint ${k} on ${id} rings something`, await ringed()); } } for (const id of ['hash-later', 'hash-twin']) { await page.go(id); await page.tap('#hint'); expect(who, `the hint on ${id} rings the sheet`, await page.locator('.bxs.ring').count() === 1); }
	// Lines by drag: into a chosen place, over a line that is there, and beside everything.
	await page.go('hash-story'); await page.go('hash-order'); const lines = async () => (await page.locator('.lineslot').allInnerTexts()).map((x) => x.trim()), drag = async (p, x, y) => { const [a, b] = await middle(at('.piece', p)); await page.mouse.move(a, b); await page.mouse.down(); await page.mouse.move(x, y, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(280); };
	let [x, y] = await middle(at('.lineslot', 2)); await drag(3, x, y); expect(who, 'a drag puts a line where it is dropped', (await lines())[2] === 'return notes[need], i', String(await lines())); await drag(0, x, y); expect(who, 'the line that stood there goes back', (await lines())[2] === 'notes[now] = i' && await page.locator('.piece.used').count() === 1); await drag(1, 195, 60); expect(who, 'a drop beside the code flies back', await page.locator('.piece.used').count() === 1);
	await page.tap('#hint'); await page.go('hash-story'); await page.go('hash-order'); await page.press(at('.piece', 0)); await page.press(at('.piece', 2)); await page.tap('#hint'); await page.tap('#hint'); expect(who, 'a hint finds the line that stands too low', /placed too low/.test(await page.text('.say')) && await page.locator('.lineslot >> nth=1').evaluate((s) => s.classList.contains('ring'))); await page.keyboard.press('Backspace'); expect(who, 'Backspace takes back the last line', String(await lines()) === String(['notes[now] = i', '', '', ''])); await page.press(at('.lineslot', 0)); expect(who, 'a tap takes back a line', !(await lines()).some(Boolean));
	for (const k of [0, 1, 2, 3]) await page.press(at('.piece', k)); await twice('.acts .go'); expect(who, 'a double tap on Check checks once', await page.locator('.end.bad').count() === 1); await page.keyboard.press('3'); expect(who, 'a key after a wrong order starts again with that line', String(await lines()) === String(['need = target - now', '', '', '']));
	const [ga, gb] = await middle(at('.piece', 1)); await page.mouse.move(ga, gb); await page.mouse.down(); await page.mouse.move(ga + 40, gb - 90, { steps: 4 }); await page.evaluate(() => document.querySelector('#again').click()); await page.mouse.up(); await page.waitForTimeout(300); expect(who, 'no line is left in the air', await page.locator('.flying').count() === 0);
	// Reload, Back, and the switch between lessons.
	await page.go('hash-where'); await page.reload(); await page.settle(); expect(who, 'a reload stays on the step', page.url().endsWith('#hash-where')); await page.goBack(); expect(who, 'Back goes to the step before', page.url().endsWith('#hash-order'), page.url()); await page.go('hash-solo'); await page.tap('[data-lesson="two-pointers"]'); await page.waitForFunction(() => location.hash === '#drive-story'); await page.settle(); await page.go('drive-guided'); expect(who, 'the first lesson has its own markers', (await page.locator('main .mark').allInnerTexts()).join() === 'l,r'); await page.tap('[data-lesson="hash-map"]'); await page.waitForFunction(() => location.hash === '#hash-solo');
	expect(who, 'the open lesson is in view in the strip', await page.evaluate(() => { const b = document.querySelector('.which [aria-pressed="true"]').getBoundingClientRect(), w = document.querySelector('.which').getBoundingClientRect(); return b.left >= w.left - 1 && b.right <= w.right + 1; }));
	await page.emulateMedia({ reducedMotion: 'reduce' }); await page.go('hash-guided'); await page.move('found'); expect(who, 'with reduced motion a wrong move is still shown', await page.locator('.bx.lost').count() === 1); await page.back(); await page.move('note'); expect(who, 'and nothing flies', await page.locator('.flying').count() === 0); await page.emulateMedia({ reducedMotion: null });
	const small = await page.evaluate(async (steps) => { const out = []; for (const id of steps) { location.hash = id; await new Promise((r) => setTimeout(r, 60)); for (const x of document.querySelectorAll('button, select, [role="button"]')) { if (!x.checkVisibility()) continue; const r = x.getBoundingClientRect(), tip = x.title || x.closest('[title]'); if (r.height < 43.5 && !x.matches('.ln, .bitt, .gapbox, .lineslot')) out.push(`${id} ${x.className || x.id} is ${Math.round(r.height)} high`); if (!tip && x.ariaDisabled !== 'true') out.push(`${id} ${x.className || x.id} has no tooltip`); if (!x.disabled && x.ariaDisabled !== 'true' && getComputedStyle(x).cursor !== 'pointer') out.push(`${id} ${x.className} has no pointer`); } } return [...new Set(out)].slice(0, 6); }, STEPS); expect(who, 'controls are large, named and look alive', !small.length, small.join('; '));
	await page.go('hash-order'); const free = await page.locator('.lineslot').first().evaluate((s) => { const r = s.getBoundingClientRect(), c = getComputedStyle(s, '::after'); return r.height - 2 * parseFloat(c.top); }); expect(who, 'a place for a line takes a finger', free >= 43.5, String(free));
	await page.context().close();
}

async function axe(browser, name) {
	let Axe = null; try { Axe = (await import('@axe-core/playwright')).default; } catch { return failures.add('axe is not installed'); }
	const who = `${name} axe`, page = await open(browser, who), scan = async (what) => { await page.waitForTimeout(450); const v = (await new Axe({ page }).analyze()).violations; expect(who, what, !v.length, v.map((x) => `${x.id} ${x.nodes.map((n) => n.target).slice(0, 3).join(' ')}`).join('; ')); };
	for (const id of STEPS) { await page.go(id); await scan(id); }
	await page.go('hash-ends'); await page.move('r'); await page.move('r'); await scan('the pair is lost'); await page.go('hash-box'); await page.box(25); await page.box(24); await scan('two wrong boxes'); await page.box(35); await scan('the right box');
	await page.go('hash-where'); const run = looks(...WHERE); for (const s of run.slice(0, -1)) await page.move(s.move); await page.tap('[data-move="note"]'); await page.waitForTimeout(100); await scan('a wrong move'); await page.move('found'); await scan('a won board'); await page.press('.acts .quiet'); await scan('the sheet of looks'); await page.press('#sheet .go');
	await page.go('hash-order'); for (const k of [2, 0, 1, 3]) await page.press(at('.piece', k)); await scan('four lines placed'); await page.press('.acts .go'); await scan('a wrong order'); await page.press('.acts .go'); for (const k of [1, 3, 0]) await page.press(at('.piece', k)); await page.press('.acts .go'); await scan('the right order'); await page.context().close();
}

/* ---- The agreed buttons, at rest, hovered and pressed. Boxes and tiles are the board, and the board may have colours. */
async function flat(browser, name) {
	const who = `${name} flat`;
	for (const [width, height] of [[390, 844], [1280, 800]]) {
		const page = await open(browser, who, { width, height });
		const look = (where) => page.evaluate((where) => {
			const out = [], css = getComputedStyle, shown = (x) => x.checkVisibility() && x.getBoundingClientRect().width > 0, HUES = ['84, 221, 206', '186, 171, 254', '164, 215, 108', '243, 185, 87', '248, 117, 132'];
			for (const x of document.querySelectorAll('button, [role="button"], .opt, .move-name, .line-slot, .board, .say, .code')) { if (!shown(x)) continue; const c = css(x), id = `${where}: ${x.className || x.id}`; if (c.boxShadow !== 'none') out.push(`${id} has a shadow`); if (/gradient/.test(c.backgroundImage)) out.push(`${id} has a gradient`); if (c.borderBottomWidth !== c.borderTopWidth || c.borderBottomColor !== c.borderTopColor) out.push(`${id} has another edge at the bottom`); if (!x.matches('.tile, .bx') && ((c.translate !== 'none' && c.translate !== '0px') || (x.matches('button') && HUES.some((h) => c.backgroundColor === `rgb(${h})`)))) out.push(`${id} is moved or coloured`); }
			const go = [...document.querySelectorAll('.go')].filter((x) => shown(x) && (!document.querySelector('dialog[open]') || x.closest('dialog'))), moves = [...document.querySelectorAll('.move')].filter(shown); if (go.length + (moves.length ? 1 : 0) > 1) out.push(`${where}: ${go.length} primary buttons beside ${moves.length} moves`); for (const x of go) if (!x.disabled && !['rgb(241, 242, 244)', 'rgb(228, 229, 231)', 'rgb(215, 215, 217)'].includes(css(x).backgroundColor)) out.push(`${where}: the primary button is not neutral`);
			return out;
		}, where);
		const see = async (where) => { await page.waitForTimeout(190); checks++; for (const b of await look(`${width} ${where}`)) failures.add(`${who}: ${b}`); };
		for (const id of STEPS) {
			await page.go(id); await see(id);
			for (const kind of ['.go:not(:disabled)', '.move', '.piece', '.lineslot', '.bx']) { const el = page.locator(`main ${kind}, .dock ${kind}`).first(); if (!await el.count() || (kind === '.bx' && id !== 'hash-box')) continue; const box = () => el.evaluate((x) => { const r = x.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(); }), rest = await box(), b = await el.boundingBox(); await page.mouse.move(b.x + 12, b.y + b.height / 2); await see(`${id}, hover ${kind}`); await page.mouse.down(); await see(`${id}, pressed ${kind}`); expect(who, `${id}: ${kind} stays in place`, rest === await box()); await page.mouse.move(2, 2); await page.mouse.up(); await page.waitForTimeout(60); }
		}
		await page.context().close();
	}
}

const PARTS = { right: (b, n) => lesson(b, n, 'right'), wrong: (b, n) => lesson(b, n, 'wrong'), keys: (b, n) => (n === 'chromium' ? lesson(b, n, 'keys') : null), truth, players, sizes, rest, axe, flat };
for (const [name, type, options] of [['chromium', chromium, { channel: 'chrome' }], ['webkit', webkit, {}]]) {
	if (only && only !== name) continue;
	const browser = await type.launch(options), groups = [['rest'], ['right', 'wrong'], ['keys', 'truth'], ['players', 'axe'], ['sizes'], ['flat']].map((g) => g.filter((k) => !parts || parts.includes(k)));
	try { for (const group of groups) await Promise.all(group.map((k) => Promise.resolve(PARTS[k](browser, name)).catch((e) => failures.add(`${name} ${k}: stopped, ${e.message.split('\n').slice(0, 6).join(' ')} ${e.stack.match(/check-hash\.mjs:\d+/g)?.slice(0, 3).join(' ')}`)))); } finally { await browser.close(); }
}
if (notes.size) { console.log('Words before the first move:', [...notes].map(([k, v]) => `${k} ${v}`).join(', ')); for (const [k, v] of notes) expect('words', k, v <= (/card/.test(k) ? 120 : ['hash-later', 'hash-twin'].includes(k) ? 60 : 35), String(v)); }
if (told.size) console.log(`Reasons for wrong moves, one of each kind:\n  ${[...told.values()].join('\n  ')}`);
for (const f of failures) console.log('FAIL', f);
console.log(failures.size ? `${failures.size} of ${checks} failed` : `All ${checks} checks passed`);
process.exit(failures.size ? 1 : 0);
