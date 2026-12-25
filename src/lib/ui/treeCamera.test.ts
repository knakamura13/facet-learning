import { describe, expect, it } from 'vitest';
import { loadCurriculum } from '#lib/content/loadCurriculum.ts';
import {
	blend,
	branchCamera,
	clampCamera,
	DESKTOP_HOME_ZOOM,
	DOUBLE_CLICK_ZOOM,
	inLimits,
	minimapFit,
	minimapToWorld,
	minimapView,
	overshoot,
	RUBBER,
	stretchPan,
	stretchZoom,
	swoop,
	wheelZoomFactor,
	homeCamera,
	homeZoom,
	isHome,
	MAX_ZOOM,
	panBy,
	pathCamera,
	STRIP_FIT,
	toWorld,
	treeBounds,
	zoomAt
} from './treeCamera';
import { PATH_LABEL_ZOOM, toScreen } from './treeLabels';
import { HOME_ZOOM, PATH_ZOOM, layoutTree, withPlanned } from './treeLayout';

const layout = layoutTree(withPlanned(loadCurriculum('content/curriculum', 'content/decks')));
const bounds = treeBounds(layout);
const phone = { w: 390, h: 844 };

describe('tree camera', () => {
	it('rests at 0.36 on phone and landscape and 0.38 on desktop, radar centered', () => {
		expect(homeCamera('portrait')).toEqual({ x: 0, y: 0, zoom: HOME_ZOOM });
		expect(homeCamera('landscape').zoom).toBe(HOME_ZOOM);
		expect(homeCamera('desktop').zoom).toBe(DESKTOP_HOME_ZOOM);
		expect(isHome(homeCamera('desktop'), 'desktop')).toBe(true);
		expect(isHome({ x: 3, y: 0, zoom: HOME_ZOOM }, 'portrait')).toBe(false);
		expect(isHome({ x: 0, y: 0, zoom: 0.4 }, 'portrait')).toBe(false);
	});

	it('refits below a phone strip at a little under the whole-tree zoom, centered in what the strip leaves', () => {
		const covered = 117;
		const camera = homeCamera('portrait', covered);
		expect(camera.zoom).toBeCloseTo(HOME_ZOOM * STRIP_FIT);
		// The radar's center sits half the strip's height lower than the screen center.
		const [, y] = toScreen(camera, phone, [0, 0]);
		expect(y).toBeCloseTo(phone.h / 2 + covered / 2);
		expect(isHome(camera, 'portrait', covered)).toBe(true);
		expect(isHome(camera, 'portrait')).toBe(false);
		// The fit is the new minimum zoom, so Zoom out stops there.
		expect(homeZoom('portrait', covered)).toBeLessThan(homeZoom('portrait'));
		expect(zoomAt(camera, phone, [195, 422], 0.5, bounds, 'portrait', covered).zoom).toBeCloseTo(camera.zoom);
		expect(clampCamera({ x: 0, y: 0, zoom: 0.1 }, bounds, 'portrait', covered).zoom).toBeCloseTo(camera.zoom);
		// No strip, no change.
		expect(homeCamera('portrait', 0)).toEqual(homeCamera('portrait'));
	});

	it('fits a branch below the top chrome', () => {
		const plain = branchCamera(layout, 'foundations', phone)!;
		const below = branchCamera(layout, 'foundations', phone, 117)!;
		expect(below.zoom).toBeLessThanOrEqual(plain.zoom);
		// The branch's center sits half the chrome's height lower than the screen center.
		const [, y] = toScreen(below, phone, [plain.x, plain.y]);
		expect(y).toBeCloseTo(phone.h / 2 + 117 / 2);
		expect(branchCamera(layout, 'foundations', phone, 0)).toEqual(plain);
	});

	it('fits a branch above the phone bar: every node in the band between the chrome and the bar, paths labeled (#208)', () => {
		for (const branch of new Set(layout.nodes.filter((node) => node.kind === 'branch' && !node.planned).map((node) => node.branchId))) {
			const camera = branchCamera(layout, branch, phone, 117, 98)!;
			expect(camera.zoom).toBeGreaterThanOrEqual(PATH_LABEL_ZOOM);
			for (const node of layout.nodes.filter((one) => one.branchId === branch && (one.kind === 'branch' || one.kind === 'path'))) {
				const [x, y] = toScreen(camera, phone, [node.x, node.y]);
				// Fitted with 64px of padding when the branch fits; a branch too big to fit at the label zoom may run past it.
				if (camera.zoom > PATH_LABEL_ZOOM * 1.15 + 1e-9) {
					expect(y).toBeGreaterThan(117);
					expect(y).toBeLessThan(phone.h - 98);
					expect(x).toBeGreaterThan(0);
					expect(x).toBeLessThan(phone.w);
				}
			}
			// Either way the branch's center sits in the middle of the band.
			const ys = layout.nodes.filter((one) => one.branchId === branch && (one.kind === 'branch' || one.kind === 'path')).map((one) => one.y);
			const [, mid] = toScreen(camera, phone, [camera.x, (Math.min(...ys) + Math.max(...ys)) / 2]);
			expect(mid).toBeCloseTo((117 + phone.h - 98) / 2);
		}
	});

	it('zooms around a point, keeping the world point under it still', () => {
		const camera = { x: 40, y: -60, zoom: 0.8 };
		const at = [100, 200] as const;
		const before = toWorld(camera, phone, at);
		const after = zoomAt(camera, phone, at, 1.5, bounds, 'portrait');
		expect(after.zoom).toBeCloseTo(1.2);
		const [x, y] = toScreen(after, phone, before);
		expect(x).toBeCloseTo(at[0]);
		expect(y).toBeCloseTo(at[1]);
	});

	it('never zooms out past the whole tree or in past the limit', () => {
		expect(zoomAt(homeCamera('portrait'), phone, [195, 422], 0.5, bounds, 'portrait').zoom).toBe(HOME_ZOOM);
		expect(zoomAt({ x: 0, y: 0, zoom: 2 }, phone, [195, 422], 10, bounds, 'portrait').zoom).toBe(MAX_ZOOM);
		expect(clampCamera({ x: 0, y: 0, zoom: 0.1 }, bounds, 'desktop').zoom).toBe(DESKTOP_HOME_ZOOM);
	});

	it('pans with the drag and keeps the screen center over the tree', () => {
		const moved = panBy({ x: 0, y: 0, zoom: 0.5 }, 50, -20, bounds, 'portrait');
		expect(moved).toEqual({ x: -100, y: 40, zoom: 0.5 });
		const far = panBy({ x: 0, y: 0, zoom: 0.5 }, -1e6, -1e6, bounds, 'portrait');
		expect(far.x).toBe(bounds.maxX);
		expect(far.y).toBe(bounds.maxY);
	});

	it('opens a path at the path zoom, centered on the path and its fan', () => {
		const camera = pathCamera(layout, 'arrays-and-strings')!;
		expect(camera.zoom).toBe(PATH_ZOOM);
		const items = layout.nodes.filter((node) => node.pathId === 'arrays-and-strings');
		for (const node of items) {
			const [x, y] = toScreen(camera, phone, [node.x, node.y]);
			expect(x).toBeGreaterThan(0);
			expect(x).toBeLessThan(phone.w);
			expect(y).toBeGreaterThan(0);
			expect(y).toBeLessThan(phone.h);
		}
		expect(pathCamera(layout, 'no-such-path')).toBeNull();
	});

	it('opens a branch at a zoom that labels its paths, with every path on screen where it fits', () => {
		for (const branch of layout.nodes.filter((node) => node.kind === 'branch')) {
			const camera = branchCamera(layout, branch.id, { w: 1440, h: 900 })!;
			expect(camera.zoom).toBeGreaterThan(PATH_LABEL_ZOOM);
			const paths = layout.nodes.filter((node) => node.branchId === branch.id && node.kind === 'path');
			for (const node of paths) {
				const [x, y] = toScreen(camera, { w: 1440, h: 900 }, [node.x, node.y]);
				expect(x).toBeGreaterThan(0);
				expect(y).toBeGreaterThan(0);
				expect(x).toBeLessThan(1440);
				expect(y).toBeLessThan(900);
			}
		}
	});

	it('never opens a branch below the path-label zoom, even where it cannot fit', () => {
		const camera = branchCamera(layout, 'sequences-and-search', { w: 200, h: 200 })!;
		expect(camera.zoom).toBeGreaterThan(PATH_LABEL_ZOOM);
		expect(camera.zoom).toBeLessThan(PATH_LABEL_ZOOM * 1.2);
	});

	it('blends between two cameras, the zoom on a log scale', () => {
		const a = { x: 0, y: 0, zoom: 0.36 };
		const b = { x: 100, y: 50, zoom: 2.4 };
		expect(blend(a, b, 0)).toEqual(a);
		expect(blend(a, b, 1).zoom).toBeCloseTo(2.4);
		expect(blend(a, b, 0.5).zoom).toBeCloseTo(Math.sqrt(0.36 * 2.4));
	});
});

