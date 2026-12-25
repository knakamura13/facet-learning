/*
 * Plays the sliding window lesson of index.html from its first step to its last, tries to break it, and exits 1 on a failure.
 *
 *   node docs/prototypes/lesson-stack/check-window.mjs [--only chromium|webkit] [--part right,wrong,keys,truth,players,sizes,rest,flat]
 *
 * right    every step right the first time, by touch, 390x844          wrong    a mistake at every step, by mouse, 1280x800
 * keys     by keyboard alone (Chromium: WebKit skips buttons on Tab)   truth    every wrong move in every state: is its reason true, before and after it is undone?
 * players  scripted players on every solo calendar                     sizes    what is in view at five sizes, and nothing off the board
 * rest     double taps, held keys, hints, returning questions, reload, 200% text, axe
 * flat     buttons as agreed in the design system: no shadow, no raised edge, no colour fill, nothing moves when pressed, one primary on a screen
 *
 * The right moves and every number in a sentence are worked out here from the prices, never read from the page. `--part` splits a run on a busy machine.
 */
import { chromium, webkit } from '@playwright/test';

const url = process.env.PAGE ?? new URL('index.html', import.meta.url).href;
const arg = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : null);
const only = arg('--only'), parts = arg('--part')?.split(',');
const MAIN = [80, 50, 30, 110, 20, 70, 60, 40], TURN = [80, 40, 70, 50, 20, 120, 30, 90, 60], LOOP = [40, 70, 50, 90, 30];
const SOLO = [[[80, 90, 50, 40, 60, 20, 100, 70, 110], 180], [[50, 30, 90, 100, 20, 60, 110, 40, 80], 190], [[100, 40, 30, 90, 80, 50, 20, 70, 60], 170], [[80, 110, 100, 20, 60, 30, 40, 70, 90], 210], [[80, 90, 40, 60, 20, 110, 70, 50, 100], 230], [[100, 50, 60, 30, 90, 40, 80, 110, 70], 240]];
/** [step, prices, number, is the number an amount to reach?] */
const WALKS = [['stay-guided', MAIN, 200, false], ['stay-turn', TURN, 180, false], ['least-guided', MAIN, 200, true], ['least-solo', ...SOLO[0], true]];
const STEPS = ['stay-story', 'stay-hand', 'stay-guided', 'stay-fair', 'stay-turn', 'least-story', 'least-guided', 'least-first', 'least-solo', 'nights-names', 'nights-lines', 'nights-run', 'nights-move', 'nights-fill', 'nights-clues', 'nights-card', 'nights-done'];
const GRADED = 12;

const sum = (a) => a.reduce((x, y) => x + y, 0), nights = (n) => `${n} night${n === 1 ? '' : 's'}`, at = (selector, i) => `${selector} >> nth=${i}`, flip = (m) => (m === 'add' ? 'drop' : 'add');
/** Every state of a perfect run: the stay, its total and the right move. The last one has no move. */
function run(p, g, least) {
	const out = []; let l = 0, r = 0;
	for (;;) { const x = sum(p.slice(l, r + 1)), move = (least ? x >= g : x > g) ? 'drop' : r < p.length - 1 ? 'add' : null; out.push({ l, r, x, k: r - l + 1, move, last: out.at(-1)?.move }); if (!move) return out; if (move === 'add') r++; else l++; }
}
/** The best length by looking at every stay. The run must come to the same. */
function best(p, g, least) { let b = null; for (let i = 0; i < p.length; i++) for (let j = i; j < p.length; j++) { const x = sum(p.slice(i, j + 1)), k = j - i + 1; if (least ? x >= g : x <= g) b = b === null ? k : least ? Math.min(b, k) : Math.max(b, k); } return b; }

const failures = new Set(), notes = new Map(), told = new Map(); let checks = 0;
const expect = (who, what, pass, detail = '') => { checks++; if (!pass) failures.add(`${who}: ${what} ${detail}`); };

async function open(browser, who, { width = 390, height = 844, touch = width < 700 || height < 500, hash = '#sliding-window' } = {}) {
	const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch });
	await context.addInitScript(() => { delete window.AudioContext; delete window.webkitAudioContext; HTMLMediaElement.prototype.play = () => Promise.resolve(); });
	const page = await context.newPage(); page.setDefaultTimeout(8000);
	page.on('pageerror', (e) => failures.add(`${who}: page error ${e.message}`));
	page.on('console', (m) => m.type() === 'error' && failures.add(`${who}: console ${m.text()}`));
	page.on('request', (r) => { if (!/^(file|data):/.test(r.url())) failures.add(`${who}: asked for ${r.url()}`); });
	await page.goto(url + hash);
	/** A button that has just appeared takes no press for 0.4 s. A person does not notice, a script does. */
	page.settle = () => page.waitForFunction(() => [...document.querySelectorAll('[data-born]')].every((x) => performance.now() - x.dataset.born >= 400));
	page.go = async (id) => { await page.evaluate((x) => { location.hash = x; }, id); await page.waitForFunction((x) => location.hash === '#' + x && document.querySelector('#main').children.length, id); await page.settle(); };
	page.text = (selector) => page.locator(selector).first().innerText();
	page.hit = async (selector) => { await page.settle(); await (touch ? page.tap(selector) : page.click(selector)); };
	page.move = (m) => page.hit(`[data-move="${m}"]`);
	page.back = () => page.waitForFunction(() => !document.querySelector('.board.bad'), null, { timeout: 4000 });
	/** What the board shows: both markers, the total, the nights, and which tiles are in the stay. */
	page.board = () => page.locator('main .nights').evaluate((b) => ({ l: +b.querySelector('[data-mark="l"]')?.style.getPropertyValue('--at'), r: +b.querySelector('[data-mark="r"]')?.style.getPropertyValue('--at'), x: +(b.querySelector('.eq .total')?.textContent.slice(1) ?? NaN), k: parseInt(b.querySelector('.many')?.textContent), stay: (b.querySelector('.told').textContent.match(/\d+/g) ?? []).join(), kept: b.querySelector('.kept > :not(.none) span')?.textContent ?? '' }));
	return page;
}

