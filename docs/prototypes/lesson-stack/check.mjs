/*
 * Plays index.html from the first step to the last, tries to break it, and exits 1 on a failure.
 *
 *   node docs/prototypes/lesson-stack/check.mjs [--only chromium|webkit] [--part right,wrong,keys,taps,truth,players,sizes,rest,flat]
 *
 * Both lessons are checked. The parts of the second one, binary search, start with street-: street-right, street-wrong, street-keys,
 * street-truth, street-players, street-sizes and street-rest (which has the taps too).
 *
 * The parts of the stack start with stack-: stack-right, stack-wrong, stack-keys, stack-truth (which has the players and the paid hint),
 * stack-sizes and stack-rest. They run first, and `--part stack` runs all of them.
 *
 * right    every step right the first time, by touch, 390x844          wrong    a mistake at every step, by mouse, 1280x800
 * keys     by keyboard alone (Chromium: WebKit skips buttons on Tab)   taps     double taps, quick taps and held keys
 * truth    every wrong move in every state: is its reason true, before and after it is undone?
 * players  scripted players on every solo list                         sizes    what is in view on a phone on its side, and 200% text
 * rest     Back, reload, close, restart, hints in the ending, axe
 * flat     both lessons: buttons, answers, pieces and cards as agreed in the design system. No raised edge, no shadow, nothing moves
 *          when pressed, no marker colour or amber on a button, one primary on a screen and none beside the moves of a board
 *
 * The right moves are worked out here from the lists, never read from the page.
 */
import { readFile } from 'node:fs/promises';
import { chromium, webkit } from '@playwright/test';

const url = process.env.PAGE ?? new URL('index.html', import.meta.url).href;
const arg = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : null);
const only = arg('--only'), parts = arg('--part')?.split(',');
const WORK = [23, 25, 27, 29, 33, 35, 38, 43], HOME = [18, 25, 28, 33, 37, 43, 47, 49, 51], NEAR = [23, 25, 27, 33, 35, 38, 43, 45];
const SOLO = [[[20, 24, 26, 30, 38, 44, 49, 53, 58], 71], [[16, 22, 24, 27, 30, 36, 49, 53, 57], 82], [[23, 28, 30, 35, 40, 42, 45, 52, 54], 74], [[19, 21, 23, 25, 30, 34, 39, 43, 45], 61], [[17, 19, 25, 29, 35, 42, 47, 50, 54], 74], [[19, 21, 23, 26, 32, 35, 40, 43, 45], 57]];
const LINE = { l: 7, r: 5, found: 9 };
/** How many steps of each lesson can be played with or without slips. */
const GRADED = 11;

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
	/** One move, once the key before it is ready again. */
	page.move = async (m) => { await page.settle(); await (touch ? page.tap(`[data-move="${m}"]`) : page.click(`[data-move="${m}"]`)); };
	page.line = async (i) => { await page.settle(); await (touch ? page.tap(at('.ln', i)) : page.click(at('.ln', i))); };
	return page;
}
const at = (selector, i) => `${selector} >> nth=${i}`;
const marks = (page) => page.locator('main .board').evaluate((b) => [...b.querySelectorAll('.mark')].map((m) => m.style.getPropertyValue('--at')).join());

