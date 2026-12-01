/// <reference types="@sveltejs/kit" />
/// <reference no-default-lib="true"/>
/// <reference lib="esnext" />
/// <reference lib="webworker" />

import { version } from '$app/env';
import { assets, immutable, prerendered } from '$app/manifest';
import { VERSION_QUERY } from '$lib/pwa/protocol';

/**
 * Makes the app work with no connection.
 *
 * - The build output, static files, and prerendered pages are cached when this
 *   version installs. The decks are compiled into those scripts, so every
 *   lesson works offline.
 * - The pages that render only in the browser (a lesson, an exam, review, weak
 *   spots, practice) are cached too. Their HTML is the same shell for every visit.
 * - Page loads go to the network first and fall back to the cache, so a deploy
 *   shows up on the next load. Requests to /api are never touched: answers are
 *   saved on the device first and the sync engine retries them online.
 * - A new version takes over at once (skipWaiting and claim). An open page asks
 *   the worker that took over for its build and reloads when it is not its own
 *   (`src/lib/pwa/register.ts`).
 */

const sw = self as unknown as ServiceWorkerGlobalScope;

const CACHE = `facet-${version}`;
const CLIENT_ROUTES = ['/review', '/weak', '/practice'];
const NETWORK_TIMEOUT_MS = 4000;
// Font subsets for scripts the app does not use are left out; the browser only fetches the subsets a page needs.
const UNUSED_FONT_SUBSETS = /nunito-(cyrillic|cyrillic-ext|greek|greek-ext|vietnamese)-/;
/** Manifest paths have no leading slash. Cache keys use the request pathname, which does. */
function rooted(path: string): string {
	return path.startsWith('/') ? path : `/${path}`;
}

const ASSETS = [...immutable, ...assets, ...prerendered]
	.map((entry) => rooted(entry.path))
	.filter((path) => path !== '/healthz' && !UNUSED_FONT_SUBSETS.test(path));

sw.addEventListener('install', (event) => {
	event.waitUntil(
		(async () => {
			const cache = await caches.open(CACHE);
			await cache.addAll(ASSETS);

			// Best effort: a page that fails to cache here is cached the first time it is visited.
			const listed = (url: string): Promise<string[]> =>
				fetch(url)
					.then((response) => (response.ok ? response.json() : []))
					.catch(() => []);
			const [deckIds, checkpointIds] = await Promise.all([listed('/decks.json'), listed('/exams.json')]);
			const pages = [
				...CLIENT_ROUTES,
				...deckIds.map((id) => `/play/${id}`),
				...checkpointIds.flatMap((id) => [`/exam/${id}`, `/exam/${id}/review`])
			];
			await Promise.all(pages.map((page) => cache.add(page).catch(() => undefined)));

			await sw.skipWaiting();
		})()
	);
});

sw.addEventListener('activate', (event) => {
	event.waitUntil(
		(async () => {
			for (const key of await caches.keys()) {
				// Every cache on this origin is the app's, so any other key is an older version.
				if (key !== CACHE) await caches.delete(key);
			}
			await sw.clients.claim();
		})()
	);
});

// An open page asks which build took over, to decide whether it must reload.
sw.addEventListener('message', (event) => {
	if (event.data === VERSION_QUERY) event.ports[0]?.postMessage(version);
});

/** `AbortSignal.timeout` is missing in older Safari. Without it a request just waits for the network. */
function timeoutSignal(ms: number): AbortSignal | undefined {
	return typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(ms) : undefined;
}

async function page(request: Request): Promise<Response> {
	const cache = await caches.open(CACHE);
	const { pathname } = new URL(request.url);
	try {
		// `no-cache` revalidates with the server, so a page is never served from the browser's
		// heuristic HTTP cache after a deploy. An unchanged page costs only a 304.
		const response = await fetch(request, { cache: 'no-cache', signal: timeoutSignal(NETWORK_TIMEOUT_MS) });
		// Keyed by path alone, so /practice?path=x and /tree?auth=failed reuse one shell.
		if (response.ok && !response.redirected) await cache.put(pathname, response.clone());
		return response;
	} catch {
		return (await cache.match(pathname)) ?? (await cache.match('/')) ?? Response.error();
	}
}

async function asset(request: Request): Promise<Response> {
	const cache = await caches.open(CACHE);
	const cached = await cache.match(request);
	if (cached) return cached;
	try {
		const response = await fetch(request);
		if (response.ok && new URL(request.url).pathname.startsWith('/_app/')) await cache.put(request, response.clone());
		return response;
	} catch {
		return Response.error();
	}
}

sw.addEventListener('fetch', (event) => {
	const { request } = event;
	if (request.method !== 'GET') return;
	const url = new URL(request.url);
	if (url.origin !== sw.location.origin) return;
	if (url.pathname.startsWith('/api/') || url.pathname === '/healthz') return;
	event.respondWith(request.mode === 'navigate' ? page(request) : asset(request));
});
