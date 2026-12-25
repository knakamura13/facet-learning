/*
 * Plays the prefix sums lesson of index.html from its first step to its last, tries to break it, and exits 1 on a failure.
 *
 *   node docs/prototypes/lesson-stack/check-prefix.mjs [--only chromium|webkit] [--part right,wrong,keys,truth,solo,sizes,rest,axe,flat]
 *
 * In `wrong` the replay of the first wrong press on a walk is waited for. After that the next press has to end it.
 *
 * right   every step right the first time, by touch, 390x844        wrong   a mistake at every step, by mouse, 1280x800
 * keys    by keyboard alone (Chromium: WebKit skips buttons on Tab)  truth   every wrong press at every post: is its reason true, before and after it is undone?
 * solo    careless players on the six walks, and the paid hint       sizes   what is in view at five sizes, and 200% text
 * rest    double taps, held keys, slides, hints, reload, reduced motion, the list of lessons
 * axe     every step, and the boards after a wrong and a right move  flat    buttons as agreed: no edge, no shadow, no fill, nothing moves
 *
 * Every right move is worked out here by adding up slices of the signs, never from the running totals that the lesson teaches, and never from the page.
 */
import { readFile } from 'node:fs/promises';
import { chromium, webkit } from '@playwright/test';

const url = process.env.PAGE ?? new URL('index.html', import.meta.url).href;
const arg = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : null);
const only = arg('--only'), parts = arg('--part')?.split(',');

const WALKS = { 'path-every': [[2, 1, 3, -2, 4, -3], 3], 'path-guided': [[2, 3, -2, -2, 3, 5, -3], 3], 'path-twice': [[1, 2, -1, -1, 3, -1, 2], 2] };
const SIX = [[[2, 4, -4, 3, -2, 4, -4, 3], 3], [[3, 1, -4, 2, 3, 1, -1, -3], 2], [[1, -1, 2, 1, 2, -1, 2, -2], 4], [[3, -2, -1, 1, 3, 2, -3, 3], 3], [[-1, 1, 2, 3, -4, 3, -3, 1], 2], [[4, -4, 2, 1, 3, -2, 1, 3], 4]];
const FIRST = [4, -2, 2, 4, -4, 3, -1, -3], RUN = [3, -2, 2, 3, -2, -2], IDS = ['none', 'one', 'two'];
const STEPS = ['path-hand', 'path-write', 'path-read', 'path-begin', 'path-every', 'path-guided', 'path-twice', 'path-why', 'path-solo', 'path-names', 'path-lines', 'path-run', 'path-fill', 'path-clues', 'path-card', 'path-done'];
/** Steps that can be played with or without slips. By hand a miss is no slip, so a run with mistakes lists one step less. */
const GRADED = 14;
const total = (list) => list.reduce((a, b) => a + b, 0), high = (p, j) => total(p.slice(0, j));
/** How many stretches that end at post j add up to t. */
const ending = (p, t, j) => { let n = 0; for (let i = 0; i < j; i++) if (total(p.slice(i, j)) === t) n++; return n; };
const answers = ([p, t]) => p.map((_, i) => ending(p, t, i + 1));

const failures = new Set(), notes = new Map(), told = new Map(); let checks = 0;
const expect = (who, what, pass, detail = '') => { checks++; if (!pass) failures.add(`${who}: ${what} ${detail}`); };
const at = (selector, i) => `${selector} >> nth=${i}`;

async function open(browser, who, { width = 390, height = 844, touch = width < 700 || height < 500, hash = '#path-hand', calm = false } = {}) {
	const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, reducedMotion: calm ? 'reduce' : 'no-preference' });
	await context.addInitScript(() => { delete window.AudioContext; delete window.webkitAudioContext; HTMLMediaElement.prototype.play = () => Promise.resolve(); });
	const page = await context.newPage(); page.setDefaultTimeout(8000);
	page.on('pageerror', (e) => failures.add(`${who}: page error ${e.message}`));
	page.on('console', (m) => m.type() === 'error' && failures.add(`${who}: console ${m.text()}`));
	page.on('request', (r) => { if (!/^(file|data):/.test(r.url())) failures.add(`${who}: asked for ${r.url()}`); });
	await page.goto(url + hash);
	page.settle = () => page.waitForFunction(() => [...document.querySelectorAll('[data-born]')].every((x) => performance.now() - x.dataset.born >= 400));
	page.go = async (id) => { await page.evaluate((x) => { if (location.hash === '#' + x) go(x); else location.hash = x; }, id); await page.waitForFunction((x) => location.hash === '#' + x && steps[at].id === x && document.querySelector('#main').children.length, id); await page.settle(); };
	page.text = (selector) => page.locator(selector).first().innerText();
	page.hit = async (selector) => { await page.settle(); await (touch ? page.tap(selector) : page.click(selector)); };
	page.move = (id) => page.hit(`[data-move="${id}"]`);
	page.post = async (i) => { const r = await page.locator(at('.peg', i)).boundingBox(), x = r.x + r.width / 2, y = r.y + r.height * .6; await (touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y)); };
	page.entry = async (id) => { await page.waitForFunction(() => !document.querySelector('.read-tag') || document.querySelector('.dock.win')); await page.hit(`[data-entry="${id}"]`); };
	page.calmed = () => page.waitForFunction(() => !document.querySelector('.board.bad'), null, { timeout: 4000 });
	page.fresh = async (id) => { await page.evaluate(() => sessionStorage.clear()); await page.goto('about:blank'); await page.goto(url + '#' + id); await page.settle(); };
	return page;
}
/** The marks on the ruler, lowest first. */
const marks = (page) => page.locator('.ruler').evaluate((r) => [...r.querySelectorAll('.rung')].flatMap((x) => Array(x.querySelectorAll('i').length).fill(+x.dataset.rung)).sort((a, b) => a - b).join());

