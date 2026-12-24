// Plays the prototype in headless Chrome and checks the gates of the scoring guide
// (docs/research/lesson-interaction-study.md, section 4). content.py covers most of G2.
// Run from the repo root:  node docs/prototypes/lesson-map/checks/gates.mjs [url]
import { chromium } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const URL_ = process.argv[2] ?? new URL('../index.html', import.meta.url).href;
const PHONE = { width: 390, height: 844 }, SIDE = { width: 844, height: 390 }, DESK = { width: 1440, height: 900 };
const results = [];
const check = (gate, ok, what) => results.push({ gate, ok: Boolean(ok), what });

const browser = await chromium.launch({ channel: 'chrome' });
async function open(viewport, { touch = viewport !== DESK, reduced = false, guarded = false } = {}) {
	const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, reducedMotion: reduced ? 'reduce' : 'no-preference' });
	const page = await context.newPage();
	page.on('pageerror', (e) => check('page', false, `error: ${e.message}`));
	page.on('console', (m) => m.type() === 'error' && check('page', false, `console: ${m.text()}`));
	page.on('request', (r) => r.url() !== URL_ && !r.url().startsWith('data:') && check('page', false, `request to ${r.url()}`));
	await page.goto(URL_);
	if (!guarded) await page.evaluate(() => { guard = 0; }); // the double-tap guard has its own part below
	page.press_ = (sel) => (touch ? page.tap(sel) : page.click(sel));
	return page;
}
const text = (page, sel) => page.locator(sel).innerText();
const boardLabel = (page) => page.getAttribute('.board', 'aria-label');
/** Waits for transitions to end. The looping pulse on a changed skill is not waited for. */
const settle = (page) => page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished.catch(() => {}))));

/** Sizes, overlap and overflow on the screen as it is now. */
async function layout(page, where) {
	const r = await page.evaluate(() => {
		const scope = document.querySelector('dialog[open]') ?? document.querySelector('.screen:not([hidden])');
		const small = [...scope.querySelectorAll('button')].filter((b) => b.offsetParent).map((b) => [b.innerText || b.getAttribute('aria-label'), b.getBoundingClientRect()]).filter(([, b]) => b.width < 44 || b.height < 44).map(([t, b]) => `${t} ${Math.round(b.width)}x${Math.round(b.height)}`);
		const board = document.querySelector('.board'), ask = document.querySelector('#ask');
		const a = board?.offsetParent && board.getBoundingClientRect(), b = ask?.offsetParent && ask.getBoundingClientRect();
		const covered = a && b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
		return { small, covered: Boolean(covered), wide: document.documentElement.scrollWidth > innerWidth };
	});
	check('G4', r.small.length === 0, `${where}: targets under 44 px: ${r.small}`);
	check('G4', !r.covered, `${where}: the question covers the board`);
	check('G4', !r.wide, `${where}: the page scrolls sideways`);
}