/* ---- A whole lesson. */
async function lesson(browser, name, mode) {
	const who = `${name} ${mode}`, slip = mode === 'wrong', phone = mode === 'right', page = await open(browser, who, { hash: "#drive-story", ...(phone ? {} : { width: 1280, height: 800 }) });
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
	const move = async (id) => { await page.settle(); return mode === 'keys' ? page.keyboard.press({ l: 'ArrowRight', r: 'ArrowLeft', found: 'F' }[id]) : page.move(id); };
	const words = async (id) => { if (phone) notes.set(id, await page.evaluate(() => [...document.querySelectorAll('main h1, main .lead, main .stem, main .txt, .dock .say')].map((n) => n.innerText).join(' ').split(/\s+/).filter((w) => /[a-z0-9]/i.test(w)).length)); };
	const fits = async (id) => expect(who, `${id} has no sideways scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.getElementById('main').scrollWidth <= document.getElementById('main').clientWidth));
	const won = async (id) => { await page.waitForSelector('.dock.win .end'); expect(who, `${id} lights the dock`, await page.locator('.dock.win .acts .go').count() === 1); };

	async function walk(id, list, target, exact, slips = Infinity) {
		await on(id); await page.settle(); await words(id); await fits(id);
		const run = moves(list, target, exact); let n = 0;
		for (const [i, right] of run.entries()) {
			const free = !exact && i === run.length - 1; // the last look ends the search either way
			if (slip && !free && n < slips) {
				const before = await marks(page), open = await page.locator('[data-move="found"]').count(), others = (open ? ['l', 'found', 'r'] : ['l', 'r']).filter((m) => m !== right), wrong = others[n % others.length];
				if (id === 'drive-guided') expect(who, 'Found it comes when it is needed', !!open === (right === 'found'));
				await move(wrong); n++;
				await page.waitForSelector('.board.bad'); expect(who, `${id} counts ${n}`, (await page.text('.slips')).startsWith(String(n)));
				await page.waitForFunction(() => !document.querySelector('.board.bad'), null, { timeout: 2500 });
				expect(who, `${id} plays the wrong move back`, before === await marks(page)); expect(who, `${id} says what became of it`, (await page.text('.say.slip strong')) === (wrong === 'found' ? 'Not there yet' : 'Your move, undone'));
			}
			await move(right);
		}
		await won(id); const title = await page.text('.dock .end strong');
		expect(who, `${id} is solved`, title === (n ? `Solved with ${n} slip${n > 1 ? 's' : ''}` : 'Solved, no slips'), title);
		await hit('.acts .quiet'); await page.waitForSelector('dialog[open]'); if (mode === 'keys') await page.keyboard.press('Escape'); else await hit('#sheet .go');
		await page.waitForFunction(() => !document.querySelector('dialog[open]')); await fits(id); await hit('.dock .acts .go');
	}

	await on('drive-story'); await next();
	await on('drive-hand'); await words('drive-hand');
	if (slip) { await hit(at('.tile', 0)); await hit(at('.tile', 7)); expect(who, 'a miss marks both tiles', await page.locator('.tile.miss').count() === 2); }
	await hit(at('.tile', 3)); await hit(at('.tile', 5)); await won('drive-hand'); expect(who, 'by hand compares with all pairs', /28 pairs/.test(await page.text('.dock .end'))); await next();
	await walk('drive-guided', WORK, 64, true);
	await on('drive-why'); await words('drive-why'); await page.settle();
	if (slip) for (const i of [6, 2]) { await hit(at('.tile', i)); expect(who, 'a poor partner gets its sum', (await page.text('.say.slip')).includes(`${WORK[i] + 43}`)); }
	await hit(at('.tile', 0)); await won('drive-why'); expect(who, 'the fan shows every partner', await page.locator('.ray').count() === 7); expect(who, 'no wrong pick stays struck out', await page.locator('.tile.out').count() === 0); await next();
	await walk('drive-turn', HOME, 77, true);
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
	await on('code-lines'); await words('code-lines'); await fits('code-lines');
	for (const [i, right] of moves(WORK, 63, true).entries()) {
		if (slip) { const m = ['l', 'r', 'found'].filter((x) => x !== right)[i % 2]; await hit(`[data-line="${m}"]`); await page.waitForSelector('.board.bad'); expect(who, 'a wrong line says what it does', /^That line, played out\s+This line/.test(await page.text('.say.slip'))); await page.waitForFunction(() => !document.querySelector('.board.bad'), null, { timeout: 2800 }); }
		expect(who, `the ${right} button is lit`, await page.locator(`.lit[data-row="${right}"]`).count() === 1); await hit(`[data-line="${right}"]`);
	}
	await won('code-lines'); expect(who, 'every move has its line', (await page.locator('.line-slot').allInnerTexts()).map((x) => x.trim()).join() === 'l += 1,return l, r,r -= 1', (await page.locator('.line-slot').allInnerTexts()).join()); await next();
	await on('code-run'); await words('code-run'); await fits('code-run'); await page.settle();
	if (slip) for (const i of [0, 1, 2, 3, 4, 6, 8, 10]) { await hit(at('.ln', i)); expect(who, `line ${i + 1} says what it does`, (await page.locator('.say.slip').count()) === 0 && (await page.text('.say')).length > 20); }
	let n = 0;
	for (const id of moves(WORK, 64, true)) {
		if (slip) { const other = ['l', 'r', 'found'].filter((x) => x !== id)[n++ % 2]; await hit(at('.ln', LINE[other])); expect(who, 'a wrong line gets its reason', (await page.text('.say.slip')).length > 20); }
		await hit(at('.ln', LINE[id]));
	}
	await won('code-run'); expect(who, 'the code answers 3, 5', (await page.text('.dock .end strong')).includes('3, 5')); await next();
	await on('code-fill'); await words('code-fill'); expect(who, 'the second function starts as the first one', /fill_drive/.test(await page.text('.code'))); await next(); await page.waitForSelector('.tray'); expect(who, 'four lines are marked', /best_fit/.test(await page.text('.code')) && await page.locator('.fresh-line').count() === 4); await fits('code-fill'); await page.settle();
	const pieces = await page.locator('.piece').allInnerTexts(), put = (p) => hit(at('.piece', pieces.indexOf(p)));
	if (slip) { await put('total'); await put('max(best, total)'); await next(); expect(who, 'both wrong pieces get a reason', await page.locator('.end.bad li').count() === 2); await next(); expect(who, 'wrong pieces go back', await page.locator('.gapbox.full').count() === 0); }
	if (phone) { // by drag
		const a = await page.locator(at('.piece', pieces.indexOf('max(best, total)'))).boundingBox(), z = await page.locator('[data-gap="keep"]').boundingBox();
		await page.mouse.move(a.x + 20, a.y + 20); await page.mouse.down(); await page.mouse.move(z.x + 40, z.y + 30, { steps: 6 }); await page.mouse.move(z.x + 30, z.y + 12); await page.mouse.up();
		expect(who, 'a drag puts the piece in the gap', (await page.text('[data-gap="keep"]')).trim() === 'max(best, total)');
	} else await put('max(best, total)');
	await put('best'); await next(); await won('code-fill'); expect(who, 'the filled code is right', await page.locator('.gapbox.right').count() === 2); await next();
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
	expect(who, `the end lists ${slip ? GRADED : 0} steps`, rows === (slip ? GRADED : 0), String(rows));
	expect(who, 'the end is honest', slip ? !/No slips/.test(body) : body.includes(`No slips and no hints on all ${GRADED} steps`), body.slice(-160)); expect(who, 'the end counts the tries by hand', /By hand it took/.test(body));
	await hit('.keepsake'); await page.waitForSelector('dialog[open] .rules'); if (mode === 'keys') await page.keyboard.press('Escape'); else await hit('#sheet .go');
	if (slip) {
		await hit(at('.slip-list button', 0)); await on('drive-guided'); await page.settle(); for (const id of moves(WORK, 64, true)) await move(id);
		await won('replay'); await next(); await on('done'); expect(who, 'a clean replay leaves the list', !/Let two markers/.test(await page.text('.slip-list')) && await page.locator('.slip-list > li').count() === GRADED - 1);
	}
	await hit('.dock .acts .go'); await page.waitForSelector('#home:not([hidden])'); expect(who, 'the end leads on to the lessons', /Binary search/.test(await page.text('#home')));
	await page.context().close();
}

/* ---- Two taps in one place, two quick taps on one key, and a key held down. */
async function taps(browser, name) {
	const who = `${name} taps`, page = await open(browser, who); let gap = 0;
	const twice = async (selector) => { await page.settle(); const [x, y] = await page.locator(selector).evaluate((n) => { const r = n.getClientRects()[0]; return [r.left + r.width / 2, r.top + r.height / 2]; }); await page.evaluate(() => { window.pressed = []; addEventListener('pointerdown', () => pressed.push(performance.now()), true); }); await page.touchscreen.tap(x, y); await page.waitForTimeout(110); await page.touchscreen.tap(x, y); await page.waitForTimeout(60); gap = await page.evaluate(() => Math.round(pressed.at(-1) - pressed.at(-2))); };
	const stays = async (id, seen) => expect(who, `a double tap on ${id} keeps the result`, page.url().endsWith('#' + id) && await page.locator(seen).count() === 1, `${page.url().split('#')[1]}, ${gap} ms apart`);
	await page.go('drive-hand'); await page.tap(at('.tile', 3)); await twice(at('.tile', 5)); await stays('drive-hand', '.end');
	await page.go('drive-guided'); for (const m of moves(WORK, 64, true).slice(0, -1)) await page.move(m); await twice('[data-move="found"]'); await stays('drive-guided', '.dock.win');
	await page.settle(); await page.tap('.dock .acts .go'); await page.waitForTimeout(30); expect(who, 'a later tap goes on', page.url().endsWith('#drive-why'));
	await page.go('drive-why'); await twice(at('.tile', 0)); await stays('drive-why', '.dock.win');
	await page.go('close-why'); await page.tap(at('.opt', 0)); await twice('.acts .go'); await stays('close-why', '.why-not');
	await page.settle(); await page.tap('.acts .go'); await page.settle(); await page.tap(at('.opt', 3)); await twice('.acts .go'); await stays('close-why', '.dock.win');
	await page.go('close-story'); await twice('.acts .go'); await stays('close-guided', '.board'); expect(who, 'a double tap on a story moves no marker', (await marks(page)) === '0,7' && await page.locator('.slips').count() === 0, await marks(page));
	await page.settle(); await twice('[data-move="r"]'); expect(who, 'a double tap on one key is one move', (await marks(page)) === '0,6' && await page.locator('.slips').count() === 0, await marks(page)); await page.tap('[data-move="l"]'); expect(who, 'another key answers at once', (await marks(page)) === '1,6' || await page.locator('.slips').count() === 1);
	await page.go('code-fill'); await page.tap('.acts .go'); await page.settle(); const pieces = await page.locator('.piece').allInnerTexts(); await page.tap(at('.piece', pieces.indexOf('max(best, total)'))); await page.tap(at('.piece', pieces.indexOf('best'))); await page.settle(); await twice('.acts .go'); await stays('code-fill', '.dock.win');
	await page.go('clues'); for (const i of [1, 2, 3]) await page.tap(at('.bitt', i)); await twice(at('.bitt', 5)); await stays('clues', '.dock.win');
	await page.go('close-solo'); for (let i = 0; i < 2; i++) await page.move('l'); await page.waitForSelector('.after'); await twice('.acts .go'); expect(who, 'a double tap on Next list deals one list', /82/.test(await page.text('.lead >> nth=0')) && await page.locator('.slips').count() === 0);
	await page.go('drive-guided'); for (let i = 0; i < 12; i++) await page.keyboard.down('ArrowRight'); await page.keyboard.up('ArrowRight'); expect(who, 'a held key is one slip', (await page.text('.slips')) === '1 slip', await page.text('.slips'));
	await page.go('drive-story'); for (let i = 0; i < 12; i++) await page.keyboard.down('Enter'); await page.keyboard.up('Enter'); expect(who, 'a held Enter is one step', page.url().endsWith('#drive-hand'), page.url());
	await page.context().close();
}

/* ---- Every wrong move in every state. The numbers in its reason are compared with sums made here, while it is shown and after it is undone. */
async function truth(browser, name) {
	const who = `${name} truth`, page = await open(browser, who, { width: 1280, height: 800 }); await page.go('drive-guided');
	for (const [id, list, target, exact] of [['drive-guided', WORK, 64, true], ['drive-turn', HOME, 77, true], ['close-guided', NEAR, 64, false], ['close-solo', ...SOLO[0], false]]) {
		let l = 0, r = list.length - 1;
		const run = moves(list, target, exact);
		for (const [i, right] of run.entries()) {
			const sum = list[l] + list[r], state = `${id} at ${list[l]} + ${list[r]}`;
			for (const m of exact && (id !== 'drive-guided' || right === 'found') ? ['l', 'r', 'found'] : ['l', 'r']) {
				if (m === right || (!exact && i === run.length - 1)) continue;
				// The solo board changes its list after two slips, so each of its wrong moves gets a fresh page.
				if (id === 'close-solo') { await page.evaluate(() => sessionStorage.clear()); await page.goto('about:blank'); await page.goto(url + '#close-solo'); await page.settle(); for (const x of run.slice(0, i)) await page.move(x); }
				await page.move(m); await page.waitForSelector('.board.bad');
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
			if (id === 'close-solo') { await page.evaluate(() => sessionStorage.clear()); await page.goto('about:blank'); await page.goto(url + '#close-solo'); await page.settle(); for (const x of run.slice(0, i)) await page.move(x); }
			await page.move(right);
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
		/** Asks twice and does what the ring says. The second hint can already end the list. */
		const named = () => { const bulb = document.querySelector('#hint'); bulb.click(); bulb.click(); return document.querySelector('.move.ring')?.dataset.move ?? null; };
		const play = (pick, lists) => { let dealt = 1, t = 0, last = null; for (let i = 0; i < 400; i++) { wake(); if (document.querySelector('.dock.win')) return `solved list ${dealt}`; if (document.querySelector('.after')) { if (dealt === lists) return `sent back ${dealt} of ${dealt}`; document.querySelector('.dock .go').click(); dealt++; t = 0; last = null; continue; } const m = pick(t++, last), was = document.querySelector('.slips')?.textContent; if (m === null) { if (document.querySelector('.after')) continue; return 'no move named'; } document.querySelector(`[data-move="${m}"]`).click(); last = { m, ok: document.querySelector('.slips')?.textContent === was }; } return 'no end'; };
		for (const [k, f] of Object.entries(P)) { document.querySelector('#again').click(); out[k] = play(f, 6); }
		document.querySelector('#again').click(); out['takes both hints at every move'] = play(named, 6);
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
	for (const [id, list, target, exact] of [['drive-guided', WORK, 64, true], ['drive-turn', HOME, 77, true], ['close-guided', NEAR, 64, false], ['close-solo', ...SOLO[0], false]]) {
		await side.go(id); for (const m of moves(list, target, exact).slice(0, -1)) { const hidden = await seen(); expect(who, `${id} is all in view on its side`, !hidden.length, hidden.join()); await side.move(m); }
	}
	await side.go('code-run'); expect(who, 'board, variables and the three lines are in view on its side', await side.evaluate(() => ['.board', '.vars', ...document.querySelectorAll('.ln.big')].every((s) => { const r = (typeof s === 'string' ? document.querySelector(s) : s).getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })));
	await side.context().close();
	for (const [width, height] of [[360, 640], [390, 844], [768, 1024], [1280, 800]]) {
		const page = await open(browser, who, { width, height });
		for (const id of ['drive-hand', 'drive-guided', 'drive-why', 'close-guided', 'close-why', 'close-solo', 'code-lines', 'code-run', 'code-fill', 'clues', 'card', 'done']) { await page.go(id); const wide = await page.evaluate(() => { const m = document.getElementById('main'); return document.documentElement.scrollWidth > innerWidth || m.scrollWidth > m.clientWidth; }); expect(who, `${id} at ${width}x${height} has no sideways scroll`, !wide); }
		await page.context().close();
	}
	const big = await open(browser, who); await big.addStyleTag({ content: 'html { font-size: 200% !important; }' });
	for (const id of ['drive-hand', 'drive-guided', 'close-guided', 'close-solo', 'close-why', 'code-lines', 'code-run', 'clues', 'card', 'done']) {
		await big.go(id); const off = await big.evaluate(() => [...document.querySelectorAll('main *, .dock *')].filter((x) => x.checkVisibility() && !x.closest('.code, .sr, .proto') && x.getBoundingClientRect().right > innerWidth + 1 && x.textContent.trim()).map((x) => x.className || x.tagName).slice(0, 3)); expect(who, `${id} at 200% text runs off the side`, !off.length, off.join());
	}
	await big.go('code-fill'); await big.tap('.acts .go'); await big.settle(); const pieces = await big.locator('.piece').allInnerTexts();
	for (const p of ['max(best, total)', 'best']) await big.tap(at('.piece', pieces.indexOf(p)));
	await big.settle(); await big.tap('.acts .go'); expect(who, 'the gaps can be filled at 200% text', await big.locator('.gapbox.right').count() === 2); await big.context().close();
}

/* ---- Back, reload, close, restart, the honest ending, small controls, and axe. */
async function rest(browser, name) {
	const who = `${name} rest`, page = await open(browser, who);
	await page.go('done'); expect(who, 'an ending with nothing played says so', /You jumped here/.test(await page.text('section.done')) && !/No slips/.test(await page.text('section.done')));
	await page.go('drive-guided'); for (const m of moves(WORK, 64, true)) { await page.tap('#hint'); await page.tap('#hint'); await page.tap('#hint', { force: true }); await page.move(m); }
	expect(who, 'twelve hints are counted, and a third tap adds none', (await page.text('.end strong')) === 'Solved with 12 hints', await page.text('.end strong'));
	await page.reload(); await page.settle(); await page.go('done'); const end = await page.text('section.done'); expect(who, 'the ending names the hints, also after a reload', /Took 12 hints/.test(end) && /Not played/.test(end) && !/No slips/.test(end), end.slice(0, 200));
	await page.go('drive-guided'); for (const m of ['r', 'l', 'l']) await page.move(m); const was = await marks(page);
	await page.tap('#close'); await page.settle(); await page.tap('#home .go'); await page.waitForSelector('.app:not([hidden])'); expect(who, 'Resume keeps the board', was === '2,6' && (await marks(page)) === was, await marks(page));
	await page.tap('#close'); await page.goBack(); await page.waitForSelector('.app:not([hidden])'); expect(who, 'Back from the list is the board too', page.url().endsWith('#drive-guided') && (await marks(page)) === was, page.url());
	await page.tap('#close'); await page.reload(); await page.waitForSelector('#home:not([hidden])'); await page.settle(); await page.tap('#home .dock .go, #home .acts .go'); await page.waitForSelector('.app:not([hidden])'); expect(who, 'a reload on the list keeps the list, and Resume the step', page.url().endsWith('#drive-guided'), page.url());
	await page.goBack(); expect(who, 'Back goes to the step before', page.url().endsWith('#done'), page.url());
	await page.go('drive-why'); await page.tap(at('.tile', 4)); await page.tap('#again'); await page.settle(); expect(who, 'Restart keeps the count of a question', (await page.text('.slips')) === '1 slip'); await page.tap(at('.tile', 5)); await page.tap(at('.tile', 0)); expect(who, 'two misses bring the question back', /one more question like this later/.test(await page.text('.end')) && await page.locator('#pick option', { hasText: 'drop 18' }).count() === 1);
	await page.reload(); await page.go('drive-why-again'); expect(who, 'the extra question survives a reload', page.url().endsWith('drive-why-again'));
	await page.go('done'); await page.locator('.slip-list button', { hasText: 'Replay' }).nth(1).tap(); await page.settle(); await page.tap(at('.tile', 4)); await page.tap(at('.tile', 5)); await page.tap(at('.tile', 0)); expect(who, 'a replay promises nothing', !/one more question/.test(await page.text('.end')) && /Back to the end/.test(await page.text('.acts')));
	// More kinds of slip than three on one board: the ending lists them all.
	await page.go('drive-guided'); for (const m of ['l', 'r', 'r', 'l', 'l', 'r', 'l', 'r', 'found']) await page.move(m); await page.go('done'); const lines = await page.locator('.slip-list > li >> nth=0').locator('p').allInnerTexts(); expect(who, 'every kind of slip is listed', lines.filter((x) => !/hint/.test(x)).length === 3, lines.join(' / '));
	// A piece in flight does not outlive its step, and the edge of the sheet does not close it.
	await page.go('code-fill'); await page.tap('.acts .go'); await page.settle(); const a = await page.locator(at('.piece', 0)).boundingBox(); await page.mouse.move(a.x + 9, a.y + 9); await page.mouse.down(); await page.mouse.move(a.x + 60, a.y - 60, { steps: 4 }); await page.evaluate(() => document.querySelector('#again').click()); await page.mouse.up(); await page.waitForTimeout(300); expect(who, 'no piece is left in the air', await page.locator('.flying').count() === 0);
	await page.go('code-story'); await page.go('code-fill'); await page.tap('.acts .go'); await page.settle(); const pieces = await page.locator('.piece').allInnerTexts(); await page.tap('[data-gap="end"]'); await page.tap(at('.piece', pieces.indexOf('max(best, total)'))); await page.tap('#hint'); await page.tap('#hint'); expect(who, 'the hint rings the gap that holds the piece', await page.locator('[data-gap="end"].ring').count() === 1 && /other gap/.test(await page.text('.say')));
	await page.go('drive-guided'); for (const m of moves(WORK, 64, true)) await page.move(m); await page.settle(); await page.tap('.acts .quiet'); await page.settle(); const s = await page.locator('#sheet').boundingBox(); await page.touchscreen.tap(s.x + 5, s.y + 90); expect(who, 'the padding of the sheet does not close it', await page.locator('#sheet[open]').count() === 1); await page.touchscreen.tap(s.x + 60, 20); expect(who, 'a tap outside closes it', await page.locator('#sheet[open]').count() === 0);
	let Axe = null; try { Axe = (await import('@axe-core/playwright')).default; } catch { console.log('axe is not installed'); }
	if (Axe) {
		const scan = async (what) => { await page.waitForTimeout(500); const v = (await new Axe({ page }).analyze()).violations; expect(who, `axe, ${what}`, !v.length, v.map((x) => `${x.id} ${x.nodes[0].target}`).join('; ')); };
		await page.go('drive-story'); await scan('story'); await page.go('drive-guided'); await page.move('r'); await scan('guided'); await page.move('r'); await scan('slip'); for (const m of ['l', 'l', 'r', 'l', 'found']) await page.move(m); await scan('won');
		await page.go('drive-why'); await page.tap(at('.tile', 0)); await scan('best chance'); await page.go('close-guided'); for (const m of ['r', 'r', 'l', 'l']) await page.move(m); await scan('best so far');
		await page.go('close-why'); await page.tap(at('.opt', 0)); await page.tap('.acts .go'); await scan('question'); await page.go('code-lines'); await page.settle(); await page.tap('[data-line="l"]'); await scan('lines'); await page.go('code-run'); for (const id of moves(WORK, 64, true)) await page.line(LINE[id]); await scan('code'); await page.go('code-fill'); await page.tap('.acts .go'); await scan('gaps'); await page.go('clues'); await page.tap(at('.bitt', 0)); await scan('clues'); await page.go('card'); await page.tap('.tabs button >> nth=1'); expect(who, 'the card keeps both functions', /best_fit/.test(await page.text('.card .code')) && await page.locator('.card .fresh-line').count() === 4); await scan('card'); await page.go('done'); await scan('ending'); await page.tap('.dock .acts .go'); await page.waitForSelector('#home:not([hidden])'); await scan('list of lessons');
	}
	await page.context().close();
}

/* ==================================================================================================
 * LESSON TWO: binary search. The same kinds of check, for one street of hidden numbers.
 * ================================================================================================== */
const FIRST = [12, 18, 23, 31, 36, 44, 50, 56, 61, 67, 73], STREET = [13, 17, 24, 29, 35, 42, 46, 51, 57, 63, 72], THIRD = [14, 20, 25, 32, 39, 43, 47, 51, 57, 66, 74], LONGER = [16, 22, 27, 31, 39, 43, 50, 55, 62, 69, 76, 80, 88], FOURTH = [11, 19, 23, 28, 34, 41, 45, 52, 58, 64, 71, 77, 83];
const ALONE = [
	[[14, 20, 25, 29, 33, 39, 46, 54, 59, 66, 71, 77, 85, 92, 95], 61], [[11, 17, 21, 25, 33, 38, 42, 47, 55, 63, 70, 77, 80, 83, 90], 19], [[12, 19, 24, 32, 37, 45, 53, 61, 68, 71, 77, 81, 89, 92, 96], 35],
	[[18, 21, 29, 32, 38, 41, 49, 57, 63, 69, 73, 76, 79, 83, 86], 46], [[14, 18, 22, 28, 33, 41, 47, 55, 63, 69, 75, 78, 86, 91, 98], 88], [[13, 19, 23, 29, 36, 39, 46, 50, 53, 61, 65, 71, 76, 80, 86], 48]
];
const ACTS = { left: 5, right: 7, found: 9 }, ARROW = { left: 'ArrowLeft', right: 'ArrowRight', found: 'f' };
/** Every stop of a search, worked out here: the ends, the middle and the right turn. */
function stops(v, target) {
	const out = []; let lo = 0, hi = v.length - 1;
	while (lo <= hi) { const mid = Math.floor((lo + hi) / 2), right = v[mid] === target ? 'found' : v[mid] > target ? 'left' : 'right'; out.push({ lo, mid, hi, x: v[mid], right }); if (right === 'found') break; if (right === 'left') hi = mid - 1; else lo = mid + 1; }
	return out;
}
const WALKS = [['street-guided', STREET, 35], ['spot-guided', THIRD, 54], ['spot-solo', ...ALONE[0]]];
const ends = (page) => page.locator('main .street').evaluate((b) => [...b.querySelectorAll('.post')].map((p) => Math.round(+p.style.getPropertyValue('--at'))).join() + '/' + b.querySelector('.car').style.getPropertyValue('--at'));

async function street(browser, name, mode) {
	const who = `${name} street ${mode}`, slip = mode === 'wrong', phone = mode === 'right', keys = mode === 'keys', page = await open(browser, who, phone ? { hash: '#binary-search' } : { width: 1280, height: 800, hash: '#binary-search' });
	const on = (id) => page.waitForFunction((x) => location.hash === '#' + x, id);
	async function hit(selector) {
		await page.settle(); if (!keys) return phone ? page.tap(selector) : page.click(selector, { force: /house/.test(selector) });
		const target = await page.locator(selector).elementHandle();
		for (let i = 0; i < 70; i++) { if (await target.evaluate((x) => document.activeElement === x)) return page.keyboard.press('Enter'); await page.keyboard.press('Tab'); }
		throw new Error('Tab never reaches ' + selector);
	}
	const next = async () => { await page.settle(); return keys ? page.keyboard.press('Enter') : hit('.dock .acts .go'); };
	const move = async (id) => { await page.settle(); return keys ? page.keyboard.press(ARROW[id]) : page.move(id); };
	const words = async (id) => { if (phone) notes.set(id, await page.evaluate(() => [...document.querySelectorAll('main h1, main .lead, main .stem, main .txt, .dock .say')].map((n) => n.innerText).join(' ').split(/\s+/).filter((w) => /[a-z0-9]/i.test(w)).length)); };
	const won = async (id) => { await page.waitForSelector('.dock.win .end'); expect(who, `${id} lights the dock`, await page.locator('.dock.win .acts .go').count() === 1); };
	async function walk(id, v, target, slips = Infinity) {
		await on(id); await page.settle(); await words(id); let n = 0;
		for (const s of stops(v, target)) {
			expect(who, `${id} stops at ${s.x}`, await page.waitForFunction((x) => document.querySelector('.house.lit b')?.textContent === String(x), s.x).then(() => true, () => false));
			if (slip && n < slips) {
				const open = await page.locator('[data-move="found"]').count(), others = (open ? ['left', 'found', 'right'] : ['left', 'right']).filter((m) => m !== s.right), m = others[n % others.length], before = await ends(page); if (v.includes(target)) expect(who, 'Found it comes when it is needed', !!open === (s.right === 'found'));
				await move(m); n++; await page.waitForSelector('.board.bad'); if (m !== 'found' && id !== 'spot-solo') expect(who, `${id} shows ${target} in the dark`, (await page.locator('.house.lost b').allInnerTexts()).join() === String(target));
				await page.waitForFunction(() => !document.querySelector('.board.bad'), null, { timeout: 2500 }); expect(who, `${id} plays the wrong turn back`, before === await ends(page)); expect(who, `${id} says what became of it`, (await page.text('.say.slip strong')) === (m === 'found' ? 'Not there yet' : 'Your move, undone'));
			}
			await move(s.right);
		}
		await won(id); expect(who, `${id} is solved`, (await page.text('.dock .end strong')) === (n ? `Solved with ${n} slip${n > 1 ? 's' : ''}` : 'Solved, no slips'));
		expect(who, `${id} counts the stops`, (await page.text('.count')) === `Stops: ${stops(v, target).length}`);
		if (!v.includes(target)) expect(who, `${id} puts the new house between its neighbours`, (await page.text('.eq')).replace(/\s/g, '') === `${v.findLast((x) => x < target)}<${target}<${v.find((x) => x > target)}`);
		await hit('.acts .quiet'); await page.waitForSelector('dialog[open]'); expect(who, `${id}, a row for each stop`, await page.locator('.halves li').count() === stops(v, target).length + (v.includes(target) ? 0 : 1));
		if (keys) await page.keyboard.press('Escape'); else await hit('#sheet .go'); await page.waitForFunction(() => !document.querySelector('dialog[open]')); await hit('.dock .acts .go');
	}
	await on('street-story'); await words('street-story'); await next();
	await on('street-hand'); await words('street-hand'); await page.settle();
	expect(who, 'no number can be read before a stop', !/\d/.test(await page.text('.houses')));
	const drive = slip ? [0, 10, 1, 9, 3, 7] : phone ? [5, 8, 6, 7] : [7];
	for (const [i, k] of drive.entries()) {
		await hit(at('.house', k)); const last = i === drive.length - 1; expect(who, `stop ${i + 1} is counted`, (await page.text('.count')) === `Stops: ${i + 1}`);
		if (!last) { const lo = Math.max(-1, ...drive.slice(0, i + 1).filter((x) => x < 7)) + 1, hi = Math.min(11, ...drive.slice(0, i + 1).filter((x) => x > 7)) - 1; expect(who, `stop ${i + 1} darkens the right side`, (await page.text('.gap')) === `${hi - lo + 1} house${hi === lo ? '' : 's'} left`, await page.text('.gap')); }
	}
	await won('street-hand'); expect(who, 'by hand counts the stops', new RegExp(`House 56, after ${drive.length} stops?`).test(await page.text('.end')));
	await page.waitForFunction(() => document.querySelector('[data-lane="slow"] .n').textContent === '42', null, { timeout: 12000 }); expect(who, 'the race ends 42 to 6', (await page.locator('.race .n').allInnerTexts()).join() === '42,6'); await next();
	await walk('street-guided', STREET, 35);
	await on('street-why'); await words('street-why'); await page.settle();
	if (slip) { await hit(at('.house', 2)); expect(who, 'an open house costs nothing', /still open/.test(await page.text('.say')) && await page.locator('.slips').count() === 0); for (const i of [10, 8]) { await hit(at('.house', i)); expect(who, 'a far house shows its number', (await page.text('.say.slip')).startsWith(`${STREET[i]} is ${STREET[i] - 35} above 35`)); } await hit(at('.house', 8)); expect(who, 'the same house again costs nothing', (await page.text('.slips')) === '2 slips'); }
	await hit(at('.house', 6)); await won('street-why'); expect(who, 'all five numbers are shown', (await page.locator('.house.read b').allInnerTexts()).join() === '42,46,51,57,63,72'); await next();
	await on('spot-story'); await words('spot-story'); await next();
	await walk('spot-guided', THIRD, 54);
	await on('spot-why'); await words('spot-why'); await page.settle();
	const choose = (i) => (keys ? page.keyboard.press('ABCD'[i]) : hit(at('.opt', i)));
	const answer = async (right, wrongs) => { await page.settle(); for (const i of wrongs) { await choose(i); await next(); expect(who, `answer ${i} gets a question`, (await page.text('.why-not')).endsWith('?')); await next(); } await choose(right); await next(); await page.waitForSelector('.opt.right'); await next(); };
	await answer(2, slip ? [0, 3] : []);
	if (slip) { await on('spot-solo'); await page.settle(); await move('left'); await page.waitForSelector('.after'); expect(who, 'the solo street hides where the house belongs', await page.locator('.house.lost').count() === 0); await next(); await page.waitForFunction(() => /House 19/.test(document.querySelector('.lead').textContent)); await walk('spot-solo', ...ALONE[1], 0); } else await walk('spot-solo', ...ALONE[0]);
	await on('street-code'); await words('street-code'); await next();
	await on('street-lines'); await words('street-lines');
	for (const [i, s] of stops(STREET, 29).entries()) {
		if (slip) { const m = ['left', 'right', 'found'].filter((x) => x !== s.right)[i % 2]; await hit(`[data-line="${m}"]`); await page.waitForSelector('.board.bad'); expect(who, 'a wrong line says what it does', /^That line, played out\s+This line/.test(await page.text('.say.slip'))); await page.waitForFunction(() => !document.querySelector('.board.bad'), null, { timeout: 2800 }); }
		expect(who, `the ${s.right} button is lit`, await page.locator(`.lit[data-row="${s.right}"]`).count() === 1); await hit(`[data-line="${s.right}"]`);
	}
	await won('street-lines'); expect(who, 'every turn has its line', (await page.locator('.line-slot').allInnerTexts()).map((x) => x.trim()).join() === 'hi = mid - 1,return mid,lo = mid + 1'); await next();
	await on('street-run'); await words('street-run'); await page.settle();
	if (slip) for (const i of [0, 1, 2, 3, 4, 6, 8, 10]) { await hit(at('.ln', i)); expect(who, `line ${i + 1} says what it does`, (await page.locator('.say.slip').count()) === 0 && (await page.text('.say')).length > 20); }
	let n = 0;
	for (const s of stops(STREET, 35)) {
		if (slip) { await hit(at('.ln', ACTS[['left', 'right', 'found'].filter((x) => x !== s.right)[n++ % 2]])); expect(who, 'a wrong line gets its reason', (await page.text('.say.slip')).includes(String(s.x))); }
		await page.waitForFunction((x) => document.querySelector('.vars').textContent.includes('houses[mid] = ' + x), s.x); await hit(at('.ln', ACTS[s.right]));
	}
	await won('street-run'); expect(who, 'the code answers 4', (await page.text('.dock .end strong')).endsWith('4')); await next();
	let pieces = []; const put = (p) => hit(at('.piece', pieces.indexOf(p)));
	await on('spot-change'); await words('spot-change'); expect(who, 'the second function starts as the first one', /find_house/.test(await page.text('.code')) && /return None/.test(await page.text('.code'))); await next(); await page.waitForSelector('.tray'); expect(who, 'one line is marked', /find_spot/.test(await page.text('.code')) && await page.locator('.fresh-line').count() === 1); await page.settle(); pieces = await page.locator('.piece').allInnerTexts();
	if (slip) for (const [p, k] of [['hi', 7], ['mid', 7], ['lo + 1', 9]]) { await put(p); await next(); expect(who, `${p} puts 54 at ${k} on the board`, await page.locator('.house.lost').evaluate((h) => h.style.getPropertyValue('--i')) === String(k)); await next(); }
	await put('lo'); await next(); await won('spot-change'); expect(who, 'the new house stands at lo', await page.locator('.house.built').evaluate((h) => h.style.getPropertyValue('--i')) === '8'); await next();
	await on('spot-fill'); await words('spot-fill'); await page.settle(); pieces = await page.locator('.piece').allInnerTexts();
	if (slip) { await put('lo < hi'); await put('mid'); await next(); expect(who, 'both wrong pieces get a reason', await page.locator('.end.bad li').count() === 2); await next(); }
	if (phone) { const a = await page.locator(at('.piece', pieces.indexOf('mid + 1'))).boundingBox(), z = await page.locator('[data-gap="step"]').boundingBox(); await page.mouse.move(a.x + 20, a.y + 20); await page.mouse.down(); await page.mouse.move(z.x + 40, z.y + 30, { steps: 6 }); await page.mouse.move(z.x + 30, z.y + 12); await page.mouse.up(); await put('lo <= hi'); } else { await put('lo <= hi'); await put('mid + 1'); }
	await next(); await won('spot-fill'); expect(who, 'the filled code is right', await page.locator('.gapbox.right').count() === 2); await next();
	await on('street-clues'); await words('street-clues'); await page.settle(); const bits = await page.locator('.bitt').allInnerTexts(), bit = (s) => at('.bitt', bits.findIndex((b) => b.startsWith(s)));
	if (slip) { await hit(bit('A red')); await hit(bit('The gate')); expect(who, 'the second miss marks a clue', await page.locator('.bitt.look').count() === 1); }
	for (const c of ['all in', 'jump to', 'Once it', 'the first']) await hit(bit(c)); await won('street-clues'); await next();
	if (slip) { await on('street-why-again'); await hit(at('.house', 0)); await hit(at('.house', 5)); await won('street-why-again'); await next(); await on('spot-why-again'); await answer(1, [0]); }
	await on('street-card'); await page.settle(); await hit('.tabs button >> nth=1'); expect(who, 'the card keeps both functions', /return lo/.test(await page.text('.card .code')) && await page.locator('.card .fresh-line').count() === 1); await page.evaluate(() => { document.getElementById('main').scrollTop = 0; }); if (phone) notes.set('street card, first screen', await page.evaluate(() => { const end = document.getElementById('dock').getBoundingClientRect().top, walk = document.createTreeWalker(document.getElementById('main'), NodeFilter.SHOW_TEXT); let c = 0; while (walk.nextNode()) { const r = document.createRange(); r.selectNodeContents(walk.currentNode); if (r.getBoundingClientRect().top < end) c += walk.currentNode.data.split(/\s+/).filter((w) => /[a-z0-9]/i.test(w)).length; } return c; }));
	await hit('.dock .acts .go'); await on('street-done'); await page.settle(); const body = await page.text('section.done');
	expect(who, 'the end is honest', slip ? !/No slips/.test(body) : body.includes(`No slips and no hints on all ${GRADED} steps`), body.slice(-160)); expect(who, 'the end counts the stops by hand', body.includes(`By hand it took ${drive.length} stop`), body.slice(-160));
	await hit('.dock .acts .go'); await page.waitForSelector('#home:not([hidden])'); await page.context().close();
}

/* ---- Every number and every gap, in every state a search can reach: is each sentence true for wrong turns and for right ones? Then what the board shows for each wrong turn. */
async function streetTruth(browser, name) {
	const who = `${name} street truth`, page = await open(browser, who, { width: 1280, height: 800, hash: '#street-guided' }); await page.settle();
	const streets = [FIRST, STREET, THIRD, LONGER, FOURTH, ...ALONE.map((a) => a[0])];
	const bad = await page.evaluate((streets) => {
		const out = []; let n = 0; const no = (what, text) => out.push(`${what}: ${text}`), nums = (t) => (t.match(/\d+/g) ?? []).map(Number);
		for (const list of streets) for (let T = 1; T < 110; T++) {
			const P = list.includes(T) ? search : spot, d = { list, target: T }; let s = P.start(d);
			for (let turn = 0; turn < 9; turn++) {
				const x = list[s.mid], right = P.right(s, d), truth = x === T ? 'found' : x > T ? 'left' : 'right'; n++;
				if (right !== truth) no('right move', `${x} for ${T}`);
				const ask = P.hint(s, d, 1); if (!ask.includes(String(x)) || (x !== T && (!ask.includes(`need ${T}`) || !ask.includes('To the right the numbers rise')))) no('first hint', ask);
				if (s.mid !== Math.floor((s.lo + s.hi) / 2) || s.stops > Math.floor(Math.log2(list.length)) + 1) no('stop', `${s.lo} ${s.mid} ${s.hi}`);
				if (list.some((v, i) => v === T && (i < s.lo || i > s.hi))) no('the house is dark', `${T}`);
				for (const m of P.moves(d).map((q) => q.id)) {
					if (m === right) continue; const t = P.wrong(s, m, d), after = P.apply(s, m, d), spotAt = list.filter((v) => v < T).length;
					if (/already above/.test(t) !== (x > T && m === 'right') || /already below/.test(t) !== (x < T && m === 'left') || /had already stopped at/.test(t) !== (x === T) || /wrong door/.test(t) !== (m === 'found')) no('reason', t);
					if (!nums(t).includes(T) || /\bnow\b/.test(t)) no('reason', t);
					if (m !== 'found' && (P === search ? list.indexOf(T) >= after.lo && list.indexOf(T) <= after.hi : spotAt >= after.lo && spotAt <= after.hi + 1)) no('a wrong turn keeps the house', `${x} ${m} ${T}`);
				}
				const hint = P.hint(s, d, 2); if (!hint.includes({ left: 'too high. Go left', right: 'too low. Go right', found: 'Tap Found it' }[right])) no('hint', hint);
				const b = s; s = P.apply(s, right, d); if (right === 'found') break;
				const t = P.did(b, right, s, d), k = right === 'left' ? b.hi - b.mid : b.mid - b.lo, said = nums(t)[1] ?? (/the one/.test(t) ? 1 : 0); if (said !== k || !t.includes(right === 'left' ? 'too high' : 'too low')) no('did', t);
				if (s.met) { if (s.lo !== s.hi + 1 || s.lo !== list.filter((v) => v < T).length) no('spot', `${T} at ${s.lo}`); break; }
			}
		}
		return { out: [...new Set(out)].slice(0, 9), n };
	}, streets);
	checks += bad.n; for (const b of bad.out) failures.add(`${who}: ${b}`);
	for (const [id, v, target] of WALKS) {
		const run = stops(v, target);
		for (const [i, s] of run.entries()) for (const m of (v.includes(target) && s.right === 'found' ? ['left', 'found', 'right'] : ['left', 'right']).filter((x) => x !== s.right)) {
			await page.evaluate(() => sessionStorage.clear()); await page.goto('about:blank'); await page.goto(url + '#' + id); await page.settle(); for (const x of run.slice(0, i)) await page.move(x.right);
			await page.waitForFunction((x) => document.querySelector('.house.lit b')?.textContent === String(x), s.x); const read = (await page.locator('.house.read b').allInnerTexts()).join(), was = await ends(page), reason = () => page.locator('.say.slip span').first().evaluate((x) => [...x.childNodes].slice(1).map((c) => c.textContent).join(''));
			await page.move(m); await page.waitForSelector('.board.bad'); const during = await reason(); expect(who, `${id} at ${s.x}: the count does not move`, (await page.text('.count')) === `Stops: ${i + 1}`);
			await page.waitForFunction(() => !document.querySelector('.board.bad'), null, { timeout: 2500 }); expect(who, `${id} at ${s.x}, ${m}: same reason after`, during === await reason()); expect(who, `${id} at ${s.x}, ${m}: the board is back`, was === await ends(page) && read === (await page.locator('.house.read b').allInnerTexts()).join());
			told.set(during.replace(/\d+/g, '#'), during);
		}
	}
	await page.context().close();
}

/* ---- Players who do not think, on all six solo streets. */
async function streetPlayers(browser, name) {
	const who = `${name} street players`, page = await open(browser, who, { hash: '#spot-solo' }); await page.settle();
	const table = await page.evaluate(() => {
		const other = { left: 'right', right: 'left' }, P = {
			'always left': () => 'left', 'always right': () => 'right', 'alternates, left first': (t) => ['left', 'right'][t % 2], 'alternates, right first': (t) => ['right', 'left'][t % 2], 'left, then the other': (t, x) => (x && !x.ok ? 'right' : 'left'), 'right, then the other': (t, x) => (x && !x.ok ? 'left' : 'right'),
			'keeps what worked, left first': (t, x) => (!x ? 'left' : x.ok ? x.m : other[x.m]), 'keeps what worked, right first': (t, x) => (!x ? 'right' : x.ok ? x.m : other[x.m]), 'left left right right': (t) => ['left', 'left', 'right', 'right'][t % 4]
		}, out = {}, wake = () => document.querySelectorAll('[data-born]').forEach((x) => { x.dataset.born = -1e6; });
		/** Asks twice and does what the ring says. The second hint can already end the list. */
		const named = () => { const bulb = document.querySelector('#hint'); bulb.click(); bulb.click(); return document.querySelector('.move.ring')?.dataset.move ?? null; };
		const play = (pick, lists) => { let dealt = 1, t = 0, last = null; for (let i = 0; i < 400; i++) { wake(); if (document.querySelector('.dock.win')) return `solved street ${dealt}`; if (document.querySelector('.after')) { if (dealt === lists) return `sent back ${dealt} of ${dealt}`; document.querySelector('.dock .go').click(); dealt++; t = 0; last = null; continue; } const m = pick(t++, last), was = document.querySelector('.slips')?.textContent; if (m === null) { if (document.querySelector('.after')) continue; return 'no move named'; } document.querySelector(`[data-move="${m}"]`).click(); last = { m, ok: document.querySelector('.slips')?.textContent === was }; } return 'no end'; };
		const fresh = () => { log['spot-solo'].deal = -1; document.querySelector('#again').click(); };
		for (const [k, f] of Object.entries(P)) { fresh(); out[k] = play(f, 6); } fresh(); out['takes both hints at every move'] = play(named, 6);
		let wins = 0; const N = 300; for (let i = 0; i < N; i++) { document.querySelector('#again').click(); if (play(() => (Math.random() < .5 ? 'left' : 'right'), 1).startsWith('solved')) wins++; } out['coin flips, share of streets solved'] = `${Math.round(wins / N * 100)}%`; return out;
	});
	for (const [k, v] of Object.entries(table)) if (!/coin|left left/.test(k)) expect(who, k, v === 'sent back 6 of 6', v);
	console.log(`Solo street, ${name}:`, Object.entries(table).map(([k, v]) => `${k}: ${v}`).join('; ')); await page.context().close();
}

/** The car and the markers have stopped moving: three frames in a row with the same places. */
const still = (page) => page.evaluate(() => new Promise((done) => { let last = '', same = 0; const look = () => { const now = [...document.querySelectorAll('main .car, main .post span, main .house')].map((x) => Math.round(x.getBoundingClientRect().left * 4)).join(); same = now === last ? same + 1 : 0; last = now; same >= 3 ? done() : requestAnimationFrame(look); }; requestAnimationFrame(look); }));

/* ---- At every stop of every street: `lo`, `hi` and the car stay apart, inside the board and over their own houses. */
async function streetSizes(browser, name) {
	const who = `${name} street sizes`;
	for (const [width, height] of [[360, 640], [390, 844], [768, 1024], [844, 390], [1280, 800]]) {
		const page = await open(browser, who, { width, height, hash: '#street-story' }); await page.emulateMedia({ reducedMotion: 'reduce' }); await page.settle();
		for (const [id, v, target] of WALKS) {
			await page.go(id); const run = stops(v, target);
			for (const s of [...run, null]) {
				if (s) await page.waitForFunction((x) => document.querySelector('.house.lit b')?.textContent === String(x), s.x); else await page.waitForSelector('.dock.win'); await still(page);
				const wrong = await page.evaluate(([s, side]) => {
					const box = (x) => x.getBoundingClientRect(), $ = (q) => document.querySelector('main ' + q), b = box($('.board')), out = [], lo = box($('[data-mark="lo"] span')), hi = box($('[data-mark="hi"] span')), car = box($('.car')), houses = [...document.querySelectorAll('main .house:not(.built)')].map(box), mid = (r) => (r.left + r.right) / 2;
					if (Math.min(lo.right, hi.right) > Math.max(lo.left, hi.left) + .5) out.push('lo and hi overlap'); for (const [k, r] of Object.entries({ lo, hi, car })) if (r.left < b.left - 1 || r.right > b.right + 1) out.push(`${k} leaves the board`);
					if (s) { if (Math.abs(mid(car) - mid(houses[s.mid])) > 14) out.push('the car is not at its house'); for (const [k, r] of [['lo', lo], ['hi', hi]]) if (Math.abs(mid(r) - mid(houses[s[k]])) > 32) out.push(`${k} is off its house`); if (s.lo < s.hi && mid(lo) >= mid(hi)) out.push('lo and hi are swapped'); }
					const n = $('.house.lit b, .house.got b'), h = n && box(n), own = n && box(n.parentElement); if (h && h.width > own.width) out.push('the number is wider than the house');
					if (document.documentElement.scrollWidth > innerWidth || $('.board').closest('main').scrollWidth > $('.board').closest('main').clientWidth) out.push('sideways scroll');
					if (s) for (const q of ['.houses', '.tarmac', '.sum']) { const r = box($(q)); if (r.bottom > Math.min(innerHeight, side ? innerHeight : box(document.querySelector('.dock')).top) + 1) out.push(`${q} is out of view`); }
					return out;
				}, [s, width > height && height < 480]);
				expect(who, `${id} at ${width}x${height}, stop ${s ? s.x : 'last'}`, !wrong.length, wrong.join(', ')); if (s) await page.move(s.right);
			}
		}
		for (const id of ['street-hand', 'street-why', 'spot-why', 'street-code', 'street-lines', 'street-run', 'spot-change', 'spot-fill', 'street-clues', 'street-card', 'street-done']) { await page.go(id); expect(who, `${id} at ${width}x${height} has no sideways scroll`, await page.evaluate(() => { const m = document.getElementById('main'); return document.documentElement.scrollWidth <= innerWidth && m.scrollWidth <= m.clientWidth; })); }
		for (const [id, k] of [['spot-why', 4], ['close-why', 4]]) { await page.go(id); const out = () => page.evaluate(() => { const top = document.querySelector('header').getBoundingClientRect().bottom, end = document.getElementById('main').getBoundingClientRect().bottom; return [...document.querySelectorAll('.opt')].filter((o) => { const r = o.getBoundingClientRect(); return r.top < top - 1 || r.bottom > end + 1; }).length; }); if (id === 'spot-why') expect(who, `all four answers are in view at ${width}x${height}`, await out() === 0, String(await out())); await page.settle(); await page.click('#hint'); await page.waitForTimeout(80); expect(who, `${id}: the hint hides no answer at ${width}x${height}`, await out() === 0, String(await out())); }
		if (height > 700) { await page.go('street-run'); for (const s of stops(STREET, 35).slice(0, -1)) { await page.line(ACTS[s.right]); await page.waitForTimeout(420); expect(who, `the three lines are in view at ${width}x${height}`, await page.evaluate(() => { const dock = document.querySelector('.dock'), end = getComputedStyle(document.querySelector('.split')).display === 'grid' ? innerHeight : dock.getBoundingClientRect().top; return [...document.querySelectorAll('.ln.big')].every((x) => x.getBoundingClientRect().bottom <= end + 1); })); } }
		await page.context().close();
	}
	// On its side, a finished listing keeps its button in view, in both lessons.
	const side = await open(browser, who, { width: 844, height: 390, hash: '#street-run' }); await side.settle(); const reached = () => side.evaluate(() => { const r = document.querySelector('.dock .acts .go').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight + 1; });
	for (const s of stops(STREET, 35)) await side.line(ACTS[s.right]); await side.waitForSelector('.dock.win'); await side.waitForTimeout(450); expect(who, 'Continue is in view on its side, binary search', await reached());
	await side.go('code-run'); for (const m of moves(WORK, 64, true)) await side.line(LINE[m]); await side.waitForSelector('.dock.win'); await side.waitForTimeout(450); expect(who, 'Continue is in view on its side, two pointers', await reached()); await side.context().close();
	const big = await open(browser, who, { hash: '#street-story' }); await big.addStyleTag({ content: 'html { font-size: 200% !important; }' });
	for (const id of ['street-hand', 'street-guided', 'street-why', 'spot-guided', 'spot-why', 'spot-solo', 'street-lines', 'street-run', 'street-clues', 'street-card', 'street-done']) { await big.go(id); await big.waitForTimeout(450); if (id === 'street-guided') { await big.move('left'); await big.waitForTimeout(100); expect(who, 'at 200% text the comparison and the buttons are in view together', await big.evaluate(() => { const a = document.querySelector('main .eq').getBoundingClientRect(), z = document.querySelector('[data-move="left"]').getBoundingClientRect(), top = document.querySelector('.proto').getBoundingClientRect().bottom; return a.top >= top - 1 && z.bottom <= innerHeight + 1; })); } const off = await big.evaluate(() => [...document.querySelectorAll('main *, .dock *')].filter((x) => x.checkVisibility() && !x.closest('.code, .sr, .tarmac') && x.getBoundingClientRect().right > innerWidth + 1 && x.textContent.trim()).map((x) => x.className || x.tagName).slice(0, 3)); expect(who, `${id} at 200% text runs off the side`, !off.length, off.join()); }
	await big.context().close();
}

/* ---- Fingers: double taps, a slide along the street, a tap beside it. Then moving between lessons, Back, reload, hints and axe. */
async function streetRest(browser, name) {
	const who = `${name} street rest`, page = await open(browser, who, { hash: '#street-hand' }); await page.settle();
	const twice = async (selector) => { await page.settle(); const b = await page.locator(selector).boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2; await page.touchscreen.tap(x, y); await page.waitForTimeout(110); await page.touchscreen.tap(x, y); await page.waitForTimeout(80); };
	const middle = async (i) => { const b = await page.locator(at('.house', i)).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
	await page.touchscreen.tap(...await middle(4)); await page.touchscreen.tap(...await middle(1)); expect(who, 'a settled house costs no stop and says why', (await page.text('.count')) === 'Stops: 1' && /nothing there is above 36/.test(await page.text('.say')), await page.text('main .count'));
	// A tap inside a column is that house, also when it is dark and an open one stands beside it.
	await page.touchscreen.tap(...await middle(9)); await page.touchscreen.tap(...await middle(4)); expect(who, 'a dark house beside an open one is not that open one', (await page.text('.count')) === 'Stops: 2' && /settled/.test(await page.text('.say')));
	await page.go('street-why'); await page.settle(); await page.touchscreen.tap(...await middle(8)); await page.touchscreen.tap(...await middle(5)); expect(who, 'the stop itself is not the answer', await page.locator('.dock.win').count() === 0 && (await page.text('.slips')) === '1 slip'); await page.touchscreen.tap(...await middle(10)); await page.touchscreen.tap(...await middle(8)); expect(who, 'a tried house is not its neighbour', (await page.text('.slips')) === '2 slips'); await page.go('street-hand'); await page.settle();
	await page.go('street-story'); await page.go('street-hand'); await twice(at('.house', 4)); expect(who, 'a double tap on a house is one stop', (await page.text('.count')) === 'Stops: 1' && await page.locator('.say').count() === 0, await page.text('.count')); await page.waitForTimeout(700);
	const [x, y] = await middle(8), road = await page.locator('.tarmac').boundingBox(); await page.touchscreen.tap(x, road.y + 20); expect(who, 'the road under a house works too', (await page.text('.eq')).replace(/\s/g, '') === '61>56');
	await page.go('street-story'); await page.go('street-hand'); const [a] = await middle(2), [z] = await middle(9); await page.mouse.move(a, y); await page.mouse.down(); await page.mouse.move(z, y, { steps: 6 }); expect(who, 'a slide lifts one house and stops nowhere yet', await page.locator('.house.up').count() === 1 && (await page.text('.count')) === 'Stops: 0'); await page.mouse.up(); expect(who, 'letting go stops there', (await page.text('.eq')).replace(/\s/g, '') === '67>56', await page.text('.eq'));
	const [c] = await middle(5); await page.mouse.move(c, y); await page.mouse.down(); await page.mouse.move(c, y + 300, { steps: 5 }); await page.mouse.up(); expect(who, 'sliding away lets go without a stop', (await page.text('.count')) === 'Stops: 1');
	await twice(at('.house', 7)); expect(who, 'a double tap on the house keeps the result', page.url().endsWith('#street-hand') && await page.locator('.dock.win').count() === 1);
	await page.go('street-guided'); await twice('[data-move="left"]'); expect(who, 'a double tap on a turn is one turn', (await page.text('.count')) === 'Stops: 2' && await page.locator('.slips').count() === 0); for (const m of ['right', 'right']) await page.move(m); await twice('[data-move="found"]'); expect(who, 'a double tap on Found it keeps the result', page.url().endsWith('#street-guided') && await page.locator('.dock.win').count() === 1);
	await page.go('spot-guided'); for (const m of ['right', 'left', 'right']) await page.move(m); await page.move('left'); await page.waitForTimeout(400); expect(who, 'a lost house covers no number', (await page.locator('.houses .read b, .houses .lost b').evaluateAll((all) => { const r = all.filter((b) => b.textContent).map((b) => b.getBoundingClientRect()).sort((a, z) => a.left - z.left); return r.some((x, i) => i && x.left < r[i - 1].right - 1); })) === false); await page.waitForFunction(() => !document.querySelector('.board.bad')); await twice('[data-move="right"]'); expect(who, 'a double tap on the last turn keeps the result', page.url().endsWith('#spot-guided') && await page.locator('.dock.win').count() === 1);
	await page.go('street-why'); await twice(at('.house', 6)); expect(who, 'a double tap on the answer keeps the result', page.url().endsWith('#street-why') && await page.locator('.dock.win').count() === 1);
	await page.go('spot-solo'); await page.tap('[data-move="left"]'); await page.waitForSelector('.after'); await twice('.acts .go'); expect(who, 'a double tap on Next street deals one street', /House 19/.test(await page.locator('.lead').first().textContent()) && await page.locator('.slips').count() === 0);
	await page.go('street-guided'); for (let i = 0; i < 12; i++) await page.keyboard.down('ArrowRight'); await page.keyboard.up('ArrowRight'); expect(who, 'a held key is one slip', (await page.text('.slips')) === '1 slip');
	// Every hint rings something that can be seen.
	const ringed = () => page.evaluate(() => { const r = document.querySelector('.ring'); return !!r && r.checkVisibility() && r.getBoundingClientRect().width > 10; });
	for (const id of ['street-hand', 'street-guided', 'street-why', 'spot-guided', 'street-lines', 'street-run', 'spot-fill']) { await page.go(id); await page.waitForTimeout(500); for (const k of [1, 2]) { await page.tap('#hint'); expect(who, `hint ${k} on ${id} rings something`, await ringed()); } }
	await page.go('street-guided'); for (const s of stops(STREET, 35)) { await page.tap('#hint'); await page.tap('#hint'); expect(who, `the second hint at ${s.x} rings the right button`, await page.locator(`[data-move="${s.right}"].ring`).count() === 1); await page.move(s.right); } expect(who, 'the hints are counted', (await page.text('.end strong')) === 'Solved with 8 hints');
	// One or two houses left have hints of their own, and a hint seen before is not counted again.
	await page.go('street-story'); await page.go('street-hand'); await page.settle(); for (const i of [6, 8]) await page.touchscreen.tap(...await middle(i)); await page.tap('#hint'); expect(who, 'the hint for the last house names it', /must be 56/.test(await page.text('.say')) && await page.locator('.house >> nth=7').evaluate((h) => h.classList.contains('ring')));
	await page.go('spot-why'); await page.tap('#hint'); await page.tap(at('.opt', 0)); await page.settle(); await page.tap('.acts .go'); await page.settle(); await page.tap('.acts .go'); await page.tap('#hint'); expect(who, 'a hint seen before gives way to the next one', /Nothing yet/.test(await page.text('.say')) && /2 hints used/.test(await page.text('.tally')));
	// On a solo board the first hint is free and says what the second one costs. On the other boards the second is only a hint.
	for (const [solo, guided] of [['spot-solo', 'spot-guided'], ['close-solo', 'drive-turn']]) {
		await page.evaluate(() => sessionStorage.clear()); await page.goto('about:blank'); await page.goto(url + '#' + solo); await page.settle(); expect(who, `${solo}: the bulb says what a second hint costs`, /counts as a slip/.test(await page.getAttribute('#hint', 'title')));
		await page.tap('#hint'); expect(who, `${solo}: the first hint is free and warns`, /The next hint names the move and counts as a slip/.test(await page.text('.say')) && await page.locator('.slips').count() === 0 && /counts as a slip/.test(await page.getAttribute('#hint', 'title')));
		await page.tap('#hint'); expect(who, `${solo}: the second hint is a slip`, (await page.text('.slips')) === '1 slip' && (await page.locator('.after').count()) === (solo === 'spot-solo' ? 1 : 0)); await page.go(solo === 'spot-solo' ? 'street-done' : 'done'); expect(who, `${solo}: the end lists it`, /A hint named the move, which counted as a slip/.test(await page.text('.slip-list')));
		await page.go(guided); await page.tap('#hint'); expect(who, `${guided}: no warning`, !/slip/.test(await page.text('.say')) && (await page.getAttribute('#hint', 'title')) === 'Get a hint'); await page.tap('#hint'); expect(who, `${guided}: the second hint is no slip`, await page.locator('.slips').count() === 0);
	}
	await page.evaluate(() => sessionStorage.clear()); await page.goto('about:blank'); await page.goto(url + '#street-guided'); await page.settle(); for (const s of stops(STREET, 35)) { await page.tap('#hint'); await page.move(s.right); }
	// The switch keeps both places, and Back crosses it.
	await page.go('spot-guided'); await page.tap('[data-lesson="two-pointers"]'); await page.waitForFunction(() => location.hash === '#drive-story'); expect(who, 'the switch opens the first lesson', /Two episodes/.test(await page.text('h1')) && await page.locator('#pick option').count() === 16); await page.go('drive-guided'); await page.settle();
	await page.tap('[data-lesson="binary-search"]'); await page.waitForFunction(() => location.hash === '#spot-guided'); await page.settle(); await page.tap('[data-lesson="two-pointers"]'); await page.waitForFunction(() => location.hash === '#drive-guided'); expect(who, 'the switch goes back to the same step', true); await page.goBack(); await page.waitForFunction(() => location.hash === '#spot-guided'); expect(who, 'Back crosses to the other lesson', /spot for 54/.test(await page.text('h1')) && await page.locator('[data-lesson="binary-search"][aria-pressed="true"]').count() === 1);
	await page.go('street-done'); await page.settle(); await page.locator('.slip-list button').first().tap(); await page.waitForFunction(() => location.hash !== '#street-done'); await page.reload(); await page.settle(); expect(who, 'a reload in a replay keeps the way back', await page.evaluate(() => JSON.parse(sessionStorage.getItem('facet-lesson'))['binary-search'].back) === 'street-done');
	await page.go('street-done'); expect(who, 'a reload keeps the record', /Took 4 hints/.test(await page.text('section.done')));
	await page.tap('.dock .acts .go'); await page.settle(); await page.tap('.lessons button >> nth=1'); await page.waitForFunction(() => location.hash === '#drive-guided'); expect(who, 'the list opens the other lesson', true);
	const small = await page.evaluate(async () => { const out = []; for (const s of LESSONS['binary-search'].steps) { location.hash = s.id; await new Promise((r) => setTimeout(r, 60)); for (const x of document.querySelectorAll('button, select, [role="button"]')) { if (!x.checkVisibility() || x.closest('.houses')) continue; const r = x.getBoundingClientRect(), tip = x.title || x.closest('[title]'); if (r.height < 43.5 && !x.matches('.ln, .bitt, .gapbox')) out.push(`${s.id} ${x.className || x.id} is ${Math.round(r.height)} high`); if (!tip && x.ariaDisabled !== 'true') out.push(`${s.id} ${x.className || x.id} has no tooltip`); if (!x.disabled && x.ariaDisabled !== 'true' && getComputedStyle(x).cursor !== 'pointer') out.push(`${s.id} ${x.className} has no pointer`); } } return [...new Set(out)].slice(0, 6); }); expect(who, 'controls are large, named and look alive', !small.length, small.join('; '));
	let Axe = null; try { Axe = (await import('@axe-core/playwright')).default; } catch { console.log('axe is not installed'); }
	if (Axe) {
		const scan = async (what) => { await page.waitForTimeout(700); const v = (await new Axe({ page }).analyze()).violations; expect(who, `axe, ${what}`, !v.length, v.map((x) => `${x.id} ${x.nodes[0].target}`).join('; ')); }, tap = async (...m) => { for (const x of m) await page.move(x); };
		await page.go('street-story'); await scan('story'); await page.go('street-hand'); await page.tap(at('.house', 3)); await page.tap(at('.house', 9)); await scan('by hand'); await page.go('street-guided'); await tap('left'); await scan('guided'); await tap('left'); await scan('slip'); await tap('right', 'right', 'found'); await scan('won');
		await page.go('street-why'); await page.tap(at('.house', 9)); await scan('dark house'); await page.tap(at('.house', 6)); await scan('all shown'); await page.go('spot-guided'); await tap('right', 'left', 'right', 'right'); await scan('new house'); await page.settle(); await page.tap('.acts .quiet'); await scan('sheet'); await page.go('spot-why'); await page.tap(at('.opt', 0)); await page.settle(); await page.tap('.acts .go'); await scan('question');
		await page.go('street-code'); await scan('names'); await page.go('street-lines'); await page.settle(); await page.tap('[data-line="right"]'); await scan('lines'); await page.go('street-run'); for (const s of stops(STREET, 35)) await page.line(ACTS[s.right]); await scan('code'); await page.go('spot-change'); await page.tap('.acts .go'); await scan('one gap'); await page.go('spot-fill'); await scan('gaps'); await page.go('street-clues'); await page.tap(at('.bitt', 0)); await scan('clues'); await page.go('street-card'); await scan('card'); await page.go('street-done'); await scan('ending');
	}
	await page.context().close();
}

/* ---- The agreed buttons, in every step of both lessons, before and after it is won, at rest, hovered, focused and pressed. */
async function flat(browser, name) {
	const who = `${name} flat`;
	for (const [width, height] of [[390, 844], [1280, 800]]) {
		const page = await open(browser, who, { width, height, hash: '#drive-story' }); await page.settle();
		const look = (where) => page.evaluate((where) => {
			const out = [], shown = (x) => x.checkVisibility() && x.getBoundingClientRect().width > 0, css = getComputedStyle, id = (x) => `${where}: ${(x.className || x.id || x.tagName).toString().trim()}`;
			const HUES = ['84, 221, 206', '186, 171, 254', '164, 215, 108', '243, 185, 87', '248, 117, 132', '123, 191, 255', '246, 166, 223'];
			for (const x of document.querySelectorAll('button, [role="button"], .opt, .piece, .gapbox, .move-name, .line-slot, .board, .keepsake, .say, .prompt, .code, .segments span')) {
				if (!shown(x)) continue; const c = css(x), piece = x.matches('.tile, .house');
				if (c.boxShadow !== 'none') out.push(`${id(x)} has a shadow`);
				if (c.borderBottomWidth !== c.borderTopWidth || c.borderBottomColor !== c.borderTopColor || c.borderBottomStyle !== c.borderTopStyle) out.push(`${id(x)} has another border at the bottom`);
				if (/gradient/.test(c.backgroundImage)) out.push(`${id(x)} has a gradient`); if (!piece && c.translate !== 'none' && c.translate !== '0px') out.push(`${id(x)} is moved`);
				if (x.matches('button, [role="button"], .opt') && !piece && HUES.some((h) => c.backgroundColor === `rgb(${h})`)) out.push(`${id(x)} is filled with a colour`);
			}
			const go = [...document.querySelectorAll('.go')].filter((x) => shown(x) && (!document.querySelector('dialog[open]') || x.closest('dialog'))), moves = [...document.querySelectorAll('.move')].filter(shown);
			if (go.length + (moves.length ? 1 : 0) > 1) out.push(`${where}: ${go.length} primary buttons beside ${moves.length} moves`);
			for (const x of go) { const c = css(x); if (!x.disabled && !['rgb(241, 242, 244)', 'rgb(228, 229, 231)', 'rgb(215, 215, 217)'].includes(c.backgroundColor)) out.push(`${id(x)} is not neutral`); }
			for (const x of moves) if (css(x).backgroundColor !== 'rgb(30, 31, 33)') out.push(`${id(x)} is not Dusk`);
			return out;
		}, where);
		const see = async (where) => { await page.waitForTimeout(190); for (const b of await look(`${width} ${where}`)) if (!/hover/.test(where) || !/not Dusk/.test(b)) failures.add(`${who}: ${b}`); checks++; };
		/** Hover, focus and press one control of each kind: only its colours may change. */
		const states = async (where) => {
			for (const kind of ['.go:not(:disabled)', '.move', '.quiet', '.piece', '.opt:not(.on)', '.gapbox', '.icon:not(:disabled)', '.which button', '.tabs button', '.copy', '.keepsake.small', '.bitt', 'button.ln']) {
				const el = page.locator(`${kind} >> visible=true`).first(); if (!await el.count() || await page.locator('dialog[open]').count()) continue;
				await el.scrollIntoViewIfNeeded(); await page.waitForTimeout(170); const box = () => el.evaluate((x) => { const r = x.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((v) => Math.round(v * 2) / 2).join(); }), rest = await box(), r = await el.boundingBox();
				await page.mouse.move(r.x + Math.min(12, r.width / 2), r.y + r.height / 2); await see(`${where}, hover ${kind}`); expect(who, `${where}: ${kind} stays in place when hovered`, rest === await box()); await page.mouse.down(); await page.waitForTimeout(170); const down = await look(`${width} ${where}, pressed ${kind}`); expect(who, `${where}: ${kind} stays in place when pressed`, rest === await box()); await page.mouse.move(2, 2); await page.mouse.up(); for (const b of down.filter((x) => !/not Dusk|not neutral/.test(x))) failures.add(`${who}: ${b}`);
			}
		};
		for (const id of ['drive-story', 'drive-hand', 'drive-guided', 'drive-turn', 'close-why', 'close-solo', 'code-lines', 'code-run', 'code-fill', 'clues', 'card', 'done', 'street-hand', 'street-guided', 'spot-why', 'spot-solo', 'street-lines', 'street-run', 'spot-change', 'spot-fill', 'street-clues', 'street-card', 'street-done', 'pile-hand', 'pile-guided', 'pile-top', 'tag-which', 'tag-solo', 'pile-lines', 'pile-run', 'tag-line', 'tag-fill', 'pile-clues', 'pile-card', 'pile-done']) { await page.go(id); await see(id); if (/drive-turn|close-why|code-fill|code-run|^clues|^card|^done|street-guided|spot-fill|pile-guided|pile-lines|pile-card/.test(id)) await states(id); }
		// The same after a wrong move and after a win.
		await page.go('drive-guided'); await page.move('l'); await see('a wrong move'); for (const m of moves(WORK, 64, true)) await page.move(m); await see('a win'); await page.settle(); await page.click('.acts .quiet'); await see('a sheet'); await page.settle(); await page.click('#sheet .go');
		await page.go('spot-why'); for (const i of [0, 2]) { await page.click(at('.opt', i)); await page.settle(); await see('an answer chosen'); await page.click('.acts .go'); await see('an answer checked'); await page.settle(); if (!i) await page.click('.acts .go'); }
		await page.go('spot-change'); await page.click('.acts .go'); await page.settle(); await see('a piece to choose'); const pieces = await page.locator('.piece').allInnerTexts(); await page.click(at('.piece', pieces.indexOf('hi'))); await page.settle(); await page.click('.acts .go'); await see('a wrong piece'); await page.settle(); await page.click('.acts .go'); await page.settle(); await page.click(at('.piece', pieces.indexOf('lo'))); await page.settle(); await page.click('.acts .go'); await see('a right piece');
		await page.go('street-done'); await page.settle(); await page.click('.dock .acts .go'); await page.waitForSelector('#home:not([hidden])'); await see('the list of lessons');
		// The focus ring: 2px in the accent, 2px outside.
		await page.go('drive-guided'); await page.settle(); for (let i = 0; i < 14; i++) { await page.keyboard.press('Tab'); if (await page.evaluate(() => document.activeElement.matches('.move'))) break; } const ring = await page.evaluate(() => { const c = getComputedStyle(document.activeElement); return document.activeElement.matches('.move') ? [c.outlineWidth, c.outlineColor, c.outlineOffset].join(' ') : 'not reached'; }); if (name === 'chromium') expect(who, 'the focus ring is the agreed one', ring === '2px rgb(243, 185, 87) 2px', ring);
		await page.context().close();
	}
}

/* ==== The third lesson: the stack. */
const HANDS = [8, 5, 3, 6, 2, 4], PILES = { 'pile-guided': [7, 4, 6, 2, 9], 'pile-turn': [10, 6, 6, 3, 8, 8], 'tag-guided': [9, 4, 2, 6, 3, 7] };
const ROWS = [[16, 18, 7, 10, 13, 2, 21, 3], [11, 6, 20, 21, 3, 8, 7, 13], [4, 9, 22, 12, 15, 11, 2, 19], [17, 5, 2, 19, 23, 10, 16, 21], [11, 3, 7, 4, 9, 21, 24, 10], [16, 18, 11, 5, 12, 13, 23, 8]];
/** Every move of a perfect run, worked out here: the new box, the pile of positions before it, and the move. */
function loads(list) {
	const out = [], pile = [];
	list.forEach((box, i) => { while (pile.length && list[pile.at(-1)] < box) { out.push({ i, box, top: list[pile.at(-1)], pile: [...pile], move: 'take' }); pile.pop(); } out.push({ i, box, top: pile.length ? list[pile.at(-1)] : null, pile: [...pile], move: 'put' }); pile.push(i); });
	return out;
}
/** The first heavier box after each one, by looking at every pair. The pile must come to the same. */
const nextUp = (list) => list.map((v, i) => list.slice(i + 1).find((x) => x > v));
const other = (m) => (m === 'put' ? 'take' : 'put');
const tagsOn = (page) => page.locator('.slot').evaluateAll((a) => a.map((x) => (x.classList.contains('full') ? +x.textContent : undefined)));
const onPile = (page) => page.text('.told').then((t) => (t.match(/\d+/g) ?? []).join());

/** A whole run: `right` by touch, `wrong` with a mistake at every step by mouse, `keys` by keyboard alone. */
async function stack(browser, name, mode) {
	const who = `${name} stack ${mode}`, slip = mode === 'wrong', phone = mode === 'right', page = await open(browser, who, phone ? {} : { width: 1280, height: 800 });
	async function hit(selector) {
		await page.settle();
		if (mode !== 'keys') return phone ? page.tap(selector) : page.click(selector);
		const target = await page.locator(selector).elementHandle();
		for (let i = 0; i < 70; i++) { if (await target.evaluate((x) => document.activeElement === x)) return page.keyboard.press('Enter'); await page.keyboard.press('Tab'); }
		throw new Error('Tab never reaches ' + selector);
	}
	const words = async (id) => { if (phone) notes.set(id, await page.evaluate(() => [...document.querySelectorAll('main h1, main .lead, main .stem, main .txt, .dock .say')].map((n) => n.innerText).join(' ').split(/\s+/).filter((w) => /[a-z0-9]/i.test(w)).length)); };
	const on = async (id) => { await page.waitForFunction((x) => location.hash === '#' + x, id); await page.settle(); await words(id); expect(who, `${id} has no sideways scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.getElementById('main').scrollWidth <= document.getElementById('main').clientWidth)); };
	const next = async () => { await page.settle(); return mode === 'keys' ? page.keyboard.press('Enter') : hit('.dock .acts .go'); };
	const won = async (id) => { await page.waitForSelector('.dock.win .end'); expect(who, `${id} has one way on`, await page.locator('.dock.win .acts .go').count() === 1); };
	const move = async (m) => { await page.settle(); return mode === 'keys' ? page.keyboard.press(m === 'put' ? 'ArrowDown' : 'ArrowUp') : page.move(m); };

	await on('pile-story'); expect(who, 'the stack opens first', /Moving day/.test(await page.text('h1'))); await next();
	await on('pile-hand'); let taps = 0;
	const box = (i, pile) => (pile.includes(i) ? at('.crate', i) : at('.row .tile', i));
	for (const s of loads(HANDS)) {
		const right = s.move === 'put' ? s.i : s.pile.at(-1);
		if (slip) for (const i of HANDS.keys()) {
			const gone = i < s.i && !s.pile.includes(i); if (i === right || gone || (taps > 9 && i > s.i)) continue;
			await hit(box(i, s.pile)); taps++; const said = await page.text('.say'), v = HANDS[i];
			expect(who, `tap ${i} at ${s.box} on ${s.top}`, i === s.i ? said.includes('would crush it') : i === s.pile.at(-1) ? said.includes(`${s.top} can stay`) : s.pile.includes(i) ? said.includes(`${v} lies under ${s.top}`) : said.includes(`${v} is still in the house`), said);
			await page.waitForFunction(() => !document.querySelector('.board.bad'), null, { timeout: 2500 }); expect(who, 'a wrong tap moves nothing', await onPile(page) === s.pile.map((k) => HANDS[k]).join());
		}
		await hit(box(right, s.pile)); taps++;
	}
	await won('pile-hand'); expect(who, 'the taps are counted', (await page.text('.dock .end')).includes(taps === 9 ? '9 taps, and it cannot be done in fewer' : `That took ${taps} taps, and 9 would do`), await page.text('.dock .end')); expect(who, 'a tap by hand is no slip', await page.locator('.slips').count() === 0); await next();

	async function walk(id, list, tagged, most = Infinity) {
		await on(id); let n = 0;
		for (const s of loads(list)) {
			if (slip && n < most) {
				await move(other(s.move)); n++; await page.waitForSelector('.board.bad'); const head = await page.text('.say.slip strong');
				expect(who, `${id}: a wrong move is played`, head === (s.top === null ? 'Nothing moved' : 'Your move, played out'), head); expect(who, `${id}: the board shows it`, await page.locator(s.top === null ? '.floored' : s.move === 'take' ? '.crate.crushed' : '.crate.half').count() === 1);
				await page.waitForFunction(() => !document.querySelector('.board.bad'), null, { timeout: 2500 }); expect(who, `${id}: and taken back`, await onPile(page) === s.pile.map((k) => list[k]).join() && await page.text('.say.slip strong') === (s.top === null ? 'Nothing moved' : 'Your move, undone'));
			}
			await move(s.move);
		}
		await won(id); const title = await page.text('.dock .end strong'); expect(who, `${id} is solved`, title === (n ? `Solved with ${n} slip${n > 1 ? 's' : ''}` : 'Solved, no slips'), title);
		if (tagged) expect(who, `${id}: every tag is the first heavier box after it`, String(await tagsOn(page)) === String(nextUp(list)), String(await tagsOn(page)));
		await hit('.acts .quiet'); await page.waitForSelector('dialog[open] .trail'); expect(who, `${id}: one row for each box`, await page.locator('.trail tbody tr').count() === list.length); if (mode === 'keys') await page.keyboard.press('Escape'); else await hit('#sheet .go');
		await page.waitForFunction(() => !document.querySelector('dialog[open]')); await hit('.dock .acts .go');
	}
	await walk('pile-guided', PILES['pile-guided']);
	const choose = (i) => (mode === 'keys' ? page.keyboard.press('ABCD'[i]) : hit(at('.opt', i)));
	const answer = async (id, right, wrongs) => {
		await on(id); expect(who, `${id}: covered numbers are nowhere in the page`, await page.locator('.crate.covered').evaluateAll((a) => a.length > 0 && a.every((x) => !x.textContent)) && !(await page.text('.told')).match(/19|14/));
		for (const i of wrongs) { await choose(i); await next(); expect(who, `${id}, option ${i} is answered with a question`, (await page.text('.why-not')).endsWith('?')); await next(); }
		await choose(right); await next(); await page.waitForSelector('.opt.right'); expect(who, `${id}: the covers come off`, await page.locator('.crate.covered').count() === 0); await next();
	};
	await answer('pile-top', 2, slip ? [0, 1, 3] : []);
	await walk('pile-turn', PILES['pile-turn']);
	await on('tag-story'); expect(who, 'the story shows two tags', String(await tagsOn(page)) === String([undefined, 6, 6, undefined, undefined, undefined])); await next();
	await walk('tag-guided', PILES['tag-guided'], true);
	const which = async (id, list, from, wrongs) => {
		await on(id); const right = list.indexOf(nextUp(list)[from]);
		for (const i of wrongs) { await hit(at('.row .tile', i)); const said = await page.text('.say.slip'); expect(who, `${id}, box ${list[i]}`, said.startsWith(String(list[i])) && said.includes(i < from ? 'came before' : list[i] < list[from] ? 'is lighter' : 'heavier too'), said); expect(who, 'a wrong box is not struck through', await page.locator('.tile.out').count() === 0); }
		await hit(at('.row .tile', right)); await won(id); await page.waitForSelector('.board.pair'); expect(who, `${id}: the tag is written`, (await tagsOn(page))[from] === list[right]); await next();
	};
	await which('tag-which', [10, 5, 3, 4, 9, 7, 12], 1, slip ? [0, 2, 3, 5, 6] : []);
	await walk('tag-solo', ROWS[0], true, 1);
	await on('pile-names'); await next();
	await on('pile-lines');
	for (const [want, wrongs] of [['take', ['put', 'bottom']], ['put', ['take', 'bottom']]]) {
		expect(who, `${want} is lit`, await page.locator(`.lit[data-row="${want}"]`).count() === 1);
		if (slip) for (const w of wrongs) { await hit(`[data-line="${w}"]`); await page.waitForSelector('.board.bad'); expect(who, 'a wrong line says what it does', /^That line, played out\s+This line/.test(await page.text('.say.slip'))); await page.waitForFunction(() => !document.querySelector('.board.bad'), null, { timeout: 2800 }); expect(who, 'the values are back', (await page.text('.vars')).includes(want === 'take' ? '[6, 3]' : '[6]')); }
		await hit(`[data-line="${want}"]`);
	}
	await won('pile-lines'); expect(who, 'each button has its line', (await page.locator('.line-slot').allInnerTexts()).map((x) => x.trim()).join() === 'pile.pop(),pile.append(box)'); await next();
	await on('pile-run'); const LN = { take: 4, put: 5 };
	if (slip) { for (const i of [0, 1, 2, 3, 6]) { await hit(at('.ln', i)); expect(who, `line ${i + 1} is no slip`, await page.locator('.say.slip').count() === 0 && (await page.text('.say')).length > 20); } }
	for (const s of loads([7, 3, 2, 5, 4])) { if (slip) { await hit(at('.ln', LN[other(s.move)])); const said = await page.text('.say.slip'); expect(who, 'a wrong line gets its reason', s.top === null ? said.includes('It is empty') : said.includes(`${s.top} < ${s.box}`) && said.includes(s.move === 'take' ? 'is true' : 'is false'), said); } await hit(at('.ln', LN[s.move])); expect(who, 'the values follow', (await page.text('.vars')).includes(`[${[...(s.move === 'take' ? s.pile.slice(0, -1) : [...s.pile, s.i])].map((k) => [7, 3, 2, 5, 4][k]).join(', ')}]`), await page.text('.vars')); }
	await won('pile-run'); expect(who, 'the code answers', (await page.text('.dock .end strong')).includes('[7, 5, 4]')); await page.waitForSelector('.ln.ran >> text=return'); await next();
	await on('tag-line'); if (slip) for (const [w, v] of [['turned', '{6: 2}'], ['own', '{2: 2}']]) { await hit(`[data-line="${w}"]`); await page.waitForSelector('.slot.wrong'); expect(who, `${v} is played`, (await page.text('.vars')).includes(v)); await page.waitForFunction(() => !document.querySelector('.board.bad'), null, { timeout: 2800 }); }
	await hit('[data-line="right"]'); await won('tag-line'); expect(who, 'the tag stands under the 2', (await tagsOn(page))[2] === 6); await next();
	await on('tag-fill'); await next(); await page.waitForSelector('.tray'); expect(who, 'four lines are marked', await page.locator('.fresh-line').count() === 4); await page.settle();
	const pieces = await page.locator('.piece').allInnerTexts(), put = (p) => hit(at('.piece', pieces.indexOf(p)));
	if (slip) for (const [a, b, bad] of [['pile[-1]', 'pile.pop()', 2], ['box', 'off', 2], ['off', 'pile.pop()', 2], ['pile.pop()', 'pile[-1]', 1], [null, 'off', 1]]) { if (a) await put(a); await put(b); await next(); expect(who, `${a} and ${b}: ${bad} reasons`, await page.locator('.end.bad li').count() === bad && !/undefined/.test(await page.text('.end.bad'))); await next(); }
	else if (phone) { const a = await page.locator(at('.piece', pieces.indexOf('pile.pop()'))).boundingBox(), z = await page.locator('[data-gap="take"]').boundingBox(); await page.mouse.move(a.x + 20, a.y + 20); await page.mouse.down(); await page.mouse.move(z.x + 40, z.y + 30, { steps: 6 }); await page.mouse.move(z.x + 30, z.y + 12); await page.mouse.up(); expect(who, 'a drag puts the piece in the gap', (await page.text('[data-gap="take"]')).trim() === 'pile.pop()'); }
	else await put('pile.pop()');
	await put('box'); await next(); await won('tag-fill'); expect(who, 'the filled code is right', await page.locator('.gapbox.right').count() === 2); expect(who, 'and the board has every tag', String(await tagsOn(page)) === String(nextUp(PILES['tag-guided']))); await next();
	await on('pile-clues'); const bits = await page.locator('.bitt').allInnerTexts(), bit = (s) => at('.bitt', bits.findIndex((b) => b.startsWith(s)));
	if (slip) { await hit(bit('The water')); await hit(bit('a new cap')); expect(who, 'the second miss marks a clue', await page.locator('.bitt.look').count() === 1 && /One clue is marked now/.test(await page.text('.say'))); }
	for (const c of ['one after', 'For every', 'the next one']) await hit(bit(c)); await won('pile-clues'); await next();
	if (slip) { await answer('pile-top-again', 1, []); await which('tag-which-again', [6, 2, 5, 3, 8, 7, 11], 0, []); }
	await on('pile-card'); if (phone) notes.set('stack card, first screen', await page.evaluate(() => { const end = document.getElementById('dock').getBoundingClientRect().top, walk = document.createTreeWalker(document.getElementById('main'), NodeFilter.SHOW_TEXT); let c = 0; while (walk.nextNode()) { const r = document.createRange(); r.selectNodeContents(walk.currentNode); if (r.getBoundingClientRect().top < end) c += walk.currentNode.data.split(/\s+/).filter((w) => /[a-z0-9]/i.test(w)).length; } return c; }));
	for (const i of [1, 2]) { await hit(at('.tabs button', i)); expect(who, 'a tab shows its function', (await page.text('.card .code')).includes(['', 'moved_by', 'next_heavier'][i])); } await hit('.dock .acts .go');
	await on('pile-done'); const rows = await page.locator('.slip-list > li').count(), body = await page.text('section.done');
	expect(who, 'the end lists what slipped', rows === (slip ? 11 : 0), String(rows)); expect(who, 'the end is honest', slip ? !/No slips/.test(body) : /No slips and no hints on all 12 steps/.test(body), body.slice(-200)); expect(who, 'the end counts the taps', body.includes(`By hand it took ${taps} taps`));
	if (slip) { await hit(at('.slip-list button', 0)); await on('pile-guided'); for (const s of loads(PILES['pile-guided'])) await move(s.move); await won('replay'); await next(); await on('pile-done'); expect(who, 'a clean replay leaves the list', await page.locator('.slip-list > li').count() === 10); }
	await hit('.dock .acts .go'); await page.waitForSelector('#home:not([hidden])'); expect(who, 'the end leads on to the lessons', /Two pointers[\s\S]*Binary search/.test(await page.text('#home')));
	await page.context().close();
}