/** A whole run: `right` by touch, `wrong` with a mistake at every step by mouse, `keys` by keyboard alone. */
async function lesson(browser, name, mode) {
	const who = `${name} ${mode}`, slip = mode === 'wrong', phone = mode === 'right', keys = mode === 'keys', page = await open(browser, who, phone ? {} : { width: 1280, height: 800 });
	const press = async (selector) => {
		await page.settle(); if (!keys) return page.hit(selector);
		const target = await page.locator(selector).elementHandle();
		for (let i = 0; i < 70; i++) { if (await target.evaluate((x) => document.activeElement === x)) return page.keyboard.press('Enter'); await page.keyboard.press('Tab'); }
		throw new Error('Tab never reaches ' + selector);
	};
	const on = async (id) => {
		await page.waitForFunction((x) => location.hash === '#' + x, id); await page.settle();
		expect(who, `${id} has no sideways scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.getElementById('main').scrollWidth <= document.getElementById('main').clientWidth));
		if (phone) notes.set(id, await page.evaluate(() => [...document.querySelectorAll('main h1, main .lead, main .stem, main .txt, .dock .say')].map((n) => n.innerText).join(' ').split(/\s+/).filter((w) => /[a-z0-9]/i.test(w)).length));
	};
	const next = async () => { await page.waitForSelector('.dock.win .end'); await page.settle(); return keys ? page.keyboard.press('Enter') : press('.dock .acts .go'); };
	const number = async (v) => { await page.settle(); if (!keys) return page.move(v); const all = await page.locator('.move').evaluateAll((a) => a.map((x) => x.dataset.move)); return page.keyboard.press(String(all.indexOf(String(v)) + 1)); };
	const post = (i) => (keys ? press(at('.peg', i)) : page.post(i));

	await on('path-hand'); expect(who, 'no height is given away by hand', !/height \d/.test(await page.locator(at('.peg', 3)).getAttribute('aria-label')) && (await page.locator('.peg b').allInnerTexts()).join('') === '');
	if (slip) { await post(0); await post(4); expect(who, 'a miss shows its real sum', (await page.text('.eq')).replace(/\s+/g, ' ') === '+4 -2 +2 +4 = 8' && await page.text('.gap') === '3 too much' && await page.locator('.board.miss').count() === 1, await page.text('.eq')); await page.waitForTimeout(400); await post(5); await page.waitForTimeout(400); await post(2); expect(who, 'the other way round is the same stretch', (await page.text('.eq')).replace(/\s+/g, ' ') === '+2 +4 -4 = 2' && await page.text('.gap') === '3 too little'); await page.waitForTimeout(400); }
	await post(6); await page.waitForTimeout(80); await post(2); await page.waitForSelector('.dock.win'); expect(who, 'the signs are counted', await page.text('.count') === `Signs added: ${slip ? 11 : 4}`, await page.text('.count')); await next();

	await on('path-write');
	for (const [i, buttons] of [[0, 4, -4], [-2, 6, 2], [4, 0, 2], [0, 8, 4]].entries()) {
		const right = high(FIRST, i + 1); await page.waitForFunction((b) => [...document.querySelectorAll('.move')].map((x) => x.dataset.move).join() === b, buttons.join());
		if (slip) for (const v of buttons.filter((x) => x !== right)) { await number(v); await page.waitForSelector('.board.bad .trial-end'); expect(who, `${v} is drawn at post ${i + 1}`, +(await page.text('.trial-end')) === v); await page.waitForTimeout(360); }
		await number(right);
	}
	await page.waitForSelector('.dock.win'); await page.waitForFunction((x) => [...document.querySelectorAll('.peg b')].map((b) => b.textContent).join() === x, Array.from({ length: 9 }, (_, i) => high(FIRST, i)).join()); await next();

	await on('path-read');
	for (const [[a, z], buttons] of [[[2, 6], [3, 5, 7]], [[0, 4], [8, 4, -8]], [[2, 8], [-1, 3, 1]]]) {
		const right = total(FIRST.slice(a, z)); await page.waitForFunction((b) => [...document.querySelectorAll('.move')].map((x) => x.dataset.move).join() === b && !document.querySelector('.cover.off'), buttons.join());
		const hidden = async () => page.evaluate(() => { const c = document.querySelector('.cover').getBoundingClientRect(); return [...document.querySelectorAll('.sign')].flatMap((s, i) => { const r = s.getBoundingClientRect(); return r.left >= c.left - 1 && r.right <= c.right + 1 ? [i] : []; }).join(); }); await page.waitForTimeout(380);
		expect(who, `the cover lies over parts ${a + 1} to ${z}`, await hidden() === Array.from({ length: z - a }, (_, i) => a + i).join(), await hidden());
		if (slip) for (const v of buttons.filter((x) => x !== right)) { await number(v); await page.waitForSelector('.board.bad'); expect(who, `${v} marks a post`, await page.locator('.peg.miss').count() >= 1); await page.waitForTimeout(360); }
		await number(right); expect(who, 'the subtraction is right', (await page.text('.eq')).replace(/\s+/g, ' ') === `${high(FIRST, z)} - ${high(FIRST, a)} = ${right}`, await page.text('.eq'));
	}
	await next();

	await on('path-begin');
	if (slip) { await post(6); expect(who, 'the last post answers, and is no slip', /This is where the climb ends/.test(await page.text('.say')) && await page.locator('.slips').count() === 0); await post(8); expect(who, 'so does a later one', /comes later/.test(await page.text('.say')) && await page.locator('.slips').count() === 0); await post(4); expect(who, 'higher is wrong', /3 lower, not 3 higher/.test(await page.text('.say.slip'))); await post(3); expect(who, 'two slips', await page.text('.slips') === '2 slips'); }
	await post(2); await next();

	async function walk(id, w, limit = Infinity) {
		await on(id); let n = 0, sum = 0;
		for (const [i, k] of answers(w).entries()) {
			const two = id === 'path-twice' || id === 'path-solo', wrong = [0, 1, ...(two ? [2] : [])].filter((x) => x !== k), h = high(w[0], i + 1);
			if (slip && n < limit) {
				const before = id === 'path-every' ? '' : await marks(page), v = wrong[i % wrong.length]; await (keys ? page.keyboard.press(String(v)) : page.move(IDS[v])); n++;
				await page.waitForSelector('.board.bad'); expect(who, `${id} counts ${n}`, (await page.text('.slips')).startsWith(String(n)));
				expect(who, `${id}, post ${i + 1}: a missed climb is drawn, an invented one is not`, (await page.locator('.part.lost').count() > 0) === v < k);
				if (n > 1) { await page.waitForTimeout(360); } else { await page.calmed(); expect(who, `${id} plays the press back`, (id === 'path-every' || before.split(',').length <= (await marks(page)).split(',').length) && +(await page.text('.total')) === sum && (await page.text('.say.slip strong')) === 'Your move, undone'); }
			}
			sum += k; await page.settle(); await (keys ? page.keyboard.press(String(k)) : page.move(IDS[k]));
			if (i < w[0].length - 1) { await page.waitForFunction(([p, h]) => document.querySelector('.told').textContent.startsWith(`You stand at post ${p} `) && document.querySelector('.peg.here b').textContent === String(h), [i + 2, high(w[0], i + 2)]); if (id !== 'path-every') expect(who, `${id}: a mark for every post behind`, await marks(page) === Array.from({ length: i + 2 }, (_, j) => high(w[0], j)).sort((a, b) => a - b).join(), `${await marks(page)} after ${h}`); }
		}
		await page.waitForSelector('.dock.win'); expect(who, `${id} counts them all`, (await page.text('.end p')).startsWith(`${sum} climbs of ${w[1]}`), await page.text('.end p')); expect(who, `${id} is solved`, await page.text('.end strong') === (n ? `Solved with ${n} slip${n > 1 ? 's' : ''}` : 'Solved, no slips')); await next();
	}
	for (const id of ['path-every', 'path-guided', 'path-twice']) await walk(id, WALKS[id]);

	const choose = (i) => (keys ? page.keyboard.press('ABCD'[i]) : press(at('.opt', i)));
	const ask = async (right, wrongs) => { for (const i of wrongs) { await choose(i); await press('.acts .go'); expect(who, 'a wrong answer gets a question', (await page.text('.why-not')).endsWith('?')); await press('.acts .go'); } await choose(right); await (keys ? (await page.settle(), page.keyboard.press('Enter')) : press('.acts .go')); await page.waitForSelector('.opt.right'); await next(); };
	await on('path-why'); await ask(1, slip ? [0, 3] : []);
	await walk('path-solo', SIX[0], 1);

	await on('path-names');
	for (const [k, buttons, right] of [[2, [1, 2, 0], 2], [4, [4, 0, 1], 0]]) { await page.waitForFunction((b) => [...document.querySelectorAll('.move')].map((x) => x.dataset.move).join() === b && document.querySelector('.eq').textContent.endsWith('?'), buttons.join()); if (slip) for (const v of buttons.filter((x) => x !== right)) { await number(v); await page.waitForSelector(`.rung.lost[data-rung="${k}"]`); await page.calmed(); } await number(right); }
	expect(who, 'the dictionary is there to read', /seen = \{0: 1, 2: 2, 5: 1, 3: 1\}/.test(await page.text('.vars'))); await next();

	await on('path-lines');
	for (const [i, id] of ['walk', 'look', 'mark'].entries()) {
		expect(who, `the ${id} move is lit`, await page.locator(`.lit[data-row="${id}"]`).count() === 1);
		if (slip) for (const v of ['walk', 'look', 'mark'].filter((x) => x !== id)) { await press(`[data-line="${v}"]`); await page.waitForSelector('.board.bad'); expect(who, 'a wrong line says what it does', /^That line, played out\s+This line/.test(await page.text('.say.slip'))); await page.calmed(); }
		await press(`[data-line="${id}"]`); expect(who, `line ${i + 1} moves the values`, (await page.text('.vars')).replace(/\s+/g, ' ') === ['height = 5 seen = {0: 1, 2: 1} count = 0 part = 3', 'height = 5 seen = {0: 1, 2: 1} count = 1 part = 3', 'height = 5 seen = {0: 1, 2: 1, 5: 1} count = 1 part = 3'][i], await page.text('.vars'));
	}
	await page.waitForSelector('.whole'); expect(who, 'the lines land in the function', (await page.locator('.whole .slid').allInnerTexts()).map((x) => x.replace(/^\s*\d+\s*/, '').trim()).join('|') === 'height += part|count += seen[height - target]|seen[height] += 1', (await page.locator('.whole .slid').allInnerTexts()).join('|')); await next();

	await on('path-run'); let sum = 0;
	for (let j = 1; j <= RUN.length; j++) {
		const h = high(RUN, j), n = h - 3, there = Array.from({ length: j }, (_, i) => high(RUN, i)), k = there.filter((v) => v === n).length;
		await page.waitForFunction((x) => !document.querySelector('.read-tag') && document.querySelector('.vars').textContent.startsWith(x), `height = ${h}`);
		if (slip) for (const v of k ? ['none', String(there.find((x) => x !== n) ?? '')] : [String(there[0]), String(there.at(-1))]) { if (v === '') continue; await page.entry(v); await page.waitForSelector('.board.bad'); const s = await page.text('.say.slip'); expect(who, `reading ${v} at ${h}`, v === 'none' ? s.includes(`has an entry for ${n}`) : s.includes(`seen[${n}]`) && s.includes(`not seen[${v}]`), s); }
		sum += k; await (keys ? press(`[data-entry="${k ? n : 'none'}"]`) : page.entry(k ? n : 'none')); expect(who, `count is ${sum} at ${h}`, (await page.text('.vars')).replace(/\s+/g, ' ').endsWith(`count = ${sum}`), await page.text('.vars'));
	}
	await page.waitForSelector('.dock.win'); expect(who, 'the code answers 5', await page.text('.end strong') === 'The answer is 5' && sum === 5); await next();

	await on('path-fill'); const pieces = (await page.locator('.piece').allInnerTexts()).map((x) => x.trim()), put = (p) => press(at('.piece', pieces.indexOf(p))), check = () => press('.acts .go');
	if (slip) for (const pair of [['{}', 'height + target'], ['height - target', 'target - height'], ['target - height', '{}'], ['height + target', '{0: 1}']]) { for (const p of pair) await put(p); await check(); expect(who, `${pair} get a reason each`, await page.locator('.end.bad li').count() === 2 && !/undefined/.test(await page.text('.end.bad'))); await check(); }
	if (phone) { const a = await page.locator(at('.piece', pieces.indexOf('height - target'))).boundingBox(), z = await page.locator('[data-gap="look"]').boundingBox(); await page.mouse.move(a.x + 20, a.y + 20); await page.mouse.down(); await page.mouse.move(z.x + 30, z.y + 20, { steps: 6 }); await page.mouse.up(); expect(who, 'a drag puts the piece in the gap', (await page.text('[data-gap="look"]')).trim() === 'height - target'); await put('{0: 1}'); } else { await put('{0: 1}'); await put('height - target'); }
	await check(); await next();

	await on('path-clues'); const bits = await page.locator('.bitt').allInnerTexts(), bit = (s) => at('.bitt', bits.findIndex((b) => b.startsWith(s)));
	if (slip) for (const s of ['A night bus', 'The driver writes', 'every stop has']) await press(bit(s));
	for (const s of ['some of', 'How many', 'runs of', 'exactly 4']) await press(bit(s)); await next();
	if (slip) { await on('path-begin-again'); await post(4); await post(0); await next(); await on('path-why-again'); await ask(2, [1]); }
	await on('path-card'); if (phone) notes.set('card, first screen', await page.evaluate(() => { const end = document.getElementById('dock').getBoundingClientRect().top, walk = document.createTreeWalker(document.getElementById('main'), NodeFilter.SHOW_TEXT); let c = 0; while (walk.nextNode()) { const r = document.createRange(); r.selectNodeContents(walk.currentNode); if (r.getBoundingClientRect().top < end) c += walk.currentNode.data.split(/\s+/).filter((w) => /[a-z0-9]/i.test(w)).length; } return c; }));
	await (keys ? page.keyboard.press('Enter') : press('.dock .acts .go')); await on('path-done');
	const rows = await page.locator('.slip-list > li').count(), body = await page.text('section.done'), want = slip ? GRADED - 1 + 2 : 0; expect(who, `the end lists ${want} steps`, rows === want, String(rows)); expect(who, 'the end is honest', slip ? !/No slips/.test(body) : body.includes(`No slips and no hints on all ${GRADED} steps`), body.slice(-200)); expect(who, 'the end counts the signs', /By hand it took \d+ added signs/.test(body));
	if (slip) { expect(who, 'every slip has a sentence', !/undefined|null|NaN/.test(body)); await press(at('.slip-list button', 0)); await on('path-write'); await page.keyboard.press('2'); await page.waitForTimeout(100); expect(who, 'a replay can be played', await page.locator('.board.bad').count() === 0); }
	else { await press('.dock .acts .go'); await page.waitForSelector('#home:not([hidden])'); expect(who, 'the list of lessons shows it as finished', /Prefix sums\s*Finished/.test(await page.text('#home')), await page.text('#home')); }
	await page.context().close();
}

/** Every post of every walk and every button: is the sentence true for a wrong press and false for the right one? Then the same on the screen, before and after it is undone. */
async function truth(browser, name) {
	const who = `${name} truth`, page = await open(browser, who, { calm: true });
	const all = [...Object.entries(WALKS).map(([id, w]) => [id, ...w]), ...SIX.map((w) => ['path-solo', ...w])];
	const said = await page.evaluate((all) => all.map(([id, p, t]) => { const P = id === 'path-every' ? lookBack : climbs, d = hills(p, t, { ruler: id !== 'path-every', two: !/every|guided/.test(id) }), out = []; let s = P.start(d); while (!P.done(s, d)) { const right = P.right(s, d), ids = P.moves(d).map((m) => m.id), next = P.apply(s, right, d); out.push({ right, count: next.count, did: P.did(s, right, next, d, 'turn'), hint1: P.hint(s, d, 1), hint2: P.hint(s, d, 2), wrong: Object.fromEntries(ids.filter((x) => x !== right).map((x) => [x, [P.wrong(s, x, d), P.slip(s, x, d)]])) }); s = next; } return out; }), all);
	all.forEach(([id, p, t], w) => {
		let sum = 0;
		p.forEach((_, i) => {
			const x = said[w][i], h = high(p, i + 1), n = h - t, k = ending(p, t, i + 1), where = `${id} ${t}, post ${i + 1}`; sum += k;
			expect(who, `${where}: ${IDS[k]} is right`, x.right === IDS[k] && x.count === sum, `${x.right}, ${x.count}`);
			expect(who, `${where}: after it`, x.did.startsWith(`${h} - ${t} is ${n}, and `) && /no mark|no post|a mark\. One|passed a post|started|two marks\. Two/.test(x.did) && /no mark|no post/.test(x.did) === !k && /two marks/.test(x.did) === (k === 2), x.did); if (id !== 'path-every') expect(who, `${where}: the new mark`, /one more mark/.test(x.did) === Array.from({ length: i + 1 }, (_, j) => high(p, j)).includes(h), x.did);
			expect(who, `${where}: the first hint asks`, x.hint1.endsWith('?') && !/Tap/.test(x.hint1), x.hint1); expect(who, `${where}: the second names it`, x.hint2.startsWith(`${h} - ${t} is ${n}.`) && x.hint2.endsWith(k ? `Tap \`+${k}\`.` : 'Tap None.'), x.hint2);
			for (const [b, [text, slip]] of Object.entries(x.wrong)) {
				const v = IDS.indexOf(b), good = !k ? /no mark|No post/.test(text) && /so no climb of/.test(text) : !v ? (k === 2 ? /has two marks\. From each/.test(text) : /(has a mark|passed a post|started at 0)/.test(text) && text.includes(`climbs ${t}`)) : k === 2 ? /two marks, so `\+1` leaves out/.test(text) : /only one mark, so `\+2`/.test(text);
				expect(who, `${where}, ${b}: why not`, good && (/^(The start|You started)/.test(text) ? n === 0 : text.includes(`${n}`)), text); expect(who, `${where}, ${b}: no claim about now`, !/\bnow\b/i.test(text), text); expect(who, `${where}, ${b}: for the end`, slip === `Counted ${v || 'no climb'} where ${k ? `${k} climb${k > 1 ? 's' : ''}` : 'no climb'} ended`, slip); told.set(text.replace(/-?\d+/g, '#'), text);
			}
			expect(who, `${where}: no gap in a sentence`, !/undefined|null|NaN/.test(JSON.stringify(x)));
		});
	});
	// Where a climb began: each tapped post says how much higher or lower the path ends.
	for (const [id, p, t, end] of [['path-begin', [4, -2, 1, 5, -2, -1, 2, -3], 3, 6], ['path-begin-again', [3, -2, 4, 3, -3, -1, 2, -3], 4, 6]]) {
		if (id === 'path-begin-again') { await page.evaluate(() => comeBack('path-begin')); }
		await page.go(id); let right = null;
		for (let i = 0; i <= p.length; i++) { const far = total(p.slice(i, end)); if (i < end && far === t) { right = i; continue; } await page.post(i); const s = await page.text('.say'); expect(who, `${id}, post ${i}`, i < end ? s.includes(`From ${high(p, i)} the path ends ${Math.abs(far)} ${far < 0 ? 'lower' : 'higher'}, not ${t} higher`) : i === end ? /climb ends/.test(s) : /comes later/.test(s), s); }
		await page.post(right); await page.waitForSelector('.dock.win'); expect(who, `${id}: the look line ends at the right post`, await page.locator('.sight').evaluate((x, i) => { const a = x.getBoundingClientRect().left, r = document.querySelectorAll('.peg')[i].getBoundingClientRect(); return Math.abs(a - (r.left + r.right) / 2) < 3; }, right));
	}
	// On the screen: each wrong press on the two boards with marks, read while it is shown and after it is undone.
	for (const id of ['path-guided', 'path-twice']) {
		await page.go(id);
		for (const [i, k] of answers(WALKS[id]).entries()) {
			for (const b of id === 'path-twice' ? [0, 1, 2] : [0, 1]) { if (b === k) continue; await page.move(IDS[b]); const read = () => page.locator('.say.slip span').first().evaluate((x) => [...x.childNodes].slice(1).map((c) => c.textContent).join('')), during = await read(); expect(who, `${id}, post ${i + 1}: the drop is ${WALKS[id][1]} rungs long`, await page.evaluate((t) => Math.abs(document.querySelector('.drop').getBoundingClientRect().height + 2 - t * document.querySelector('.rung').getBoundingClientRect().height) < 2, WALKS[id][1])); await page.calmed(); expect(who, `${id}, post ${i + 1}: the reason stays`, during === await read() && during.length > 20); }
			await page.move(IDS[k]); if (i < answers(WALKS[id]).length - 1) await page.waitForFunction((x) => document.querySelector('.told').textContent.startsWith(`You stand at post ${x} `), i + 2);
		}
	}
	await page.context().close();
}

