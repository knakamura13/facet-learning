/*
 * Checks index.html against the gates in docs/research/lesson-interaction-study.md, section 4,
 * in headless Chrome, and prints the numbers a script can measure. A script cannot tell how a
 * finger feels, or what a real screen reader says. It reads the text that one would be given.
 *
 *   node docs/prototypes/lesson-tactile/gates.mjs [--paths FILE] [--url URL]
 */
import { writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';

const arg = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : null);
const url = arg('--url') ?? new URL('index.html', import.meta.url).href;
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const SIDE = { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true };
const DESK = { viewport: { width: 1440, height: 900 } };

const results = [];
const numbers = {};
const check = (gate, what, pass, detail = '') => results.push({ gate, what, pass: Boolean(pass), detail: pass ? '' : String(detail) });
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome' });

async function start(options) {
	const context = await browser.newContext(options);
	const page = await context.newPage();
	page.setDefaultTimeout(6000);
	page.requests = [];
	page.errors = [];
	page.on('request', (request) => page.requests.push(request.url()));
	page.on('pageerror', (error) => page.errors.push(error.message));
	page.on('console', (message) => message.type() === 'error' && page.errors.push(message.text()));
	await page.addInitScript(() => {
		window.said = [];
		addEventListener('DOMContentLoaded', () => new MutationObserver(() => {
			const text = document.getElementById('say').textContent;
			if (text) window.said.push(text);
		}).observe(document.getElementById('say'), { childList: true }));
	});
	await page.goto(url);
	await page.waitForSelector('#tab-l');
	return page;
}

/* What the page can ask, straight from its rules: a stem and its right answer. */
const answers = (page) => page.evaluate(() => {
	const text = (value) => value.replaceAll('`', '');
	const out = {};
	const add = (q) => { out[text(q.stem)] = q.options.map((o) => ({ text: text(o.text), right: o.right })); Object.values(q.followUps ?? {}).forEach(add); };
	window.lesson.paths().forEach((path) => path.question && add(path.question));
	return out;
});
const stem = (page) => page.locator('#ask .stem').innerText();
const waitAsk = (page) => page.waitForSelector('button.tile');
async function options(page) {
	await waitAsk(page);
	const known = (await answers(page))[(await stem(page)).replace(/\s+/g, ' ')];
	const shown = await page.locator('button.tile > span').allInnerTexts();
	return shown.map((text) => ({ text, right: known.find((one) => one.text === text.replace(/\s+/g, ' ')).right }));
}
/** A click counts only once its target has been on screen for 350ms, so a double tap cannot answer twice. */
async function ready(page, selector) {
	await page.waitForSelector(selector);
	await page.waitForTimeout(370);
	return page.locator(selector).first();
}
/** Answers by number key, or by tapping the tile. */
async function answer(page, right, how = 'key') {
	const list = await options(page);
	const at = list.findIndex((one) => one.right === right);
	if (how === 'key') await page.keyboard.press(String(at + 1));
	else { await page.waitForTimeout(370); await page.locator('button.tile').nth(at)[how](); }
	await page.waitForFunction(() => !document.querySelector('button.tile') || document.querySelector('#ask .fact')?.textContent.startsWith('!You picked') || document.querySelector('#ask .fact')?.textContent.startsWith('You picked'));
}
const log = (page) => page.evaluate(() => window.lesson.log());
/** Where the board stands: position, moves up to the first wrong one, misses. */
const made = (page) => page.evaluate(() => window.lesson.made());
/** A second miss on a board opens a guided one. Tests that need many misses in one place clear the count. */
const forgive = (page) => page.evaluate(() => { run.misses = 0; });
const target = (page) => page.locator('#goal').innerText();
const waitWindow = (page) => page.waitForSelector('#edge');
const onBoard = async (page, text) => { await page.waitForFunction((want) => document.getElementById('goal')?.textContent.includes(want), text); await page.waitForTimeout(370); };
const box = (page, selector) => page.locator(selector).first().boundingBox();

/** Focus is on a control or the open question, and its ring is drawn. */
const focusSeen = (page) => page.evaluate(() => {
	const node = document.activeElement;
	const style = getComputedStyle(node);
	return node !== document.body && node.matches(':focus-visible') && style.outlineStyle === 'solid' && parseFloat(style.outlineWidth) >= 2 ? '' : `${node.tagName}#${node.id}.${node.className}`;
});
/** The board and everything to press are inside the screen, and the panel is clear of the board. */
const layout = (page) => page.evaluate(() => {
	const r = (node) => node.getBoundingClientRect();
	const board = r(document.querySelector('.board'));
	const panel = r(document.getElementById('panel'));
	const controls = [...document.querySelectorAll('button, [role=slider]')].filter((node) => node.checkVisibility() && !node.closest('.link'));
	const lowest = Math.max(board.bottom, ...controls.map((node) => r(node).bottom));
	const overlap = panel.height > 0 && panel.left < board.right && panel.right > board.left && panel.top < board.bottom && panel.bottom > board.top;
	return {
		overlap,
		boardIn: board.top >= 0 && board.bottom <= innerHeight,
		controlsIn: lowest <= innerHeight,
		small: controls.filter((node) => r(node).width < 43.99 || r(node).height < 43.99).map((node) => `${node.id || node.className} ${r(node).width.toFixed(1)}x${r(node).height.toFixed(1)}`),
		sideways: document.documentElement.scrollWidth > innerWidth
	};
});

