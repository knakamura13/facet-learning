/**
 * GET /api/auth/google: start the sign-in hop. State and the PKCE verifier
 * ride in short-lived httpOnly cookies; the callback consumes both. A server that cannot start the
 * hop logs why and sends the learner home with the same message as any failed sign-in (#209).
 */

import { dev } from '$app/env';
import { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } from '$app/env/private';
import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	GOOGLE_AUTHORIZE_ORIGIN,
	googleAuthorizeUrl,
	isGoogleClientId,
	randomToken
} from '$lib/server/googleOauth';

export const prerender = false;

const TEN_MINUTES = 600;

export const GET: RequestHandler = async ({ cookies, url }) => {
	if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) {
		console.error('[auth] GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET is not set');
		redirect(302, '/tree?auth=failed');
	}
	if (!isGoogleClientId(GOOGLE_CLIENT_ID)) {
		// Say what is wrong without echoing the value, which may be a secret pasted in the wrong slot.
		console.error('[auth] GOOGLE_CLIENT_ID does not end in .apps.googleusercontent.com');
		redirect(302, '/tree?auth=failed');
	}

	const state = randomToken();
	const codeVerifier = randomToken();
	const opts = {
		path: '/',
		httpOnly: true,
		secure: !dev,
		sameSite: 'lax',
		maxAge: TEN_MINUTES
	} as const;
	cookies.set('oauth_state', state, opts);
	cookies.set('oauth_verifier', codeVerifier, opts);

	redirect(
		302,
		googleAuthorizeUrl({
			clientId: GOOGLE_CLIENT_ID,
			redirectUri: `${url.origin}/api/auth/google/callback`,
			state,
			codeVerifier
		}),
		{ external: [GOOGLE_AUTHORIZE_ORIGIN] }
	);
};