/** Careless players on the six walks. One slip is allowed, so each of them has to make two. */
async function solo(browser, name) {
	const who = `${name} solo`, PLAY = {};
	for (const len of [1, 2, 3]) for (let c = 0; c < 3 ** len; c++) { const beat = Array.from({ length: len }, (_, i) => Math.floor(c / 3 ** i) % 3); PLAY[`pattern ${beat}`] = (s) => beat[s.post % len]; PLAY[`pattern ${beat}, press by press`] = (s) => beat[s.press % len]; }
	for (const start of [0, 1, 2]) for (const step of [1, 2]) PLAY[`stays on ${start} until it is wrong, then ${step} on`] = (s) => (start + s.slips * step) % 3;
	const seen = (s, v) => s.behind.filter((x) => x === v).length, most = (n) => Math.min(2, n);
	Object.assign(PLAY, { 'forgets the start': (s) => most(s.behind.slice(1).filter((x) => x === s.h - s.t).length), 'looks higher': (s) => most(seen(s, s.h + s.t)), 'looks for the target': (s) => most(seen(s, s.t)), 'subtracts the wrong way round': (s) => most(seen(s, s.t - s.h)), 'counts a height once': (s) => Math.min(1, seen(s, s.h - s.t)), 'looks at the sign': (s) => (s.sign === s.t ? 1 : 0) });
	for (const [k, play] of Object.entries(PLAY)) for (const [p, t] of SIX) { let slips = 0, press = 0; p.forEach((sign, i) => { const s = () => ({ post: i, press: press++, slips, sign, t, h: high(p, i + 1), behind: Array.from({ length: i + 1 }, (_, j) => high(p, j)) }), right = ending(p, t, i + 1); for (let n = 0; n < 3 && play(s()) !== right; n++) slips++; }); expect(who, `${k} fails on ${p}`, slips >= 2, String(slips)); }
	const page = await open(browser, who, { hash: '#path-solo', calm: true }); await page.settle();
	for (const [p, t] of [...SIX, SIX[0]]) { expect(who, 'the walks come in order', (await page.locator('.sign').allInnerTexts()).join() === p.map((v) => (v < 0 ? v : `+${v}`)).join() && (await page.locator('.lead').first().textContent()) === `Count the climbs of ${t} that end at each post.`); const wrong = IDS[(ending(p, t, 1) + 1) % 3]; for (let i = 0; i < 2; i++) await page.move(wrong); await page.waitForSelector('.after'); expect(who, 'two slips send the walk back', await page.text('.after') === 'Two slips, so you get another walk.' && await page.text('.acts .go') === 'Next walk'); await page.hit('.acts .go'); await page.settle(); }
	// Nothing before a move, no reason after a right one, and the second hint is a slip that is announced.
	await page.fresh('path-solo'); expect(who, 'nothing is shown before a press', await page.locator('.drop, .sight, .say').count() === 0); await page.move(IDS[ending(...SIX[0], 1)]); await page.waitForTimeout(80); expect(who, 'no reason after a right press', await page.locator('.say').count() === 0);
	expect(who, 'the bulb says what a second hint costs', /counts as a slip/.test(await page.getAttribute('#hint', 'title'))); await page.hit('#hint'); expect(who, 'the first hint is free and warns', /The next hint names the move and counts as a slip/.test(await page.text('.say')) && await page.locator('.slips').count() === 0); await page.hit('#hint'); expect(who, 'the second hint is a slip', await page.text('.slips') === '1 slip');
	// Restart brings another walk.
	await page.hit('#again'); await page.settle(); expect(who, 'restart brings the next walk', (await page.locator('.sign').first().innerText()) === '+3');
	for (const k of answers(SIX[1])) { await page.settle(); await page.move(IDS[k]); await page.waitForTimeout(380); } await page.waitForSelector('.dock.win'); expect(who, 'a solo walk can be won', /7 climbs of 2, with one look at each of 8 posts\. This walk has 36 stretches/.test(await page.text('.end')), await page.text('.end'));
	await page.context().close();
}

