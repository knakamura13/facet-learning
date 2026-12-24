// Proves that the map depends on the attempt list and nothing else: any load order gives the same map.
// Run from the repo root:  node docs/prototypes/lesson-map/checks/derive.mjs
import { Core } from './core.mjs';

const { Q, SETS, SKILLS, HISTORIES } = Core;
let checks = 0;
const problems = new Set();
const check = (ok, what) => { checks += 1; if (!ok) problems.add(what); };

// A small seeded generator, so a failure can be repeated.
let seed = 20261223;
const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pickOne = (list) => list[Math.floor(random() * list.length)];
const shuffle = (list) => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

const map = (log) => JSON.stringify(Core.derive(log));

let clock = Date.UTC(2026, 11, 1);
/** One answered question. Some share a millisecond, so that ties on `at` are tested as well. */
function answer(questionId, pick) {
	clock += random() < 0.15 ? 0 : 1000 + Math.floor(random() * 90000);
	const q = Q[questionId];
	const at = new Date(clock);
	return { id: Math.floor(random() * 1e12).toString(36), at: at.toISOString(), day: at.toISOString().slice(0, 10), deckId: q.deckId, questionId, pickedId: pick ?? q.right[0], correct: !pick, ...(pick ? { followUp: { pickedId: 'x', correct: random() < 0.5 } } : {}) };
}

function sameInAnyOrder(log, name) {
	const expected = map(log);
	for (let i = 0; i < 12; i++) {
		check(map(shuffle(log)) === expected, `${name}: a shuffled list gives another map`);
		check(map(shuffle([...log, ...log.filter(() => random() < 0.5)])) === expected, `${name}: a list with repeated attempts gives another map`);
	}
	check(map(structuredClone(log)) === expected, `${name}: a second run gives another map`);
}

for (const [name, history] of Object.entries(HISTORIES)) sameInAnyOrder(Core.sample(history.entries, Date.UTC(2026, 11, 20)), `sample "${name}"`);

const promises = [];
function stepsNeeded(before, skillId) {
	const log = [...before];
	const at = clock;
	clock += 1000; // a real learner never answers twice in one millisecond
	let steps = 0;
	for (let n = 0; n < 40; n++) {
		const { skills } = Core.derive(log);
		const skill = skills.find((s) => s.id === skillId);
		if (skill.state === 'solid') break;
		steps += 1;
		const set = SETS.find((s) => s.id === skill.next.set);
		const count = (id) => log.filter((a) => a.questionId === id).length;
		const top = Math.max(...set.questions.map(count));
		for (const id of set.questions.slice(skill.next.type === 'continue' ? set.questions.findIndex((q) => count(q) < top) : 0)) { clock += 1000; log.push(answer(id)); }
	}
	clock = at + 40 * 5 * 91000;
	return steps;
}

/** A learner who always takes the offered step and misses each question with the given chance. */
function learner(chance, steps, leaves = 0) {
	const log = [];
	const asked = [];
	for (let n = 0; n < steps; n++) {
		const { next, skills } = Core.derive(log);
		if (!next) { check(skills.every((s) => s.state === 'solid'), 'no next step although a skill is not solid'); break; }
		const set = SETS.find((s) => s.id === next.set);
		const count = (id) => log.filter((a) => a.questionId === id).length;
		const top = Math.max(...set.questions.map(count));
		const from = next.type === 'continue' ? set.questions.findIndex((id) => count(id) < top) : 0;
		// "Steps left" must be the number of sittings a learner with no more mistakes still needs.
		const skill = skills.find((s) => s.id === next.skill);
		if (skill.state === 'slipped' || skill.state === 'started') promises.push([skill.left.length, stepsNeeded(log, next.skill), `${skill.id}: ${skill.left.join(' / ')}`]);
		if (next.again) check(log.filter((a) => !a.correct && Q[a.questionId].followUps[a.pickedId]?.slip === next.slip).length > 1, `"missed more than once" names ${next.slip}, which was missed once`);
		if (next.type === 'look' || next.type === 'guided') check(skill.left.includes('A guided board') || next.type !== 'guided', 'a guided board is next, and "what is left" does not list it');
		if (next.type === 'look' && next.again) check(skill.left.includes('A worked case'), 'a worked case is next, and "what is left" does not list it');
		if (next.type === 'guided') check(!SETS.some((s) => s.mode === 'alone' && s.questions.includes(set.questions[0])) && Q[set.questions[0]].guided, `${set.id} is not a guided board`);
		if (next.type === 'look' || next.type === 'guided') {
			const missed = [...log].sort((a, b) => (`${b.at} ${b.id}` < `${a.at} ${a.id}` ? -1 : 1)).find((a) => !a.correct && Q[a.questionId].followUps[a.pickedId]?.slip === next.slip);
			check(Q[set.questions[0]].input !== Q[missed.questionId].input, `second look ${set.id} repeats the input that was missed`);
			check(Object.values(Q[set.questions[0]].followUps).some((f) => f.slip === next.slip), `second look ${set.id}: the old wrong pick would be right, or is not on offer`);
		}
		if (next.fresh) check(!log.some((a) => Q[a.questionId].input === Q[set.questions[0]].input), `${set.id} is called new but was seen`);
		check(!set.held, 'the map offers the next-day list');
		asked.push(set.id);
		for (const id of set.questions.slice(from)) {
			const wrong = Object.keys(Q[id].followUps);
			log.push(answer(id, wrong.length && random() < chance ? pickOne(wrong) : undefined));
			if (random() < leaves) break;
		}
	}
	return { log, asked, end: Core.derive(log) };
}

