/*
 * Plays index.html in Chromium and WebKit, in all three displays and at five window sizes, and exits 1 on a failure.
 *
 *   node docs/prototypes/lesson-tactile-2/check.mjs [--only chromium|webkit]
 *
 * 1. tours: every right and wrong move, made in the page with the waiting skipped. Every number, bar and mark on
 *    screen is compared with one worked out here from LESSON and ANSWERS, never with the page's own rules.
 * 2. byMouse, byKeys, byTouch: real input at full speed, for dragging, timing, focus, double taps and control states.
 * A script cannot say whether the picture is clear, or how a finger feels.
 */
import { readFile } from 'node:fs/promises';
import { chromium, webkit } from '@playwright/test';

const LESSON = [
	{ id: 'first-touch', list: [2, 6, 7, 12], target: 13, moves: 'rl', first: true },
	{ id: 'main', list: [2, 11, 15, 23, 25, 26], target: 34, moves: 'lrr', check: { list: [3, 7, 12, 18, 20], target: 25, rounds: [{ sum: [12, 18], out: null, fits: [7, 18] }, { sum: [3, 20], out: 3 }] } },
	{ id: 'transfer', list: [2, 4, 8, 12, 15, 28], target: 23, moves: 'rll', alone: true }
];
/** The right answer to every question, by its text without the options. */
const ANSWERS = {
	'What can moving l right do to the sum?': 'Only raise it',
	'What can moving r left do to the sum?': 'Only lower it',
	'On [1, 5, 9, 16] with target 10, 1 + 16 is too big. Can 1 still be in a pair?': 'Yes, with 9',
	'On [1, 5, 9, 16] with target 21, 1 + 16 is too small. Can 16 still be in a pair?': 'Yes, with 5',
	'On [1, 4, 6, 7, 11] with target 10, 1 + 11 is too big. Which pairs does that rule out?': 'Only pairs with 11',
	'On [1, 4, 6, 8, 11] with target 15, 1 + 11 is too small. Which pairs does that rule out?': 'Only pairs with 1',
	'On [1, 4, 9, 11] with target 12, 4 + 11 is too big. Is 11 out?': 'No, 1 + 11 is untested',
	'On [1, 4, 9, 11] with target 15, 1 + 11 is too small. Is 1 out?': 'Yes, 11 is the biggest'
};
const LOG = 'first-touch r,l; main l,r,r; main-why none,3; transfer r,l,l';

const url = new URL('index.html', import.meta.url);
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null;
const SIZES = [[320, 640], [390, 844], [844, 390], [850, 680], [1280, 800]];
const ZOOMED = [[195, 422], [160, 320], [422, 195], [425, 340]]; // the same windows at 200%
const VIEWS = ['equation', 'blocks', 'line'];
const failures = new Map();
const tally = { checks: 0, play: 0, asked: 0 };
const check = (what, pass, detail = '') => {
	tally.checks++;
	if (!pass && !failures.has(what)) failures.set(what, typeof detail === 'string' ? detail : JSON.stringify(detail));
};