/** What is in view at every size, and the parts that must not leave the board or cover each other. */
async function sizes(browser, name) {
	const one = async ([width, height]) => {
		const who = `${name} ${width}x${height}`, page = await open(browser, who, { width, height, calm: true });
		/** Nothing here is about time, so a new button need not settle. */
		page.settle = () => page.evaluate(() => document.querySelectorAll('[data-born]').forEach((x) => delete x.dataset.born));
		const look = async (where, full = false) => { const bad = await page.evaluate(async (full) => {
			await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {})));
			const out = [], box = (x) => x.getBoundingClientRect(), root = document.documentElement, main = document.getElementById('main'), board = document.querySelector('main .board'); if (root.scrollWidth > innerWidth || main.scrollWidth > main.clientWidth) out.push('sideways scroll'); if (!board || !board.checkVisibility() || !board.matches('.path')) return out;
			const b = box(board), seen = (x) => x.checkVisibility() && +getComputedStyle(x).opacity > .5 && box(x).width > 0 && !x.closest('.gone');
			for (const x of board.querySelectorAll('.peg b, .walker, .walker b, .drop, .drop span, .sight, .rung, .rung i, .sign, .trial-end, .sum, .seen-name, .parts-name')) { if (!seen(x) || !x.checkVisibility()) continue; const r = box(x); if (r.left < b.left - 1 || r.right > b.right + 1 || r.top < b.top - 1 || r.bottom > b.bottom + 1) out.push(`${x.className || x.parentElement.className} leaves the board`); }
			const ground = board.querySelector('.ruler') && box(board.querySelector('.ruler')); if (ground) for (const i of board.querySelectorAll('.rung i')) if (box(i).right > ground.right + 1) out.push('a mark leaves the ruler');
			const nums = [...board.querySelectorAll('.peg b, .sign')].filter((x) => seen(x) && x.textContent).map(box); nums.forEach((r, i) => nums.slice(i + 1).forEach((q) => { if (Math.min(r.right, q.right) - Math.max(r.left, q.left) > 1 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 1) out.push('two numbers overlap'); }));
			const here = board.querySelector('.peg.here b'); if (here?.textContent && seen(here)) { const w = box(board.querySelector('.walker')), r = box(here); if (Math.abs((w.left + w.right) / 2 - (r.left + r.right) / 2) > 2) out.push('the height is not over the walker'); }
			if (full) { const dock = document.querySelector('.dock'), side = innerWidth > innerHeight && innerHeight < 480, end = side ? innerHeight : box(dock).top; if (box(board).top < box(main).top - 1 || b.bottom > end + 1) out.push('the board is not all in view'); for (const x of document.querySelectorAll('.dock .move')) if (box(x).bottom > innerHeight + 1) out.push('a button is out of view'); }
			return [...new Set(out)];
		}, full); expect(who, where, !bad.length, bad.join('; ')); };
		for (const id of STEPS) { await page.go(id); await look(id, ['path-hand', 'path-write', 'path-read', 'path-begin', 'path-every', 'path-guided', 'path-twice', 'path-solo'].includes(id)); }
		for (const [id, w] of [...Object.entries(WALKS), ...SIX.map((x) => ['path-solo', x])]) {
			if (id === 'path-solo') { await page.evaluate((k) => { log = { 'path-solo': { name: '', lines: [], misses: 0, hints: 0, deal: k - 1 } }; go('path-solo'); }, SIX.indexOf(w)); await page.settle(); } else await page.go(id);
			for (const [i, k] of answers(w).entries()) { if (id === 'path-solo' ? i === 4 : i % 3 === 1) { await page.move(IDS[k ? 0 : 1]); await look(`${id} ${w[1]}, a wrong press at post ${i + 1}`, true); } await page.move(IDS[k]); if (i < w[0].length - 1) await look(`${id} ${w[1]}, post ${i + 2}`, true); }
		}
		const answersIn = () => page.evaluate(() => { const m = document.getElementById('main').getBoundingClientRect(); return [...document.querySelectorAll('.opt')].every((x) => { const r = x.getBoundingClientRect(); return r.top >= m.top - 1 && r.bottom <= m.bottom + 1; }); });
		await page.go('path-why'); expect(who, 'all four answers are in view', await answersIn()); await page.hit(at('.opt', 0)); await page.hit('.acts .go'); await page.waitForTimeout(80); expect(who, 'and beside a wrong one too', await answersIn());
		// The move that is lit, the line that waits and the entries to choose from are in view all the way.
		const inView = (q) => page.evaluate((q) => { const dock = document.querySelector('.dock'), end = dock.parentElement.matches('.app') && !(innerWidth > innerHeight && innerHeight < 480) ? dock.getBoundingClientRect().top : innerHeight; return [...document.querySelectorAll(q)].every((x) => { const r = x.getBoundingClientRect(); return r.top >= 0 && r.bottom <= (x.closest('.dock') ? innerHeight : end) + 1; }); }, q);
		await page.go('path-lines'); for (const id of ['walk', 'look', 'mark']) { expect(who, `the ${id} move and its lines are in view`, await inView('.lit .move-name') && await inView('.tray .piece')); await page.hit(`[data-line="${id}"]`); }
		await page.go('path-run'); for (let j = 1; j <= RUN.length; j++) { const n = high(RUN, j) - 3, there = Array.from({ length: j }, (_, i) => high(RUN, i)).includes(n); await page.waitForTimeout(60); expect(who, `line 8 and every entry are in view at part ${j}`, await inView('.next-line') && await inView('.entries .piece')); await page.entry(there ? n : 'none'); await page.waitForTimeout(500); } await page.waitForSelector('.dock.win'); expect(who, 'Continue is in view after the code', await inView('.dock .go'));
		await page.context().close();
	};
	await Promise.all([[[360, 640], [768, 1024]], [[390, 844], [1280, 800]], [[844, 390]]].map(async (list) => { for (const x of list) await one(x); }));
	const who = `${name} 200% text`, big = await open(browser, who, { calm: true }); await big.addStyleTag({ content: 'html { font-size: 200% !important; }' });
	for (const id of STEPS) { await big.go(id); if (process.env.SHOT) { await big.waitForTimeout(300); await big.screenshot({ path: `${process.env.SHOT}/big-${id}.png` }); } const off = await big.evaluate(() => [...document.querySelectorAll('main *, .dock *')].filter((x) => x.checkVisibility() && !x.closest('.code, .sr, .earth, .tray') && x.getBoundingClientRect().right > innerWidth + 1 && x.textContent.trim()).map((x) => x.className || x.tagName).slice(0, 3)); expect(who, `${id} runs off the side`, !off.length, off.join()); }
	await big.context().close();
}