/* ---- G1: each wrong choice opens its own question, and the answer is not on screen yet. */
async function wrongChoices() {
	const page = await start(DESK);
	if (arg('--paths')) await writeFile(arg('--paths'), JSON.stringify(await page.evaluate(() => window.lesson.paths()), null, '\t'));
	const KEY = { 'move-l': 'ArrowRight', 'move-r': 'ArrowLeft', 'move-both': 'b', 'give-up': 'n' };
	const state = () => page.evaluate(() => ({ sum: document.querySelector('.sum').textContent, l: document.getElementById('tab-l').getAttribute('aria-label'), r: document.getElementById('tab-r').getAttribute('aria-label') }));
	const play = async (moves, label) => {
		for (const right of moves) {
			const stems = [];
			for (const wrong of Object.keys(KEY).filter((move) => move !== right)) {
				if (label === 'first touch' && !wrong.match(/-[lr]$/)) continue;
				await page.waitForTimeout(200);
				const before = await state();
				await forgive(page);
				await page.keyboard.press(KEY[wrong]);
				const list = await options(page);
				stems.push(await stem(page));
				const known = list.find((one) => one.right).text;
				// All text on screen except the options. For both in, the panel only: its numbers are about another list.
				const elsewhere = await page.evaluate((where) => {
					const copy = document.querySelector(where).cloneNode(true);
					copy.querySelectorAll('.tile, .hidden-text, .keys, .cells').forEach((node) => node.remove());
					return copy.textContent;
				}, wrong === 'move-both' ? '#panel' : '.app');
				check('G1', `${label}: after ${wrong}, the answer "${known}" is not on screen outside the options`, !elsewhere.includes(known) && !(wrong === 'move-both' && elsewhere.includes(known.match(/\d+ \+ \d+/)[0])), elsewhere);
				if (/-[lr]$/.test(wrong)) check('G1', `${label}: after ${wrong}, the new sum is held back`, (await page.locator('.sum').innerText()).endsWith('?'), await page.locator('.sum').innerText());
				check('G1', `${label}: after ${wrong}, no explanation shows before the answer`, (await page.locator('.explain').count()) === 0);
				await answer(page, stems.length % 2 === 1);
				check('G1', `${label}: after ${wrong}, an explanation follows the answer`, (await page.locator('.explain p').count()) > 0);
				await page.waitForTimeout(1150);
				const after = await state();
				check('G1', `${label}: after ${wrong}, the board returns to where it was`, JSON.stringify(after) === JSON.stringify(before), JSON.stringify([before, after]));
			}
			check('G1', `${label}: ${stems.length} wrong choices open ${stems.length} different questions`, new Set(stems).size === stems.length, stems.join(' | '));
			await page.keyboard.press(KEY[right]);
		}
	};
	await play(['move-r', 'move-l'], 'first touch');
	await ready(page, '.go').then((go) => go.click());
	await play(['move-l', 'move-r', 'move-r'], 'main');
	await answer(page, true);
	await ready(page, '.go').then((go) => go.click());
	await waitWindow(page);
	const stems = [];
	for (const [keys, far] of [[['Home'], false], [['ArrowRight'], false], [['ArrowRight'], false], [['End'], true]]) {
		for (const key of keys) await page.keyboard.press(key);
		await forgive(page);
		await page.keyboard.press('s');
		const known = (await options(page)).find((one) => one.right).text;
		stems.push(await stem(page));
		const elsewhere = await page.evaluate(() => { const copy = document.querySelector('.app').cloneNode(true); copy.querySelectorAll('.tile, .hidden-text, .keys').forEach((node) => node.remove()); return copy.textContent; });
		check('G1', `window, ${far ? 'too many drops' : 'stopped early'}: the answer "${known}" is not on screen outside the options`, !elsewhere.includes(known), elsewhere);
		if (far) check('G1', 'window, too many drops: the board shows what they cost, 4 letters against 5', /grows to 4 letters\. The longest possible is 5/.test(await page.locator('#ask .fact').innerText()), await page.locator('#ask .fact').innerText());
		await answer(page, stems.length % 2 === 0);
		check('G1', `window, ${far ? 'too many drops: the edge goes back to the start' : 'stopped early: the drops stand'}`, (await made(page)).left === (far ? 0 : stems.length - 1), JSON.stringify(await made(page)));
	}
	check('G1', 'window: each belief opens its own question', new Set(stems).size === 3, stems.join(' | '));
	for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
	await page.keyboard.press('s');
	await ready(page, '.go').then((go) => go.click());
	await play(['move-r', 'move-l', 'move-l'], 'transfer');
	check('G1', 'no script errors', page.errors.length === 0, page.errors);
	await page.context().close();
}

/* ---- G1 and G7: a second miss goes back one level, and one board writes one attempt. */
async function secondMiss() {
	const page = await start(DESK);
	const settled = () => page.waitForFunction(() => window.lesson.made().phase !== 'ask');
	await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowRight');
	await onBoard(page, '34');
	await page.keyboard.press('ArrowLeft'); await answer(page, true); await settled();
	check('G1', 'after one miss the same board is live again', (await made(page)).board === 'main' && (await made(page)).phase === 'move');
	await page.keyboard.press('ArrowRight');
	await page.waitForTimeout(200);
	await page.keyboard.press('b'); await answer(page, false); await settled();
	check('G1', 'after a second miss the board waits, with its reason on screen', (await made(page)).phase === 'wait' && (await page.locator('.explain p').count()) > 0);
	await page.keyboard.press('ArrowLeft');
	check('G1', 'and a move does nothing until the learner goes on', (await made(page)).phase === 'wait');
	await page.keyboard.press('Enter');
	const guided = await made(page);
	check('G1', 'then a guided board opens with moves already made', guided.board === 'guided-over' && guided.l === 0 && guided.r === 4, JSON.stringify(guided));
	check('G1', 'and it says why each one was safe', (await page.locator('.made li').count()) === 1);
	for (let i = 0; i < 3; i++) { await page.keyboard.press('ArrowRight'); await answer(page, true); await settled(); }
	check('G1', 'a guided board never opens another guided board', (await made(page)).board === 'guided-over' && (await made(page)).phase === 'move');
	await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowRight');
	await page.waitForSelector('.go'); await page.keyboard.press('Enter');
	const back = await made(page);
	check('G1', 'after it the first board returns from its start', back.board === 'main' && back.l === 0 && back.r === 5 && back.misses === 0, JSON.stringify(back));
	for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowLeft']) await page.keyboard.press(key);
	await answer(page, true);
	const entries = await log(page);
	const mine = entries.filter((one) => one.questionId === 'main');
	check('G7', 'the board wrote one attempt: a miss, its first wrong move, and the answer to that move\'s question', mine.length === 1 && !mine[0].correct && mine[0].pickedId === 'r' && mine[0].followUp.correct && mine[0].followUp.pickedId === 'same-or-down', JSON.stringify(mine));
	check('G7', 'the closing question wrote one of its own', entries.filter((one) => one.questionId === 'main-why').length === 1);
	await page.keyboard.press('Enter');
	// The window: too early, then too far.
	await waitWindow(page);
	await page.keyboard.press('ArrowRight'); await page.keyboard.press('s'); await answer(page, true); await settled();
	await page.keyboard.press('End'); await page.keyboard.press('s'); await answer(page, true); await settled();
	await page.keyboard.press('Enter');
	check('G1', 'dropping too many as the second miss opens the guided window that shows where to stop', (await made(page)).board === 'guided-late' && (await made(page)).left === 2, JSON.stringify(await made(page)));
	await page.keyboard.press('ArrowLeft'); await page.keyboard.press('Home');
	check('G1', 'drops made for the learner stay made', (await made(page)).left === 2);
	await page.keyboard.press('s'); await page.waitForSelector('.go'); await page.keyboard.press('Enter');
	check('G1', 'and then the first window returns', (await made(page)).board === 'window' && (await made(page)).left === 0);
	for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
	await page.keyboard.press('s'); await page.waitForSelector('.go'); await page.keyboard.press('Enter');
	for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowRight']) await page.keyboard.press(key);
	const at = (await options(page)).findIndex((one) => !one.right);
	await page.keyboard.press(String(at + 1));
	await page.waitForFunction(() => document.querySelector('#ask .fact')?.textContent.startsWith('You picked'));
	await answer(page, true); await page.keyboard.press('Enter'); await answer(page, true); await page.keyboard.press('Enter');
	const shown = async () => [await page.locator('.end .eyebrow').innerText(), await page.locator('.end h2').innerText(), ...(await page.locator('.end dd').allInnerTexts()), await page.locator('.end .go').innerText()];
	const first = await shown();
	check('G1', 'the end screen counts questions, repairs and the board played alone', JSON.stringify(first.slice(2, 5)) === JSON.stringify(['3 of 6', '3', 'right with no help']), JSON.stringify(first));
	check('G1', 'and offers one next step for the idea that slipped', first[0] === 'The idea that slipped' && first[5].startsWith('Practice it on new l') || first[5] === 'Practice it on a new list', JSON.stringify(first));
	numbers.endAfterMisses = first;
	// Practice until nothing is open, then the longer list, then the lesson again.
	const seen = [];
	for (let i = 0; i < 8 && !(await page.locator('.end .go').innerText()).startsWith('Play'); i++) {
		await page.keyboard.press('Enter');
		const { board } = await made(page);
		seen.push(board);
		await page.evaluate(() => { byKey = true; });
		if (board.includes('window')) { const stop = await page.evaluate(() => loopStop(board)); for (let k = 0; k < stop; k++) await page.keyboard.press('ArrowRight'); await page.keyboard.press('s'); await page.waitForSelector('.go'); await page.keyboard.press('Enter'); }
		else { for (const move of await page.evaluate(() => scan(board).map((one) => one.move))) if (move !== 'found') await page.keyboard.press(move === 'move-l' ? 'ArrowRight' : 'ArrowLeft'); if (board !== 'longer') { await answer(page, true); await page.keyboard.press('Enter'); } }
		await page.waitForSelector('.end');
	}
	check('G1', 'practice covers each kind of slip, then the longer list', seen.length === 3 && seen.at(-1) === 'longer' && new Set(seen).size === 3, JSON.stringify(seen));
	// Straight from the log: every idea has a practice board that can raise it, and only a right attempt there repairs it.
	const repairs = await page.evaluate(() => {
		const entry = (questionId, pickedId, correct) => ({ questionId, pickedId, correct, ...(correct ? {} : { followUp: { pickedId: 'x', correct: true } }) });
		const slips = { direction: ['main', 'r'], 'one-end': ['main', 'both'], 'whole-list': ['main', 'none'], why: ['main-why', 'later'], while: ['window', 'left=1'], 'last-letter': ['window', 'left=2'], 'first-fit': ['window', 'left=4'] };
		const bad = [];
		for (const [idea, [id, picked]] of Object.entries(slips)) {
			const miss = entry(id, picked, false);
			if (readLog([miss]).open.join() !== idea) bad.push(`${idea} is not read from ${id} ${picked}`);
			const boards = DATA.practice.filter((one) => one.id !== 'longer' && ideasOn(one).has(idea));
			if (!boards.length) bad.push(`no practice board can raise ${idea}`);
			for (const one of boards) {
				const id = idea === 'why' ? one.id + '-why' : one.id;
				if (readLog([miss, entry(id, 'x', true)]).closed.join() !== idea) bad.push(`${id} does not repair ${idea}`);
				const other = one.kind === 'window' ? 'left=0' : 'none';
				if (idea !== 'why' && !readLog([miss, entry(one.id, other, false)]).open.includes(idea)) bad.push(`a different miss on ${one.id} repairs ${idea}`);
			}
			if (idea === 'why' && readLog([miss, entry('practice-pointers-1', 'l,r,l', true)]).closed.length) bad.push('moves alone repair why');
		}
		return bad;
	});
	check('G1', 'each idea is repaired only by a right attempt on a board that can raise it', repairs.length === 0, repairs);
	check('G1', 'no script errors', page.errors.length === 0, page.errors);
	await page.context().close();
}

