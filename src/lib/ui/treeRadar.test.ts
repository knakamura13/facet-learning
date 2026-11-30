import { describe, expect, it } from 'vitest';
import { RADAR, RADAR_FLOOR, glowStrength, radarStops, radarVertices, Spring } from './treeRadar';
import type { RadarAxis } from './treeScene';

const axes: RadarAxis[] = [
	{ branchId: 'a', angle: -Math.PI / 2, value: 0, color: '#111111' },
	{ branchId: 'b', angle: 0, value: 0.5, color: '#222222' },
	{ branchId: 'c', angle: Math.PI / 2, value: 1, color: '#333333' }
];

describe('progress radar', () => {
	it('puts each corner at its share of the 100% ring, never below the 8% floor or past the ring', () => {
		const vertices = radarVertices(axes, [0, 0.5, 1.4], 200);
		expect(vertices.map((vertex) => vertex.r)).toEqual([RADAR_FLOOR * 200, 100, 200]);
	});

	it('colors each branch hard up to halfway to its neighbors', () => {
		const { start, stops } = radarStops(radarVertices(axes, [1, 1, 1], 100));
		expect(start).toBe(-Math.PI / 2);
		// Corners at 0, 1/4 and 1/2 of a turn from the first: edges at 1/8, 3/8 and 3/4.
		expect(stops).toEqual([
			[0, '#111111'],
			[0.125, '#111111'],
			[0.125, '#222222'],
			[0.375, '#222222'],
			[0.375, '#333333'],
			[0.75, '#333333'],
			[0.75, '#111111'],
			[1, '#111111']
		]);
	});

	it('breathes the glow slowly, and holds it still under Reduce effects', () => {
		expect(glowStrength(0, true)).toBe(RADAR.glow);
		expect(glowStrength(1250, true)).toBe(RADAR.glow);
		expect(glowStrength(1250, false)).toBeCloseTo(RADAR.glow);
		expect(glowStrength(3750, false)).toBeCloseTo(RADAR.glow * 0.6);
	});

	it('springs to a new value and settles exactly on it', () => {
		const spring = new Spring(0);
		spring.target = 0.5;
		let steps = 0;
		while (spring.step(1 / 60) && steps < 600) steps++;
		expect(spring.value).toBe(0.5);
		expect(steps).toBeLessThan(600);
		expect(spring.step(1 / 60)).toBe(false);
	});
});