/* ---------- G1: each wrong move opens its own question, and nothing shows the answer first ---------- */
const STEPS = [['l', ['r', 'both', 'stop']], ['l', ['r', 'both', 'stop']], ['r', ['l', 'both', 'stop']]];
const parts = [];
const part = (run) => parts.push(run());
for (const viewport of [PHONE, SIDE, DESK]) part(async () => {
	const name = `${viewport.width}x${viewport.height}`;
	const page = await open(viewport);
	for (let step = 0; step < 3; step++) {
		const prompts = [];
		for (const wrong of STEPS[step][1]) {
			await page.goto(URL_);
			await page.evaluate(() => { guard = 0; });
			await page.press_('#go');
			for (let i = 0; i < step; i++) await page.press_(`[data-pick=${STEPS[i][0]}]`);
			const before = await boardLabel(page);
			await page.press_(`[data-pick=${wrong}]`);
			const where = `${name}, move ${step + 1}, wrong pick ${wrong}`;
			prompts.push(await text(page, '#asked'));
			check('G1', (await page.locator('.explain').count()) === 0, `${where}: an explanation came before the answer`);
			check('G1', (await page.locator('.option.right').count()) === 0, `${where}: the right answer is marked before the answer`);
			check('G1', wrong === 'stop' || (await text(page, '.sum')).includes('?'), `${where}: the new sum is not covered`);
			check('G1', wrong === 'stop' || (await boardLabel(page)) !== before, `${where}: the board did not carry the move out`);
			await settle(page);
			await layout(page, `${where}, question open`);
			await page.locator('.follow [data-option]').first().click();
			check('G1', (await page.locator('.explain').count()) === 1, `${where}: no explanation after the answer`);
			await layout(page, `${where}, explained`);
			const [, sum, words] = (await text(page, '.sum')).match(/= (\d+)\s+(.+)/) ?? [];
			check('G2', { stop: 'You stopped the scan here.' }[wrong] === words || (Number(sum) === 40 ? words === 'Equal to 40, by luck.' : words === `Too ${Number(sum) > 40 ? 'large' : 'small'} for 40.`), `${where}: the label says "${words}" for a sum of ${sum}`);
			check('G5', viewport !== SIDE || await page.evaluate(() => { const a = document.querySelector('#ask'); return a.scrollHeight <= a.clientHeight + 1; }), `${where}: the explanation does not fit beside the board`);
			check('G1', (await page.locator('.cells .pair').count()) === 0 && !(await text(page, '#stage')).includes('Pair found'), `${where}: a wrong move is marked as a match`);
			const last = await page.evaluate(() => log.at(-1));
			const picks = [...STEPS.slice(0, step).map(([right]) => right), wrong].join();
			check('G1', last.questionId === 'scan-a' && last.correct === false && last.pickedId === picks && typeof last.followUp.correct === 'boolean', `${where}: logged as ${JSON.stringify(last)}`);
			await page.press_('#on');
			check('G1', (await boardLabel(page)) === before, `${where}: the board did not return to the state before the mistake`);
			check('G1', await page.locator(`[data-pick=${wrong}]`).isDisabled(), `${where}: the same wrong move is offered again`);
			for (const [right] of STEPS.slice(step)) await page.press_(`[data-pick=${right}]`);
			check('G1', await page.evaluate(() => log.filter((a) => a.questionId === 'scan-a').length === 1), `${where}: one board wrote more than one attempt`);
			check('G1', (await text(page, '#prompt')).includes('Why is that safe?'), `${where}: the board cannot be finished after the mistake`);
		}
		check('G1', new Set(prompts).size === 3, `${name}, move ${step + 1}: two wrong moves open the same question`);
	}
	await page.context().close();
});