/* ---- G3: the whole lesson by keyboard, once with the arrow keys and once with Tab and Enter. */
async function keyboard() {
	const page = await start(DESK);
	const press = async (key, what) => {
		await page.keyboard.press(key);
		await page.waitForTimeout(30);
		const lost = await focusSeen(page);
		check('G3', `focus is visible after ${key} (${what})`, !lost, lost);
	};
	await press('ArrowLeft', 'first touch');
	await press('ArrowRight', 'first touch');
	await onBoard(page, '34');
	await press('ArrowRight', 'main');
	await press('ArrowLeft', 'main');
	await press('ArrowRight', 'main, wrong on purpose');
	await waitAsk(page);
	check('G3', 'the question takes focus', !(await focusSeen(page)), await focusSeen(page));
	await press('ArrowDown', 'question');
	await press('ArrowDown', 'question');
	await press('Enter', 'question');
	await press('ArrowLeft', 'main, repaired');
	await waitAsk(page);
	const list = await options(page);
	await press(String(list.findIndex((one) => !one.right) + 1), 'closing question, wrong on purpose');
	await answer(page, true);
	await press('Enter', 'back to the closing question');
	await answer(page, true);
	await press('Enter', 'next board');
	await press('ArrowRight', 'window');
	await press('s', 'window, stopped too early on purpose');
	await answer(page, true);
	await press('ArrowRight', 'window');
	await press('ArrowRight', 'window');
	await press('s', 'window, stop');
	await page.waitForSelector('.go');
	await press('Enter', 'next board');
	for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowRight']) await press(key, 'transfer');
	await answer(page, true);
	await press('Enter', 'end');
	check('G3', 'the end screen opens with focus on the next step', (await page.locator('.end .go').evaluate((node) => node === document.activeElement)));
	check('G6', 'the end screen names the idea that slipped', (await page.locator('.end .eyebrow').innerText()) === 'The idea that slipped');
	const slip = await page.locator('.end h2').innerText();
	check('G6', 'and it is one of the ideas missed in this run', /One miss|Why a dropped|Which way|When a type|A while loop/.test(slip), slip);
	await press('Enter', 'practice board');
	check('G3', 'Enter starts the practice board', /make 27|types of letter/.test(await target(page)), await target(page));
	check('G3', 'no script errors', page.errors.length === 0, page.errors);
	await page.context().close();

	// Tab, Shift+Tab, Enter and Space only.
	const second = await start(DESK);
	const reach = async (selector) => {
		for (let i = 0; i < 14; i++) {
			if (await second.locator(selector).first().evaluate((node) => node === document.activeElement).catch(() => false)) {
				const lost = await focusSeen(second);
				return check('G3', `Tab reaches ${selector} and shows it`, !lost, lost);
			}
			await second.keyboard.press('Tab');
		}
		check('G3', `Tab reaches ${selector}`, false, 'not in 14 presses');
	};
	const tap = async (selector, key = 'Enter') => { await reach(selector); await second.keyboard.press(key); await second.waitForTimeout(280); };
	const right = async () => { const at = (await options(second)).findIndex((one) => one.right); await tap(`button.tile >> nth=${at}`); };
	await tap('#tab-r'); await tap('#tab-l', 'Space');
	await onBoard(second, '34');
	await tap('button.both'); await right();
	await tap('#no-pair'); await right(); await tap('.go');
	await tap('#tab-l'); await tap('#tab-r'); await second.waitForSelector('.go'); await tap('.go');
	await tap('#tab-l'); await tap('#tab-r'); await tap('#tab-r'); await right(); await tap('.go');
	for (let i = 0; i < 3; i++) await tap('#drop');
	check('G3', 'Tab and Enter alone drop letters on the window board', (await made(second)).left === 3);
	await tap('#stop'); await second.waitForSelector('.go'); await tap('.go');
	await tap('#tab-r'); await tap('#tab-l'); await tap('#tab-l'); await right(); await tap('.go');
	check('G3', 'Tab and Enter alone reach the end screen', (await second.locator('.end').count()) === 1);
	await second.context().close();

	// Shortcuts off: single keys do nothing, and Tab with Enter or Space still plays.
	const third = await start(DESK);
	await third.keyboard.press('Tab');
	check('G3', 'the first Tab stop is the shortcut switch, and it is visible', await third.locator('#shortcuts').evaluate((node) => node === document.activeElement && node.checkVisibility({ visibilityProperty: true })));
	await third.keyboard.press('Enter');
	check('G3', 'the switch says that shortcuts are off', (await third.locator('#shortcuts').getAttribute('aria-pressed')) === 'false');
	const still = JSON.stringify(await made(third));
	for (const key of ['ArrowLeft', 'ArrowRight', 'b', 'n', '1']) await third.keyboard.press(key);
	check('G3', 'with shortcuts off, arrows and letters move nothing', JSON.stringify(await made(third)) === still);
	await third.locator('#tab-r').focus(); await third.keyboard.press('Enter'); await third.waitForTimeout(280);
	await third.locator('#tab-l').focus(); await third.keyboard.press('Space'); await onBoard(third, '34');
	await third.locator('#tab-r').focus(); await third.keyboard.press('Enter'); await waitAsk(third);
	await third.keyboard.press('1');
	check('G3', 'with shortcuts off, a number answers nothing', (await third.locator('button.tile').count()) === 3);
	await third.locator('button.tile').first().focus(); await third.keyboard.press('Enter');
	check('G3', 'and Enter on an answer still answers', (await third.locator('button.tile').count()) === 0);
	await third.context().close();
}