describe('mouse and trackpad (2026-12-01)', () => {
	const box = { w: 1440, h: 900 };

	it('zooms in on a wheel up and out on a wheel down, a pinch faster, never more than a notch at once', () => {
		expect(wheelZoomFactor(-100, 0, false)).toBeGreaterThan(1);
		expect(wheelZoomFactor(100, 0, false)).toBeLessThan(1);
		expect(wheelZoomFactor(-10, 0, true)).toBeGreaterThan(wheelZoomFactor(-10, 0, false));
		expect(wheelZoomFactor(-5000, 0, false)).toBe(wheelZoomFactor(-120, 0, false));
		// Line mode counts each line as 40px.
		expect(wheelZoomFactor(-1, 1, false)).toBeCloseTo(wheelZoomFactor(-40, 0, false));
	});

	it('pans freely inside the limits, and gives less and less past them', () => {
		const camera = { x: 0, y: 0, zoom: 1 };
		expect(stretchPan(camera, 30, -20, bounds, 'desktop')).toEqual(panBy(camera, 30, -20, bounds, 'desktop'));
		// At the left limit, dragging right pushes further out.
		let past = { x: bounds.minX, y: 0, zoom: 1 };
		const steps: number[] = [];
		for (let index = 0; index < 40; index++) {
			const next = stretchPan(past, 20, 0, bounds, 'desktop');
			steps.push(past.x - next.x);
			past = next;
		}
		expect(steps[0]).toBeCloseTo(20);
		expect(steps.at(-1)!).toBeLessThan(steps[1]!);
		expect(overshoot(past, bounds, 'desktop').x).toBeGreaterThan(-RUBBER.px);
		// Dragging back in is never resisted.
		expect(past.x - stretchPan(past, -20, 0, bounds, 'desktop').x).toBeCloseTo(-20);
		expect(inLimits(past, bounds, 'desktop')).toBe(false);
		expect(inLimits(clampCamera(past, bounds, 'desktop'), bounds, 'desktop')).toBe(true);
	});

	it('zooms past the limits with resistance, keeping the point under the pointer', () => {
		let camera = { x: 0, y: 0, zoom: MAX_ZOOM };
		const at = [900, 300] as const;
		const world = toWorld(camera, box, at);
		for (let index = 0; index < 60; index++) camera = stretchZoom(camera, box, at, 1.05, bounds, 'desktop');
		expect(camera.zoom).toBeGreaterThan(MAX_ZOOM);
		expect(Math.log(camera.zoom / MAX_ZOOM)).toBeLessThan(RUBBER.zoom);
		const after = toWorld(camera, box, at);
		expect(after[0]).toBeCloseTo(world[0]);
		expect(after[1]).toBeCloseTo(world[1]);
	});

	it('swoops: starts and ends where asked, and a long trip pulls out on the way', () => {
		const a = { x: -800, y: 0, zoom: 2 };
		const b = { x: 800, y: 200, zoom: 2 };
		const trip = swoop(a, b, box);
		expect(trip.at(0).x).toBeCloseTo(a.x);
		expect(trip.at(0).zoom).toBeCloseTo(a.zoom);
		expect(trip.at(1)).toEqual(b);
		expect(trip.at(0.5).zoom).toBeLessThan(1.5);
		expect(trip.ms).toBeGreaterThanOrEqual(300);
		expect(trip.ms).toBeLessThanOrEqual(900);
		// A zoom in place is a straight zoom, through every zoom between.
		const zoom = swoop({ x: 10, y: 10, zoom: 0.5 }, { x: 10, y: 10, zoom: 2 }, box);
		expect(zoom.at(0.5)).toMatchObject({ x: 10, y: 10 });
		expect(zoom.at(0.5).zoom).toBeCloseTo(1);
	});

	it('maps the minimap to the tree and back', () => {
		const fit = minimapFit(bounds, 94, 9);
		const view = minimapView(fit, 94, { x: fit.cx, y: fit.cy, zoom: 1 }, box);
		expect(view.x + view.w / 2).toBeCloseTo(47);
		expect(view.y + view.h / 2).toBeCloseTo(47);
		const corner = minimapToWorld(fit, 94, [9, 47]);
		expect(corner[0]).toBeCloseTo(fit.cx - (bounds.maxX - bounds.minX > bounds.maxY - bounds.minY ? (bounds.maxX - bounds.minX) / 2 : (bounds.maxY - bounds.minY) / 2));
		expect(DOUBLE_CLICK_ZOOM).toBe(2);
	});
});
