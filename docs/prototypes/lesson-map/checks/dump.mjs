// Prints every value the page can show, for content.py to check against its own arithmetic.
import { Core } from './core.mjs';

const { BOARDS, STORIES, Q } = Core;
const own = Object.values(Q).filter((q) => q.type !== 'outside');
const text = (q, id) => q.options.find((o) => o.id === id).text;

const moves = own.filter((q) => q.type === 'move').map((q) => ({
	question: q.id, board: q.input, l: q.l, r: q.r, look: Boolean(q.look), right: q.right[0],
	sum: BOARDS[q.input].list[q.l] + BOARDS[q.input].list[q.r],
	wrong: Object.fromEntries(Object.entries(q.followUps).map(([pick, f]) => [pick, f.result]))
}));
const whys = own.filter((q) => q.type === 'why').map((q) => ({ question: q.id, ...BOARDS[q.input], dropped: q.dropped, skipped: q.skipped, rightText: text(q, 'bound') }));
const costs = own.filter((q) => q.type === 'cost').map((q) => ({
	question: q.id, n: q.n, rightText: text(q, 'ends'), pairs: (q.n * (q.n - 1)) / 2, pairsText: text(q, 'pairs'), halvings: Number(text(q, 'halve').match(/\d+/)[0]),
	small: q.k, smallList: q.list, smallOptions: q.followUps.pairs.options.map((o) => o.text)
}));
const stories = Object.fromEntries(Object.entries(STORIES).map(([id, s]) => [id, { small: s.small, total: s.total, phrases: s.phrases.map(([t]) => t), smallPrompt: Object.values(Q).find((q) => q.type === 'plan' && q.input === id).followUps.window.prompt }]));
const questions = own.map((q) => ({ id: q.id, right: q.right, options: q.options, followUps: Object.fromEntries(Object.entries(q.followUps).map(([pick, f]) => [pick, { prompt: f.prompt, options: f.options, correct: f.correct, idea: Core.IDEAS[f.idea].name }])) }));

// Every string the learner can read, so that any sum written in a sentence is checked too.
const texts = [];
const collect = (v) => (typeof v === 'string' ? texts.push(v) : v && typeof v === 'object' ? Object.values(v).forEach(collect) : null);
collect(own);
collect(Core.IDEAS);

console.log(JSON.stringify({ texts, guides: Object.fromEntries(Object.entries(Core.IDEAS).map(([id, i]) => [id, i.guide ?? null])), boards: BOARDS, moves, whys, costs, stories, questions }));