/* ---- Runs in the page: compares one moment with what it should be, and plays the whole lesson. ---- */
function install([LESSON, ANSWERS]) {
	const $$ = (selector, from = document) => [...from.querySelectorAll(selector)];
	const seen = (node) => node?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !node.closest('.hidden-text');
	const rect = (node) => node.getBoundingClientRect();
	const box = (node) => { const b = rect(node); return [b.left, b.top, b.width, b.height].map((value) => Math.round(value * 10) / 10); };
	const read = (node) => (seen(node) ? node.textContent.replace(/\s+/g, ' ').trim() : null);
	const texts = (root) => {
		const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
		const out = [];
		for (let node; (node = walk.nextNode()); ) if (node.data.trim() && !node.parentElement.closest('script, style') && seen(node.parentElement)) out.push(node);
		return out;
	};
	const lines = (node) => { const range = document.createRange(); range.selectNodeContents(node); return [...range.getClientRects()]; };
	/** Where the text of some nodes starts and ends, without the spaces around it. */
	const ink = (nodes) => {
		const range = document.createRange();
		const parts = nodes.flatMap(texts).map((node) => { range.setStart(node, node.data.search(/\S/)); range.setEnd(node, node.data.trimEnd().length); return rect(range); });
		return { left: Math.min(...parts.map((part) => part.left)), right: Math.max(...parts.map((part) => part.right)) };
	};
	const word = (gap) => (gap > 0 ? 'too big' : 'too small');

	/** Everything wrong with this moment. `want` is { a, b, list, target, unknown, alone, reason: { value, with }, stays, out, bad }. */
	const audit = (display, want) => {
		const bad = [];
		const same = (what, got, right) => { if (String(got) !== String(right)) bad.push(`${what}: "${got}", not "${right}"`); };
		const near = (what, got, right) => { if (!(Math.abs(got - right) <= 1.2)) bad.push(`${what}: at ${got.toFixed(1)}px, not ${right.toFixed(1)}px`); };
		const show = (selector) => document.querySelector(`.show ${selector}`);
		const { a, b, list, target } = want;
		const sum = want.unknown ? '?' : a + b;
		const gap = want.unknown ? 0 : a + b - target;
		const top = [...list].sort((x, y) => y - x);
		const pic = rect(show('.pic'));
		const by = want.alone ? 'equation' : display;
		const unit = pic.width / (top[0] + top[1]);
		const reach = pic.width / 2 - 14 * parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;
		const widest = Math.max(...list.flatMap((x, i) => list.slice(i + 1).map((y) => Math.abs(x + y - target))));
		if (by === 'equation') {
			same('the sum', `${read(show('.a'))} + ${read(show('.b'))} = ${read(show('.total'))}`, `${a} + ${b} = ${sum}`);
			same('the target', `${read(show('.word'))} ${read(show('.goal'))}`, `target ${target}`);
			same('the difference', read(show('.off')) ?? '', gap && !want.alone ? `sum is ${Math.abs(gap)} ${word(gap)}` : '');
			near('the target is under the sum, digit for digit', rect(show('.goal')).right, rect(show('.total')).right);
		} else if (by === 'blocks') {
			same('the target', read(show('.goal')), `target ${target}`);
			near('the target line', rect(show('.main ~ .rule')).left + 1.5 - pic.left, target * unit);
			if (want.unknown) same('the sum', read(show('.veil')), `${a} + ${b} = ?`);
			else {
				same('the numbers', `${read(show('.main > .na'))} ${read(show('.main > .nb'))}`, `${a} ${b}`);
				near('the first block', rect(show('.track .a')).width, a * unit);
				near('the second block', rect(show('.track .b')).right - pic.left, (a + b) * unit);
				same('the difference', read(show('.off')), `sum ${sum}${gap ? ` is ${Math.abs(gap)} ${word(gap)}` : ''}`);
				if (gap) near('the bracket', rect(show('.span')).width, Math.abs(gap) * unit);
			}
		} else {
			same('the target', read(show('.goal')), `target ${target}`);
			same('the sum', read(show('.marker')), `${a} + ${b} = ${sum}`);
			same('the difference', `${read(show('.low'))}, ${read(show('.high'))}`, `${gap < 0 ? `${-gap} ` : ''}too small, ${gap > 0 ? `${gap} ` : ''}too big`);
			same('the ticks', show('.axis').children.length, 2 * widest + 1);
			if (want.unknown) {
				// The sum is what the question is about, so its marker may not stand at any one place.
				near('the open marker starts where the line starts', rect(show('.marker')).left, pic.left);
				near('the open marker ends where the line ends', rect(show('.marker')).right, pic.right);
				same('nothing points at the line', $$('.show .tip, .show .miss').filter(seen).length, 0);
			} else near('the marker', rect(show('.tip')).left + rect(show('.tip')).width / 2 - pic.left - pic.width / 2, gap / widest * reach);
		}
		const { reason } = want;
		const rows = $$('.show .try').filter(seen);
		if (!reason) same('no reason is open', `${rows.length} ${read(show('.because')) ?? ''}`, `0 ${want.stays ?? ''}`);
		else {
			const right = reason.with.map((other) => ({ other, sum: reason.value + other, gap: reason.value + other - target })).sort((x, y) => Math.abs(x.gap) - Math.abs(y.gap));
			if (!right.every((row) => Math.sign(row.gap) === Math.sign(right[0].gap))) bad.push(`the reason for ${reason.value} is false`);
			same('the caption', read(show('.because')), `${reason.value} is out: ${word(right[0].gap)} even with ${right[0].other}`);
			same('the rows', rows.length, right.length);
			if (by === 'equation') {
				const caption = rect(show('.because > span'));
				const row = ink(rows);
				// At 200% on a phone there is no room to centre it.
				if (innerWidth < 300) near('the caption ends where its rows end', caption.right, row.right);
				else near('the caption is centred on its rows', (caption.left + caption.right) / 2, (row.left + row.right) / 2);
			}
			rows.forEach((node, k) => {
				const row = right[k];
				const [low, high] = [reason.value, row.other].sort((x, y) => x - y);
				if (by === 'equation') same(`row ${k}`, read(node), `${low} + ${high} = ${row.sum}${row.gap > 0 ? '+' : '\u2212'}${Math.abs(row.gap)}`);
				if (by === 'line') {
					same(`row ${k}`, read(node), `${low} + ${high} = ${row.sum}`);
					near(`bar ${k}`, (row.gap > 0 ? rect(node.querySelector('.bar')).right : rect(node.querySelector('.bar')).left) - pic.left - pic.width / 2, row.gap / widest * reach);
				}
				if (by === 'blocks') {
					same(`row ${k}, the dropped value first`, $$('.num', node).map(read), [reason.value, row.other]);
					near(`bar ${k}`, rect(node.querySelector('.b')).right - pic.left, row.sum * unit);
				}
				same(`row ${k} is the proof`, node.matches('.first'), k === 0);
			});
			same('the ring is on the partner that decides it', $$('.cell.proof .value').map(read), right[0].other);
		}
		same('the lit cells', $$('.cell.live .value, .cell.pair .value').map(read), [a, b].filter((value) => !want.out.includes(value)));
		same('the pair is marked', $$('.cell.pair').length, !want.unknown && !gap ? 2 : 0);
		same('the values that are out', $$('.cell.out .value').map(read), want.out);
		same('the marks on a wrong move', $$('.badge').filter(seen).length, want.bad ?? 0);
		for (const [name, value] of [['l', a], ['r', b]]) {
			const tab = document.getElementById(`tab-${name}`);
			if (tab && !tab.ariaLabel.startsWith(`${name}, on ${value}`)) bad.push(`${name} says "${tab.ariaLabel}", not ${value}`);
		}
		same('the picture for a screen reader', document.getElementById('show').ariaLabel, want.unknown ? `${a} plus ${b}. Target ${target}.`
			: `${a} plus ${b} is ${sum}. ${gap && !want.alone ? `That is ${Math.abs(gap)} ${word(gap)}. ` : ''}Target ${target}.`);
		// Rose is for the learner's mistake. A sum that is too big is not one.
		const rose = getComputedStyle(document.documentElement).getPropertyValue('--rose').trim().match(/\w\w/g).map((pair) => parseInt(pair, 16)).join(', ');
		for (const node of $$('.show *')) { const style = getComputedStyle(node); if (!node.matches('.ask') && [style.color, style.backgroundColor, style.borderTopColor].some((color) => color.includes(rose))) bad.push(`rose in the picture: ${node.className}`); }
		return bad;
	};

	const light = (color) => { const [r, g, b] = color.match(/[\d.]+/g).slice(0, 3).map((value) => value / 255).map((value) => (value <= .03928 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)); return .2126 * r + .7152 * g + .0722 * b; };
	const solid = (node) => { const color = getComputedStyle(node).backgroundColor; return /rgba\(.*, 0\)|transparent/.test(color) ? null : color; };
	const behind = (node) => {
		const pick = node.matches('.value') && node.parentElement.querySelector('.pick');
		if (pick && seen(pick)) return solid(pick);
		for (let at = node; at; at = at.parentElement) if (solid(at)) return solid(at);
	};
	const contrast = (node) => { const [x, y] = [light(getComputedStyle(node).color), light(behind(node))].sort((p, q) => q - p); return (x + .05) / (y + .05); };

	/** Words of prose on screen. Numbers, l, r, signs, buttons and the switcher do not count. Answers do. */
	const words = () => texts(document.body).filter(({ parentElement: node }) => !node.closest('.proto, kbd') && (!node.closest('button') || node.closest('.tile')))
		.flatMap((node) => node.data.split(/\s+/)).filter((one) => /[a-z]{2}|^a$/i.test(one));
	/** Wrapped text whose last line is a single word. */
	const orphans = () => $$('#goal > span, .because > span, .given, .stem, .explain, .tile > span:first-child, .end h2, .end p, #hint').filter(seen).filter((node) => {
		const range = document.createRange();
		const tops = [];
		for (const part of texts(node)) for (const one of part.data.matchAll(/\S+/g)) {
			range.setStart(part, one.index);
			range.setEnd(part, one.index + one[0].length);
			const { top, height } = rect(range);
			tops.push(top + height / 2);
		}
		return tops.some((top) => tops.at(-1) - top > 10) && tops.filter((top) => Math.abs(tops.at(-1) - top) <= 10).length < 2;
	}).map((node) => node.textContent);
	const measure = (name) => {
		const controls = $$('button').filter(seen).map((node) => {
			const b = rect(node.matches('.why, .both') ? node.firstElementChild : node);
			const inset = parseFloat(getComputedStyle(node).borderTopWidth) >= 3 ? parseFloat(getComputedStyle(node).borderTopWidth) : 0;
			return { node, name: node.textContent.trim() || node.ariaLabel, left: b.left + inset, right: b.right - inset, top: b.top + inset, bottom: b.bottom - inset };
		});
		const words_ = texts(document.body).map((node) => ({ node: node.parentElement, name: node.data.trim(), rects: lines(node) }));
		const close = [];
		for (const one of controls) for (const other of [...words_.flatMap(({ node, name, rects }) => rects.map((b) => ({ node, name, left: b.left, right: b.right, top: b.top, bottom: b.bottom }))), ...controls]) {
			if (one.node.contains(other.node) || (one.node.closest('.cell') && one.node.closest('.cell') === other.node.closest('.cell'))) continue;
			const gap = Math.hypot(Math.max(0, other.left - one.right, one.left - other.right), Math.max(0, other.top - one.bottom, one.top - other.bottom));
			if (gap < 7.5) close.push(`${one.name} ${gap.toFixed(1)}px ${other.name}`);
		}
		const flat = words_.flatMap(({ node, name, rects }) => rects.map((b) => ({ node, name, l: b.left + 1, r: b.right - 1, t: b.top + b.height * .25, b: b.bottom - b.height * .25 })));
		const over = flat.flatMap((x, i) => flat.slice(i + 1).filter((y) => x.node !== y.node && x.l < y.r && y.l < x.r && x.t < y.b && y.t < x.b).map((y) => `${x.name} on ${y.name}`));
		const page = document.documentElement;
		const show = rect(document.querySelector('.show'));
		return {
			name, words: words(), orphans: orphans(), close: [...new Set(close)], over,
			cut: flat.filter((one) => one.l < 0 || one.r > innerWidth).map((one) => one.name),
			small: $$('button').filter(seen).map((node) => [node.textContent.trim() || node.ariaLabel, ...box(node)]).filter(([, , , w, h]) => w < 43.95 || h < 43.95),
			untitled: $$('button').filter(seen).filter((node) => !node.title).map((node) => node.outerHTML.slice(0, 80)),
			faint: words_.filter(({ node }) => contrast(node) < 4.5).map(({ node, name }) => `${name} ${contrast(node).toFixed(2)}`),
			sideways: page.scrollWidth - innerWidth,
			scrolls: page.scrollHeight - innerHeight,
			below: Math.round(Math.max(...$$('.pic, .board, .tab, #panel > *').filter(seen).map((node) => rect(node).bottom + scrollY)) - innerHeight),
			outside: $$('.show *').filter(seen).filter((node) => getComputedStyle(node).display !== 'inline').filter((node) => { const b = rect(node); return b.width && (b.left < show.left - 1 || b.right > show.right + 1 || b.top < show.top - 1 || b.bottom > show.bottom + 1); }).map((node) => node.className || node.outerHTML),
			picture: rect(document.querySelector('.pic')).top,
			places: { goal: box(document.getElementById('goal')), panel: box(document.getElementById('panel')).slice(0, 3), cells: $$('.cell').map(box), l: document.getElementById('tab-l') && box(document.getElementById('tab-l')), r: document.getElementById('tab-r') && box(document.getElementById('tab-r')) }
		};
	};

	const step = () => { const [[, run]] = queue.splice(0, 1); run(); };
	const said = () => document.getElementById('say').textContent;
	const press = { l: () => document.getElementById('tab-l').click(), r: () => document.getElementById('tab-r').click(), both: () => document.querySelector('.both').click(), none: () => document.querySelector('#no-pair, #none-yet').click() };
	window.requestAnimationFrame = (run) => { run(); return 0; }; // the status text is there at once
	window.audit = audit;

	/** Plays the lesson in one display. With `wrongs`, every wrong move is made on the way, and all but the first of each kind are measured once. */
	window.tour = (display, wrongs, measured) => {
		history.replaceState(null, '', '#' + display);
		setView();
		restart();
		const trail = [];
		const bad = [];
		const known = new Set();
		const expect = (what, pass, detail = '') => { if (!pass) bad.push([what, String(detail)]); };
		const look = (name, want, asked = false, keep = true) => {
			for (const problem of audit(display, want)) bad.push([`${name}: ${problem.split(':')[0]}`, problem]);
			if (keep && measured) trail.push({ ...measure(name), asked });
		};
		/** A wrong move: the sum stays hidden, its question opens with one right answer, and then the board comes back. */
		const slip = (name, go, asked, answered, base, explain, spoken) => {
			// Every picture from the wrong move to the next one, also those that are on screen for a moment.
			const paint = window.draw;
			const { target } = base;
			window.draw = () => {
				paint();
				expect(`${name}: it never looks solved`, !document.querySelector('.found, .pair, .good') && !document.getElementById('show').ariaLabel.includes(`is ${target}.`) && !said().includes(`is ${target}.`), `${document.getElementById('show').ariaLabel} ${said()}`);
			};
			go();
			look(name, asked, true, false);
			expect(`${name}: it is announced before its question`, said().endsWith('Not that move.') || said().endsWith('Not that one.'), said());
			step();
			const question = document.getElementById('ask');
			const stem = question && [...question.children].map((node) => node.textContent.replaceAll('\u00a0', ' ')).join(' ');
			const tiles = $$('button.tile');
			const right = tiles.findIndex((tile) => read(tile.firstElementChild) === ANSWERS[stem]);
			expect(`${name}: a question we know, with its right answer there`, right >= 0 && tiles.length === 3 && right === lesson.question().right, stem);
			expect(`${name}: focus goes to the question`, document.activeElement === question);
			const fresh = !known.has(stem);
			known.add(stem);
			look(`${name}, asked`, asked, true, fresh);
			expect(`${name}: controls say why they are off`, $$('.tab, .both, .pick').filter(seen).every((node) => node.ariaDisabled === 'true' && node.title === 'Answer the question first' && getComputedStyle(node).cursor === 'default'));
			const pickRight = known.size % 2;
			tiles[pickRight ? right : (right + 1) % 3].click();
			expect(`${name}: the right answer is marked`, read(document.querySelector('.tile.right > span')) === ANSWERS[stem] && document.querySelectorAll('.tile').length === (pickRight ? 1 : 2));
			if (explain) expect(`${name}: the reason`, read(document.querySelector('.explain')) === explain, read(document.querySelector('.explain')));
			expect(`${name}: the answer is announced`, said().includes(read(document.querySelector('.explain'))) && (!spoken || said().includes(spoken)), said());
			look(`${name}, answered`, answered, true, fresh);
			flush();
			look(`${name}, taken back`, base, true, false);
			window.draw = paint;
		};
		const go = () => { expect('Continue is the one filled button', $$('.go').filter(seen).length === 1); document.getElementById('go').click(); };

		LESSON.forEach(({ id, list, target, moves, first, alone, check }, at) => {
			let [l, r] = [0, list.length - 1];
			const out = [];
			const drops = [];
			const now = () => ({ a: list[l], b: list[r], list, target, alone, out: list.filter((_, i) => i < l || i > r) });
			expect('boards come in order', lesson.made().board === id && lesson.made().index === at, JSON.stringify(lesson.made()));
			for (const [k, move] of [...moves].entries()) {
				const name = `${id} ${k}`;
				if (!k) look(name, now());
				if (wrongs) for (const wrong of ['l', 'r', ...(first ? [] : ['both', 'none'])]) {
					if (wrong === move) continue;
					const [nl, nr] = [l + (wrong === 'l' || wrong === 'both'), r - (wrong === 'r' || wrong === 'both')];
					const base = now();
					const shown = { ...base, a: list[nl], b: list[nr], out: list.filter((_, i) => i < nl || i > nr) };
					const one = wrong === 'l' || wrong === 'r';
					const marks = wrong === 'both' ? 2 : 1;
					slip(`${name} ${wrong}`, press[wrong], wrong === 'none' ? { ...base, bad: 1 } : { ...shown, unknown: true, bad: marks }, one ? { ...shown, bad: 1 } : base, base,
						one && `Values to the ${wrong === 'l' ? 'right are bigger' : 'left are smaller'}. ${list[wrong === 'l' ? l : r]} still has ${r - l > 2 ? 'untested partners' : 'an untested partner'}.`,
						one && `${shown.a} plus ${shown.b} is ${shown.a + shown.b}.`);
				}
				const dropped = { value: move === 'l' ? list[l] : list[r], with: list.slice(l, r + 1).filter((_, i) => i !== (move === 'l' ? 0 : r - l)) };
				press[move]();
				if (move === 'l') l++; else r--;
				drops.push(dropped);
				expect(`${name}: the move is announced`, said().includes(`${move} moved to ${move === 'l' ? list[l] : list[r]}.`) && said().includes(`${list[l]} plus ${list[r]} is ${list[l] + list[r]}.`), said());
				look(`${name}, moved`, { ...now(), reason: alone ? null : dropped });
				if (alone) {
					expect('on your own there is no help', !/too (big|small)/.test(document.querySelector('.show').textContent) && !document.querySelector('.why, .rule, .miss, .past'));
					continue;
				}
				// Every value that is out can show its reason again, the last one too.
				for (const drop of drops) {
					const button = $$('.why').find((node) => node.ariaLabel === `Why is ${drop.value} out?`);
					if (button?.ariaPressed === 'true') {
						button.click();
						expect(`${name}: the reason can be put away`, !lesson.made().reason);
					}
					button?.click();
					look(`${name}, why ${drop.value}`, { ...now(), reason: drop }, false, drop === drops[0]);
				}
			}
			expect(`${id}: the pair is found`, list[l] + list[r] === target && lesson.made().phase === 'done', JSON.stringify(lesson.made()));
			if (alone) return flush();
			go();
			(check?.rounds ?? []).forEach((round, k) => {
				const { list, target } = check;
				const [a, b] = round.sum;
				const name = `check ${k}`;
				const base = { a, b, list, target, out: [] };
				const tap = (value) => (value === null ? press.none() : $$('.pick').find((node) => node.ariaLabel === `Rule out ${value}`).click());
				look(name, base);
				if (wrongs) for (const value of [null, ...list]) {
					if (value === round.out) continue;
					slip(`${name} ${value}`, () => tap(value), { ...base, bad: 1 }, base, base);
				}
				tap(round.out);
				if (round.fits) look(`${name}, right`, { ...base, a: round.fits[0], b: round.fits[1], stays: `${round.fits[1]} stays in: ${round.fits.join(' + ')} was untested` });
				else look(`${name}, right`, { ...base, out: [round.out], reason: { value: round.out, with: list.filter((value) => value !== round.out) } });
				go();
			});
		});
		return { trail, bad, log: lesson.log(), end: document.querySelector('.end')?.textContent, endWords: words().length };
	};
}

