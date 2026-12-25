import { building, dev } from '$app/env';
import { ALLOWED_EMAILS } from '$app/env/private';
import type { Handle } from '@sveltejs/kit/hooks';
import { getDb } from '#lib/server/db.ts';
import { isAllowedEmail } from '#lib/server/googleOauth.ts';
import { apiOriginAllowed } from '#lib/server/http.ts';
import { createRepo } from '#lib/server/repo.ts';
import {
	SESSION_COOKIE,
	SESSION_EXTEND_BELOW_MS,
	SESSION_TTL_MS,
	hashSessionToken,
	setSessionCookie
} from '#lib/server/session.ts';

/**
 * Only /api/* touches the database. Pages are prerendered and the lesson route
 * is client-only, so a deployment without a database serves everything but the
 * account API.
 */
export const handle: Handle = async ({ event, resolve }) => {
	event.locals.repo = null;
	event.locals.user = null;
	event.locals.sessionTokenHash = null;

	if (!building && event.url.pathname.startsWith('/api/')) {
		const { request, url } = event;
		if (!apiOriginAllowed(request.method, request.headers.get('origin'), url.origin)) {
			return new Response(JSON.stringify({ error: 'cross-origin request rejected' }), {
				status: 403,
				headers: { 'content-type': 'application/json' }
			});
		}

		const db = getDb();
		if (db) {
			try {
				event.locals.repo = createRepo(await db);
			} catch (error) {
				console.error('[db] unavailable:', error);
			}
		}

		// Signing in reads no session. Looking one up for a browser that still holds an old cookie would
		// let a database failure end on a bare error page, before the callback can answer with a reason.
		const token = url.pathname.startsWith('/api/auth/google') ? undefined : event.cookies.get(SESSION_COOKIE);
		if (token && event.locals.repo) {
			const hash = hashSessionToken(token);
			const now = new Date();
			const found = await event.locals.repo.userForSession(hash, now);
			// Set for an address that is off the list too, so its sign-out still deletes the session.
			if (found) event.locals.sessionTokenHash = hash;
			// Checked on every request, so taking an address off the list ends its access. The session row
			// stays: a mistyped list signs nobody out for good.
			if (found && isAllowedEmail(found.user.email, ALLOWED_EMAILS)) {
				event.locals.user = found.user;
				if (found.expiresAt.getTime() - now.getTime() < SESSION_EXTEND_BELOW_MS) {
					await event.locals.repo.extendSession(hash, new Date(now.getTime() + SESSION_TTL_MS));
					setSessionCookie(event.cookies, token, !dev);
				}
			}
		}
	}

	return resolve(event);
};
