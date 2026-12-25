import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * The app at a second address, whose server a test can take down or replace with a new build. Both
 * change what the service worker's own requests get, which `page.route` cannot do in every browser.
 */
export async function appProxy(origin: string) {
	const { version } = (await (await fetch(`${origin}/_app/version.json`)).json()) as { version: string };
	const state = { down: false, build: version };

	const server = createServer((request, response) => {
		void answer(request.url!, response).catch(() => response.destroy());
	});
	async function answer(path: string, response: ServerResponse) {
		if (state.down) {
			response.writeHead(502, { 'content-type': 'text/plain' }).end('Application failed to respond');
			return;
		}
		// Signed out and read-only: enough for the pages, and the API never sees a foreign origin.
		const upstream = await fetch(origin + path, { redirect: 'manual' });
		let body = Buffer.from(await upstream.arrayBuffer());
		if (path === '/service-worker.js') body = Buffer.from(body.toString().replaceAll(version, state.build));
		const headers = Object.fromEntries(upstream.headers);
		// fetch has already undone the compression.
		for (const name of ['content-encoding', 'content-length', 'transfer-encoding', 'connection']) delete headers[name];
		response.writeHead(upstream.status, headers).end(body);
	}
	await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve));

	return {
		url: `http://localhost:${(server.address() as AddressInfo).port}`,
		/** Every request gets a 502, as from a host whose app is not running. */
		takeDown() {
			state.down = true;
		},
		/** A browser that checks for a new service worker finds another build. Returns its cache's name. */
		deploy() {
			state.build = `${version}-next`;
			return `facet-${state.build}`;
		},
		async close() {
			server.closeAllConnections();
			await new Promise((resolve) => server.close(resolve));
		}
	};
}