const numbers = (value) => (JSON.stringify(value).match(/-?[\d.]+/g) ?? []).map(Number);
const alike = (one, two) => { const [x, y] = [numbers(one), numbers(two)]; return x.length === y.length && x.every((value, i) => Math.abs(value - y[i]) <= .5); };

async function start(browser, options, tag) {
	const context = await browser.newContext(options);
	const page = await context.newPage();
	page.setDefaultTimeout(8000);
	page.on('pageerror', (error) => check(`${tag}: no console errors`, false, error.message));
	page.on('console', (message) => message.type() === 'error' && check(`${tag}: no console errors`, false, message.text()));
	page.on('request', (request) => check(`${tag}: no network requests`, request.url().split('#')[0] === url.href || request.url().startsWith('data:'), request.url()));
	await page.goto(url.href);
	return page;
}

async function tours(browser, tag) {
	const page = await start(browser, { reducedMotion: 'reduce', viewport: { width: 850, height: 680 } }, tag);
	// Measure what a moment settles into, not the first frame of a fade.
	await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });
	await page.evaluate(install, [LESSON, ANSWERS]);
	const { lists } = await page.evaluate(() => ({ lists: [...DATA.lesson, ...DATA.lesson.flatMap((one) => one.check ?? []), ...Object.values(DATA.small)].map(({ list, target }) => [...list, target]) }));
	for (const [i, list] of lists.entries()) check(`board ${i} suits every display: above zero and strictly rising`, list.every((value) => value > 0) && list.slice(0, -1).every((value, k) => !k || value > list[k - 1]), list);
	for (const [width, height] of SIZES) {
		await page.setViewportSize({ width, height });
		const trips = [];
		for (const display of VIEWS) {
			const trip = await page.evaluate(([one]) => window.tour(one, true, true), [display]);
			trips.push(trip);
			const where = `${tag} ${width}x${height} ${display}`;
			check(`${where}: every number and mark is right`, true);
			for (const [what, detail] of trip.bad) check(`${where}, ${what}`, false, detail);
			for (const one of trip.trail) {
				const at = `${where}, ${one.name}`;
				const kind = one.asked ? 'asked' : 'play';
				tally[kind] = Math.max(tally[kind], one.words.length);
				check(`${at}: at most ${one.asked ? 40 : 20} words`, one.words.length <= (one.asked ? 40 : 20), one.words.join(' '));
				for (const [key, what] of Object.entries({ small: 'targets are 44px', untitled: 'every control has a title', close: 'controls keep 8px clear', over: 'no text on text', cut: 'no text off screen', faint: 'text contrast is 4.5', outside: 'the picture stays in its region', orphans: 'no one-word last line' })) check(`${at}: ${what}`, !one[key].length, one[key]);
				check(`${at}: no sideways scroll`, one.sideways <= 0, String(one.sideways));
				check(`${at}: nothing below the fold`, one.below <= 0, `${one.below}px`);
				// On the smallest phone a question fills the window, and only the 2px under it can scroll.
				check(`${at}: the page does not scroll`, one.scrolls <= (width < 360 ? 2 : 0), `${one.scrolls}px`);
				const first = trip.trail.find((other) => other.places.cells.length === one.places.cells.length);
				check(`${at}: the list does not jump`, alike([first.places.goal, first.places.cells, first.places.panel], [one.places.goal, one.places.cells, one.places.panel]), one.places);
				check(`${at}: the picture does not jump`, Math.abs(one.picture - trip.trail[0].picture) <= .5, `${trip.trail[0].picture} to ${one.picture}`);
			}
			check(`${where}: every first wrong move is logged with its answer`, trip.log.length === 4 && trip.log.every((entry) => !entry.correct && entry.pickedId && entry.followUp?.pickedId), trip.log);
			check(`${where}: the end names the idea`, trip.end && !trip.end.startsWith('Nothing') && trip.endWords <= 20, trip.end);
		}
		trips[0].trail.forEach((one, i) => trips.slice(1).forEach((trip) => check(`${tag} ${width}x${height} ${one.name}: list, handles, title and panel stay put across displays`, one.name === trip.trail[i].name && alike(one.places, trip.trail[i].places), [one.places, trip.trail[i].places])));
	}
	for (const [width, height] of ZOOMED) {
		await page.setViewportSize({ width, height });
		for (const display of VIEWS) {
			const { trail, bad } = await page.evaluate(([one]) => window.tour(one, false, true), [display]);
			for (const one of trail) for (const key of ['small', 'over']) check(`${tag} at 200% ${width}x${height} ${display}, ${one.name}: ${key}`, !one[key].length, one[key]);
			check(`${tag} at 200% ${width}x${height} ${display}: no sideways scroll`, trail.every((one) => one.sideways <= 0), trail.map((one) => one.sideways));
			check(`${tag} at 200% ${width}x${height} ${display}: numbers`, !bad.length, bad);
		}
	}
	await page.setViewportSize({ width: 850, height: 680 });
	for (const display of VIEWS) {
		const { bad, log, end } = await page.evaluate((one) => window.tour(one, false, false), display);
		check(`${tag} ${display}: right first time`, !bad.length && log.map((entry) => `${entry.questionId} ${entry.pickedId}`).join('; ') === LOG && log.every((entry) => entry.correct) && end.startsWith('Nothing slipped'), { bad, log, end });
		check(`${tag} ${display}: the log keeps its shape`, log.every((entry) => Object.keys(entry).join() === 'id,at,day,deckId,questionId,pickedId,correct' && /^\d{4}-\d\d-\d\d$/.test(entry.day)), log[0]);
	}
	await page.context().close();
}