/** Fingers and keys, hints, reload, and the way between lessons. */
async function rest(browser, name) {
	const who = `${name} rest`, page = await open(browser, who);
	const spot = (sel) => page.locator(sel).evaluate((n) => { const r = n.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height * .6]; });
	const twice = async (sel) => { await page.settle(); const [x, y] = await spot(sel); await page.touchscreen.tap(x, y); await page.waitForTimeout(90); await page.touchscreen.tap(x, y); await page.waitForTimeout(80); };
	await page.go('path-hand'); await twice(at('.peg', 2)); expect(who, 'a double tap on a post keeps it', await page.locator('.peg.tone-b').count() === 1); await page.waitForTimeout(400); await page.post(2); expect(who, 'a later tap lets it go', await page.locator('.peg.tone-b').count() === 0);
	const [a, y] = await spot(at('.peg', 1)), [z] = await spot(at('.peg', 5)); await page.waitForTimeout(400); await page.mouse.move(a, y); await page.mouse.down(); await page.mouse.move(z, y, { steps: 6 }); expect(who, 'a slide lifts one post and takes none yet', await page.locator('.peg.up').count() === 1 && await page.locator('.peg.tone-b').count() === 0); await page.mouse.up(); expect(who, 'letting go takes it', await page.locator(at('.peg', 5)).evaluate((x) => x.classList.contains('tone-b')));
	await page.go('path-guided'); await twice('[data-move="none"]'); expect(who, 'a double tap is one press', await page.locator('.slips').count() === 0); await page.waitForTimeout(700); expect(who, 'and one post', /post 2 of 7/.test(await page.locator('.told').textContent()));
	// Quick presses count for the post they were meant for, and end the motion.
	await page.go('path-twice'); for (const k of answers(WALKS['path-twice'])) { await page.waitForTimeout(360); await page.tap(`[data-move="${IDS[k]}"]`); } await page.waitForSelector('.dock.win'); expect(who, 'quick right presses win', await page.text('.end strong') === 'Solved, no slips');
	await page.go('path-write'); await twice('[data-move="4"]'); await page.waitForTimeout(500); expect(who, 'a double tap writes one height', await page.locator('.slips').count() === 0 && (await page.locator('.move').allInnerTexts()).join().includes('-2'));
	await page.go('path-run'); await twice('[data-entry="0"]'); await page.waitForTimeout(700); expect(who, 'a double tap reads one entry', await page.locator('.slips').count() === 0 && await page.locator('.entries .piece').count() === 3);
	await page.go('path-twice'); for (let i = 0; i < 12; i++) await page.keyboard.down('2'); await page.keyboard.up('2'); expect(who, 'a held key is one slip', await page.text('.slips') === '1 slip'); await page.reload(); await page.settle(); expect(who, 'a reload stays on the step', page.url().endsWith('#path-twice'));
	// Hints: the first one asks, the second one leads all the way through.
	const ringed = () => page.evaluate(() => { const r = document.querySelector('.ring'); return !!r && r.checkVisibility() && r.getBoundingClientRect().width > 10; });
	await page.go('path-hand'); for (let i = 0; i < 2; i++) { await page.tap('#hint'); await page.tap('#hint'); expect(who, `by hand, hint ${i + 1} rings a post`, await page.locator('.peg.ring').count() === 1); const k = await page.locator('.peg').evaluateAll((all) => all.findIndex((x) => x.classList.contains('ring'))); await page.post(k); await page.waitForTimeout(400); } await page.waitForSelector('.dock.win');
	await page.go('path-write'); await page.go('path-hand'); await page.post(4); await page.tap('#hint'); expect(who, 'a post that begins no climb of 5 has its own hint', /both ways/.test(await page.text('.say'))); await page.tap('#hint'); expect(who, 'and is let go', await page.locator('.peg.tone-b').count() === 0 && await page.locator(at('.peg', 2)).evaluate((x) => x.classList.contains('ring')));
	await page.go('path-write'); await page.tap('#hint'); expect(who, 'the sum is written out with the first hint', (await page.text('.eq')).replace(/\s+/g, ' ') === '0 + 4 = ?', await page.text('.eq'));
	for (const id of ['path-write', 'path-read', 'path-begin', 'path-every', 'path-guided', 'path-names', 'path-lines', 'path-run', 'path-fill']) { await page.go(id); await page.waitForTimeout(600); for (const k of [1, 2]) { await page.tap('#hint'); expect(who, `hint ${k} on ${id} rings something`, await ringed()); } }
	await page.go('path-guided'); for (const k of answers(WALKS['path-guided'])) { await page.settle(); await page.tap('#hint'); await page.tap('#hint'); expect(who, 'the second hint rings the right button', await page.locator(`[data-move="${IDS[k]}"].ring`).count() === 1); await page.move(IDS[k]); }
	// Targets, tooltips and pointers. A post is as wide as its column, and as high as the board.
	const small = await page.evaluate(async (ids) => { const out = []; for (const id of ids) { location.hash = id; await new Promise((r) => setTimeout(r, 90)); for (const x of document.querySelectorAll('button, select, [role="button"]')) { if (!x.checkVisibility()) continue; const r = x.getBoundingClientRect(); if ((r.height < 43.5 && !x.matches('.ln, .bitt, .gapbox')) || (x.matches('.peg') && (r.width < 36 || r.height < 150))) out.push(`${id} ${x.className || x.id} is ${Math.round(r.width)} by ${Math.round(r.height)}`); if (!(x.title || x.closest('[title]')) && x.ariaDisabled !== 'true') out.push(`${id} ${x.className || x.id} has no tooltip`); if (!x.disabled && x.ariaDisabled !== 'true' && getComputedStyle(x).cursor !== 'pointer') out.push(`${id} ${x.className} has no pointer`); } } return [...new Set(out)].slice(0, 6); }, STEPS); expect(who, 'controls are large, named and look alive', !small.length, small.join('; '));
	// From the list of lessons and back.
	await page.go('path-twice'); await page.tap('#close'); await page.waitForSelector('#home:not([hidden])'); await page.settle(); await page.tap('.lessons button >> nth=0'); await page.waitForFunction(() => location.hash === '#pile-story'); await page.settle(); await page.tap('#close'); await page.settle(); await page.locator('.lessons li', { hasText: 'Prefix sums' }).locator('button').tap(); await page.waitForFunction(() => location.hash === '#path-twice'); expect(who, 'the list opens the lesson where it was left', true);
	await page.fresh('pile-story'); await page.tap('#close'); await page.settle(); await page.locator('.lessons li', { hasText: 'Prefix sums' }).locator('button').tap(); await page.waitForFunction(() => location.hash === '#path-hand'); expect(who, 'the list starts the lesson at its first step', true); await page.context().close();
	const still = await open(browser, who, { calm: true }); await still.go('path-guided'); expect(who, 'with reduced motion the walker stands at post 1 at once', /post 1 of 7/.test(await still.locator('.told').textContent()) && await marks(still) === '0'); await still.move('one'); expect(who, 'and a wrong press is still shown', await still.locator('.rung.lost').count() === 1); await still.context().close();
}