/** Every pair of a new box and a top box: is each sentence true for the wrong move and false for the right one? And players who follow a pattern. */
async function stackTruth(browser, name) {
	const who = `${name} stack truth`, page = await open(browser, who);
	const said = await page.evaluate(() => { const out = []; for (let x = 1; x < 25; x++) for (const y of [null, ...Array(24).keys()].map((v) => (v === null ? v : v + 1))) { const d = boxes([y ?? 1, x]), s = { next: 1, pile: y === null ? [] : [0], van: [], tags: {} }, r = pile.right(s, d), w = r === 'put' ? 'take' : 'put'; out.push([x, y, r, pile.wrong(s, w, d), pile.hint(s, d, 2), pile.did(s, r, pile.apply(s, r, d), d), tag.did(s, r, tag.apply(s, r, d), d), pile.slip(s, w, d), pile.prompt(s, d)]); } return out; });
	for (const [x, y, right, wrong, hint2, did, tagged, slip, ask] of said) {
		const heavy = y !== null && x > y, want = heavy ? 'take' : 'put', where = `${x} on ${y}`; expect(who, `${where}: ${right}`, right === want);
		expect(who, `${where}: why not`, y === null ? wrong.startsWith('The pile is empty') : heavy ? wrong.startsWith(`${x} is heavier than ${y}`) : x === y ? wrong.startsWith(`Both weigh ${x}`) : wrong.startsWith(`${x} is lighter than ${y}`), wrong); expect(who, `${where}: the second hint`, hint2.endsWith(heavy ? 'Tap Take off.' : 'Tap Put on.'), hint2);
		expect(who, `${where}: after it`, heavy ? did.startsWith(`${y} is lighter than ${x}`) && tagged.endsWith(`with the tag ${x}.`) : y === null ? did.includes('empty') : x === y ? did.startsWith('Both') : did.startsWith(`${x} is lighter than ${y}`) && tagged.includes('waits for a heavier'), `${did} ${tagged}`);
		for (const t of [wrong, hint2, did, tagged, slip, ask]) expect(who, `${where}: no gap in a sentence`, !/undefined|null|NaN/.test(t), t); told.set(wrong.replace(/\d+/g, '#'), wrong);
	}
	// The first slip is allowed, the second one deals new boxes. The page and this script agree on every list.
	const PLAY = { 'always on': () => 'put', 'always off': () => 'take', 'on, off': (n) => (n % 2 ? 'take' : 'put'), 'off, on': (n) => (n % 2 ? 'put' : 'take'), 'one box at most': (n, s, before) => (s.top !== null && s.top < s.box && !(before?.i === s.i) ? 'take' : 'put'), 'looks at the bottom': (n, s, b, list) => (s.pile.length && list[s.pile[0]] < s.box ? 'take' : 'put'), 'looks at the neighbour': (n, s, b, list) => (s.pile.length && list[s.i - 1] < s.box ? 'take' : 'put') };
	for (const [k, f] of Object.entries(PLAY)) for (const list of ROWS) { let slips = 0; loads(list).forEach((s, n, all) => { if (f(n, s, all[n - 1], list) !== s.move) slips++; }); expect(who, `${k} fails on ${list}`, slips >= 2, String(slips)); }
	await page.go('tag-solo');
	for (const list of [...ROWS, ROWS[0]]) { expect(who, 'the lists come in order', (await page.locator('.row .tile b').allInnerTexts()).join() === list.join()); if (list === ROWS[5]) for (const s of loads(list).slice(0, 5)) await page.move(s.move); const from = list === ROWS[5] ? loads(list)[5] : loads(list)[0]; for (let i = 0; i < 2; i++) { await page.settle(); await page.move(other(from.move)); } await page.waitForSelector('.after'); await page.settle(); await page.tap('.acts .go'); await page.settle(); }
	// On this board the second hint is a slip, and its button says so first.
	await page.goto('about:blank'); await page.goto(url + '#tag-solo'); await page.evaluate(() => sessionStorage.clear()); await page.reload(); await page.settle(); expect(who, 'no sign on the solo board', /\?|pile empty/.test(await page.text('.eq'))); await page.tap('#hint'); expect(who, 'the first hint is free', await page.locator('.slips').count() === 0 && /counts as a slip/.test(await page.getAttribute('#hint', 'title')) && /The next hint names the move and counts as a slip/.test(await page.text('.say'))); await page.tap('#hint'); expect(who, 'the second one is a slip', await page.text('.slips') === '1 slip'); await page.move('put'); expect(who, 'the first hint is free again', /^Get a hint\. /.test(await page.getAttribute('#hint', 'title')));
	await page.context().close();
}