const made = (page) => page.evaluate(() => window.lesson.made());
const until = (page, test, value) => page.waitForFunction(test, value);

/** On the number line, the pointer sets off with a handle, the same way, and comes back with it. */
async function together(page, tag) {
	await page.locator('[data-view=line]').click();
	await until(page, () => window.lesson.made().view === 'line');
	// Where the handles and the pointer are in every frame, from where they started.
	const film = (ms, act) => page.evaluate(async ([ms, act]) => {
		const x = (one) => { const box = document.querySelector(one).getBoundingClientRect(); return box.left + box.width / 2; };
		const [l, r, tip] = [x('#tab-l'), x('#tab-r'), x('.tip')];
		const frames = [];
		const start = performance.now();
		if (act) document.querySelector(act).click();
		while (performance.now() - start < ms) {
			await new Promise(requestAnimationFrame);
			const bar = document.querySelector('.miss').getBoundingClientRect();
			frames.push({ t: performance.now() - start, l: x('#tab-l') - l, r: x('#tab-r') - r, tip: x('.tip') - tip, loose: Math.min(Math.abs(x('.tip') - bar.left), Math.abs(x('.tip') - bar.right)) });
		}
		return frames;
	}, [ms, act]);
	const far = (frames, one) => Math.max(...frames.map((frame) => Math.abs(frame[one])));
	const brief = (frames) => ({ frames: frames.length, l: far(frames, 'l'), r: far(frames, 'r'), tip: far(frames, 'tip'), loose: far(frames, 'loose') });
	await page.locator('#restart').click();
	// One film of both, because a film that starts late would take a handle on its way for one at rest.
	const demo = await film(2350);
	for (const [name, other] of ['lr', 'rl']) {
		const frames = demo.filter((frame) => Math.abs(frame[other]) < .5);
		check(`${tag}: the pointer moves with ${name} when the lesson opens`, frames.length > 5 && far(frames, 'tip') > 25 && frames.every((frame) => Math.abs(frame[name] - frame.tip) < 1.5) && Math.abs(demo.at(-1).tip) < 1 && far(demo, 'loose') < 2, brief(frames));
	}
	const move = await film(700, '#tab-r');
	const [tab, tip] = ['r', 'tip'].map((one) => move.find((frame) => Math.abs(frame[one] - move.at(-1)[one]) < 1).t);
	check(`${tag}: a real move takes the pointer to the new sum with the handle`, move.at(-1).r < -50 && move.at(-1).tip < -50 && Math.abs(tab - tip) < 60 && far(move, 'loose') < 2, { tab, tip, ...brief(move) });
	await page.locator('#restart').click();
	await page.locator('[data-view=equation]').click();
	await until(page, () => window.lesson.made().view === 'equation');
}