async function axe(browser, name) {
	const who = `${name} axe`; let Axe = null; try { Axe = (await import('@axe-core/playwright')).default; } catch { return console.log('axe is not installed'); }
	const page = await open(browser, who, { calm: true }), scan = async (what) => { await page.waitForTimeout(260); const v = (await new Axe({ page }).analyze()).violations; expect(who, what, !v.length, v.map((x) => `${x.id} ${x.nodes.map((n) => n.target).join(' ')}`).join('; ')); };
	for (const id of STEPS) { await page.go(id); await scan(id); }
	await page.go('path-hand'); await page.post(0); await page.post(4); await scan('a miss by hand'); await page.go('path-write'); await page.move('-4'); await scan('a wrong height'); await page.go('path-read'); await page.move('3'); await scan('a wrong climb'); await page.go('path-begin'); await page.post(4); await scan('a wrong beginning'); await page.post(2); await scan('the right one');
	await page.go('path-guided'); await page.move('one'); await scan('a wrong press'); await page.calmed(); for (const k of answers(WALKS['path-guided'])) await page.move(IDS[k]); await scan('a won walk'); await page.go('path-why'); await page.hit(at('.opt', 0)); await page.hit('.acts .go'); await scan('a wrong answer'); await page.go('path-names'); await page.move('1'); await scan('a wrong read'); await page.go('path-lines'); await page.hit('[data-line="mark"]'); await scan('a wrong line');
	for (const id of ['walk', 'look', 'mark']) await page.hit(`[data-line="${id}"]`); await scan('the whole function'); await page.go('path-run'); await page.entry('none'); await scan('a wrong entry'); await page.context().close();
}

