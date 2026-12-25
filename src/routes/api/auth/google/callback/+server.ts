/**
 * GET /api/auth/google/callback: finish the sign-in hop. Only the allow-listed
 * Google account gets a session. Every failure lands on the home as ?auth=failed
 * or ?auth=denied with no detail leaked; a server that is missing its database or
 * Google credentials logs the cause here instead (#209).
 */

import { dev } from '$app/env';
import { ALLOWED_EMAILS, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } from '$app/env/private';
import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { exchangeGoogleCode, isAllowedEmail } from '#lib/server/googleOauth.ts';
import { SESSION_TTL_MS, newSessionToken, setSessionCookie } from '#lib/server/session.ts';

export const prerender = false;

export const GET: RequestHandler = async ({ cookies, locals, url }) => {
	const state = cookies.get('oauth_state');
	const codeVerifier = cookies.get('oauth_verifier');
	cookies.delete('oauth_state', { path: '/' });
	cookies.delete('oauth_verifier', { path: '/' });

	if (!locals.repo || !GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) {
		console.error(`[auth] sign-in callback: ${locals.repo ? 'the Google credentials are not set' : 'the database is unavailable'}`);
		redirect(302, '/?auth=failed');
	}

	const code = url.searchParams.get('code');
	const returnedState = url.searchParams.get('state');
	if (
		!code ||
		!state ||
		!codeVerifier ||
		!returnedState ||
		returnedState !== state
	) {
		redirect(302, '/?auth=failed');
	}

	const identity = await exchangeGoogleCode({
		code,
		codeVerifier,
		clientId: GOOGLE_CLIENT_ID,
		clientSecret: GOOGLE_CLIENT_SECRET,
		redirectUri: `${url.origin}/api/auth/google/callback`
	});
	if (!identity) redirect(302, '/?auth=failed');
	if (!identity.emailVerified || !isAllowedEmail(identity.email, ALLOWED_EMAILS)) {
		redirect(302, '/?auth=denied');
	}

	const { token, hash } = newSessionToken();
	try {
		const user = await locals.repo.upsertUser(identity.sub, identity.email, identity.name);
		await locals.repo.createSession(hash, user.id, new Date(Date.now() + SESSION_TTL_MS));
	} catch (error) {
		// The database went away after the server first reached it. redirect() throws, so it stays outside.
		console.error('[auth] sign-in callback: the database failed:', error instanceof Error ? error.message : error);
		redirect(302, '/?auth=failed');
	}
	setSessionCookie(cookies, token, !dev);

	redirect(302, '/');
};