/** A mouse, with motion: dragging, how long a reason stays, the switcher, and what each control does under the pointer. */
async function byMouse(browser, tag) {
	const page = await start(browser, { viewport: { width: 850, height: 680 } }, tag);
	const drag = async (selector, cells, drop = true) => {
		const from = await page.locator(selector).boundingBox();
		const pitch = await page.evaluate(() => document.querySelectorAll('.cell')[1].getBoundingClientRect().left - document.querySelectorAll('.cell')[0].getBoundingClientRect().left);
		const [x, y] = [from.x + from.width / 2, from.y + from.height / 2];
		await page.mouse.move(x, y);
		await page.mouse.down();
		await page.mouse.move(x + cells * pitch / 2, y);
		await page.mouse.move(x + cells * pitch, y);
		if (!drop) await page.keyboard.press('Escape');
		await page.mouse.up();
	};
	const total = () => page.evaluate(() => document.querySelector('.total').textContent);
	await drag('#tab-r', -.3);
	await drag('#tab-r', -1, false);
	check(`${tag}: a drag that is let go early or cancelled counts for nothing`, (await made(page)).r === 3 && !(await made(page)).picks.length, await made(page));
	await page.waitForTimeout(360);
	await together(page, tag);
	await drag('#tab-r', -1);
	const held = [await made(page), await total()];
	check(`${tag}: a drag moves r, and the new sum comes with it while the reason plays`, held[0].r === 2 && held[0].playing && held[1] === '9', held);
	await until(page, () => !window.lesson.made().playing);
	await page.waitForTimeout(2500);
	const { reason } = await made(page);
	check(`${tag}: the reason stays to be read`, reason?.i === 3 && reason.shown === 3 && reason.of === 3, reason);
	await page.locator('#tab-l').click();
	const quick = await made(page);
	check(`${tag}: a new move ends a reason at once`, quick.l === 1 && quick.reason?.i === 0, quick);
	await page.waitForTimeout(2600);
	check(`${tag}: a finished board waits`, (await made(page)).board === 'first-touch' && (await made(page)).over, await made(page));
	await page.locator('#go').click();
	await page.waitForTimeout(400);

	// The main board: a wrong tap opens a question, and switching displays keeps everything and draws the new picture.
	await page.locator('#tab-l').dblclick();
	check(`${tag}: a double tap is one move`, (await made(page)).l === 1 && (await made(page)).phase === 'move', await made(page));
	await page.waitForTimeout(300);
	await page.locator('#tab-l').click();
	await page.waitForSelector('button.tile');
	const state = () => page.evaluate(() => JSON.stringify([{ ...window.lesson.made(), view: '' }, window.lesson.log(), window.lesson.question()]));
	const kept = await state();
	const picture = { equation: ['.eq', '15', '26'], blocks: ['.blocks', '15 + 26 = ?'], line: ['.nl', '15 + 26 = ?'] };
	for (const name of ['blocks', 'line', 'equation']) {
		await page.locator(`[data-view=${name}]`).click();
		await until(page, (one) => window.lesson.made().view === one, name);
		const [selector, ...parts] = picture[name];
		const drawn = await page.evaluate(() => [...document.querySelector('.show').children].map((node) => [node.className, node.textContent.replace(/\s+/g, ' ')]));
		check(`${tag}: switching to ${name} keeps the board, the log and the question, and draws it`, (await state()) === kept && page.url().endsWith('#' + name) && drawn.length === 1 && drawn[0][0].includes(selector.slice(1)) && parts.every((part) => drawn[0][1].includes(part)), [await state(), drawn]);
	}

	// Every control changes when a mouse is over it and again when it is pressed. A control that is off does neither.
	await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; animation: none !important; }' });
	const states = async (selector) => {
		const style = () => page.evaluate((one) => { const node = document.querySelector(one); return [node, node.firstElementChild].filter(Boolean).map((part) => { const s = getComputedStyle(part); return [s.backgroundColor, s.borderTopColor, s.color, s.scale].join(); }).join(' | '); }, selector);
		await page.mouse.move(2, 670);
		const rest = await style();
		const b = await page.locator(selector).first().boundingBox();
		await page.mouse.move(b.x + b.width / 2, b.y + b.height * (selector === '.why' ? .8 : .5));
		const over = await style();
		const cursor = await page.evaluate((one) => getComputedStyle(document.querySelector(one)).cursor, selector);
		await page.mouse.down();
		const down = await style();
		await page.mouse.move(2, 670);
		await page.mouse.up();
		return { hover: rest !== over, pressed: over !== down, cursor };
	};
	const on = async (selector) => { const got = await states(selector); check(`${tag}: ${selector} shows hover and pressed, with a pointer cursor`, got.hover && got.pressed && got.cursor === 'pointer', got); };
	const off = async (selector) => { const got = await states(selector); check(`${tag}: ${selector} is still while a question is open`, !got.hover && !got.pressed && got.cursor === 'default', got); };
	for (const selector of ['button.tile', '[data-view=blocks]', '#shortcuts', '#restart']) await on(selector);
	for (const selector of ['.both', '#tab-l', '#tab-r']) await off(selector);
	await page.evaluate(() => { current.choose(current.options[0]); settle(); });
	for (const selector of ['#tab-l', '#tab-r', '.both', '#no-pair', '.why']) await on(selector);
	await page.evaluate(() => openCheck(0));
	for (const selector of ['.cell:first-child .pick', '.live .pick', '#none-yet']) await on(selector);
	await page.evaluate(() => pick(null));
	await on('#go');
	await page.context().close();
}

