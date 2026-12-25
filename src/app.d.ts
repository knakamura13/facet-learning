// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
import type { Layer } from '#lib/nav/layers.svelte.ts';
import type { Repo, SessionUser } from '#lib/server/repo.ts';

declare global {
	namespace App {
		// interface Error {}
		interface Locals {
			/** Null when this deployment has no database. */
			repo: Repo | null;
			user: SessionUser | null;
			sessionTokenHash: string | null;
		}
		// interface PageData {}
		interface PageState {
			/** What is open over the tree or Settings, bottom first: one history entry each. */
			layers?: Layer[];
			/** On a page opened from the tree: how many entries back the tree is. */
			treeSteps?: number;
		}
		// interface Platform {}
	}
}

export {};