/** What is in view at every size, nothing beside the board, and the parts that must not touch. */
async function stackSizes(browser, name) {
	await Promise.all([[360, 640], [390, 844], [844, 390], [768, 1024], [1280, 800]].map(async ([width, height]) => {
		const who = `${name} stack ${width}x${height}`, page = await open(browser, who, { width, height });
		const look = async (where) => { await page.waitForTimeout(330); const bad = await page.evaluate(() => { const out = [], b = document.querySelector('main .board')?.getBoundingClientRect(), root = document.documentElement; if (root.scrollWidth > innerWidth) out.push('sideways scroll'); if (!b) return out; for (const x of document.querySelectorAll('.stack .crate, .stack .top-name, .stack .slot, .stack .van, .stack .tags-name, .stack .tile')) { const c = getComputedStyle(x), r = x.getBoundingClientRect(); if (+c.opacity < .5 || !r.width) continue; if (r.left < b.left || r.right > b.right || r.top < b.top || r.bottom > b.bottom) out.push(`${x.className} leaves the board`); } const van = document.querySelector('.van')?.getBoundingClientRect(); if (van) for (const x of document.querySelectorAll('.crate.on:not(.half), .top-name:not(.none)')) { const r = x.getBoundingClientRect(); if (r.left < van.right && r.bottom > van.top) out.push(`${x.className} touches the van`); } return out; }); expect(who, where, !bad.length, bad.join('; ')); };
		const inView = async (id, sel) => expect(who, `${id}: ${sel} is in view`, await page.evaluate((q) => { const m = document.getElementById('main').getBoundingClientRect(); return [...document.querySelectorAll(q)].every((x) => { const r = x.getBoundingClientRect(); return r.top >= m.top - 1 && r.bottom <= m.bottom + 1; }); }, sel));
		for (const id of ['pile-story', 'pile-hand', 'tag-story', 'pile-names', 'pile-lines', 'pile-run', 'tag-line', 'tag-fill', 'pile-clues', 'pile-card', 'pile-done']) { await page.go(id); await look(id); }
		await page.go('pile-top'); await look('pile-top'); await inView('pile-top', '.opt');
		for (const [id, list] of [...Object.entries(PILES), ...ROWS.map((r) => ['tag-solo', r])]) {
			if (id === 'tag-solo') { await page.evaluate((k) => { log = { 'tag-solo': { name: '', lines: [], misses: 0, hints: 0, deal: k - 1 } }; go('tag-solo'); }, ROWS.indexOf(list)); await page.settle(); } else await page.go(id);
			for (const s of loads(list)) { if (s.pile.length >= 3) { await page.move(s.move); await look(`${id} at ${s.box} on ${s.top}`); await inView(id, '.stack'); } else await page.move(s.move); }
		}
		await page.context().close();
	}));
}