/** Keys only, from the first Tab to the end, with a wrong move of each kind. Focus is always somewhere, and shows. */
async function byKeys(browser, tag) {
	const page = await start(browser, { viewport: { width: 850, height: 680 } }, tag);
	let last = '';
	const ring = async (name) => {
		const focus = await page.evaluate(() => { const node = document.activeElement; return { on: node.id || node.ariaLabel || node.textContent, ok: node !== document.body && node.checkVisibility({ visibilityProperty: true }) && node.matches(':focus-visible') && getComputedStyle(node).outlineStyle !== 'none' }; });
		last = focus.on;
		check(`${tag}: after ${name} focus is on something, with its ring`, focus.ok, focus);
	};
	const key = async (name, wait) => {
		await page.keyboard.press(name);
		await ring(name);
		if (!wait) return;
		await until(page, wait);
		await ring(name);
	};
	const asked = () => window.lesson.question();
	const idle = () => !window.lesson.made().playing && window.lesson.made().phase !== 'ask' && queue.length === 0;
	const answer = async (right) => { const at = await page.evaluate(() => window.lesson.question().right); await key(String((right ? at : (at + 1) % 3) + 1)); };
	const at = async (test) => check(`${tag}: keys: ${test}`, await page.evaluate(`(({ board, l, r, phase, round, picks }) => ${test})(window.lesson.made())`), await made(page));
	await page.keyboard.press('ArrowLeft'); // before any focus: the arrow still plays
	await until(page, idle);
	await key('ArrowRight', () => window.lesson.made().over);
	check(`${tag}: focus moves to Continue`, last === 'go', last);
	await key('Enter', () => window.lesson.made().board === 'main');
	for (const [name, right] of [['ArrowLeft', true], ['b', false], ['n', true]]) {
		await key(name, asked);
		await answer(right);
		await until(page, idle);
		await key('Shift');
	}
	await at("board === 'main' && l === 0 && r === 5 && picks.join() === 'r'");
	for (const name of ['ArrowRight', 'ArrowLeft']) await key(name, idle);
	await key('ArrowLeft', () => window.lesson.made().over);
	await key('Enter', () => window.lesson.made().round === 0);
	for (const name of ['ArrowRight', 'ArrowRight', 'ArrowRight']) await key(name);
	check(`${tag}: arrows walk the values`, last === 'Rule out 18', last);
	await key('Enter', asked);
	await answer(false);
	await until(page, idle);
	await key('Shift');
	check(`${tag}: focus is back on the value`, last === 'Rule out 18', last);
	await key('n', () => window.lesson.made().over);
	await key('Enter', () => window.lesson.made().round === 1);
	await key('Enter', () => window.lesson.made().over); // the first value, 3, has the focus
	await key('Enter', () => window.lesson.made().board === 'transfer');
	for (const name of ['ArrowLeft', 'ArrowRight']) await key(name, idle);
	await key('ArrowRight', () => window.lesson.made().phase === 'end');
	const log = await page.evaluate(() => window.lesson.log().map((entry) => `${entry.questionId} ${entry.pickedId} ${entry.correct}`).join('; '));
	check(`${tag}: the log after keys`, log === 'first-touch r,l true; main r false; main-why 18 false; transfer r,l,l true', log);
	check(`${tag}: focus is on the one button at the end`, last === 'Replay' && await page.evaluate(() => document.querySelectorAll('.go').length === 1), last);
	await page.context().close();
}

