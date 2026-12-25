/**
 * What is open over the tree or Settings, kept in the browser's history (shallow routing), so that Back
 * closes the top one. Each layer is one history entry, and `page.state.layers` lists the open ones,
 * bottom first. Whatever closes a layer (X, Escape, the scrim, the node again) goes back over its
 * entry, so no dead entry is left for Back to stop on. The state outlives a reload.
 *
 * A path and a branch share one entry: opening another from it takes its place.
 */
import { goto } from '$app/navigation';
import type { Navigation } from '$app/navigation';
import { resolve } from '$app/paths';
import { page } from '$app/state';
import type { TreeCamera } from '#lib/ui/treeLabels.ts';

/** `from`: where the camera was when it opened, for Back. Left out at the whole tree. */
export type NodeLayer = { id: string; from?: TreeCamera } & (
	/** `row`: the row the learner tapped in the path's sheet, by node key. */
	{ kind: 'path'; row?: string } | { kind: 'branch' }
);

export type Layer = NodeLayer | { kind: 'list' } | { kind: 'settings' } | { kind: 'depth' } | { kind: 'flags' } | { kind: 'flag'; id: string };

const isNode = (layer: Layer | undefined): layer is NodeLayer => layer?.kind === 'path' || layer?.kind === 'branch';

const all = (): readonly Layer[] => page.state.layers ?? [];

/** The open layer of one kind, if any. */
export function layer<K extends Layer['kind']>(kind: K): Extract<Layer, { kind: K }> | undefined {
	return all().find((one): one is Extract<Layer, { kind: K }> => one.kind === kind);
}

// One change at a time, each reading the layers the last one left: going back takes a moment, and a
// second Escape or tap meanwhile must not go back twice.
let last: Promise<void> = Promise.resolve();
function queue(change: () => Promise<void>): Promise<void> {
	// A change gives way to a navigation that starts during it.
	last = last.then(change).catch(() => undefined);
	return last;
}

const write = (layers: readonly Layer[], replace: boolean) =>
	goto(location.href, { state: { ...page.state, layers: [...layers] }, shallow: true, replace, persistState: true });

/** Opens a layer over what is open. A path or branch takes the place of the one under it, and its `from`. */
export function openLayer(next: Layer): Promise<void> {
	return queue(async () => {
		const now = all();
		const top = now.at(-1);
		if (isNode(next) && isNode(top)) await write([...now.slice(0, -1), { ...next, from: top.from }], true);
		else if (!layer(next.kind)) await write([...now, next], false);
	});
}

/** Remembers the row tapped in the open path's sheet. */
export function selectRow(row: string): Promise<void> {
	return queue(async () => {
		const now = all();
		if (layer('path')) await write(now.map((one) => (one.kind === 'path' ? { ...one, row } : one)), true);
	});
}

/** Closes the layer of this kind and everything over it. Does nothing when Back has already closed it. */
export function closeLayer(kind: Layer['kind']): Promise<void> {
	return queue(async () => {
		const at = all().findIndex((one) => one.kind === kind);
		if (at >= 0) await goBack(all().length - at);
	});
}

/** Goes back over `steps` entries. Resolves once the page has their state, or after a second without it. */
function goBack(steps: number): Promise<void> {
	const before = page.state;
	return new Promise((resolve) => {
		const done = () => {
			clearTimeout(timer);
			stop();
			resolve();
		};
		const timer = setTimeout(done, 1000);
		const stop = $effect.root(() => {
			$effect(() => {
				if (page.state !== before) done();
			});
		});
		history.go(-steps);
	});
}

/**
 * How many entries back the tree is from the page this navigation opens, or undefined when the tree is
 * not behind it. Call it before the page changes. The list view is stepped over: leaving a lesson that
 * was opened from it shows the tree.
 */
export function stepsFromTree({ from, to, type }: Navigation): number | undefined {
	if ((type !== 'link' && type !== 'goto') || to?.url.pathname === resolve('/')) return undefined;
	if (from?.url.pathname === resolve('/')) return layer('list') ? 2 : 1;
	return page.state.treeSteps && page.state.treeSteps + 1;
}

/** Keeps the way back to the tree with the page just opened, where a reload does not lose it. */
export function rememberTree(treeSteps: number): Promise<void> {
	return goto(location.href, { state: { ...page.state, treeSteps }, shallow: true, replace: true, persistState: true }).catch(() => undefined);
}

/** Leaves for the tree: back to it as the learner left it, or to a new one when it is not behind this page. */
export function returnToTree(): void {
	void queue(async () => {
		// The second tap of a double tap finds the browser already on the tree.
		if (location.pathname === resolve('/')) return;
		if (page.state.treeSteps) await goBack(page.state.treeSteps);
		else await goto(resolve('/'));
	});
}