/* G1 for every question that can be played: open each wrong option once. */
for (const third of [0, 1, 2]) part(async () => {
	const page = await open(PHONE);
	const all = await page.evaluate(() => Core.SETS.filter((s) => !s.outside).flatMap((s) => s.questions.flatMap((id, i) => Object.entries(Q[id].followUps).map(([pick, f]) => ({ set: s.id, i, id, pick, type: Q[id].type, right: f.options.find((o) => o.id === f.correct).text, correct: f.correct })))));
	for (const c of all.filter((_, i) => i % 3 === third)) {
		await page.evaluate(({ set, i, id, pick }) => { begin({ set, type: 'look' }); sitting.i = i; ask(); if (Q[id].type === 'board') { sitting.move = pick.split(',').length - 1; drawMove(Q[id]); } }, c);
		await page.locator({ board: `[data-pick="${c.pick.split(',').at(-1)}"]`, clues: `[data-phrase="${c.pick}"]` }[c.type] ?? `[data-option="${c.pick}"]`).click();
		const seen = await page.evaluate(() => document.querySelector('#lesson').innerText.replace(/\s+/g, ' '));
		const right = c.right.replace(/`/g, '');
		// "Only the pairs that use 2" is not inside "Only the pairs that use 26", so digits must end where the text ends.
		const times = seen.split(new RegExp(`(?<!\\d)${right.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\d)`)).length - 1;
		check('G1', times === 1, `${c.id}, ${c.pick}: the right answer "${right}" is on screen ${times} times`);
		check('G1', (await page.locator('.explain, .option.right').count()) === 0, `${c.id}, ${c.pick}: explained too early`);
		await layout(page, `${c.id}, ${c.pick}`);
	}
	results.exhaustive = all.length;
	await page.context().close();
});

/* ---------- G4: the whole loop by touch on a phone, and the measures ---------- */
const measures = {};
async function loop(page, { slip = true, look = async () => {} } = {}) {
	const p = page.press_;
	const at = async (name) => { await settle(page); await look(name); };
	await at('map before');
	await p('#go'); await at('board');
	await p('[data-pick=l]'); await p('[data-pick=l]');
	if (slip) { await p('[data-pick=l]'); await at('follow-up'); await p('[data-option=up]'); await at('explained'); await p('#on'); }
	await p('[data-pick=r]'); await at('why');
	await p('[data-option=bound]'); await at('why, explained'); await p('#on'); await at('clues');
	for (const id of ['p1', 'p3', 'p4']) await p(`[data-phrase=${id}]`);
	await at('plan');
	await p('[data-option=ends]'); await at('plan, explained'); await p('#on'); await at('cost');
	await p('[data-option=ends]'); await p('#on'); await at('end');
}
part(async () => {
	const page = await open(PHONE);
	await loop(page, { look: (name) => layout(page, `loop, ${name}`) });
	check('G4', (await text(page, '#end')).includes('Which way a move changes the sum'), 'the end screen does not name the idea');
	check('G4', /4 of 5[\s\S]*right first try[\s\S]*1[\s\S]*fixed after a question/.test(await text(page, '#end')), 'the end screen does not separate right first try from fixed');
	measures.lessonWithOneMiss = await page.evaluate(() => ({ decisions: meter.decisions, tapsThatOnlyMoveOn: meter.moveOn }));
	await page.press_('#to-map');
	await settle(page);
	await layout(page, 'map after the lesson');
	const changed = await text(page, '#map');
	check('G4', changed.includes('What changed') && changed.includes('Was ready, now slipped') && changed.includes('Second look: which way a move changes the sum'), 'the map does not say what changed');
	await page.press_('#go');
	const again = await page.evaluate(() => Core.BOARDS[question().input]);
	check('G4', again.list.join() !== '6,9,16,19,24,27', 'the second look repeats the list');
	check('G4', again.list.join() === '6,11,16,25,27,28', 'the second look is not on a spare list');
	for (const id of ['l', 'r', 'r']) await page.press_(`[data-pick=${id}]`);
	await layout(page, 'second look, right');
	await page.press_('#on');
	check('G4', (await text(page, '#map')).includes('On your own: choose which end moves'), 'the transfer list is not the next step');
	await page.press_('#go');
	check('G4', (await text(page, '#lesson')).includes('add up to 21') && !/too (large|small)/i.test(await text(page, '#lesson')), 'the transfer board gives help');
	for (const id of ['r', 'r', 'l']) await page.press_(`[data-pick=${id}]`);
	await page.press_('[data-option=bound]');
	check('G4', (await text(page, '#end')).includes('You did it with no help'), 'the transfer did not end');
	await page.press_('#to-map');
	check('G4', /Choose which end moves\s*Was in progress, now solid/.test(await text(page, '#map')), 'the skill is not solid after the transfer');
	measures.wholeLoop = await page.evaluate(() => ({ decisions: meter.decisions, tapsThatOnlyMoveOn: meter.moveOn }));
	measures.wordsBeforeFirstDecisionPhone = await page.evaluate(() => meter.words);

	/* G7: only the attempt list, in the app's own shape, and nothing kept. */
	const state = await page.evaluate(async () => ({ log, local: { ...localStorage }, session: { ...sessionStorage }, cookie: document.cookie, dbs: (await indexedDB.databases()).length }));
	const allowed = new Set(['id', 'at', 'day', 'deckId', 'questionId', 'pickedId', 'correct', 'followUp']);
	check('G7', state.log.every((a) => Object.keys(a).every((k) => allowed.has(k))), 'an attempt has a field the app does not have');
	check('G7', !state.cookie && !state.dbs && !Object.keys(state.local).length && !Object.keys(state.session).length, 'something was stored');
	check('G7', await page.evaluate(() => JSON.stringify(Core.derive(log)) === JSON.stringify(Core.derive([...log].reverse()))), 'the played list gives another map when reversed');
	check('G7', await page.evaluate(() => !/schedule|mastery|solid/i.test(JSON.stringify(log))), 'the list holds a schedule or a mastery value');
	await page.context().close();
});

/* No mistakes, no pauses: nothing makes the learner wait. */
part(async () => {
	const page = await open(PHONE);
	const ms = await page.evaluate(() => {
		const press = (sel) => document.querySelector(sel).click();
		const start = performance.now();
		for (const sel of ['#go', '[data-pick=l]', '[data-pick=l]', '[data-pick=r]', '[data-option=bound]', '#on', '[data-phrase=p1]', '[data-phrase=p3]', '[data-phrase=p4]', '[data-option=ends]', '#on', '[data-option=ends]', '#on']) press(sel);
		return performance.now() - start;
	});
	check('page', (await text(page, '#end')).includes('Nothing slipped'), 'the lesson needs a pause between answers');
	measures.lessonWithNoMisses = await page.evaluate(() => ({ decisions: meter.decisions, tapsThatOnlyMoveOn: meter.moveOn }));
	measures.forcedAnimationMs = 0;
	measures.wholeLessonWithNoPausesMs = Math.round(ms);
	await page.press_('#to-map');
	const map = await text(page, '#map');
	check('page', map.includes('On your own: choose which end moves') && !map.includes('Start, 5 questions'), 'after a perfect lesson the map reopens the same questions');
	await page.context().close();
});

/* ---------- the scoring guide's rules for one board, and leaving halfway ---------- */
part(async () => {
	const page = await open(PHONE);
	const p = page.press_;
	const wrong = async (pick) => { await p(`[data-pick=${pick}]`); await page.locator('.follow [data-option]').first().click(); };
	await p('#go');
	await wrong('r'); await p('#on'); await p('[data-pick=l]');
	const before = await boardLabel(page);
	await wrong('stop');
	check('G1', (await text(page, '#on')) === 'Try a guided board first', 'a second miss on one board does not open a guided board');
	await p('#on');
	check('G1', (await text(page, '#lesson')).includes('Guided board') && (await page.locator('.guide li').count()) === 2, 'the guided board does not show its first two moves');
	await layout(page, 'guided board');
	const list = await page.evaluate(() => Core.BOARDS[question().input].list.join());
	await page.setViewportSize(SIDE);
	check('G5', await page.evaluate(() => [...document.querySelectorAll('.board, [data-pick]')].every((e) => { const b = e.getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight; })), 'guided board: the board and its moves are not both in view sideways');
	await page.setViewportSize(PHONE);
	check('G1', ['14,15,17,20,22,23', '6,11,16,25,27,28', '3,6,13,18,25,29'].includes(list), `the guided board uses ${list}`);
	await p(`[data-pick=${await page.evaluate(() => question().right[0])}]`); await p('#on');
	check('G1', (await boardLabel(page)) === before, 'the first board does not come back after the guided board');
	await p('[data-pick=l]'); await p('[data-pick=r]');
	check('G1', await page.evaluate(() => { const mine = log.filter((a) => a.questionId === 'scan-a'); return mine.length === 1 && mine[0].pickedId === 'r'; }), 'the first wrong move is not the one that is logged');
	await p('#leave');
	const map = await text(page, '#map');
	check('G1', map.includes('Carry on with the lesson') && map.includes('Slipped'), 'leaving halfway loses the miss or the place');
	await p('#go');
	check('G1', (await text(page, '#prompt')).includes('Why is that safe?'), 'carrying on does not open the next question');
	await page.context().close();
});

/* ---------- double taps, and leaving with a question open ---------- */
part(async () => {
	const page = await open(PHONE, { guarded: true });
	const wait = () => page.waitForTimeout(320);
	const twice = async (sel) => {
		const { x, y, width, height } = await page.locator(sel).boundingBox();
		// Both taps are queued at once, so a busy computer cannot pull them apart.
		await Promise.all([0, 1].map(() => page.touchscreen.tap(x + width / 2, y + height / 2)));
		await wait();
	};
	const at = () => page.evaluate(() => [sitting?.i ?? null, sitting?.move ?? null, log.length].join());
	const start = await page.evaluate(() => log.length);
	await twice('#go'); check('G1', (await at()) === `0,0,${start}`, 'a double tap on Start also makes a move');
	await twice('[data-pick=l]'); check('G1', (await at()) === `0,1,${start}`, 'a double tap makes two moves');
	await twice('[data-pick=l]'); check('G1', (await at()) === `0,2,${start}`, 'a double tap makes a second, wrong move');
	await twice('[data-pick=l]'); check('G1', (await page.locator('.explain').count()) === 0, 'a double tap answers the question it opened');
	await twice('.follow [data-key="3"]'); check('G1', (await page.locator('.explain').count()) === 1, 'a double tap skips the explanation');
	await page.tap('#on'); await wait();
	await twice('[data-pick=r]'); check('G1', (await at()) === `1,0,${start + 1}`, 'a double tap on the last move also answers the next question');
	await twice('[data-option=bound]'); await twice('#on');
	await page.tap('[data-phrase=p1]'); await page.tap('[data-phrase=p3]'); // no screen change, so no wait
	await twice('[data-phrase=p4]'); check('G1', (await at()) === `3,0,${start + 3}`, 'a double tap on the last detail also picks a plan');
	await page.context().close();
});
/* The same on the way to another screen, by keyboard and by mouse. */
part(async () => {
	const page = await open(DESK, { guarded: true });
	const wait = () => page.waitForTimeout(320);
	const go = async (set, type) => { await page.evaluate(([id, t]) => { log = Core.sample(HISTORIES.start.entries); seen = log.length; begin({ set: id, type: t }); }, [set, type]); await wait(); };
	const keysFor = async (list) => { for (const key of list) { await page.keyboard.press(key); await wait(); } };
	const twice = async () => { const k = page.keyboard; await Promise.all([k.down('Enter'), k.up('Enter'), k.down('Enter'), k.up('Enter')]); await wait(); }; // two presses, not one held key
	const shownScreen = () => page.evaluate(() => (document.querySelector('dialog[open]') ? 'dialog' : shown.screen));
	await go('cost-1', 'look'); await keysFor(['3']); await twice();
	check('G3', (await shownScreen()) === 'map', 'Enter twice on "Back to the map" skips the map');
	await go('cost-1', 'look'); await keysFor(['3']);
	const { x, y, width, height } = await page.locator('#on').boundingBox();
	await page.mouse.dblclick(x + width / 2, y + height / 2); await wait();
	check('G3', (await shownScreen()) === 'map', 'a double click on "Back to the map" opens something on the map');
	await page.evaluate(() => { log = Core.sample([...HISTORIES.start.entries, ...Core.setById('lesson').questions.slice(0, 4).map((id) => [id])]); seen = log.length; begin({ set: 'lesson', type: 'continue' }); }); await wait();
	await keysFor(['3']); await twice();
	check('G3', (await shownScreen()) === 'end', 'Enter twice on "See how it went" skips the end screen');
	await page.context().close();
});
part(async () => {
	const page = await open(PHONE);
	const p = page.press_;
	for (const [name, sel, id] of [['a board', '[data-pick=r]', 'scan-a'], ['a transfer', '[data-pick=l]', 'alone-a']]) {
		if (name === 'a transfer') await page.evaluate(() => { log = Core.sample([...HISTORIES.start.entries, ...Core.setById('lesson').questions.map((q) => [q])]); seen = log.length; showMap(); });
		await p('#go'); await p(sel); await p('#leave');
		const last = await page.evaluate(() => log.at(-1));
		check('G1', last.questionId === id && last.correct === false && !('followUp' in last), `leaving ${name} with a question open logs ${JSON.stringify(last)}`);
		check('G1', (await text(page, '#map')).includes('Slipped'), `leaving ${name} with a question open hides the miss`);
	}
	await page.evaluate(() => { log = Core.sample(HISTORIES.start.entries); seen = log.length; begin({ set: 'next-day', type: 'alone' }); });
	for (const id of ['l', 'r', 'l']) await p(`[data-pick=${id}]`);
	await p('#leave');
	check('G7', await page.evaluate(() => Core.derive(log).next.set === 'alone-a' || Core.derive(log).next.set === 'lesson'), 'the map offers the next-day list after it was left halfway');
	await page.context().close();
});
/* A small phone, and turning with a question open on each kind of screen. */
part(async () => {
	const small = await open({ width: 320, height: 568 }, { touch: true });
	await loop(small, { look: (name) => layout(small, `small phone, ${name}`) });
	check('G4', await small.evaluate(() => document.querySelector('#end-title').getBoundingClientRect().top >= 0), 'the end screen opens below its headline on a small phone');
	await small.context().close();
	const page = await open(PHONE);
	for (const [set, sel] of [['clips/clues', '[data-phrase=p1]'], ['clips/plan', '[data-option=store]'], ['cost-1', '[data-option=pairs]'], ['why-1', '[data-option=used]']]) {
		await page.setViewportSize(PHONE);
		await page.evaluate((id) => begin({ set: id, type: 'look' }), set);
		await page.press_(sel);
		await page.setViewportSize(SIDE);
		await settle(page);
		const cut = await page.evaluate(() => [...document.querySelectorAll('#asked, .follow [data-option]')].filter((e) => { const b = e.getBoundingClientRect(); return b.top < 0 || b.bottom > innerHeight; }).map((e) => e.innerText));
		check('G5', cut.length === 0, `${set}, question open: not in view sideways: ${cut}`);
		await layout(page, `${set}, question open, turned`);
	}
	await page.context().close();
});

/* ---------- G5: turn the phone in the middle of a question ---------- */
part(async () => {
	const page = await open(PHONE);
	const p = page.press_;
	const turn = async (name, mustSee) => {
		const read = () => page.evaluate(() => document.querySelector('#lesson').innerText.replace(/\s+/g, ' ') + document.querySelector('.board')?.getAttribute('aria-label') + [...document.querySelectorAll('.found')].map((e) => e.innerText));
		await settle(page);
		const before = await read();
		await page.setViewportSize(SIDE);
		await settle(page);
		check('G5', (await read()) === before, `${name}: the state changed when the phone turned`);
		const hidden = await page.evaluate((sels) => sels.flatMap((sel) => [...document.querySelectorAll(sel)].filter((e) => { const r = e.getBoundingClientRect(); return r.top < -1 || r.left < -1 || r.bottom > innerHeight + 1 || r.right > innerWidth + 1; }).map((e) => `${sel} ${e.innerText.slice(0, 30)}`)), mustSee);
		check('G5', hidden.length === 0, `${name}: not all in view: ${hidden}`);
		await layout(page, `${name}, turned`);
		await page.setViewportSize(PHONE);
		await settle(page);
		check('G5', (await read()) === before, `${name}: the state changed when the phone turned back`);
	};
	await p('#go'); await p('[data-pick=l]');
	await turn('a move', ['.board', '.sum', '[data-pick]']);
	await p('[data-pick=both]');
	await turn('a follow-up', ['.board', '.sum', '[data-option]']);
	await p('[data-option=used]');
	await turn('a follow-up, explained', ['.board', '.sum', '#on']);
	await p('#on'); await p('[data-pick=l]'); await p('[data-pick=r]');
	await turn('why', ['.board', '[data-option]']);
	await p('[data-option=bound]'); await p('#on'); await p('[data-phrase=p3]');
	await turn('details, one found', ['#prompt', '.phrase']);
	await p('[data-phrase=p1]'); await p('[data-phrase=p4]');
	await turn('a plan', ['.told', '#prompt', '[data-option]']);
	await p('[data-option=ends]'); await p('#on');
	await turn('a cost', ['.told', '#prompt', '[data-option]']);
	await page.context().close();
});
part(async () => {
	const page = await open(SIDE);
	await loop(page, { look: (name) => layout(page, `sideways loop, ${name}`) });
	await page.context().close();
});

/* ---------- G3: keyboard only on a desktop ---------- */
part(async () => {
	const page = await open(DESK);
	const k = page.keyboard;
	const focused = async (where) => {
		const f = await page.evaluate(() => { const e = document.activeElement, c = getComputedStyle(e), r = e.getBoundingClientRect(); return { tag: e.tagName, name: e.innerText?.slice(0, 40), ring: c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) >= 2, seen: r.width > 0 && r.bottom > 0 && r.top < innerHeight }; });
		check('G3', f.tag !== 'BODY' && f.ring && f.seen, `${where}: focus is not visible: ${JSON.stringify(f)}`);
	};
	const press = async (key, where) => { await k.press(key); await focused(where ?? `after ${key}`); };
	const tabTo = async (sel) => { for (let i = 0; i < 40; i++) { await k.press('Tab'); if (await page.evaluate(() => document.activeElement === document.body)) continue; /* past the last control */ await focused(`Tab to ${sel}`); if (await page.evaluate((s) => document.activeElement.matches(s), sel)) return; } check('G3', false, `Tab never reaches ${sel}`); };

	await tabTo('#go');
	await tabTo('[data-id=trace-scan]');
	await press('ArrowDown'); check('G3', await page.evaluate(() => document.activeElement.dataset.id === 'choose-moving-end'), 'arrow down goes to the wrong skill');
	await press('ArrowRight'); check('G3', await page.evaluate(() => document.activeElement.dataset.id === 'select-key-or-complement'), 'arrow right goes to the wrong skill');
	const order = await page.evaluate(() => [...document.querySelectorAll('.node')].map((n) => n.dataset.id).join());
	check('G3', order.split(',').length === 7, 'not every skill can be reached');
	await press('Enter', 'a skill opens'); check('G3', await page.locator('#sheet[open]').count() === 1, 'Enter does not open a skill');
	await press('Escape', 'the skill closes'); check('G3', await page.evaluate(() => document.activeElement.dataset.id === 'select-key-or-complement'), 'focus does not return to the skill');
	await page.evaluate(() => scrollTo(0, 0));
	await page.keyboard.press('Shift+Tab');
	while (!(await page.evaluate(() => document.activeElement.id === 'go'))) await press('Shift+Tab');
	await press('Enter', 'the lesson starts');
	await press('1'); await press('1'); await press('1', 'a wrong move');
	check('G3', await page.evaluate(() => document.activeElement.id === 'follow'), 'focus does not move to the question');
	await press('2', 'the follow-up'); await press('Enter', 'the move again');
	await press('1', 'a tried move'); check('G3', await page.locator('#follow').count() === 0, 'a tried move can be pressed again');
	await press('2'); await press('2', 'why'); await press('Enter', 'next');
	for (const id of ['p1', 'p3', 'p4']) { await tabTo(`[data-phrase=${id}]`); await press('Enter', `detail ${id}`); }
	await press('3', 'plan'); await press('Enter', 'next'); await press('3', 'cost'); await press('Enter', 'to the end');
	check('G3', await page.evaluate(() => document.activeElement.id === 'end-go'), 'focus does not land on the next step');
	await tabTo('#to-map'); await press('Enter', 'to the map');
	check('G3', await page.evaluate(() => document.activeElement.id === 'go'), 'focus on the map does not land on the next step');
	await press('Enter'); await press('1'); await press('2'); await press('2'); await press('Enter', 'back to the map');
	await press('Enter', 'the transfer'); await press('2'); await press('2'); await press('1'); await press('2', 'why, alone');
	check('G3', (await text(page, '#end')).includes('You did it with no help'), 'the transfer cannot be finished by keyboard');
	measures.wordsBeforeFirstDecisionDesktop = await page.evaluate(() => meter.words);
	await tabTo('#to-map'); await press('Enter', 'map');
	/* Single-key shortcuts can be switched off. */
	await page.evaluate(() => { document.querySelector('#go').focus(); });
	await press('Enter'); await tabTo('.keys'); await press('Enter', 'keys off');
	await page.keyboard.press('1');
	check('G3', (await page.locator('.follow, .phrase.found').count()) === 0 && await page.evaluate(() => !keys && sitting.found.size === 0 && !sitting.first), 'a number key still answers after the switch');
	await press('Enter', 'keys on'); await page.evaluate(() => document.querySelector('#leave').focus()); await press('Enter', 'leave');
	for (const v of ['list', 'kinds', 'map']) { await tabTo(`[data-view=${v}]`); await press('Enter', `view ${v}`); }
	const listText = await page.evaluate(() => { view = 'list'; renderMap(); return document.querySelector('.list').innerText; });
	const titles = await page.evaluate(() => Core.derive(log).skills.map((s) => [Core.skillById(s.id).title, Core.stateLine(s)]));
	check('G3', titles.every(([t, s]) => listText.includes(t) && listText.includes(s)), 'the list view misses a skill or its state');
	await page.context().close();
});

/* ---------- G6: reduced motion, announcements, axe ---------- */
const heard = [];
part(async () => {
	const page = await open(PHONE, { reduced: true });
	await page.evaluate(() => { window.said = []; new MutationObserver(() => { const t = document.getElementById('live').textContent; if (t) said.push(`says: ${t}`); }).observe(document.getElementById('live'), { childList: true, characterData: true, subtree: true });
		document.addEventListener('focusin', (e) => { const el = e.target; const ids = (a) => (el.getAttribute(a) ?? '').split(' ').filter(Boolean).map((i) => document.getElementById(i)?.innerText.replace(/\s+/g, ' ')).join(' '); said.push(`focus: ${[ids('aria-labelledby') || el.getAttribute('aria-label') || el.innerText.replace(/\s+/g, ' '), ids('aria-describedby')].filter(Boolean).join(' | ')}`); }); });
	const axe = async (where) => {
		const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
		check('G6', violations.length === 0, `${where}: axe: ${violations.map((v) => `${v.id} (${v.nodes[0].target})`)}`);
	};
	const still = await page.evaluate(() => { const el = document.querySelector('.node'); return getComputedStyle(el).transitionDuration; });
	check('G6', still.split(',').every((d) => parseFloat(d) === 0), `transitions still run: ${still}`);
	await loop(page, { look: axe });
	await page.press_('#to-map'); await settle(page); await axe('map after');
	check('G6', await page.evaluate(() => document.getAnimations().length === 0), 'an animation runs with reduced motion');
	check('G6', (await text(page, '#map')).includes('Slipped, was ready'), 'the change on the map is only a movement');
	for (const v of ['list', 'kinds', 'map']) { await page.press_(`[data-view=${v}]`); await axe(`view ${v}`); }
	await page.press_('[data-id=choose-moving-end]'); await axe('skill sheet'); await page.press_('#sheet [aria-label=Close]');
	await page.press_('text=Developer'); await axe('developer panel'); await page.press_('#dev [aria-label=Close]');
	heard.push(...(await page.evaluate(() => said)));
	const all = heard.join('\n');
	for (const part of ['l moved to index 1, value 9. 9 plus 27 is 36. Too small for 40.', 'l moved to index 2, value 16. 16 plus 27 is 43. Too large for 40.', 'You moved l in, onto 19. nums is sorted. When l moves right', '16 plus 24 is 40. Pair found.', 'What changed. Choose which end moves. Was ready, now slipped.']) check('G6', all.includes(part), `not announced: ${part}`);
	await page.context().close();
});
await Promise.all(parts);
await browser.close();

const failed = results.filter((r) => !r.ok);
for (const gate of ['page', 'G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7']) {
	const mine = results.filter((r) => r.gate === gate);
	console.log(`${gate}: ${mine.filter((r) => r.ok).length} of ${mine.length} checks pass`);
}
console.log(`Wrong options opened one by one: ${results.exhaustive}`);
console.log('Measures:', JSON.stringify(measures, null, 1));
if (process.env.HEARD) console.log(heard.join('\n'));
for (const f of [...new Set(failed.map((r) => `${r.gate}: ${r.what}`))].slice(0, 60)) console.log(' -', f);
process.exit(failed.length ? 1 : 0);
