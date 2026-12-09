import type { Attachment } from 'svelte/attachments';

/**
 * An attachment that hands its element to `set`, and hands `undefined` when that element leaves,
 * unless a newer element has taken its place. Use it in place of `bind:this` inside a keyed block
 * whose old and new contents overlap while they slide. The new element attaches before the old
 * one is torn down, and since Svelte 5.58.1 that teardown clears a `bind:this` reference even
 * when it already holds the new element.
 */
export function hold<T extends Element>(set: (node: T | undefined) => void): Attachment<T> {
	let held: T | undefined;
	return (node) => {
		held = node;
		set(node);
		return () => {
			if (held !== node) return;
			held = undefined;
			set(undefined);
		};
	};
}
