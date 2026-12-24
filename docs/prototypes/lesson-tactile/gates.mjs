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
	window.lesson.paths().forEach((path) => add(path.question));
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
/** Answers by number key, or by tapping the tile. */
async function answer(page, right, how = 'key') {
	const list = await options(page);
	const at = list.findIndex((one) => one.right === right);
	if (how === 'key') await page.keyboard.press(String(at + 1));
	else await page.locator('button.tile').nth(at)[how]();
	await page.waitForFunction(() => !document.querySelector('button.tile') || document.querySelector('#ask .fact')?.textContent.startsWith('!You picked') || document.querySelector('#ask .fact')?.textContent.startsWith('You picked'));
}
const log = (page) => page.evaluate(() => window.lesson.log());
const target = (page) => page.locator('#goal').innerText();
const onBoard = (page, text) => page.waitForFunction((want) => document.getElementById('goal')?.textContent.includes(want), text);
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
				await page.keyboard.press(KEY[wrong]);
				const list = await options(page);
				stems.push(await stem(page));
				const known = list.find((one) => one.right).text;
				// All text on screen except the options themselves.
				const elsewhere = await page.evaluate(() => {
					const copy = document.querySelector('.app').cloneNode(true);
					copy.querySelectorAll('.tile, .hidden-text, .keys, .cells').forEach((node) => node.remove());
					return copy.textContent;
				});
				check('G1', `${label}: after ${wrong}, the answer "${known}" is not on screen outside the options`, wrong === 'move-both' ? !elsewhere.includes(`+ ${known}`) && !elsewhere.includes(`${known} +`) : !elsewhere.includes(known), elsewhere);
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
	await page.click('.go');
	await play(['move-r', 'move-l', 'move-r'], 'main');
	await answer(page, true);
	await page.click('.go');
	await page.keyboard.press('End');
	await page.keyboard.press('ArrowLeft');
	await page.keyboard.press('Enter');
	await page.click('.go');
	await play(['move-l', 'move-r', 'move-l'], 'transfer');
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
	await onBoard(page, '26');
	await press('ArrowLeft', 'main');
	await press('ArrowRight', 'main');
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
	await press('Enter', 'window, stopped too early on purpose');
	await answer(page, true);
	await press('ArrowRight', 'window');
	await press('ArrowRight', 'window');
	await press('Enter', 'window, stop');
	await page.waitForSelector('.go');
	await press('Enter', 'next board');
	for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowRight']) await press(key, 'transfer');
	await answer(page, true);
	await press('Enter', 'end');
	check('G3', 'the end screen opens with focus on the next step', (await page.locator('.end .go').evaluate((node) => node === document.activeElement)));
	check('G6', 'the end screen names the idea that slipped', (await page.locator('.end .eyebrow').innerText()) === 'The idea that slipped');
	const slip = await page.locator('.end h2').innerText();
	check('G6', 'and it is one of the ideas missed in this run', /One miss|Why a dropped|Which way|When a type/.test(slip), slip);
	await press('Enter', 'practice board');
	check('G3', 'Enter starts the practice board', /Make 24|types of letter/.test(await target(page)), await target(page));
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
	await onBoard(second, '26');
	await tap('button.both'); await right();
	await tap('#no-pair'); await right();
	await tap('#tab-r'); await tap('#tab-l'); await tap('#tab-r'); await right(); await tap('.go');
	await reach('#edge');
	for (let i = 0; i < 3; i++) await second.keyboard.press('ArrowRight');
	await tap('#stop'); await second.waitForSelector('.go'); await tap('.go');
	await tap('#tab-l'); await tap('#tab-r'); await tap('#tab-l'); await right(); await tap('.go');
	check('G3', 'Tab and Enter alone reach the end screen', (await second.locator('.end').count()) === 1);
	await second.context().close();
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
		const before = [(await log(page)).length, await page.locator('.sum, .count').innerText()];
		await run();
		const after = [(await log(page)).length, await page.locator('.sum, .count').innerText()];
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
	check('G4', 'a drag to the next cell is the answer', (await log(page)).at(-1)?.pickedId === 'move-r' && (await log(page)).length === 1, JSON.stringify(await log(page)));
	await drag('#tab-l', step * 2.2);
	check('G4', 'a long swipe still moves one cell', (await log(page)).length === 2 && (await log(page)).at(-1).pickedId === 'move-l');

	await onBoard(page, '26');
	await fits('main board');
	const twice = await center('#tab-r');
	for (let i = 0; i < 2; i++) { await send('touchStart', [twice]); await send('touchEnd', []); await page.waitForTimeout(40); }
	check('G4', 'a double tap is one move', (await log(page)).length === 3, (await log(page)).length);
	await page.waitForTimeout(300);
	for (const [name, tap] of [['l in', '#tab-r'], ['both in', 'button.both'], ['no pair', '#no-pair']]) {
		await page.locator(tap).tap();
		await waitAsk(page);
		await fits(`question after a wrong ${name === 'l in' ? 'r in' : name}`);
		await answer(page, name !== 'both in', 'tap');
		await page.waitForTimeout(1150);
		await fits(`explanation after a wrong ${name === 'l in' ? 'r in' : name}`);
	}
	await drag('#tab-l', await pitch());
	await page.waitForTimeout(120);
	await drag('#tab-r', -(await pitch()));
	await waitAsk(page);
	await fits('closing question');
	await answer(page, false, 'tap');
	await waitAsk(page);
	await fits('follow-up to the closing question');
	await answer(page, true, 'tap');
	await page.locator('.go').tap();
	await answer(page, true, 'tap');
	await fits('closing answer');
	await page.locator('.go').tap();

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
	check('G4', 'letting go of the edge is the answer', (await log(page)).at(-1).pickedId === 'left=4', JSON.stringify((await log(page)).at(-1)));
	await waitAsk(page);
	await fits('question after dropping too much');
	await answer(page, true, 'tap');
	await page.locator('.cell').nth(1).tap();
	check('G4', 'a tap on a letter moves the edge there, from the start again', (await page.locator('#edge').getAttribute('aria-valuenow')) === '1');
	await page.locator('#edge').tap();
	check('G4', 'a tap on the edge drops one letter', (await page.locator('#edge').getAttribute('aria-valuenow')) === '2');
	await drag('#edge', cell);
	await page.waitForSelector('.go');
	check('G4', 'a drag to the right place ends the board', (await log(page)).at(-1).pickedId === 'left=3' && (await log(page)).at(-1).correct);
	await fits('window solved');
	await page.locator('.go').tap();
	await fits('transfer');
	check('G4', 'the transfer board has no scale and no over or under', (await page.locator('.scale').count()) === 0 && !/\bover\b|\bunder\b/.test(await page.locator('#stage').innerText()));
	for (const tap of ['#tab-l', '#tab-r', '#tab-l']) { await page.locator(tap).tap(); await page.waitForTimeout(60); }
	await answer(page, true, 'tap');
	await page.locator('.go').tap();
	const end = await page.evaluate(() => { const go = document.querySelector('.end .go').getBoundingClientRect(); return go.bottom <= innerHeight && scrollY === 0; });
	check('G4', 'the end screen shows its idea and its button without scrolling', end);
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
			const all = [...DATA.lesson, ...DATA.practice.pointers, ...DATA.practice.window, DATA.longer];
			for (const one of all) {
			  open(one); out.push([one.id + ' rest', low(), wide(), small(), covered()]);
			  const tries = one.kind === 'window' ? [...one.letters].map((_, k) => k).filter((k) => k !== loopStop(one)).map((k) => ({ k })) : scan(one).filter((s) => s.move !== 'found').flatMap((s, i) => ['move-l', 'move-r', 'move-both', 'give-up'].filter((m) => m !== s.move && !(one.firstTouch && !/-[lr]$/.test(m))).map((m) => ({ ...s, m, i })));
			  for (const t of tries) for (const right of [true, false]) {
			    open(one);
			    if (one.kind === 'window') { left = t.k; stopHere(); } else { at = { l: t.l, r: t.r }; step = t.i + 1; act(t.m); }
			    flush(); out.push([`${one.id} ${t.m ?? 'left=' + t.k} ask`, low(), wide(), small(), covered()]);
			    const c = current; c.choose(c.options.find((o) => o.right === right)); flush();
			    out.push([`${one.id} ${t.m ?? 'left=' + t.k} ${t.l ?? ''}${t.r ?? ''} told ${right}`, low(), wide(), small(), covered()]);
			  }
			  if (one.why) for (const id of ['best-partner', 'used-up', 'extreme']) {
			    open(one); const s = scan(one).at(-1); at = { l: s.l, r: s.r }; phase = 'done'; step = 4; solved(); flush(); out.push([one.id + ' why ask', low(), wide(), small(), covered()]);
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
	const all = () => [document.getElementById('main').innerText.replace(/\s+/g, ' '), window.lesson.log().length, document.querySelector('#edge')?.getAttribute('aria-valuenow')];
	await turn('first touch', all);
	for (const id of ['#tab-r', '#tab-l']) await page.locator(id).tap();
	await onBoard(page, '26');
	await page.locator('#tab-r').tap(); await page.waitForTimeout(1200);
	await turn('main, one move in', all);
	await page.locator('#tab-l').tap(); await page.waitForTimeout(300); await page.locator('#tab-l').tap(); await waitAsk(page);
	await turn('question open', all);
	await answer(page, false, 'tap'); await page.waitForTimeout(1200);
	await turn('explanation beside the live board', all);
	await page.locator('button.both').tap(); await waitAsk(page);
	await turn('both in question', all);
	await answer(page, false, 'tap'); await page.waitForTimeout(100);
	await turn('both in explanation', all);
	await page.locator('#no-pair').tap(); await waitAsk(page);
	await turn('no pair question', all);
	await answer(page, true, 'tap');
	await page.locator('#tab-r').tap(); await waitAsk(page);
	await turn('closing question', all);
	await answer(page, true, 'tap'); await page.locator('.go').tap();
	await page.locator('#edge').tap(); await page.locator('#edge').tap();
	await turn('window edge half way', all);
	await page.locator('#stop').tap(); await waitAsk(page);
	await turn('window question', all);
	await answer(page, false, 'tap'); await page.waitForTimeout(1200);
	await turn('window explanation', all);
	await page.locator('#edge').tap(); await page.locator('#stop').tap(); await page.waitForSelector('.go'); await page.locator('.go').tap();
	await page.locator('#tab-l').tap(); await page.waitForTimeout(1200);
	await turn('transfer, one move in', all);
	await page.locator('#tab-r').tap(); await page.locator('#tab-l').tap(); await answer(page, true, 'tap'); await page.locator('.go').tap();
	await page.setViewportSize(SIDE.viewport); await page.waitForTimeout(200);
	check('G5', 'the end screen shows its button at 844x390', await page.evaluate(() => document.querySelector('.end .go').getBoundingClientRect().bottom <= innerHeight));
	check('G5', 'no script errors', page.errors.length === 0, page.errors);
	await page.context().close();
}

/* ---- G6: reduced motion, the text a screen reader is given, and an axe scan. */
async function reading() {
	const page = await start({ ...PHONE, reducedMotion: 'reduce' });
	const scan = async (where) => {
		const { violations } = await new AxeBuilder({ page }).analyze();
		check('G6', `axe finds nothing on ${where}`, violations.length === 0, JSON.stringify(violations.map((one) => [one.id, one.nodes.map((node) => node.html.slice(0, 120))])));
	};
	const still = async (where) => {
		const moving = await page.evaluate(() => document.getAnimations().filter((one) => {
			const frames = one.effect.getKeyframes().flatMap((frame) => [frame.translate, frame.scale, frame.transform, frame.left, frame.width]).filter((value) => value !== undefined).map((value) => (value === 'none' ? '1' : value));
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
	await onBoard(page, '26'); await page.waitForTimeout(60);
	await heard('the next board', 'Make 26', "Drop a value only when it can't be in the pair", '3 plus 28 is 31', '5 over 26');
	await scan('the main board');
	await page.locator('#tab-l').tap(); await waitAsk(page); await still('a wrong move');
	const asked = (await page.locator('#ask').innerText()).replace(/\s+/g, ' ');
	numbers.transcript.push(`focus on the question: ${asked}`);
	check('G6', 'focus moves to the question, and what happened is read first', (await page.locator('#ask').evaluate((node) => node === document.activeElement)) && /^31 was already over 26, and l moved right\. The list is sorted\./.test(asked), asked);
	await scan('a question');
	await page.evaluate(() => (window.said.length = 0));
	await answer(page, false, 'tap');
	await heard('a wrong answer to the question', 'Not that one. The answer is: It stays the same or goes up', '8 + 28 = 36', 'Back to 3 plus 28');
	await scan('an explanation');
	await page.locator('button.both').tap(); await waitAsk(page); await scan('the both in question');
	await answer(page, true, 'tap'); await scan('the both in explanation');
	await page.locator('#tab-r').tap(); await page.waitForTimeout(270); await page.locator('#tab-l').tap(); await page.waitForTimeout(270); await page.locator('#tab-r').tap();
	await waitAsk(page); await scan('the closing question');
	await answer(page, true, 'tap'); await page.locator('.go').tap(); await page.waitForTimeout(60);
	await heard('the window board', 'Keep at most 2 types of letter', 'Window: a b a b c');
	await scan('the window board');
	await page.locator('#edge').tap();
	await heard('dropping a letter', 'Dropped a', 'Window: b a b c');
	check('G6', 'the edge reads its window as a slider value', (await page.locator('#edge').getAttribute('aria-valuetext')) === 'Window: b a b c');
	await page.locator('#stop').tap(); await waitAsk(page); await scan('the window question');
	await answer(page, true, 'tap');
	await page.locator('#edge').tap(); await page.locator('#edge').tap(); await page.locator('#stop').tap(); await page.waitForSelector('.go');
	await heard('the window solved', 'The loop stops here', 'b, c is 2 types');
	await page.locator('.go').tap(); await page.waitForTimeout(60);
	await heard('the transfer board', 'Make 38', '4 plus 29 is 33', 'Target 38');
	await scan('the transfer board');
	await page.locator('#tab-l').tap();
	await heard('a move on the transfer board', '12 plus 29 is 41. Target 38.');
	await page.waitForTimeout(270); await page.locator('#tab-r').tap(); await page.waitForTimeout(270); await page.locator('#tab-l').tap();
	await answer(page, true, 'tap'); await page.locator('.go').tap(); await page.waitForTimeout(60);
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
	await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowRight');
	check('G1', 'moves never wait for the animation', (await log(page)).length === 4, (await log(page)).length);
	await until('pair found to the closing question', 'ArrowLeft', 'button.tile');
	await answer(page, true);
	await page.keyboard.press('Enter');
	for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
	await until('window solved to its reason', 'Enter', '.go');
	await page.keyboard.press('Enter');
	for (const key of ['ArrowRight', 'ArrowLeft']) await page.keyboard.press(key);
	await until('transfer solved to the closing question', 'ArrowRight', 'button.tile');
	await answer(page, true);
	await page.keyboard.press('Enter');
	const entries = await log(page);
	numbers.decisions = entries.length;
	numbers.deadTaps = 3;
	numbers.waits = waits;
	check('G1', 'a run with no miss says nothing slipped', (await page.locator('.end .eyebrow').innerText()) === 'Nothing slipped');
	check('G1', 'and counts every decision once', (await page.locator('.end dd').first().innerText()) === `${entries.length} of ${entries.length}`, await page.locator('.end dd').first().innerText());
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
	await onBoard(phone, '26');
	numbers.wordsMainBoardPhone = await words(phone);
	await until('wrong move to its question', 'ArrowRight', 'button.tile', phone);
	await answer(phone, true, 'tap');
	const before = (await log(phone)).length;
	await phone.locator('#tab-r').tap();
	check('G1', 'the repair can start before the board finishes going back', (await log(phone)).length === before + 1 && (await log(phone)).at(-1).correct);
	await phone.context().close();
}

const only = arg('--only');
const suites = { wrongChoices, keyboard, touch, everyState, turning, reading, perfectRun };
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