/** The agreed buttons: flat, neutral, and in place in every state. */
async function flat(browser, name) {
	const who = `${name} flat`;
	for (const [width, height] of [[390, 844], [1280, 800]]) {
		const page = await open(browser, who, { width, height });
		const look = async (where) => { await page.waitForTimeout(190); const bad = await page.evaluate(() => {
			const out = [], shown = (x) => x.checkVisibility() && x.getBoundingClientRect().width > 0, HUES = ['84, 221, 206', '186, 171, 254', '164, 215, 108', '243, 185, 87', '248, 117, 132'];
			for (const x of document.querySelectorAll('button, [role="button"], .opt, .piece, .gapbox, .move-name, .line-slot:not(.full), .board, .keepsake, .say, .code, .sign, .cover')) { if (!shown(x)) continue; const c = getComputedStyle(x), id = String(x.className || x.id); if (c.boxShadow !== 'none') out.push(`${id} has a shadow`); if (!x.closest('li:has(.full)') && (c.borderBottomWidth !== c.borderTopWidth || c.borderBottomColor !== c.borderTopColor)) out.push(`${id} has another border at the bottom`); if (/gradient/.test(c.backgroundImage) && !x.matches('.cover')) out.push(`${id} has a gradient`); if (x.matches('button, .opt') && HUES.some((h) => c.backgroundColor === `rgb(${h})`)) out.push(`${id} is filled with a colour`); }
			const go = [...document.querySelectorAll('.go')].filter(shown), moves = [...document.querySelectorAll('.move')].filter(shown); if (go.length + (moves.length ? 1 : 0) > 1) out.push('more than one primary button'); for (const x of moves) if (!['rgb(30, 31, 33)', 'rgb(42, 43, 46)'].includes(getComputedStyle(x).backgroundColor)) out.push('a move is not Dusk'); return out;
		}); expect(who, `${width} ${where}`, !bad.length, [...new Set(bad)].join('; ')); };
		for (const id of STEPS) {
			await page.go(id); await look(id); await page.waitForTimeout(500);
			for (const kind of ['.move', '.piece', '.opt', '.go:not(:disabled)', '.gapbox', 'button.peg']) {
				const el = page.locator(`${kind} >> visible=true`).first(); if (!await el.count()) continue; await el.scrollIntoViewIfNeeded(); await page.waitForTimeout(120); const box = () => el.evaluate((x) => { const r = x.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((v) => Math.round(v * 2) / 2).join(); }), was = await box(), r = await el.boundingBox();
				await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2); await look(`${id}, hover ${kind}`); await page.mouse.down(); await look(`${id}, press ${kind}`); expect(who, `${id}: ${kind} stays in place`, was === await box()); await page.mouse.move(r.x + r.width / 2, 2); await page.mouse.up();
			}
		}
		await page.go('path-guided'); await page.move('one'); await look('a wrong press'); for (const k of answers(WALKS['path-guided'])) await page.move(IDS[k]); await page.waitForSelector('.dock.win'); await look('a won walk'); await page.context().close();
	}
}