/* ---- G4: taps and real touch drags at 390x844, and drags that must not count. */
async function touch() {
	const page = await start(PHONE);
	const cdp = await page.context().newCDPSession(page);
	const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
	const center = async (selector) => { const b = await box(page, selector); return [b.x + b.width / 2, b.y + b.height / 2]; };
	const pitch = async () => (await page.locator('.cell').nth(1).boundingBox()).x - (await page.locator('.cell').nth(0).boundingBox()).x;
	const drag = async (selector, dx, dy = 0, end = 'touchEnd') => {
		const [x, y] = await center(selector);
		await send('touchStart', [[x, y]]);
		for (let i = 1; i <= 6; i++) { await send('touchMove', [[x + (dx * i) / 6, y + (dy * i) / 6]]); await page.waitForTimeout(12); }
		if (end) await send(end, []);
		await page.waitForTimeout(220);
	};
	const same = async (what, run) => {
		const before = [JSON.stringify(await made(page)), await page.locator('.sum, .counts').innerText()];
		await run();
		const after = [JSON.stringify(await made(page)), await page.locator('.sum, .counts').innerText()];
		check('G4', `${what} counts for nothing`, before[0] === after[0] && before[1] === after[1], JSON.stringify([before, after]));
	};
	const fits = async (what) => {
		await page.waitForTimeout(350);
		const now = await layout(page);
		check('G4', `${what}: the panel never covers the board`, !now.overlap);
		check('G4', `${what}: the board and every control are on screen`, now.boardIn && now.controlsIn, JSON.stringify(now));
		check('G4', `${what}: every target is at least 44x44`, now.small.length === 0, now.small);
		check('G4', `${what}: nothing scrolls sideways`, !now.sideways);
	};

	check('G4', 'the gesture hint is on both real pointers at first', (await page.locator('.hint .tab .finger').count()) === 2);
	await fits('first touch');
	const step = await pitch();
	await same('a drag let go too early', () => drag('#tab-r', -step * 0.3));
	check('G4', 'the gesture hint is gone after the first touch', (await page.locator('.hint').count()) === 0);
	await same('a small touch drag, let go 10px away', () => drag('#tab-r', -10));
	await page.waitForTimeout(360);
	check('G4', 'a cancelled drag says so', (await page.locator('#note').innerText()).startsWith('Put back'));
	await same('a drag outward', () => drag('#tab-r', step));
	await same('a drag let go far below the board', () => drag('#tab-r', -step, 180));
	await same('a drag the system takes away', () => drag('#tab-r', -step, 0, 'touchCancel'));
	await same('a drag stopped with Escape', async () => { await drag('#tab-r', -step, 0, null); await page.keyboard.press('Escape'); await send('touchEnd', []); });
	await same('a drag cut off by turning the phone', async () => { await drag('#tab-r', -step, 0, null); await page.setViewportSize(SIDE.viewport); await page.waitForTimeout(60); await send('touchEnd', []); await page.setViewportSize(PHONE.viewport); await page.waitForTimeout(60); });
	await same('a tap on a cell', async () => {
		await page.locator('.cell').nth(1).tap();
		check('G4', 'a tap on a cell answers by nudging both pointers', (await page.locator('.tab.nudge-in').count()) === 2);
		await page.waitForTimeout(300);
	});
	const [x, y] = await center('#tab-r');
	await send('touchStart', [[x, y]]);
	for (let i = 1; i <= 5; i++) await send('touchMove', [[x - (step * i) / 5, y]]);
	check('G4', 'while held over the next cell, that cell lights up', (await page.locator('.cell.landing').count()) === 1);
	check('G4', 'and the sum gives nothing away', (await page.locator('.sum').innerText()) === '2 + 12 = 14', await page.locator('.sum').innerText());
	await send('touchEnd', []);
	await page.waitForTimeout(60);
	check('G4', 'no false equation shows while the sum is on its way', !(await page.evaluate(() => document.querySelector('.sum').innerText)).includes('= 14'));
	check('G4', 'a drag to the next cell is the answer', (await made(page)).picks.join() === 'r', JSON.stringify(await made(page)));
	await drag('#tab-l', step * 2.2);
	check('G4', 'a long swipe still moves one cell', (await log(page)).at(-1)?.pickedId === 'r,l', JSON.stringify(await log(page)));

	await onBoard(page, '34');
	await page.waitForTimeout(370);
	// Again, but with a tap during the short hand-over to the next board.
	// The clock is stopped there, so that a slow machine cannot move on before the tap.
	const spot = await center('#tab-r');
	await page.evaluate(() => { restart(); act('move-r'); act('move-l'); });
	await page.waitForFunction(() => { if (phase !== 'leaving') return false; clearTimeout(timer); return true; });
	await page.waitForTimeout(370);
	await send('touchStart', [spot]); await send('touchEnd', []);
	await page.waitForTimeout(400);
	check('G4', 'a tap during the hand-over skips it and moves nothing', (await made(page)).board === 'main' && (await made(page)).picks.length === 0, JSON.stringify(await made(page)));
	await fits('main board');
	const twice = await center('#tab-l');
	for (let i = 0; i < 2; i++) { await send('touchStart', [twice]); await send('touchEnd', []); await page.waitForTimeout(40); }
	check('G4', 'a double tap is one move', (await made(page)).l === 1 && (await made(page)).misses === 0, JSON.stringify(await made(page)));
	await page.waitForTimeout(300);
	for (const [name, tap] of [['l in', '#tab-l'], ['both in', 'button.both'], ['no pair', '#no-pair']]) {
		await forgive(page);
		await page.waitForTimeout(370);
		await page.locator(tap).tap();
		await waitAsk(page);
		await fits(`question after a wrong ${name}`);
		await answer(page, name !== 'both in', 'tap');
		await page.waitForTimeout(1150);
		await fits(`explanation after a wrong ${name}`);
	}
	await drag('#tab-r', -(await pitch()));
	await page.waitForTimeout(120);
	await drag('#tab-r', -(await pitch()));
	await waitAsk(page);
	await fits('closing question');
	await answer(page, false, 'tap');
	await waitAsk(page);
	await fits('follow-up to the closing question');
	await answer(page, true, 'tap');
	await ready(page, '.go').then((go) => go.tap()); await page.waitForTimeout(370);
	await answer(page, true, 'tap');
	await fits('closing answer');
	await ready(page, '.go').then((go) => go.tap()); await page.waitForTimeout(370);

	await fits('window board');
	const cell = await pitch();
	await same('a window drag brought back to its start', async () => {
		const [ex, ey] = await center('#edge');
		await send('touchStart', [[ex, ey]]);
		for (const k of [0.5, 1, 2, 1, 0.3, 0]) await send('touchMove', [[ex + k * cell, ey]]);
		await send('touchEnd', []);
		await page.waitForTimeout(60);
	});
	await same('a window drag let go far below', () => drag('#edge', cell * 2, 180));
	check('G4', 'and the edge is back at the start', (await page.locator('#edge').getAttribute('aria-valuenow')) === '0');
	await drag('#edge', cell * 4);
	check('G4', 'letting go of the edge is the answer', (await made(page)).picks.join() === 'left=4', JSON.stringify(await made(page)));
	await waitAsk(page);
	await fits('question after dropping too much');
	await answer(page, true, 'tap');
	await page.locator('.cell').nth(1).tap();
	check('G4', 'a tap on a letter moves the edge there, from the start again', (await page.locator('#edge').getAttribute('aria-valuenow')) === '1');
	await page.locator('#edge').tap();
	check('G4', 'a tap on the edge drops one letter', (await page.locator('#edge').getAttribute('aria-valuenow')) === '2');
	await drag('#edge', cell);
	await page.waitForSelector('.go');
	check('G4', 'a drag to the right place ends the board, and its one attempt keeps the first miss', (await log(page)).at(-1).pickedId === 'left=4' && !(await log(page)).at(-1).correct && (await log(page)).at(-1).followUp.correct, JSON.stringify((await log(page)).at(-1)));
	await fits('window solved');
	await ready(page, '.go').then((go) => go.tap()); await page.waitForTimeout(370);
	await fits('transfer');
	check('G4', 'the transfer board has no scale and no over or under', (await page.locator('.scale').count()) === 0 && !/\bover\b|\bunder\b/.test(await page.locator('#stage').innerText()));
	for (const tap of ['#tab-r', '#tab-l', '#tab-l']) { await page.locator(tap).tap(); await page.waitForTimeout(270); }
	await answer(page, true, 'tap');
	await ready(page, '.go').then((go) => go.tap()); await page.waitForTimeout(370);
	const end = await page.evaluate(() => { const go = document.querySelector('.end .go').getBoundingClientRect(); return go.bottom <= innerHeight && scrollY === 0; });
	check('G4', 'the end screen shows its idea and its button without scrolling', end);
	check('G4', 'no script errors', page.errors.length === 0, page.errors);
	await page.context().close();
}