/** Double taps, held keys, targets, reload, and axe. */
async function stackRest(browser, name) {
	const who = `${name} stack rest`, page = await open(browser, who);
	const twice = async (selector) => { await page.settle(); const [x, y] = await page.locator(selector).evaluate((n) => { const r = n.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }); await page.touchscreen.tap(x, y); await page.waitForTimeout(90); await page.touchscreen.tap(x, y); await page.waitForTimeout(60); };
	await page.go('pile-guided'); await twice('[data-move="put"]'); expect(who, 'a double tap on Put on is one move', await onPile(page) === '7' && await page.locator('.slips').count() === 0, await onPile(page));
	await page.go('pile-hand'); await twice(at('.row .tile', 0)); expect(who, 'a double tap on a box is one tap', /Taps: 1/.test(await page.text('.count')));
	const small = await page.evaluate(() => [...document.querySelectorAll('button.tile, button.crate.on')].filter((x) => { const r = x.getBoundingClientRect(); return r.width < 44 || r.height < 44; }).length); expect(who, 'boxes to tap are 44 px or more', small === 0, String(small));
	await page.go('tag-which'); expect(who, 'the row to tap is 44 px or more', await page.locator('button.tile').evaluateAll((a) => a.every((x) => { const r = x.getBoundingClientRect(); return r.width >= 44 && r.height >= 44; })));
	await page.go('pile-turn'); for (let i = 0; i < 12; i++) await page.keyboard.down('ArrowUp'); await page.keyboard.up('ArrowUp'); expect(who, 'a held key is one slip', await page.text('.slips') === '1 slip'); await page.reload(); await page.settle(); expect(who, 'a reload stays on the step', page.url().endsWith('#pile-turn'));
	await page.emulateMedia({ reducedMotion: 'reduce' }); await page.go('pile-guided'); await page.move('put'); await page.move('take'); expect(who, 'with reduced motion a wrong move is still shown', await page.locator('.crate.half').count() === 1); await page.waitForFunction(() => !document.querySelector('.board.bad'), null, { timeout: 2500 });
	let Axe = null; try { Axe = (await import('@axe-core/playwright')).default; } catch { console.log('axe is not installed'); }
	if (Axe) {
		const scan = async (what) => { await page.waitForTimeout(500); const v = (await new Axe({ page }).analyze()).violations; expect(who, `axe, ${what}`, !v.length, v.map((x) => `${x.id} ${x.nodes.map((n) => n.target).join(' ')}`).join('; ')); };
		for (const id of ['pile-story', 'pile-hand', 'pile-guided', 'pile-top', 'tag-story', 'tag-which', 'tag-solo', 'pile-names', 'pile-lines', 'pile-run', 'tag-line', 'tag-fill', 'pile-clues', 'pile-card', 'pile-done']) { await page.go(id); await scan(id); }
		await page.go('pile-hand'); for (const i of [0, 1, 2]) { await page.settle(); await page.tap(at('.row .tile', i)); } await scan('a pile by hand'); await page.tap(at('.crate', 0)); await scan('a wrong tap');
		await page.go('tag-guided'); for (const s of loads(PILES['tag-guided']).slice(0, 5)) await page.move(s.move); await scan('tags'); await page.move('take'); await page.waitForTimeout(200); await scan('a wrong move'); for (const s of loads(PILES['tag-guided']).slice(5)) await page.move(s.move); await scan('a won board');
	}
	await page.context().close();
}