/* ---- The whole lesson. */
async function lesson(browser, name, mode) {
	const who = `${name} ${mode}`, slip = mode === 'wrong', phone = mode === 'right', keys = mode === 'keys', page = await open(browser, who, phone ? {} : { width: 1280, height: 800 });
	/** Taps, clicks, or walks there with Tab and presses Enter. */
	async function hit(selector) {
		if (!keys) return page.hit(selector);
		await page.settle(); const target = await page.locator(selector).elementHandle();
		for (let i = 0; i < 70; i++) { if (await target.evaluate((x) => document.activeElement === x)) return page.keyboard.press('Enter'); await page.keyboard.press('Tab'); }
		throw new Error('Tab never reaches ' + selector);
	}
	const on = async (id) => {
		await page.waitForFunction((x) => location.hash === '#' + x, id); await page.settle();
		if (phone) notes.set(id, await page.evaluate(() => [...document.querySelectorAll('main h1, main .lead, main .stem, main .txt, .dock .say')].map((n) => n.innerText).join(' ').split(/\s+/).filter((w) => /[a-z0-9]/i.test(w)).length));
		expect(who, `${id} has no sideways scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.getElementById('main').scrollWidth <= document.getElementById('main').clientWidth));
	};
	const next = async () => { await page.settle(); return keys ? page.keyboard.press('Enter') : hit('.dock .acts .go'); };
	const won = async (id) => { await page.waitForSelector('.dock.win .end'); expect(who, `${id} has one way on`, await page.locator('.dock.win .acts .go').count() === 1); };
	const move = async (m) => { await page.settle(); return keys ? page.keyboard.press({ add: 'ArrowRight', drop: 'ArrowLeft', over: 's' }[m]) : page.move(m); };

	await on('stay-story'); await next();
	await on('stay-hand');
	if (slip) {
		for (const [i, j, say] of [[0, 3, '4 nights cost $270, $70 too much.'], [4, 1, '4 nights cost $210, $10 too much.'], [3, 5, '3 nights fit, for $200. A longer stay fits too.']]) { await hit(at('.tile', i)); await hit(at('.tile', j)); expect(who, `by hand, ${i} to ${j}`, (await page.text('.gap')) === say, await page.text('.gap')); }
		await hit(at('.tile', 0)); await hit(at('.tile', 0)); expect(who, 'the same night again lets it go, and is no try', (await page.text('.eq')) === '? + ?' && (await page.text('.count')) === 'Stays tried: 3', await page.text('.eq'));
	}
	await hit(at('.tile', slip ? 7 : 4)); await hit(at('.tile', slip ? 4 : 7)); await won('stay-hand');
	expect(who, 'by hand ends with the longest stay', (await page.text('.dock .end')).includes(`The longest stay: ${nights(best(MAIN, 200, false))}`) && (await page.text('.dock .end')).includes(`$190, after ${slip ? '4 tries' : '1 try'}. This calendar has 36 stays`), await page.text('.dock .end')); expect(who, 'a try is no slip', await page.locator('.slips').count() === 0); await next();

	async function walk(id, p, g, least, most = Infinity) {
		await on(id); let n = 0; const all = run(p, g, least), arrives = all.findIndex((s) => s.move === 'drop');
		for (const [i, s] of all.entries()) {
			const b = await page.board(); if (s.move) expect(who, `${id}, state ${i + 1}: the board`, b.l === s.l && b.r === s.r && b.x === s.x && b.k === s.k, JSON.stringify(b)); if (!s.move) break;
			if (id === 'stay-guided') expect(who, `state ${i + 1}: Drop first and Start over come when the money runs out`, await page.locator('.move').count() === (i < arrives ? 1 : 3));
			if (slip && n < most && (id !== 'stay-guided' || i >= arrives)) {
				await move(id === 'stay-guided' && i % 2 ? 'over' : flip(s.move)); n++; await page.waitForSelector('.board.bad'); expect(who, `${id} counts ${n}`, (await page.text('.slips')).startsWith(String(n)));
				await page.back(); const now = await page.board(); expect(who, `${id}: the wrong move is taken back`, now.l === s.l && now.r === s.r && now.x === s.x && now.kept === b.kept); expect(who, `${id}: it says so`, (await page.text('.say.slip strong')) === 'Your move, undone');
			}
			await move(s.move);
		}
		await won(id); const title = await page.text('.dock .end strong'); expect(who, `${id} is solved`, title === (n ? `Solved with ${n} slip${n > 1 ? 's' : ''}` : 'Solved, no slips'), title);
		const b = await page.board(); expect(who, `${id} ends on the best stay`, b.k === best(p, g, least) && b.kept === `${least ? 'shortest' : 'longest'}: ${nights(b.k)}`, JSON.stringify(b)); expect(who, `${id} names it`, (await page.text('.dock .end p')).startsWith(`${nights(b.k)} for $${b.x}`), await page.text('.dock .end p'));
		await hit('.acts .quiet'); await page.waitForSelector('dialog[open] .pairs'); const looks = all.length, stays = p.length * (p.length + 1) / 2;
		expect(who, `${id}: the sheet counts the looks`, (await page.text('dialog')).includes(`You looked at ${looks} of ${stays} stays`) && await page.locator('.pairs :is(.look, .hit)').count() === looks && await page.locator('.pairs .cut').count() === stays - looks && await page.locator('.pairs .spare').count() === 0);
		if (keys) await page.keyboard.press('Escape'); else await hit('#sheet .go'); await page.waitForFunction(() => !document.querySelector('dialog[open]')); await hit('.dock .acts .go');
	}
	await walk('stay-guided', MAIN, 200, false);
	const fair = async (id, right, wrongs) => { await on(id); for (const i of wrongs) { await hit(at('.tile', i)); await page.waitForSelector('.say.slip'); } await hit(at('.tile', right)); await won(id); expect(who, `${id}: one bar for each longer stay`, await page.locator('.stays b').count() === 7 && await page.locator('.stays .first').count() === 1); await next(); };
	await fair('stay-fair', 2, slip ? [1, 6] : []);
	await walk('stay-turn', TURN, 180, false, 3);
	await on('least-story'); await page.waitForFunction(() => document.querySelector('.goal-name').textContent === '$200, free parking'); expect(who, 'no hatching in the second puzzle', await page.locator('.over-line').isHidden()); await next();
	await walk('least-guided', MAIN, 200, true, 4);
	const answer = async (id, right, wrongs) => {
		await on(id); const was = JSON.stringify(await page.board()), choose = (i) => (keys ? page.keyboard.press('ABCD'[i]) : hit(at('.opt', i)));
		for (const i of wrongs) { await choose(i); await next(); expect(who, `${id}, option ${i} is answered with a question`, (await page.text('.why-not')).endsWith('?')); expect(who, `${id}, option ${i} is played on the board`, JSON.stringify(await page.board()) !== was || await page.locator('.frame:not(.none)').count() === 2); await next(); expect(who, `${id}, option ${i} is taken back`, JSON.stringify(await page.board()) === was && await page.locator('.frame:not(.none)').count() === 1); }
		await choose(right); await next(); await page.waitForSelector('.opt.right'); const b = await page.board(); expect(who, `${id}: the first night goes`, b.l === 1 && b.k === 3, JSON.stringify(b)); await next();
	};
	await answer('least-first', 3, slip ? [0, 1, 2] : []);
	await walk('least-solo', ...SOLO[0], true, 1);
	await on('nights-names'); await next();
	await on('nights-lines'); const CODE = { drop: 'total -= prices[l] l += 1', add: 'r += 1 total += prices[r]', best: 'best = max(best, r - l + 1)' }, flat = (s) => s.replace(/\s+/g, ' ').trim();
	for (const [want, values] of [['drop', 'l = 1 r = 2 total = 130 best = 2'], ['add', 'l = 1 r = 3 total = 170 best = 2'], ['best', 'l = 1 r = 3 total = 170 best = 3']]) {
		expect(who, `${want} is lit`, await page.locator(`.lit[data-row="${want}"]`).count() === 1); const was = flat(await page.text('.vars'));
		if (slip) for (const w of ['drop', 'add', 'best'].filter((x) => x !== want)) { await hit(`[data-line="${w}"]`); await page.waitForSelector('.board.bad'); expect(who, 'a wrong piece says what it does', /^That line, played out\s+(This|These)/.test(await page.text('.say.slip'))); await page.back(); expect(who, 'the values are back', flat(await page.text('.vars')) === was); }
		await hit(`[data-line="${want}"]`); expect(who, `${want}: the values`, flat(await page.text('.vars')) === values, await page.text('.vars')); expect(who, `${want}: its code stands beside it`, flat(await page.text(`[data-row="${want}"] .line-slot`)) === CODE[want]); if (want !== 'best') expect(who, 'a used piece stays in the tray', await page.locator('.tray .piece:visible').count() === 3);
	}
	await won('nights-lines'); await next();
	await on('nights-run'); if (slip) for (const i of [0, 1, 2, 3, 4]) { await hit(at('.ln', i)); expect(who, `line ${i + 1} is no slip`, await page.locator('.say.slip').count() === 0 && (await page.text('.say')).length > 20); }
	const loop = run(LOOP, 160, false); let kept = 0, n = 0; const LN = { drop: [5, 6], best: [7], end: [8] };
	for (const s of [...loop, { ...loop.at(-1), move: 'end' }]) {
		const right = s.move === 'drop' ? 'drop' : s.move === 'end' ? 'end' : 'best', wrong = Object.keys(LN).filter((x) => x !== right)[n % 2]; await page.waitForFunction((v) => document.querySelector('.vars').innerText.replace(/\s+/g, ' ').trim() === v, `l = ${s.l} r = ${s.r} total = ${s.x} best = ${kept}`).catch(() => expect(who, `the values at tap ${n + 1}`, false));
		if (slip) { await hit(at('.ln', LN[wrong][0])); expect(who, `tap ${n + 1}: a wrong line gets its reason`, (await page.text('.say.slip')).length > 20 && await page.locator('.ln.no-run').count() === LN[wrong].length); }
		await hit(at('.ln', LN[right][n % LN[right].length])); expect(who, `tap ${n + 1}: the whole move lights up`, await page.locator('.ln.ran').count() === LN[right].length); if (right === 'best') kept = Math.max(kept, s.k); n++;
	}
	await won('nights-run'); expect(who, 'the code answers', (await page.text('.dock .end strong')) === `It returns ${best(LOOP, 160, false)}` && kept === 3); await next();
	await on('nights-move'); if (slip) for (const i of [0, 1, 2, 3, 4, 5, 6, 8]) { await hit(at('.ln', i)); expect(who, `line ${i + 1} does not move`, (await page.text('.say.slip')).endsWith('Which line writes a stay down?')); }
	await hit(at('.ln', 7)); await won('nights-move'); expect(who, 'the line stands in the loop', /^6\s+best = max/.test(await page.text('.ln.ran'))); await page.waitForSelector('.gapbox.still'); expect(who, 'four lines are marked, two with a gap', await page.locator('.fresh-line').count() === 4 && await page.locator('.gapbox.still').count() === 2); await next();
	await on('nights-fill'); const pieces = await page.locator('.piece').allInnerTexts(), put = (p) => hit(at('.piece', pieces.indexOf(p)));
	if (slip) for (const [a, b] of [['total > goal', 'min(best, r - l)'], ['total < goal', 'max(best, r - l + 1)'], ['min(best, r - l + 1)', 'total >= goal']]) { await put(a); await put(b); await next(); const said = await page.text('.end.bad'); expect(who, `${a} and ${b}: two reasons`, await page.locator('.end.bad li').count() === 2 && !/undefined/.test(said) && said.split('\n').filter(Boolean).every((x) => x.trim().endsWith('?')), said); await next(); }
	if (phone) { const a = await page.locator(at('.piece', pieces.indexOf('total >= goal'))).boundingBox(), z = await page.locator('[data-gap="test"]').boundingBox(); await page.mouse.move(a.x + 20, a.y + 20); await page.mouse.down(); await page.mouse.move(z.x + 40, z.y + 30, { steps: 6 }); await page.mouse.move(z.x + 30, z.y + 12); await page.mouse.up(); expect(who, 'a drag puts the piece in the gap', (await page.text('[data-gap="test"]')).trim() === 'total >= goal'); } else await put('total >= goal');
	await put('min(best, r - l + 1)'); await next(); await won('nights-fill'); expect(who, 'the filled code is right', await page.locator('.gapbox.right').count() === 2 && (await page.text('.end strong')).startsWith(`It returns ${best(MAIN, 200, true)}`)); await next();
	await on('nights-clues'); const bits = await page.locator('.bitt').allInnerTexts(), bit = (s) => at('.bitt', bits.findIndex((b) => b.startsWith(s)));
	if (slip) { await hit(bit('a 30 m')); await hit(bit('The roses')); expect(who, 'the second miss marks a clue', await page.locator('.bitt.look').count() === 1); }
	for (const c of ['Each one', '40 kg', 'as many', 'all side']) await hit(bit(c)); await won('nights-clues'); await next();
	if (slip) { await fair('stay-fair-again', 2, []); await answer('least-first-again', 1, []); }
	await on('nights-card'); if (phone) notes.set('card, first screen', await page.evaluate(() => { const end = document.getElementById('dock').getBoundingClientRect().top, walk = document.createTreeWalker(document.getElementById('main'), NodeFilter.SHOW_TEXT); let c = 0; while (walk.nextNode()) { const r = document.createRange(); r.selectNodeContents(walk.currentNode); if (r.getBoundingClientRect().top < end) c += walk.currentNode.data.split(/\s+/).filter((w) => /[a-z0-9]/i.test(w)).length; } return c; }));
	await hit(at('.tabs button', 1)); expect(who, 'the card keeps both functions', /shortest_stay[\s\S]*min\(best, r - l \+ 1\)/.test(await page.text('.card .code')) && await page.locator('.card .fresh-line').count() === 4); await hit('.dock .acts .go');
	await on('nights-done'); const rows = await page.locator('.slip-list > li').count(), body = await page.text('section.done');
	expect(who, 'the end lists what slipped', rows === (slip ? GRADED - 1 : 0), String(rows)); expect(who, 'the end is honest', slip ? !/No slips/.test(body) : body.includes(`No slips and no hints on all ${GRADED} steps`), body.slice(-200)); expect(who, 'the end counts the tries', body.includes(`By hand it took ${slip ? '4 tries' : '1 try'}`)); expect(who, 'no gap in the list', !/undefined/.test(body));
	if (slip) { await hit(at('.slip-list button', 0)); await on('stay-guided'); for (const s of run(MAIN, 200, false)) if (s.move) await move(s.move); await won('replay'); await next(); await on('nights-done'); expect(who, 'a clean replay leaves the list', await page.locator('.slip-list > li').count() === GRADED - 2); }
	await hit('.dock .acts .go'); await page.waitForSelector('#home:not([hidden])'); expect(who, 'the end leads on to the lessons', /Two pointers[\s\S]*Sliding window/.test(await page.text('#home'))); await page.context().close();
}

/* ---- Every wrong move in every state, tapped on the page. Each sentence is written again here from the prices. */
async function truth(browser, name) {
	const who = `${name} truth`, page = await open(browser, who, { width: 1280, height: 800 });
	const lines = (p, g, least, s, move) => {
		const { l, r, x, k } = s, first = p[l], next = p[r + 1], alone = 'That was your only night. Now the stay is empty.';
		if (least) return move === 'add' && next === undefined ? `$${x} is already enough, and no night is left to add.` : move === 'add' ? `$${x} was already enough. One more night only makes the stay longer: ${nights(k + 1)}, not ${k}.` : k === 1 ? alone : `$${x} was not enough yet. Without the $${first} night it is only $${x - first}.`;
		if (move === 'add') return `$${x} was already over. The $${next} night made it $${x + next}.`;
		if (move === 'over') return x > g ? `This kept 1 night of ${k}. Drop the $${first} night alone, and the other ${k - 1} cost $${x - first} and fit.` : `$${x} is not over. This kept 1 night of ${k}, and all ${k} fitted.`;
		return k === 1 ? alone : `$${x} is not over, so nothing has to go. This cut the stay to ${nights(k - 1)}.`;
	};
	for (const [id, p, g, least] of [...WALKS.slice(0, 3), ...SOLO.map(([p, g]) => ['least-solo', p, g, true])]) {
		await page.evaluate(([id, deal]) => { log = { 'least-solo': { name: '', done: false, lines: [], misses: 0, hints: 0, clean: false, deal } }; go(id === 'least-solo' ? 'stay-hand' : id); go(id); }, [id, SOLO.findIndex((s) => s[0] === p) - 1]); await page.settle();
		const all = run(p, g, least);
		// The solo board sends the learner on after two slips, so there a wrong move is only worked out by the rules, not tapped.
		const seen = await page.evaluate(([solo, all]) => {
			const wake = () => document.querySelectorAll('[data-born]').forEach((x) => { x.dataset.born = -1e6; }), press = (m) => { wake(); document.querySelector(`[data-move="${m}"]`).click(); }, out = [], P = lesson.puzzles[steps[at].puzzle], d = solo ? steps[at].deals[log['least-solo'].deal] : steps[at].data; let s = P.start(d);
			for (const want of all) {
				if (!want.move) { out.push({ over: s.over, best: s.best?.n, end: document.querySelector('.dock .end p')?.textContent }); break; }
				const moves = solo ? ['drop', 'add'] : [...document.querySelectorAll('[data-move]')].map((x) => x.dataset.move), row = { right: P.right(s, d), wrong: {}, hints: [P.hint(s, d, 1), P.hint(s, d, 2)], ask: document.querySelector('.say .ask')?.innerText ?? '' };
				for (const m of moves) if (m !== row.right) { if (solo) { row.wrong[m] = P.wrong(s, m, d); continue; } press(m); const x = +document.querySelector('.eq .total').textContent.slice(1), y = P.apply(s, m, d); row.wrong[m] = [...document.querySelector('.say.slip span').childNodes].slice(1).map((n) => n.textContent).join(''); row[m] = [x, d.list.slice(y.l, y.r + 1).reduce((a, b) => a + b, 0), document.querySelectorAll('.board.bad').length]; }
				const before = s; s = P.apply(s, row.right, d); row.did = P.did(before, row.right, s, d); press(row.right); if (!s.over && !solo) row.shown = document.querySelector('.say .did')?.innerText.trim(); out.push(row);
			}
			return out;
		}, [id === 'least-solo', all]);
		for (const [i, s] of all.entries()) {
			const got = seen[i], where = `${id} of ${p[0]}, state ${i + 1}`;
			if (!s.move) { expect(who, `${where}: over, with the best stay`, got.over === true && got.best === best(p, g, least), JSON.stringify(got)); continue; }
			expect(who, `${where}: ${s.move}`, got.right === s.move);
			for (const [m, text] of Object.entries(got.wrong)) { expect(who, `${where}, ${m}: the reason`, text === lines(p, g, least, s, m), text); if (got[m]) expect(who, `${where}, ${m}: the board plays it`, got[m][0] === got[m][1] && got[m][2] === 1, String(got[m])); expect(who, `${where}, ${m}: 20 words at most`, text.split(' ').length <= 20, text); told.set(text.replace(/\d+/g, '#'), text); }
			if (id === 'stay-guided' && s.x > g) expect(who, `${where}: dropping one night is enough`, s.x - p[s.l] <= g);
			const y = sum(p.slice(s.move === 'drop' ? s.l + 1 : s.l, s.move === 'add' ? s.r + 2 : s.r + 1)), night = s.move === 'drop' ? p[s.l] : p[s.r + 1];
			expect(who, `${where}: the reason after it`, got.did.startsWith(`$${s.x} `) && got.did.includes(`he $${night} night`), got.did); expect(who, `${where}: names the new total`, got.did.endsWith(`$${y}.`), got.did); if (got.shown) expect(who, `${where}: shows it`, got.shown === got.did, got.shown);
			expect(who, `${where}: the second hint names the move`, got.hints[1].endsWith(s.move === 'drop' ? 'Tap Drop first.' : 'Tap Add next.')); expect(who, `${where}: the first hint only asks`, got.hints[0].endsWith('?') && !/Tap/.test(got.hints[0]));
			if (got.ask) expect(who, `${where}: the question has the total`, got.ask.startsWith(`$${s.x} `), got.ask); for (const t of [got.did, ...got.hints, ...Object.values(got.wrong)]) expect(who, `${where}: no gap in a sentence`, !/undefined|null|NaN/.test(t), t);
		}
	}
	// A reason stays the same, word for word, once its move is undone.
	await page.go('stay-guided'); for (let i = 0; i < 3; i++) await page.move('add'); for (const m of ['add', 'over']) { await page.move(m); const during = await page.text('.say.slip'); await page.back(); expect(who, `${m}: the reason stays`, during.replace('played out', 'undone') === await page.text('.say.slip'), await page.text('.say.slip')); }
	// By hand and on the question about one night: every pair of nights.
	const pairs = await page.evaluate(() => { const d = LESSONS['sliding-window'].steps[1].data, out = []; go('stay-hand'); const wake = () => document.querySelectorAll('[data-born]').forEach((x) => { x.dataset.born = -1e6; }); for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) { go('stay-story'); go('stay-hand'); wake(); const t = document.querySelectorAll('.tile'); t[i].click(); t[j].click(); out.push([i, j, document.querySelector('.gap').textContent, document.querySelectorAll('.dock.win').length]); } const hints = d.list.map((_, i) => [1, 2].map((level) => lesson.puzzles.longest.handHint(d, i, 4, level).text)); return { out, hints }; });
	for (const [i, j, say, win] of pairs.out) { const x = sum(MAIN.slice(i, j + 1)), k = j - i + 1, right = x <= 200 && k === best(MAIN, 200, false); expect(who, `by hand, ${i} to ${j}`, right ? win === 1 : say === (x > 200 ? `${nights(k)} cost $${x}, $${x - 200} too much.` : `${nights(k)} fit, for $${x}. A longer stay fits too.`) && !win, say); }
	pairs.hints.forEach(([a, b], i) => { expect(who, `hint 1 on night ${i}`, a === `$${MAIN[i]} is spent, so $${200 - MAIN[i]} is left. How far does that last?`, a); expect(who, `hint 2 on night ${i}`, i === 4 ? b.startsWith('Up to the $40') : i === 7 ? b.startsWith('Back to the $20') : b.includes('does not start or end here'), b); });
	for (const [id, p, g] of [['stay-fair', MAIN, 200], ['stay-fair-again', [90, 20, 50, 70, 40, 60, 30, 80], 170]]) {
		await page.evaluate(() => { comeBack('stay-fair'); }); await page.go(id); const reach = p.findIndex((_, i) => sum(p.slice(0, i + 2)) > g);
		for (let i = 1; i < 8; i++) { if (i === reach) continue; await page.evaluate((i) => document.querySelectorAll('.tile')[i].click(), i); const x = sum(p.slice(0, i + 1)), say = await page.text('.say.slip'); expect(who, `${id}, night ${i}`, say.includes(x > g ? `Up to the $${p[i]} night it costs $${x}, $${x - g} too much. Can it be shorter?` : `Up to the $${p[i]} night it costs $${x}, and that fits. Can it be a night longer?`), say); }
		await page.evaluate((i) => document.querySelectorAll('.tile')[i].click(), reach); expect(who, `${id}: the answer`, await page.locator('.dock.win').count() === 1);
	}
	await page.context().close();
}

/* ---- Players who do not think, on the solo board: every calendar, until they solve one or have seen all six. */
async function players(browser, name) {
	const who = `${name} players`, page = await open(browser, who, { hash: '#least-solo' }); await page.settle();
	const table = await page.evaluate(() => {
		const other = { add: 'drop', drop: 'add' }, beat = (s) => (t) => (s[t % s.length] === 'A' ? 'add' : 'drop'), eq = () => document.querySelector('.eq').textContent.match(/\d+/g).map(Number);
		const P = {
			'always add': beat('A'), 'always drop': beat('D'), 'add, drop': beat('AD'), 'drop, add': beat('DA'), 'two adds, one drop': beat('AAD'), 'three adds, one drop': beat('AAAD'), 'two and two': beat('AADD'), 'three adds, two drops': beat('AAADD'),
			'keeps what worked, add first': (t, x) => (!x ? 'add' : x.ok ? x.m : other[x.m]), 'keeps what worked, drop first': (t, x) => (!x ? 'drop' : x.ok ? x.m : other[x.m]),
			'the rule of the first puzzle': () => { const [x, g] = eq(); return x > g ? 'drop' : 'add'; }, 'counts nights only': () => (parseInt(document.querySelector('.many').textContent) >= 3 ? 'drop' : 'add')
		}, out = {}, wake = () => document.querySelectorAll('[data-born]').forEach((x) => { x.dataset.born = -1e6; });
		const play = (pick, lists) => { let dealt = 1, t = 0, last = null; for (let i = 0; i < 600; i++) { wake(); if (document.querySelector('.dock.win')) return `solved calendar ${dealt}`; if (document.querySelector('.after')) { if (/undefined/.test(document.querySelector('.after').textContent)) return 'a gap in the words'; if (dealt === lists) return `sent back ${dealt} of ${dealt}`; document.querySelector('.dock .go').click(); dealt++; t = 0; last = null; continue; } const m = pick(t++, last), was = document.querySelector('.slips')?.textContent; if (m === null) { if (document.querySelector('.after')) continue; return 'no move named'; } document.querySelector(`[data-move="${m}"]`).click(); last = { m, ok: document.querySelector('.slips')?.textContent === was }; } return 'no end'; };
		for (const [k, f] of Object.entries(P)) { document.querySelector('#again').click(); out[k] = play(f, 6); }
		const named = () => { const bulb = document.querySelector('#hint'); bulb.click(); bulb.click(); return document.querySelector('.move.ring')?.dataset.move ?? null; };
		document.querySelector('#again').click(); out['takes both hints at every move'] = play(named, 6);
		document.querySelector('#again').click(); out['knows the rule'] = play(() => { const [x, g] = eq(); return x >= g ? 'drop' : 'add'; }, 1);
		let wins = 0; const N = 300; for (let i = 0; i < N; i++) { document.querySelector('#again').click(); if (play(() => (Math.random() < .5 ? 'add' : 'drop'), 1).startsWith('solved')) wins++; } out['coin flips, share solved'] = `${Math.round(wins / N * 100)}%`; return out;
	});
	for (const [k, v] of Object.entries(table)) if (!k.startsWith('coin')) expect(who, k, v === (k === 'knows the rule' ? 'solved calendar 1' : 'sent back 6 of 6'), v); else expect(who, k, parseInt(v) <= 2, v);
	if (name === 'chromium') console.log('Solo board:', Object.entries(table).map(([k, v]) => `${k}: ${v}`).join('; ')); await page.context().close();
}

/* ---- Five sizes: no sideways scroll, nothing outside the board, and on a board that is played everything in view at once. */
async function sizes(browser, name) {
	await Promise.all([[360, 640], [390, 844], [844, 390], [768, 1024], [1280, 800]].map(async ([width, height]) => {
		const who = `${name} ${width}x${height}`, page = await open(browser, who, { width, height });
		const look = async (where, ...seen) => {
			await page.waitForTimeout(320); const bad = await page.evaluate((seen) => {
				const out = [], top = document.querySelector('header').getBoundingClientRect().bottom, app = document.querySelector('.app'), flow = app.classList.contains('flow'), dock = document.getElementById('dock').getBoundingClientRect(), main = document.getElementById('main').getBoundingClientRect(), b = document.querySelector('main .nights')?.getBoundingClientRect();
				if (document.documentElement.scrollWidth > innerWidth || document.getElementById('main').scrollWidth > document.getElementById('main').clientWidth) out.push('sideways scroll'); if (flow) out.push('one column');
				if (b?.width) for (const x of document.querySelectorAll('.nights :is(.tile, .mark span, .frame:not(.none), .kept div:not(.none) span, .goal-name, .eq, .many, .count, .gap)')) { const r = x.getBoundingClientRect(); if (r.width && (r.left < b.left || r.right > b.right + .5 || r.top < b.top || r.bottom > b.bottom + .5)) out.push(`${x.className || x.textContent} leaves the board`); }
				const notes = [...document.querySelectorAll('.nights .notes span')].map((x) => x.getBoundingClientRect()); if (notes.length === 2 && notes[0].width && notes[1].width && notes[0].right > notes[1].left && notes[0].bottom > notes[1].top + 2 && notes[1].bottom > notes[0].top + 2) out.push('the notes touch');
				for (const q of seen) for (const x of document.querySelectorAll(q)) { const r = x.getBoundingClientRect(), inDock = x.closest('.dock'), end = inDock ? innerHeight : Math.min(innerHeight, main.bottom); if (r.width && (r.top < (inDock ? dock.top : top) - 1 || r.bottom > end + 1 || r.right > innerWidth)) out.push(`${q} is not in view`); }
				return [...new Set(out)];
			}, seen); expect(who, where, !bad.length, bad.join('; '));
		};
		for (const id of STEPS) { await page.go(id); await look(id, ...({ 'least-first': ['.opt', '.nights'], 'nights-fill': ['.piece', '.gapbox', '.dock .acts'], 'nights-run': ['.nights', '.vars'], 'nights-lines': ['.nights', '.lit', '.piece'], 'nights-move': ['.ln'], 'stay-hand': ['.nights'], 'stay-fair': ['.nights'], 'stay-story': ['.nights', '.dock .go'], 'least-story': ['.nights', '.dock .go'] }[id] ?? [])); }
		await page.evaluate(() => { log = {}; });
		for (const [id, p, g, least] of WALKS) { await page.go(id); let i = 0; for (const s of run(p, g, least)) { if (!s.move) break; if (i++ % 2 || s.x > g || s.k > 3) await look(`${id} at ${s.l} to ${s.r}`, '.nights', '.move'); await page.move(s.move); } await look(`${id}, won`, '.dock .go'); }
		for (const [k, [p]] of SOLO.entries()) { await page.evaluate((k) => { log = { 'least-solo': { name: '', lines: [], misses: 0, hints: 0, deal: k - 1 } }; go('least-solo'); }, k); await look(`calendar ${p[0]} ${p[1]}`, '.nights', '.move'); }
		await page.go('stay-guided'); for (let i = 0; i < 3; i++) await page.move('add'); await page.move('add'); await look('a wrong move', '.nights', '.move'); await page.go('stay-fair'); await page.hit(at('.tile', 2)); await page.waitForTimeout(500); await look('every stay from one night', '.stays', '.dock .go');
		await page.context().close();
	}));
}

/* ---- Double taps, held keys, hints, questions that return, reload, large text, and axe. */
async function rest(browser, name) {
	const who = `${name} rest`, page = await open(browser, who);
	const twice = async (selector) => { await page.settle(); const [x, y] = await page.locator(selector).evaluate((n) => { const r = n.getClientRects()[0]; return [r.left + r.width / 2, r.top + r.height / 2]; }); await page.touchscreen.tap(x, y); await page.waitForTimeout(90); await page.touchscreen.tap(x, y); await page.waitForTimeout(60); };
	await page.go('stay-guided'); await twice('[data-move="add"]'); expect(who, 'a double tap on Add next is one move', (await page.board()).r === 1 && await page.locator('.slips').count() === 0);
	await page.move('add'); await twice('[data-move="add"]'); expect(who, 'the new buttons take no double tap', (await page.board()).r === 3 && await page.locator('.slips').count() === 0, JSON.stringify(await page.board()));
	await page.go('stay-hand'); await page.hit(at('.tile', 4)); await twice(at('.tile', 7)); expect(who, 'a double tap on the last night keeps the result', page.url().endsWith('#stay-hand') && await page.locator('.dock.win').count() === 1);
	await page.go('nights-move'); await twice(at('.ln', 7)); expect(who, 'a double tap on the line keeps the result', page.url().endsWith('#nights-move') && await page.locator('.dock.win').count() === 1);
	await page.go('nights-run'); await twice(at('.ln', 7)); expect(who, 'a double tap on a line is one line', await page.locator('.slips').count() === 0);
	await page.go('stay-turn'); for (let i = 0; i < 12; i++) await page.keyboard.down('ArrowLeft'); await page.keyboard.up('ArrowLeft'); expect(who, 'a held key is one slip', (await page.text('.slips')) === '1 slip');
	// At the last night there is nothing to add: r runs against the end and comes back.
	await page.go('least-guided'); for (const s of run(MAIN, 200, true).slice(0, -2)) await page.move(s.move); await page.go('least-solo'); await page.evaluate(() => { log = {}; go('least-solo'); }); for (const s of run(...SOLO[0], true).slice(0, -2)) await page.move(s.move); await page.move('add'); expect(who, 'the end of the calendar holds', /no night is left to add/.test(await page.text('.say.slip')) && await page.locator('.nights.bump').count() === 1 && (await page.board()).r === 8, await page.text('.say.slip')); await page.back(); await page.move('drop'); expect(who, 'and the board is still won', await page.locator('.dock.win').count() === 1);
	// Hints: the first asks, the second names the move and rings its button. On the solo board the second one is a slip, and says so first.
	const ringed = () => page.evaluate(() => { const r = document.querySelector('.ring'); return !!r && r.checkVisibility() && r.getBoundingClientRect().width > 10; });
	for (const id of ['stay-hand', 'stay-guided', 'stay-fair', 'stay-turn', 'least-guided', 'nights-lines', 'nights-run', 'nights-move', 'nights-fill']) { await page.go(id); for (const k of [1, 2]) { await page.tap('#hint'); if (id !== 'stay-hand' || k === 2) expect(who, `hint ${k} on ${id} rings something`, await ringed()); } expect(who, `${id}: a hint is no slip`, await page.locator('.slips').count() === 0); }
	await page.evaluate(() => sessionStorage.clear()); await page.goto('about:blank'); await page.goto(url + '#least-solo'); await page.settle(); expect(who, 'the bulb says what a second hint costs', /counts as a slip/.test(await page.getAttribute('#hint', 'title'))); await page.tap('#hint'); expect(who, 'the first hint is free', await page.locator('.slips').count() === 0 && /The next hint names the move and counts as a slip/.test(await page.text('.say'))); await page.tap('#hint'); expect(who, 'the second one is a slip', (await page.text('.slips')) === '1 slip');
	await page.move('drop'); expect(who, 'the second slip brings another calendar', (await page.text('.after')) === 'Two slips, so you get another calendar.'); await page.hit('.acts .go'); expect(who, 'with a new goal', /\$190/.test(await page.text('.lead'))); await page.tap('#hint'); await page.tap('#hint'); await page.move('add'); await page.tap('#hint'); await page.tap('#hint'); expect(who, 'two paid hints send the board back, in words', (await page.text('.after')) === 'Two slips, so you get another calendar.', await page.text('.after'));
	// Two misses bring a question back, a reload keeps it, and what a wrong answer played is gone when another is chosen.
	await page.go('least-first'); for (const i of [0, 1]) { await page.hit(at('.opt', i)); await page.hit('.acts .go'); await page.settle(); } await page.hit(at('.opt', 3)); expect(who, 'choosing another answer clears the board', (await page.board()).r === 3 && await page.locator('.board.bad').count() === 0); await page.hit('.acts .go'); expect(who, 'two misses bring the question back', /one more question like this later/.test(await page.text('.end'))); await page.reload(); await page.go('least-first-again'); expect(who, 'and a reload keeps it', page.url().endsWith('least-first-again') && /exactly \$190/.test(await page.text('.stem')));
	const small = await page.evaluate(async () => { const out = []; for (const s of LESSONS['sliding-window'].steps) { location.hash = s.id; await new Promise((r) => setTimeout(r, 60)); for (const x of document.querySelectorAll('button, select, [role="button"]')) { if (!x.checkVisibility()) continue; const r = x.getBoundingClientRect(), tip = x.title || x.closest('[title]'); if (r.height < 43.5 && !x.matches('.ln, .bitt, .gapbox')) out.push(`${s.id} ${x.className || x.id} is ${Math.round(r.height)} high`); if (!tip && x.ariaDisabled !== 'true') out.push(`${s.id} ${x.className || x.id} has no tooltip`); if (!x.disabled && x.ariaDisabled !== 'true' && getComputedStyle(x).cursor !== 'pointer') out.push(`${s.id} ${x.className} has no pointer`); } } return [...new Set(out)].slice(0, 6); }); expect(who, 'controls are large, named and look alive', !small.length, small.join('; '));
	await page.emulateMedia({ reducedMotion: 'reduce' }); await page.go('least-story'); expect(who, 'with reduced motion the name is there at once', await page.waitForFunction(() => document.querySelector('.goal-name').textContent === '$200, free parking', null, { timeout: 300 }).then(() => true, () => false)); await page.go('nights-move'); await page.hit(at('.ln', 7)); await page.waitForSelector('.gapbox.still', { timeout: 500 }); await page.emulateMedia({ reducedMotion: 'no-preference' });
	let Axe = null; try { Axe = (await import('@axe-core/playwright')).default; } catch { console.log('axe is not installed'); }
	if (Axe) {
		const scan = async (what) => { await page.waitForTimeout(450); const v = (await new Axe({ page }).analyze()).violations; expect(who, `axe, ${what}`, !v.length, v.map((x) => `${x.id} ${x.nodes.map((n) => n.target).join(' ')}`).join('; ')); };
		for (const id of STEPS) { await page.go(id); if (id === 'least-story') await page.waitForTimeout(1200); await scan(id); }
		await page.go('stay-hand'); await page.hit(at('.tile', 0)); await page.hit(at('.tile', 3)); await scan('a stay by hand'); await page.go('stay-guided'); for (let i = 0; i < 4; i++) await page.move('add'); await scan('a wrong move'); for (const s of run(MAIN, 200, false).slice(3, -1)) await page.move(s.move); await scan('a won board'); await page.hit('.acts .quiet'); await scan('the sheet'); await page.hit('#sheet .go');
		await page.go('stay-fair'); await page.hit(at('.tile', 5)); await scan('a wrong night'); await page.hit(at('.tile', 2)); await scan('every stay'); await page.go('least-first'); await page.hit(at('.opt', 2)); await page.hit('.acts .go'); await scan('a stay in two parts'); await page.go('nights-lines'); await page.hit('[data-line="best"]'); await scan('a wrong piece'); await page.go('nights-run'); await page.hit(at('.ln', 8)); await scan('a wrong line'); await page.go('nights-move'); await page.hit(at('.ln', 7)); await page.waitForSelector('.gapbox.still'); await scan('a moved line');
	}
	await page.context().close();
	const big = await open(browser, who); await big.addStyleTag({ content: 'html { font-size: 200% !important; }' });
	for (const id of STEPS) { await big.go(id); const off = await big.evaluate(() => [...document.querySelectorAll('main *, .dock *')].filter((x) => x.checkVisibility() && !x.closest('.code, .sr, .strip, .proto') && x.getBoundingClientRect().right > innerWidth + 1 && x.textContent.trim()).map((x) => x.className || x.tagName).slice(0, 4)); expect(who, `${id} at 200% text runs off the side`, !off.length, off.join()); }
	await big.context().close();
}

/* ---- The agreed buttons in every step, at rest, hovered and pressed. */
async function flat(browser, name) {
	for (const [width, height] of [[390, 844], [1280, 800]]) {
		const who = `${name} flat ${width}`, page = await open(browser, who, { width, height });
		const look = async (where) => { await page.waitForTimeout(210); const bad = await page.evaluate(() => {
			const out = [], shown = (x) => x.checkVisibility() && x.getBoundingClientRect().width > 0, css = getComputedStyle, HUES = ['84, 221, 206', '186, 171, 254', '164, 215, 108', '243, 185, 87', '248, 117, 132', '123, 191, 255', '246, 166, 223'];
			for (const x of document.querySelectorAll('button, [role="button"], .opt, .piece, .gapbox, .move-name, .line-slot, .board, .keepsake, .say, .prompt, .code, .segments span')) {
				if (!shown(x)) continue; const c = css(x), id = x.className || x.id;
				if (c.boxShadow !== 'none') out.push(`${id} has a shadow`); if (c.borderBottomWidth !== c.borderTopWidth || c.borderBottomColor !== c.borderTopColor || c.borderBottomStyle !== c.borderTopStyle) out.push(`${id} has another border at the bottom`); if (/gradient/.test(c.backgroundImage)) out.push(`${id} has a gradient`); if (c.translate !== 'none' && c.translate !== '0px') out.push(`${id} is moved`);
				if (x.matches('button, [role="button"], .opt') && !x.matches('.tile') && HUES.some((h) => c.backgroundColor === `rgb(${h})`)) out.push(`${id} is filled with a colour`);
			}
			const go = [...document.querySelectorAll('.go')].filter((x) => shown(x) && (!document.querySelector('dialog[open]') || x.closest('dialog'))), moves = [...document.querySelectorAll('.move')].filter(shown); if (go.length + (moves.length ? 1 : 0) > 1) out.push(`${go.length} primary buttons beside ${moves.length} moves`);
			for (const x of go) if (!x.disabled && !['rgb(241, 242, 244)', 'rgb(228, 229, 231)', 'rgb(215, 215, 217)'].includes(css(x).backgroundColor)) out.push('a primary button is not neutral'); return out;
		}); expect(who, where, !bad.length, bad.join('; ')); };
		for (const id of STEPS) {
			await page.go(id); await look(id);
			for (const kind of ['.go:not(:disabled)', '.move', '.piece', '.opt', '.gapbox:not(.still)', '.tabs [aria-pressed="false"]', '.copy', '.keepsake.small', '.bitt', 'button.ln', 'button.tile']) {
				const el = page.locator(`${kind} >> visible=true`).first(); if (!await el.count()) continue; await el.scrollIntoViewIfNeeded(); await page.waitForTimeout(160);
				const box = () => el.evaluate((x) => { const r = x.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((v) => Math.round(v * 2) / 2).join(); }), rest = await box(), r = await el.boundingBox(), face = () => el.evaluate((x) => { const c = getComputedStyle(x); return c.backgroundColor + c.borderTopColor; }), plain = await face();
				await page.mouse.move(r.x + Math.min(12, r.width / 2), r.y + r.height / 2); await look(`${id}, hover ${kind}`); if (width > 700 && !await el.evaluate((x) => x.ariaDisabled === 'true')) expect(who, `${id}: ${kind} answers the mouse`, plain !== await face()); expect(who, `${id}: ${kind} stays in place when hovered`, rest === await box());
				await page.mouse.down(); await look(`${id}, pressed ${kind}`); expect(who, `${id}: ${kind} stays in place when pressed`, rest === await box()); await page.mouse.move(2, 2); await page.mouse.up();
			}
		}
		await page.go('stay-guided'); for (let i = 0; i < 4; i++) await page.move('add'); await look('a wrong move'); for (const s of run(MAIN, 200, false).slice(3, -1)) await page.move(s.move); await look('a win'); await page.hit('.acts .quiet'); await page.settle(); await look('a sheet'); await page.context().close();
	}
}

const PARTS = { right: (b, n) => lesson(b, n, 'right'), wrong: (b, n) => lesson(b, n, 'wrong'), keys: (b, n) => (n === 'chromium' ? lesson(b, n, 'keys') : null), truth, players, sizes, rest, flat };
for (const [name, type, options] of [['chromium', chromium, { channel: 'chrome' }], ['webkit', webkit, {}]]) {
	if (only && only !== name) continue;
	const browser = await type.launch(options);
	// Double taps are about time, so `rest` runs alone. The others go two at a time.
	const groups = [['rest'], ['right', 'wrong'], ['keys', 'truth'], ['players', 'flat'], ['sizes']].map((g) => g.filter((k) => !parts || parts.includes(k)));
	try { for (const group of groups) await Promise.all(group.map((k) => Promise.resolve(PARTS[k](browser, name)).catch((e) => failures.add(`${name} ${k}: stopped, ${e.message.split('\n').slice(0, 8).join(' ')} ${e.stack.match(/check-window\.mjs:\d+/g)?.slice(0, 3).join(' ')}`)))); } finally { await browser.close(); }
}
if (notes.size) { console.log('Words before the first move:', [...notes].map(([k, v]) => `${k} ${v}`).join(', ')); for (const [k, v] of notes) expect('words', k, v <= (/card/.test(k) ? 120 : k === 'least-first' ? 60 : 35), String(v)); }
if (told.size) console.log(`Reasons for wrong moves, one of each kind:\n  ${[...told.values()].join('\n  ')}`);
for (const f of failures) console.log('FAIL', f);
console.log(failures.size ? `${failures.size} of ${checks} failed` : `All ${checks} checks passed`);
process.exit(failures.size ? 1 : 0);
