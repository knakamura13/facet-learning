import { describe, expect, it } from 'vitest';
import { along, FLOW, seeded, stepTint, TreeEffects, WELCOME, welcomeLength, welcomeLift, type EffectsWorld } from './treeAmbient';

describe('tree ambient effects', () => {
	it('finds a point part of the way along a line', () => {
		const line = [
			[0, 0],
			[10, 0],
			[10, 10]
		] as const;
		expect(along(line, 0)).toEqual([0, 0]);
		expect(along(line, 0.5)).toEqual([10, 0]);
		expect(along(line, 0.75)).toEqual([10, 5]);
		expect(along(line, 2)).toEqual([10, 10]);
		expect(along([], 0.5)).toBeNull();
	});

	it('crossfades the tint toward the nearest branch, and out to none', () => {
		const weights = new Map<string, number>();
		for (let index = 0; index < 240; index++) stepTint(weights, 'foundations', 1 / 60);
		expect(weights.get('foundations')).toBe(1);
		stepTint(weights, 'data-structures', 1 / 60);
		expect(weights.get('foundations')!).toBeLessThan(1);
		expect(weights.get('data-structures')!).toBeGreaterThan(0);
		for (let index = 0; index < 600; index++) stepTint(weights, null, 1 / 60);
		expect(weights.size).toBe(0);
	});

	it('lights each step out from the branch after the one before, once', () => {
		expect(welcomeLift(0, 0)).toBe(0);
		expect(welcomeLift(0, WELCOME.length / 2)).toBeCloseTo(WELCOME.lift);
		expect(welcomeLift(2, WELCOME.length / 2)).toBeLessThan(welcomeLift(0, WELCOME.length / 2));
		expect(welcomeLift(3, welcomeLength(3))).toBe(0);
	});

	it('draws the same motes on every visit', () => {
		const [a, b] = [seeded(7), seeded(7)];
		expect([a(), a(), a()]).toEqual([b(), b(), b()]);
	});
});

/** A canvas context that draws nothing, for effects that are only stepped here. */
const blank = new Proxy({}, { get: () => () => ({ addColorStop: () => {} }) }) as unknown as CanvasRenderingContext2D;

const world: EffectsWorld = {
	routeTo: (key) => [`radar>${key}`],
	line: () => [
		[0, 0],
		[300, 0]
	]
};

describe('TreeEffects', () => {
	it('welcomes each branch once, lighting step by step, and stops after', () => {
		const fx = new TreeEffects();
		const nodes = [
			{ key: 'branch:b', depth: 0, edge: 'radar>branch:b' },
			{ key: 'path:p', depth: 2, edge: 'branch:b>path:p' }
		];
		fx.welcome('b', 10, nodes);
		expect(fx.welcomed('b')).toBe(true);
		const early = new Map<string, number>();
		fx.raise(early, 10 + WELCOME.length / 2);
		expect(early.get('branch:b')).toBeGreaterThan(early.get('path:p') ?? 0);
		expect(early.get('radar>branch:b')).toBe(early.get('branch:b'));
		// A second welcome for the same branch does nothing.
		fx.welcome('b', 20, nodes);
		const after = new Map<string, number>();
		fx.raise(after, 20 + WELCOME.length / 2);
		expect(after.size).toBe(0);
	});

	it('keeps the larger lift where the pointer already lights a node', () => {
		const fx = new TreeEffects();
		fx.burst([{ key: 'path:p', branchId: 'b' }], 0, world);
		const lit = new Map([['path:p', 0.4]]);
		fx.raise(lit, 0.1);
		expect(lit.get('path:p')).toBe(1);
		const later = new Map([['path:p', 0.4]]);
		fx.raise(later, 5);
		expect(later.get('path:p')).toBe(0.4);
	});

	it('runs a burst into the radar, then ripples, then is done', () => {
		const fx = new TreeEffects();
		fx.burst([{ key: 'path:p', branchId: 'b' }], 0, world);
		expect(fx.running).toBe(true);
		fx.drawFront(blank, 0.5, world, () => [0, 0]);
		fx.drawFront(blank, 1, world, () => [0, 0]);
		expect(fx.running).toBe(true);
		fx.drawFront(blank, 5, world, () => [0, 0]);
		expect(fx.running).toBe(false);
	});

	it('ends every running and queued effect at once when stopped', () => {
		const fx = new TreeEffects();
		fx.burst([{ key: 'path:p', branchId: 'b' }], 5, world);
		fx.welcome('b', 0, [{ key: 'branch:b', depth: 0, edge: null }]);
		fx.stop();
		expect(fx.running).toBe(false);
		const lit = new Map<string, number>();
		fx.raise(lit, 5.1);
		expect(lit.size).toBe(0);
	});

	it('starts flowing light now and then, never more than two at once', () => {
		const fx = new TreeEffects();
		const ends = [{ key: 'path:p', branchId: 'b' }];
		for (let time = 0; time < 30; time += 0.5) fx.flow(time, ends, world, () => 0);
		let count = 0;
		// Each running light draws once; count them through the routes they ask for.
		fx.drawFront(blank, 30, { ...world, line: (route) => (count++, world.line(route)) }, () => null);
		expect(count).toBeLessThanOrEqual(FLOW.most);
		expect(count).toBeGreaterThan(0);
	});
});
