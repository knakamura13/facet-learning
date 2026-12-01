import { describe, expect, it } from 'vitest';
import { HOVER, LAG, MAX_OFFSET, TreeMotion, TUG, type MotionInput, type MotionNode } from './treeMotion';

const FRAME = 1 / 60;

const node = (key: string, x: number, y: number, extra: Partial<MotionNode> = {}): MotionNode => ({
	key,
	kind: 'path',
	x,
	y,
	parent: null,
	from: null,
	depth: 2,
	...extra
});

const input = (nodes: MotionNode[], extra: Partial<MotionInput> = {}): MotionInput => ({
	nodes,
	hover: null,
	lit: new Map(),
	time: 0,
	sway: 0,
	reduced: false,
	intro: false,
	...extra
});

/** Steps `seconds` of frames, returning whether the last frame still moved. */
function run(motion: TreeMotion, seconds: number, frame: (index: number) => MotionInput): boolean {
	let moving = false;
	for (let index = 0; index < Math.round(seconds / FRAME); index++) moving = motion.step(FRAME, frame(index));
	return moving;
}

describe('TreeMotion', () => {
	it('rests where it is put when nothing moves', () => {
		const motion = new TreeMotion();
		expect(run(motion, 0.5, () => input([node('path:a', 100, 100)]))).toBe(false);
		expect(motion.pose('path:a')).toMatchObject({ dx: 0, dy: 0, scale: 1, reveal: 1 });
	});

	it('lags behind a camera move, wobbles past its spot once, and settles', () => {
		const motion = new TreeMotion();
		motion.step(FRAME, input([node('path:a', 100, 100)]));
		// The camera carries the node 10px right each frame for a quarter second.
		run(motion, 0.25, (index) => input([node('path:a', 110 + index * 10, 100)]));
		const lagging = motion.pose('path:a').dx;
		expect(lagging).toBeLessThan(-2);
		expect(lagging).toBeGreaterThanOrEqual(-MAX_OFFSET);
		let overshot = false;
		const at = 100 + 25 * 10;
		for (let index = 0; index < 120; index++) {
			motion.step(FRAME, input([node('path:a', at, 100)]));
			if (motion.pose('path:a').dx > 0.1) overshot = true;
		}
		expect(overshot).toBe(true);
		expect(run(motion, 2, () => input([node('path:a', at, 100)]))).toBe(false);
		expect(Math.abs(motion.pose('path:a').dx)).toBeLessThan(0.05);
	});

	it('lags branches least and skills most', () => {
		expect(LAG.branch).toBeLessThan(LAG.path);
		expect(LAG.path).toBeLessThan(LAG.skill);
		const motion = new TreeMotion();
		const nodes = (shift: number) => [node('branch:b', 100 + shift, 0, { kind: 'branch', depth: 1 }), node('skill:s', 300 + shift, 0, { kind: 'skill', depth: 3 })];
		motion.step(FRAME, input(nodes(0)));
		run(motion, 0.1, (index) => input(nodes((index + 1) * 8)));
		expect(Math.abs(motion.pose('branch:b').dx)).toBeLessThan(Math.abs(motion.pose('skill:s').dx));
	});

	it('takes a jump as large as a resize as a cut, not motion', () => {
		const motion = new TreeMotion();
		motion.step(FRAME, input([node('path:a', 0, 0)]));
		motion.step(FRAME, input([node('path:a', 600, 0)]));
		expect(motion.pose('path:a').dx).toBe(0);
	});

	it('grows the hovered node, and its near neighbors lean away while far ones stay', () => {
		const motion = new TreeMotion();
		const nodes = [node('path:a', 100, 100), node('path:near', 140, 100), node('path:far', 400, 100)];
		run(motion, 1.5, () => input(nodes, { hover: 'path:a' }));
		expect(motion.pose('path:a').scale).toBeCloseTo(HOVER.scale, 2);
		expect(motion.pose('path:near').dx).toBeGreaterThan(1);
		expect(motion.pose('path:far').dx).toBe(0);
		// The pointer leaves: everything goes back.
		run(motion, 2, () => input(nodes));
		expect(motion.pose('path:a').scale).toBeCloseTo(1, 3);
		expect(Math.abs(motion.pose('path:near').dx)).toBeLessThan(0.05);
	});

	it("grows a path's new skills out of the path one after another", () => {
		const motion = new TreeMotion();
		const path = node('path:a', 100, 100);
		motion.step(FRAME, input([path]));
		const fan = [path, node('skill:1', 160, 100, { kind: 'skill', parent: 'path:a', depth: 3 }), node('skill:2', 160, 140, { kind: 'skill', parent: 'path:a', depth: 3 })];
		motion.step(FRAME, input(fan));
		// Born at the path, at almost no size: the first has just begun to grow, the second waits.
		expect(motion.pose('skill:1').dx).toBeLessThan(-50);
		expect(motion.pose('skill:1').scale).toBeLessThan(0.1);
		expect(motion.pose('skill:2')).toMatchObject({ dx: -60, scale: 0 });
		run(motion, 0.05, () => input(fan));
		expect(motion.pose('skill:1').reveal).toBeGreaterThan(motion.pose('skill:2').reveal);
		run(motion, 2, () => input(fan));
		expect(motion.pose('skill:2')).toMatchObject({ reveal: 1 });
		expect(Math.abs(motion.pose('skill:2').dx)).toBeLessThan(0.05);
	});

	it('grows the first tree in from the radar, branches before paths, only when asked', () => {
		const tree = [node('branch:b', 100, 0, { kind: 'branch', depth: 1, from: [0, 0] }), node('path:p', 200, 0, { parent: 'branch:b', depth: 2 })];
		const plain = new TreeMotion();
		plain.step(FRAME, input(tree));
		expect(plain.pose('branch:b').reveal).toBe(1);
		const intro = new TreeMotion();
		intro.step(FRAME, input(tree, { intro: true }));
		expect(intro.pose('branch:b').dx).toBeLessThan(-90);
		expect(intro.pose('branch:b').scale).toBeLessThan(0.1);
		run(intro, 0.06, () => input(tree, { intro: true }));
		expect(intro.pose('branch:b').reveal).toBeGreaterThan(intro.pose('path:p').reveal);
	});

	it('moves nothing under Reduce effects, and lifts at once', () => {
		const motion = new TreeMotion();
		const lit = new Map([['path:a', 1]]);
		motion.step(FRAME, input([node('path:a', 0, 0)], { reduced: true }));
		const moving = motion.step(FRAME, input([node('path:a', 50, 0), node('skill:s', 90, 0, { kind: 'skill', parent: 'path:a' })], { reduced: true, hover: 'path:a', lit, sway: 3 }));
		expect(motion.pose('path:a')).toMatchObject({ dx: 0, dy: 0, scale: 1, lift: 1 });
		expect(motion.pose('skill:s')).toMatchObject({ reveal: 1, scale: 1 });
		expect(moving).toBe(false);
	});

	it('eases lift in and out for nodes and edges', () => {
		const motion = new TreeMotion();
		const nodes = [node('path:a', 0, 0)];
		motion.step(FRAME, input(nodes, { lit: new Map([['path:a', 1], ['branch:b>path:a', 0.5]]) }));
		expect(motion.lift('path:a')).toBeGreaterThan(0);
		expect(motion.lift('path:a')).toBeLessThan(1);
		run(motion, 1, () => input(nodes, { lit: new Map([['path:a', 1], ['branch:b>path:a', 0.5]]) }));
		expect(motion.lift('path:a')).toBe(1);
		expect(motion.lift('branch:b>path:a')).toBe(0.5);
		run(motion, 1, () => input(nodes));
		expect(motion.lift('path:a')).toBe(0);
	});

	it('sways a little at rest and keeps moving while it does', () => {
		const motion = new TreeMotion();
		const moving = run(motion, 2, (index) => input([node('path:a', 0, 0)], { sway: 1.5, time: index * FRAME }));
		expect(moving).toBe(true);
		expect(Math.hypot(motion.pose('path:a').dx, motion.pose('path:a').dy)).toBeLessThanOrEqual(1.5 * Math.SQRT2 + 0.2);
	});

	it('tugs a held node on an elastic leash, pulls neighbors part way, and lets go', () => {
		const motion = new TreeMotion();
		const nodes = [node('path:a', 100, 100), node('path:near', 160, 100), node('path:far', 600, 100)];
		run(motion, 1.5, () => input(nodes, { tug: { key: 'path:a', dx: 300, dy: 0 } }));
		const held = motion.pose('path:a').dx;
		// Never past the leash's reach, however far the pointer goes.
		expect(held).toBeGreaterThan(TUG.reach * 0.9);
		expect(held).toBeLessThanOrEqual(TUG.reach + 1);
		expect(motion.pose('path:near').dx).toBeGreaterThan(1);
		expect(motion.pose('path:near').dx).toBeLessThan(held);
		expect(motion.pose('path:far').dx).toBe(0);
		run(motion, 3, () => input(nodes));
		expect(Math.abs(motion.pose('path:a').dx)).toBeLessThan(0.05);
	});
});