const PARTS = { right: (b, n) => lesson(b, n, 'right'), wrong: (b, n) => lesson(b, n, 'wrong'), keys: (b, n) => (n === 'chromium' ? lesson(b, n, 'keys') : null), truth, solo, sizes, rest, axe, flat };
for (const [name, type, options] of [['chromium', chromium, { channel: 'chrome' }], ['webkit', webkit, {}]]) {
	if (only && only !== name) continue;
	const browser = await type.launch(options);
	// Taps are about time, so `rest` runs alone. The others go two at a time.
	try { for (const group of [['rest'], ['right', 'wrong'], ['keys', 'truth'], ['solo', 'axe'], ['sizes'], ['flat']]) await Promise.all(group.filter((k) => !parts || parts.includes(k)).map((k) => Promise.resolve(PARTS[k](browser, name)).catch((e) => failures.add(`${name} ${k}: stopped, ${e.message.split('\n').slice(0, 6).join(' ')} ${e.stack.match(/check-prefix\.mjs:\d+:\d+/g)?.slice(0, 3).join(' ')}`)))); } finally { await browser.close(); }
}
const source = await readFile(new URL(url), 'utf8'); for (const bad of ['\u2014', '\u2013', '\u00b7', '\u2212']) expect('source', `has no ${bad}`, !source.includes(bad));
if (notes.size) { console.log('Words before the first move:', [...notes].map(([k, v]) => `${k} ${v}`).join(', ')); for (const [k, v] of notes) expect('words', k, v <= (/card, first/.test(k) ? 120 : /why/.test(k) ? 60 : /card|done/.test(k) ? 1e3 : 35), String(v)); }
if (told.size) console.log(`Reasons for wrong presses, one of each kind:\n  ${[...told.values()].join('\n  ')}`);
for (const f of failures) console.log('FAIL', f);
console.log(failures.size ? `${failures.size} of ${checks} failed` : `All ${checks} checks passed`);
process.exit(failures.size ? 1 : 0);