/** Two quick taps in one place are one action, wherever they land and whatever comes up under the finger. */
async function byTouch(browser, tag) {
	const page = await start(browser, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, tag);
	const twice = async (selector, index = 0) => {
		await page.waitForTimeout(380);
		const b = await page.locator(selector).nth(index).boundingBox();
		const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
		await page.touchscreen.tap(x, y);
		await page.waitForTimeout(90);
		await page.touchscreen.tap(x, y);
		await page.waitForTimeout(150);
		return made(page);
	};
	await twice('#tab-r');
	await until(page, () => !window.lesson.made().playing);
	const last = await twice('#tab-l');
	check(`${tag}: a double tap on the last move does not skip its reason`, last.board === 'first-touch' && last.playing && last.reason, last);
	await until(page, () => window.lesson.made().over);
	// An answer at every place in the list, right and wrong. The order is random, so ask until each has come up.
	const left = new Set([0, 1, 2].flatMap((place) => [`${place} true`, `${place} false`]));
	for (let tries = 0; left.size && tries < 40; tries++) {
		const found = await page.evaluate((wanted) => {
			index = 1;
			open(DATA.lesson[1]);
			act('move-r');
			flush();
			const { right } = lesson.question();
			return wanted.map((one) => one.split(' ')).find(([place, good]) => (Number(place) === right) === (good === 'true'));
		}, [...left]);
		if (!found) continue;
		left.delete(found.join(' '));
		const after = await twice('button.tile', Number(found[0]));
		check(`${tag}: a double tap on answer ${found.join(' ')} presses nothing else`, after.phase === 'move' && after.wrong !== 'none' && after.picks.join() === 'r', after);
	}
	check(`${tag}: every place in the list was tried`, !left.size, [...left]);
	await page.evaluate(() => openCheck(0));
	const none = await twice('#none-yet');
	check(`${tag}: a double tap on None yet does not press Continue`, none.round === 0 && none.over, none);
	await page.evaluate(() => openCheck(1));
	const value = await twice('.cell:first-child .pick');
	check(`${tag}: a double tap on the right value does not skip its reason`, value.round === 1 && value.reason && !value.over, value);
	await page.context().close();
}