const perfect = learner(0, 60);
check(perfect.end.skills.every((s) => s.state === 'solid'), 'a learner with no mistakes never finishes');
check(new Set(perfect.asked).size === perfect.asked.length, `a learner with no mistakes is sent back to the same questions: ${perfect.asked}`);
sameInAnyOrder(perfect.log, 'perfect learner');

let finished = 0;
for (let i = 0; i < 300; i++) {
	const run = learner([0.1, 0.3, 0.6, 1][i % 4], 25, i % 3 === 0 ? 0.25 : 0);
	sameInAnyOrder(run.log, `random learner ${i}`);
	if (run.end.skills.every((s) => s.state === 'solid')) finished += 1;
	// Attempts in any order at all, not only the offered one.
	const wild = Array.from({ length: 40 }, () => { const q = pickOne(Object.values(Q)); const wrong = Object.keys(q.followUps); return answer(q.id, wrong.length && random() < 0.5 ? pickOne(wrong) : undefined); });
	sameInAnyOrder(wild, `random list ${i}`);
	const { next, skills } = Core.derive(wild);
	check(Boolean(next) !== skills.every((s) => s.state === 'solid'), `random list ${i}: a next step is missing or not needed`);
}

// A guided board shows most of the moves, so it must not repair a slip or make a skill solid.
{
	const missed = [...HISTORIES.twice.entries];
	const step = Core.derive(Core.sample(missed)).next;
	check(step.type === 'guided', `two misses lead to ${step.type}, not to a guided board`);
	const after = Core.derive(Core.sample([...missed, [Core.setById(step.set).questions[0]]]));
	check(after.next.type === 'look' && after.skills.find((s) => s.id === 'choose-moving-end').state === 'slipped', 'a guided board counts as a repair');
}

{
	// A pick made under a worked case does not repair a slip either.
	const missed = [...HISTORIES.start.entries, ...Core.setById('lesson').questions.map((id) => (id === 'jars/plan' ? [id, 'store'] : [id])), ['clips/plan', 'store']];
	const step = Core.derive(Core.sample(missed)).next;
	const after = Core.derive(Core.sample([...missed, [Core.setById(step.set).questions[0]]]));
	check(step.type === 'look' && step.again && after.next.type === 'look' && !after.next.again, 'a worked case counts as a repair, or is offered twice');
}
for (const [said, needed, what] of promises) check(said === needed, `the map says ${said} steps left, and it takes ${needed}: ${what}`);

// The case the study found: after a lesson with no mistakes, the next step must be something new.
const lesson = Core.derive(Core.sample([...HISTORIES.start.entries, ...SETS.find((s) => s.id === 'lesson').questions.map((id) => [id])]));
check(lesson.next.type === 'alone' && lesson.next.set === 'alone-a' && lesson.next.fresh, 'after a perfect lesson the next step is not the transfer list');

console.log(`${checks} checks, ${problems.size} problems. Order with no mistakes: ${perfect.asked.join(', ')}`);
for (const p of [...problems].slice(0, 20)) console.log(' -', p);
process.exit(problems.size ? 1 : 0);