/* ---- One press is one action, and nothing from one screen answers on the next. Found by review, kept as checks. */
async function onePress() {
	const page = await start(DESK);
	const reset = async (code) => { await page.mouse.up(); await page.evaluate(code); await page.waitForTimeout(400); };
	const at = async (selector) => { const b = await box(page, selector); return [b.x + b.width / 2, b.y + b.height / 2]; };
	const none = async (what) => check('G4', what, (await made(page)).picks.length === 0 && (await log(page)).length === 0, JSON.stringify([await made(page), await log(page)]));

	for (const [phase, code] of [['a question', () => { restart(); act('move-l'); }], ['the closing question', () => { restart(); index = 1; open(DATA.lesson[1]); act('move-l'); act('move-r'); act('move-r'); }], ['a second miss', () => { restart(); act('move-l'); flush(); current.choose(current.options[0]); act('move-l'); flush(); current.choose(current.options[0]); }], ['the end', () => { index = 4; end(); }], ['an animation', () => { restart(); act('move-r'); }]]) {
		await reset(code);
		await page.click('#restart');
		await page.waitForTimeout(500);
		await page.keyboard.press('1');
		await none(`Start over during ${phase} leaves nothing live`);
		await page.keyboard.press('ArrowLeft');
		check('G3', `and the first board plays after Start over during ${phase}`, (await made(page)).board === 'first-touch' && (await made(page)).picks.join() === 'r', JSON.stringify(await made(page)));
	}
	for (const [what, stop] of [['Escape', () => page.keyboard.press('Escape')], ['the window losing focus', () => page.evaluate(() => window.dispatchEvent(new Event('blur')))]]) {
		await reset(() => restart());
		const [x, y] = await at('#tab-l');
		await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 12, y, { steps: 4 });
		await stop();
		await page.waitForTimeout(500);
		await page.mouse.up();
		await page.waitForTimeout(60);
		await none(`a drag stopped by ${what} counts for nothing, also when the button is let go over the pointer later`);
	}
	await page.keyboard.press('ArrowLeft');
	check('G4', 'and its note goes away with the next move', !(await page.locator('#note').innerText()));

	await reset(() => { restart(); act('move-r'); act('move-l'); });
	await reset(() => { restart(); act('move-r'); act('move-l'); });
	await page.evaluate(() => { restart(); act('move-r'); act('move-l'); });
	await page.waitForFunction(() => phase === 'leaving');
	const [x, y] = await at('#tab-r');
	await page.mouse.move(x, y); await page.mouse.down(); await page.waitForTimeout(700); await page.mouse.up();
	await page.waitForTimeout(60);
	check('G4', 'a press that began on the last board does nothing on the next', (await made(page)).board === 'main' && (await made(page)).picks.length === 0, JSON.stringify(await made(page)));

	const why = () => { restart(); index = 1; open(DATA.lesson[1]); act('move-l'); act('move-r'); act('move-r'); flush(); };
	const entries = async () => (await log(page)).filter((one) => one.questionId === 'main-why').length;
	await reset(why);
	const wrong = (await options(page)).findIndex((one) => !one.right);
	await page.keyboard.down(String(wrong + 1)); await page.keyboard.down(String(wrong + 1)); await page.keyboard.down(String(wrong + 1)); await page.keyboard.up(String(wrong + 1));
	check('G3', 'a number key held down answers one question', (await page.locator('button.tile').count()) === 3 && (await entries()) === 0);
	for (const right of [false, true]) {
		await reset(why);
		const index = (await options(page)).findIndex((one) => one.right === right);
		const b = await page.locator('button.tile').nth(index).boundingBox();
		await page.mouse.dblclick(b.x + 40, b.y + b.height / 2, { delay: 20 });
		await page.waitForTimeout(80);
		check('G4', `a double click on a ${right ? 'right' : 'wrong'} answer is one answer`, right ? (await page.locator('.explain').count()) > 0 && (await made(page)).board === 'main' : (await page.locator('button.tile').count()) === 3, JSON.stringify(await made(page)));
	}
	await reset(() => { restart(); index = 1; open(DATA.lesson[1]); });
	await page.keyboard.press('ArrowLeft');
	await answer(page, true);
	const label = await page.locator('#tab-r').getAttribute('aria-label');
	check('G6', 'labels are true at once, while the picture still plays the move back', label.startsWith('r, on 26') && (await page.locator('.cell').nth(5).innerText()).includes('r is here'), label);
	await page.setViewportSize(SIDE.viewport);
	check('G5', 'the header buttons are whole at 844x390', await page.evaluate(() => { const b = document.getElementById('restart').getBoundingClientRect(); return b.top >= 0 && b.height >= 44; }));
	await page.setViewportSize(DESK.viewport);
	await page.emulateMedia({ forcedColors: 'active' });
	check('G6', 'forced colors: a dropped value differs by its border', await page.evaluate(() => { open(DATA.lesson[1]); act('move-l'); flush(); const [out, plain] = [getComputedStyle(ui.cells[0]), getComputedStyle(ui.cells[2])]; return out.borderTopStyle === 'dashed' && plain.borderTopStyle === 'solid'; }));
	check('G4', 'no script errors', page.errors.length === 0, page.errors);
	await page.context().close();
}