/** The browser's own text size at 200% has to make everything bigger, not only the page zoom. Chromium can set it. */
async function bigText(browser, tag) {
	const page = await start(browser, { viewport: { width: 850, height: 680 } }, tag);
	const size = () => page.evaluate(() => ['#goal', '.total', '.cell', '.tab', '.quiet', '.off'].map((one) => parseFloat(getComputedStyle(document.querySelector(one)).fontSize)));
	const main = () => page.evaluate(() => open(DATA.lesson[1]));
	const client = await page.context().newCDPSession(page);
	await page.setViewportSize({ width: 425, height: 340 });
	await main();
	const zoomed = await size();
	await page.setViewportSize({ width: 850, height: 680 });
	await client.send('Page.enable');
	await client.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
	await page.reload();
	await main();
	const big = await size();
	check(`${tag}: text size 200% does what zoom does`, big.every((value, i) => Math.abs(value - 2 * zoomed[i]) < .1), { big, zoomed });
	check(`${tag}: text size 200% has no sideways scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
	await page.context().close();
}

const began = Date.now();
const source = await readFile(url, 'utf8');
check('no middle dots', !/\u00b7|&middot;/.test(source));
check('no address in the page but its own', !/(src|href)="(?!data:)|url\(|@import|fetch\(/.test(source));
// The check catches a learner who only closes the gap. That learner drops the bigger value when a sum is too big, and
// the smaller one when it is not. A value is really out only when no partner that is still open can bring the sum closer.
const { list, target, rounds } = LESSON[1].check;
const byGap = rounds.map(({ sum: [a, b] }) => (a + b > target ? b : a));
check('a learner who only closes the gap fails the check', byGap.some((value, i) => value !== rounds[i].out), byGap);
for (const { sum: [a, b], out, fits } of rounds) {
	const ruled = a + b > target ? (list[0] === a ? b : null) : list.at(-1) === b ? a : null;
	check(`the sum ${a} + ${b} rules out ${out}`, ruled === out && (out === null ? fits[0] + fits[1] === target : list.every((value) => value === out || value + out !== target)), String(ruled));
}
// The example after a wrong 'both in' is about one value: the first sum rules out its partner, and it is in the only pair.
// It shares no number with a board, so it cannot be taken for the board above it.
const onBoards = new Set(LESSON.flatMap((one) => [one, ...(one.check ? [one.check] : [])]).flatMap((one) => [...one.list, one.target]));
const { small } = JSON.parse(source.match(/id="boards">([^<]*)</)[1]);
for (const [name, way] of [['both-over', 1], ['both-under', -1]]) {
	const { list, target } = small[name];
	const [out, open] = way > 0 ? [list.at(-1), list[0]] : [list[0], list.at(-1)];
	const pairs = list.flatMap((a, i) => list.slice(i + 1).map((b) => [a, b])).filter(([a, b]) => a + b === target);
	check(`${name}: ${out} is out, and ${open} is in the only pair`, list.every((value) => value === out || (value + out - target) * way > 0) && pairs.length === 1 && pairs[0].includes(open) && !list.includes(target), small[name]);
	check(`${name}: no number is on a board too`, ![...list, target].some((value) => onBoards.has(value)), [...list, target].filter((value) => onBoards.has(value)));
}
for (const [name, type, options] of [['chromium', chromium, { channel: process.env.PW_CHANNEL ?? 'chrome' }], ['webkit', webkit, {}]]) {
	if (only && only !== name) continue;
	const browser = await type.launch(options);
	try {
		const run = (part) => part(browser, name).catch((error) => check(`${name}: ${part.name} finishes`, false, error.message));
		await run(tours);
		// Each of these has a page of its own, and most of its time is spent waiting.
		await Promise.all([byMouse, byKeys, byTouch, ...(name === 'chromium' ? [bigText] : [])].map(run));
	} finally {
		await browser.close();
	}
}
for (const [what, detail] of [...failures].slice(0, 25)) console.log(`FAIL ${what}${detail ? `\n     ${detail.slice(0, 400)}` : ''}`);
console.log(`${tally.checks} checks, ${failures.size} failed, ${((Date.now() - began) / 1000).toFixed(0)}s. Most words: ${tally.play} in play, ${tally.asked} with a question.`);
process.exit(failures.size ? 1 : 0);