const PARTS = { right: (b, n) => lesson(b, n, 'right'), wrong: (b, n) => lesson(b, n, 'wrong'), keys: (b, n) => (n === 'chromium' ? lesson(b, n, 'keys') : null), taps, truth, players, sizes, rest, flat,
	'street-right': (b, n) => street(b, n, 'right'), 'street-wrong': (b, n) => street(b, n, 'wrong'), 'street-keys': (b, n) => (n === 'chromium' ? street(b, n, 'keys') : null), 'street-truth': streetTruth, 'street-players': streetPlayers, 'street-sizes': streetSizes, 'street-rest': streetRest,
	'stack-right': (b, n) => stack(b, n, 'right'), 'stack-wrong': (b, n) => stack(b, n, 'wrong'), 'stack-keys': (b, n) => (n === 'chromium' ? stack(b, n, 'keys') : null), 'stack-truth': stackTruth, 'stack-sizes': stackSizes, 'stack-rest': stackRest };
for (const [name, type, options] of [['chromium', chromium, { channel: 'chrome' }], ['webkit', webkit, {}]]) {
	if (only && only !== name) continue;
	const browser = await type.launch(options), todo = Object.entries(PARTS).filter(([k]) => !parts || parts.includes(k) || parts.includes(k.split('-')[0]));
	// Taps are about time, so they run alone. The rest go two at a time.
	const groups = [['stack-rest'], ['stack-right', 'stack-wrong'], ['stack-truth', 'stack-keys'], ['stack-sizes'], ['taps'], ['right', 'wrong'], ['truth', 'players'], ['keys', 'rest'], ['sizes'], ['flat'], ['street-rest'], ['street-right', 'street-wrong'], ['street-truth', 'street-players'], ['street-keys', 'street-sizes']].map((g) => todo.filter(([k]) => g.includes(k)));
	try { for (const group of groups) await Promise.all(group.map(([k, f]) => Promise.resolve(f(browser, name)).catch((e) => failures.add(`${name} ${k}: stopped, ${e.message.split('\n').slice(0, 8).join(' ')} ${e.stack.match(/check\.mjs:\d+/g)?.slice(0, 3).join(' ')}`)))); } finally { await browser.close(); }
}
// Words and signs that this repository does not use.
const source = await readFile(new URL(url), 'utf8'); for (const bad of ['\u2014', '\u2013', '\u00b7', 'cabin', 'luggage']) expect('source', `has no ${bad}`, !source.includes(bad));
if (notes.size) { console.log('Words before the first move:', [...notes].map(([k, v]) => `${k} ${v}`).join(', ')); for (const [k, v] of notes) expect('words', k, v <= (/card/.test(k) ? 120 : ['close-why', 'spot-why', 'pile-top'].includes(k) ? 60 : 35), String(v)); }
if (told.size) console.log(`Reasons for wrong moves, one of each kind:\n  ${[...told.values()].join('\n  ')}`);
for (const f of failures) console.log('FAIL', f);
console.log(failures.size ? `${failures.size} of ${checks} failed` : `All ${checks} checks passed`);
process.exit(failures.size ? 1 : 0);