/* ---- G4 and G5: every state the lesson can be in, right and wrong, at the gate sizes and with Safari's bars showing. */
async function everyState() {
	await Promise.all([['G4', 390, 844], ['G4', 390, 664], ['G5', 844, 390], ['G5', 844, 340]].map(async ([gate, width, height]) => {
		const page = await start({ viewport: { width, height }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
		const states = await page.evaluate(() => {
			const out = [];
			const low = () => { const c = [...document.querySelectorAll('.board, button, [role=slider], .explain')].filter((n) => n.checkVisibility()); return Math.round(Math.max(...c.map((n) => n.getBoundingClientRect().bottom + scrollY)) - innerHeight); };
			const wide = () => document.documentElement.scrollWidth - innerWidth;
			const small = () => [...document.querySelectorAll('button, [role=slider]')].filter((n) => n.checkVisibility() && (n.offsetWidth < 44 || n.offsetHeight < 44)).length;
			const covered = () => { const p = document.getElementById('panel').getBoundingClientRect(), b = document.querySelector('.board').getBoundingClientRect(); return p.height > 0 && p.left < b.right && p.right > b.left && p.top < b.bottom && p.bottom > b.top; };
			for (const one of everyBoard) {
				open(one); out.push([one.id + ' rest', low(), wide(), small(), covered()]);
				const from = one.made ?? 0;
				const tries = one.kind === 'window'
					? [...readLetters(one)].map((_, k) => ({ k })).filter(({ k }) => k >= from && k !== loopStop(one))
					: scan(one).slice(from).filter((s) => s.move !== 'found').flatMap((s) => ['move-l', 'move-r', 'move-both', 'give-up'].filter((m) => m !== s.move && !(one.firstTouch && !/-[lr]$/.test(m))).map((m) => ({ ...s, m })));
				for (const t of tries) for (const pick of [0, 1, 2]) for (const misses of [0, 1]) {
					open(one, { picks: [], miss: null, misses });
					const name = `${one.id} ${t.m ?? 'left=' + t.k} at ${t.l ?? ''}${t.r ?? ''}`;
					if (one.kind === 'window') { left = t.k; stopHere(); } else { at = { l: t.l, r: t.r }; act(t.m); }
					flush(); out.push([`${name} ask`, low(), wide(), small(), covered()]);
					const picked = current.options.toSorted((a, b) => (a.id < b.id ? -1 : 1))[pick];
					current.choose(picked); flush();
					out.push([`${name} picked ${picked.id}, miss ${misses + 1}`, low(), wide(), small(), covered()]);
				}
				if (one.otherTarget) for (const id of ['best-partner', 'extreme', 'later']) {
					open(one); const s = scan(one).at(-1); at = { l: s.l, r: s.r }; phase = 'done'; paint({ ...at, sum: s.sum, move: 'found' }); solved(); flush(); out.push([one.id + ' why ask', low(), wide(), small(), covered()]);
					current.choose(current.options.find((o) => o.id === id)); flush(); out.push([`${one.id} why ${id}`, low(), wide(), small(), covered()]);
					if (current) { current.choose(current.options.find((o) => !o.right)); out.push([`${one.id} why ${id} follow told`, low(), wide(), small(), covered()]); }
				}
			}
			return out;
		});
		numbers.states = states.length;
		const list = (test) => states.filter(test).map((one) => one.slice(0, 2).join(' '));
		check(gate, `${width}x${height}: all ${states.length} states fit without scrolling`, !list((one) => one[1] > 0 || one[2] > 0).length, list((one) => one[1] > 0 || one[2] > 0));
		check(gate, `${width}x${height}: every target is at least 44x44 in all of them`, !list((one) => one[3]).length, list((one) => one[3]));
		check(gate, `${width}x${height}: the panel covers the board in none of them`, !list((one) => one[4]).length, list((one) => one[4]));
		await page.context().close();
	}));
}

/* ---- G5: turning the phone in the middle of things. */
async function turning() {
	const page = await start(PHONE);
	const turn = async (what, keep) => {
		const before = await page.evaluate(keep);
		await page.setViewportSize(SIDE.viewport);
		await page.waitForTimeout(350);
		const side = await layout(page);
		check('G5', `${what}: nothing is lost on turning`, JSON.stringify(await page.evaluate(keep)) === JSON.stringify(before));
		check('G5', `${what}: board and controls are both visible at 844x390`, side.boardIn && side.controlsIn && !side.overlap && !side.sideways, JSON.stringify(side));
		check('G5', `${what}: targets are at least 44x44 at 844x390`, side.small.length === 0, side.small);
		await page.setViewportSize(PHONE.viewport);
		await page.waitForTimeout(200);
		check('G5', `${what}: nothing is lost on turning back`, JSON.stringify(await page.evaluate(keep)) === JSON.stringify(before));
	};
	const all = () => [document.getElementById('main').innerText.replace(/\s+/g, ' '), window.lesson.log().length, JSON.stringify(window.lesson.made())];
	await turn('first touch', all);
	for (const id of ['#tab-r', '#tab-l']) await page.locator(id).tap();
	await onBoard(page, '34');
	await page.locator('#tab-l').tap(); await page.waitForTimeout(1200);
	await turn('main, one move in', all);
	await page.locator('#tab-r').tap(); await page.waitForTimeout(300); await page.locator('#tab-l').tap(); await waitAsk(page);
	await turn('question open', all);
	await answer(page, false, 'tap'); await page.waitForTimeout(1200);
	await turn('explanation beside the live board', all);
	await page.locator('button.both').tap(); await waitAsk(page);
	await turn('both in question', all);
	await answer(page, false, 'tap'); await page.waitForTimeout(100);
	await turn('second miss, before the guided board', all);
	await ready(page, '.go').then((go) => go.tap()); await page.waitForTimeout(370);
	await turn('guided board', all);
	await page.locator('#tab-r').tap(); await page.waitForTimeout(300); await page.locator('#tab-l').tap(); await page.waitForSelector('.go'); await ready(page, '.go').then((go) => go.tap()); await page.waitForTimeout(370);
	await page.locator('#tab-l').tap(); await page.waitForTimeout(300); await page.locator('#tab-r').tap(); await page.waitForTimeout(300);
	await page.waitForTimeout(370); await page.locator('#no-pair').tap(); await waitAsk(page);
	await turn('no pair question', all);
	await answer(page, true, 'tap');
	await page.locator('#tab-r').tap(); await waitAsk(page);
	await turn('closing question', all);
	await answer(page, true, 'tap'); await ready(page, '.go').then((go) => go.tap()); await page.waitForTimeout(370);
	await page.locator('#edge').tap(); await page.locator('#edge').tap();
	await turn('window edge half way', all);
	await page.waitForTimeout(370); await page.locator('#stop').tap(); await waitAsk(page);
	await turn('window question', all);
	await answer(page, false, 'tap'); await page.waitForTimeout(1200);
	await turn('window explanation', all);
	await page.locator('#edge').tap(); await page.waitForTimeout(370); await page.locator('#stop').tap(); await page.waitForSelector('.go'); await ready(page, '.go').then((go) => go.tap()); await page.waitForTimeout(370);
	await page.locator('#tab-r').tap(); await page.waitForTimeout(1200);
	await turn('transfer, one move in', all);
	await page.locator('#tab-l').tap(); await page.waitForTimeout(300); await page.locator('#tab-l').tap(); await answer(page, true, 'tap'); await ready(page, '.go').then((go) => go.tap()); await page.waitForTimeout(370);
	await page.setViewportSize(SIDE.viewport); await page.waitForTimeout(200);
	check('G5', 'the end screen shows its button at 844x390', await page.evaluate(() => document.querySelector('.end .go').getBoundingClientRect().bottom <= innerHeight));
	check('G5', 'no script errors', page.errors.length === 0, page.errors);
	await page.context().close();
}

/* ---- G6: reduced motion, the text a screen reader is given, and an axe scan. */
async function reading() {
	const page = await start({ ...PHONE, reducedMotion: 'reduce' });
	const scan = async (where) => {
		await page.waitForFunction(() => document.getAnimations().every((one) => one.playState !== 'running'));
		const { violations } = await new AxeBuilder({ page }).analyze();
		check('G6', `axe finds nothing on ${where}`, violations.length === 0, JSON.stringify(violations.map((one) => [one.id, one.nodes.map((node) => node.html.slice(0, 120))])));
	};
	const still = async (where) => {
		const moving = await page.evaluate(() => document.getAnimations().filter((one) => {
			const frames = one.effect.getKeyframes().flatMap((frame) => [frame.translate, frame.scale, frame.transform, frame.left, frame.width]).filter((value) => value !== undefined).map((value) => (['none', '0px', '0px 0px'].includes(value) ? '1' : value));
			return new Set(frames).size > 1 && one.effect.getTiming().duration > 1;
		}).map((one) => one.animationName ?? one.transitionProperty));
		check('G6', `nothing slides on ${where} with reduced motion`, moving.length === 0, moving);
	};
	const heard = async (what, ...parts) => {
		await page.waitForTimeout(60);
		const text = (await page.evaluate(() => window.said.splice(0))).join(' ');
		numbers.transcript = [...(numbers.transcript ?? []), `${what}: ${text}`];
		check('G6', `${what} is announced`, parts.every((part) => text.includes(part)), text);
	};
	check('G6', 'the hint still shows, without moving', await page.locator('.finger').first().evaluate((node) => getComputedStyle(node).opacity === '1' && getComputedStyle(node).animationName === 'none'));
	await scan('the first board');
	await page.locator('#tab-r').tap(); await still('a right move');
	await heard('a right move', 'r moved to 7', '2 plus 7 is 9', '4 under 13');
	await page.locator('#tab-l').tap();
	await heard('finding the pair', 'l moved to 6', '6 plus 7 is 13', 'Pair found');
	await onBoard(page, '34'); await page.waitForTimeout(60);
	await heard('the next board', 'Can two values make 34?', 'Drop only what a sum rules out', '2 plus 26 is 28', '6 under 34');
	await scan('the main board');
	await page.locator('#tab-r').tap(); await waitAsk(page); await still('a wrong move');
	const asked = (await page.locator('#ask').innerText()).replace(/\s+/g, ' ');
	numbers.transcript.push(`focus on the question: ${asked}`);
	check('G6', 'focus moves to the question, and what happened is read first', (await page.locator('#ask').evaluate((node) => node === document.activeElement)) && /^28 was already under 34, and r moved left\. The list is sorted\./.test(asked), asked);
	await scan('a question');
	await page.evaluate(() => (window.said.length = 0));
	await answer(page, false, 'tap');
	await heard('a wrong answer to the question', 'Not that one. The answer is: It stays the same or goes down', '2 + 25 = 27', 'Back to 2 plus 26');
	await scan('an explanation');
	await page.locator('button.both').tap(); await waitAsk(page); await scan('the both in question');
	await answer(page, true, 'tap'); await scan('the both in explanation');
	await page.evaluate(() => (window.said.length = 0));
	await ready(page, '.go').then((go) => go.tap()); await page.waitForTimeout(370);
	await heard('the guided board', 'Can two values make 38?', 'The first move is made for you', "the 3 can't be in the pair", '6 plus 29 is 35');
	await scan('the guided board');
	await page.locator('#tab-l').tap(); await page.waitForTimeout(270); await page.locator('#tab-r').tap(); await page.waitForSelector('.go'); await ready(page, '.go').then((go) => go.tap()); await page.waitForTimeout(370);
	await page.locator('#tab-l').tap(); await page.waitForTimeout(270); await page.locator('#tab-r').tap(); await page.waitForTimeout(270); await page.locator('#tab-r').tap();
	await waitAsk(page); await scan('the closing question');
	await answer(page, true, 'tap'); await ready(page, '.go').then((go) => go.tap()); await page.waitForTimeout(370);
	await heard('the window board', 'Keep at most 2 types of letter', 'Window a b a b c. Counts a 2, b 2, c 1');
	await scan('the window board');
	await page.locator('#edge').tap();
	await heard('dropping a letter', 'Dropped a', 'Window b a b c. Counts b 2, a 1, c 1');
	check('G6', 'the edge reads its window as a slider value', (await page.locator('#edge').getAttribute('aria-valuetext')) === 'Window b a b c. Counts b 2, a 1, c 1');
	await page.waitForTimeout(370); await page.locator('#stop').tap(); await waitAsk(page); await scan('the window question');
	await answer(page, true, 'tap');
	await page.locator('#edge').tap(); await page.locator('#edge').tap(); await page.waitForTimeout(370); await page.locator('#stop').tap(); await page.waitForSelector('.go');
	await heard('the window solved', 'so the loop stops here', 'b, c is 2 types');
	await ready(page, '.go').then((go) => go.tap()); await page.waitForTimeout(370);
	await heard('the transfer board', 'Can two values make 23?', '2 plus 28 is 30', 'Target 23');
	await scan('the transfer board');
	await page.locator('#tab-r').tap();
	await heard('a move on the transfer board', '2 plus 15 is 17. Target 23.');
	await page.waitForTimeout(270); await page.locator('#tab-l').tap(); await page.waitForTimeout(270); await page.locator('#tab-l').tap();
	await answer(page, true, 'tap'); await ready(page, '.go').then((go) => go.tap()); await page.waitForTimeout(370);
	await heard('the end', 'The idea that slipped');
	await scan('the end screen');
	check('G6', 'no script errors', page.errors.length === 0, page.errors);
	await page.context().close();
}

/* ---- G7, and the numbers from section 4. A perfect run by keyboard. */
async function perfectRun() {
	const page = await start(DESK);
	/** What the eye reads. Text only a screen reader gets is left out. */
	const words = async (where = page) => {
		const text = await where.evaluate(() => {
			const hidden = [...document.querySelectorAll('.hidden-text')];
			hidden.forEach((node) => (node.hidden = true));
			const shown = document.querySelector('.app').innerText;
			hidden.forEach((node) => (node.hidden = false));
			return shown;
		});
		return { words: (text.match(/[A-Za-z][A-Za-z']*/g) ?? []).length, numbers: (text.match(/\d+/g) ?? []).length };
	};
	numbers.wordsFirstBoardDesktop = await words();
	const waits = {};
	/** Milliseconds in the page from a key press to the thing it leads to, when nobody skips ahead. */
	const until = async (name, key, selector, where = page) => {
		waits[name] = await where.evaluate(([key, selector]) => new Promise((done) => {
			const from = performance.now();
			new MutationObserver((_, watch) => { if (document.querySelector(selector)) { watch.disconnect(); done(Math.round(performance.now() - from)); } }).observe(document.getElementById('main'), { childList: true, subtree: true });
			document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
		}), [key, selector]);
	};
	await page.keyboard.press('ArrowLeft');
	await until('first board to the next one', 'ArrowRight', '#no-pair');
	numbers.wordsMainBoardDesktop = await words();
	// Two moves back to back: the second must not wait for the first to finish moving.
	await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowLeft');
	check('G1', 'moves never wait for the animation', (await made(page)).picks.join() === 'l,r', JSON.stringify(await made(page)));
	await until('pair found to the closing question', 'ArrowLeft', 'button.tile');
	await page.evaluate(() => { open(DATA.lesson[1]); act('move-l'); act('move-r'); act('move-r'); });
	await page.keyboard.press('Enter');
	check('G1', 'a key skips the wait before a question, and answers nothing', (await page.locator('button.tile').count()) === 3);
	await page.evaluate(() => { log.pop(); });
	await answer(page, true);
	await page.keyboard.press('Enter');
	for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
	await until('window solved to its reason', 's', '.go');
	await page.keyboard.press('Enter');
	for (const key of ['ArrowLeft', 'ArrowRight']) await page.keyboard.press(key);
	await until('transfer solved to the closing question', 'ArrowRight', 'button.tile');
	await answer(page, true);
	await page.keyboard.press('Enter');
	const entries = await log(page);
	// Moves on the pointer boards, one stop on the window, two closing questions.
	numbers.decisions = entries.reduce((sum, one) => sum + one.pickedId.split(',').length, 0);
	numbers.deadTaps = 3;
	numbers.waits = waits;
	check('G1', 'a run with no miss says nothing slipped', (await page.locator('.end .eyebrow').innerText()) === 'Nothing slipped');
	check('G1', 'and counts every question once', (await page.locator('.end dd').first().innerText()) === `${entries.length} of ${entries.length}`, await page.locator('.end dd').first().innerText());
	const shape = entries.every((entry) => ['id', 'at', 'day', 'deckId', 'questionId', 'pickedId'].every((name) => typeof entry[name] === 'string') && typeof entry.correct === 'boolean' && /^\d{4}-\d\d-\d\d$/.test(entry.day));
	check('G7', 'the log holds entries in the shape of an Attempt', shape && new Set(entries.map((entry) => entry.id)).size === entries.length);
	const stored = await page.evaluate(async () => [localStorage.length, sessionStorage.length, document.cookie, (await indexedDB.databases()).length]);
	check('G7', 'nothing is stored in the browser', JSON.stringify(stored) === '[0,0,"",0]', JSON.stringify(stored));
	check('G7', 'the page makes no request but its own', page.requests.filter((one) => !one.startsWith('data:')).length === 1, page.requests);
	// The end screen is read from the log alone.
	const again = await page.evaluate(() => window.lesson.readLog(JSON.parse(JSON.stringify(window.lesson.log()))));
	check('G7', 'the end screen can be worked out from a copy of the log', again.firstTry === entries.length && again.open.length === 0);
	await page.context().close();

	const phone = await start(PHONE);
	numbers.wordsFirstBoardPhone = await words(phone);
	for (const id of ['#tab-r', '#tab-l']) await phone.locator(id).tap();
	await onBoard(phone, '34');
	numbers.wordsMainBoardPhone = await words(phone);
	await until('wrong move to its question', 'ArrowLeft', 'button.tile', phone);
	await answer(phone, true, 'tap');
	await phone.locator('#tab-l').tap();
	check('G1', 'the repair can start before the board finishes going back', (await made(phone)).l === 1 && (await made(phone)).misses === 1, JSON.stringify(await made(phone)));
	await phone.context().close();
}

const only = arg('--only');
const suites = { wrongChoices, secondMiss, keyboard, onePress, touch, everyState, turning, reading, perfectRun };
await Promise.all(Object.entries(suites).filter(([name]) => !only || only === name).map(async ([name, run]) => {
	try { await run(); } catch (error) { check('RUN', `${name} ran to its end`, false, error.stack.split('\n').slice(0, 6).join('\n')); }
}));
await browser.close();

const gates = [...new Set(results.map((one) => one.gate))].sort();
for (const gate of gates) {
	const mine = results.filter((one) => one.gate === gate);
	console.log(`${gate}: ${mine.filter((one) => one.pass).length} of ${mine.length} checks passed`);
	for (const one of mine.filter((each) => !each.pass)) console.log(`  FAILED ${one.what}\n    ${one.detail}`);
}
console.log(JSON.stringify(numbers, null, 2));
process.exitCode = results.every((one) => one.pass) ? 0 : 1;
