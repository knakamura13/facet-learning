import { afterEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

const script = readFileSync('static/layout.js', 'utf8');

/** Runs static/layout.js against a fake window and returns <html>'s dataset and the resize hook. */
function run(width: number, height: number) {
	const dataset: Record<string, string> = {};
	let onResize = () => {};
	const win = {
		innerWidth: width,
		innerHeight: height,
		addEventListener: (_type: string, listener: () => void) => (onResize = listener)
	};
	vi.stubGlobal('window', win);
	vi.stubGlobal('document', { documentElement: { dataset } });
	new Function(script)();
	return {
		dataset,
		resize(w: number, h: number) {
			win.innerWidth = w;
			win.innerHeight = h;
			onResize();
		}
	};
}

afterEach(() => {
	vi.unstubAllGlobals();
});

it.each([
	[390, 844, 'portrait', 'sheet', 'fullscreen'],
	[844, 390, 'landscape', 'centered', 'drawer'],
	[1023, 1100, 'portrait', 'sheet', 'fullscreen'],
	[1023, 700, 'landscape', 'centered', 'drawer'],
	[1024, 1100, 'desktop', 'centered', 'drawer'],
	[1440, 900, 'desktop', 'centered', 'drawer']
] as const)('selects surfaces at %i by %i', (width, height, layout, dialog, view) => {
	expect(run(width, height).dataset).toEqual({ layout, dialog, view });
});

it('follows a rotation', () => {
	const page = run(390, 844);
	page.resize(844, 390);
	expect(page.dataset).toEqual({ layout: 'landscape', dialog: 'centered', view: 'drawer' });
});

it('loads before the app so the first paint has a layout', () => {
	const html = readFileSync('src/app.html', 'utf8');
	const head = html.slice(0, html.indexOf('</head>'));
	expect(head).toContain('<script src="%sveltekit.assets%/layout.js"></script>');
	expect(head.indexOf('layout.js')).toBeLessThan(head.indexOf('%sveltekit.head%'));
});
