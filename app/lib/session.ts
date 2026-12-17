import apiFetch from '@wordpress/api-fetch';
import { __ } from '@wordpress/i18n';
import { useSyncExternalStore } from 'react';
import { boot } from './format';

/**
 * Keeps a long-open app working after its REST nonce or login expires.
 *
 * A request with a dead nonce or a dead login gets 403 rest_cookie_invalid_nonce before its handler runs,
 * so sending it again, writes included, cannot apply it twice. No other failure is ever retried here.
 *
 * The fresh nonce comes from admin-ajax.php?action=rest-nonce, not from GET /session: without a valid nonce
 * the REST API treats a logged-in user as logged out, while admin-ajax looks at the login cookie alone.
 *
 * This is an apiFetch middleware, so uploads and direct apiFetch calls get it as well. It is registered
 * after core's, which makes it the outermost: core's nonce and upload steps run again on the retry, and
 * core's own retry (which gives up silently when logged out) never sees the error.
 */

interface CoreApiFetch {
	nonceMiddleware?: { nonce: string };
	nonceEndpoint?: string;
}

type Renewal = 'renewed' | 'logged-out' | 'unreachable';

const core = apiFetch as unknown as CoreApiFetch;
const QUIET_MS = 60_000;

let ended = false;
let quietUntil = 0;
let renewing: Promise< Renewal > | null = null;
let waiting: ( ( loggedIn: boolean ) => void )[] = [];
const listeners = new Set< () => void >();

function setEnded( value: boolean ): void {
	ended = value;
	listeners.forEach( ( listener ) => listener() );
}

function settle( loggedIn: boolean ): void {
	const resolvers = waiting;
	waiting = [];
	setEnded( false );
	resolvers.forEach( ( resolve ) => resolve( loggedIn ) );
}

async function fetchNonce(): Promise< Renewal > {
	try {
		const response = await window.fetch(
			core.nonceEndpoint || `${ boot().adminUrl }admin-ajax.php?action=rest-nonce`,
			{ credentials: 'same-origin', cache: 'no-store' }
		);
		if ( response.status >= 500 ) {
			return 'unreachable';
		}
		const text = ( await response.text() ).trim();
		// Logged out, core answers 400 "0"; some sites redirect to a login page instead.
		if ( ! response.ok || ! /^[a-z0-9]{6,}$/i.test( text ) ) {
			return 'logged-out';
		}
		if ( core.nonceMiddleware ) {
			core.nonceMiddleware.nonce = text;
		}
		return 'renewed';
	} catch {
		return 'unreachable';
	}
}

/** Requests that fail together share one renewal. */
function renew(): Promise< Renewal > {
	renewing ??= fetchNonce().finally( () => {
		renewing = null;
	} );
	return renewing;
}

function waitForLogin( isWrite: boolean ): Promise< boolean > {
	// After "Not now", background reads must not bring the dialog straight back. A save may.
	if ( ! ended && ! isWrite && Date.now() < quietUntil ) {
		return Promise.resolve( false );
	}
	return new Promise( ( resolve ) => {
		waiting.push( resolve );
		if ( ! ended ) {
			setEnded( true );
		}
	} );
}

const isDeadNonce = ( error: unknown ) => ( error as { code?: string } | null )?.code === 'rest_cookie_invalid_nonce';

apiFetch.use( async ( options, next ) => {
	try {
		return await next( options );
	} catch ( error ) {
		if ( ! isDeadNonce( error ) ) {
			throw error;
		}
	}
	let state = await renew();
	if ( state === 'logged-out' ) {
		state = ( await waitForLogin( ( options.method ?? 'GET' ).toUpperCase() !== 'GET' ) ) ? 'renewed' : state;
	}
	if ( state === 'renewed' ) {
		try {
			return await next( options );
		} catch ( error ) {
			if ( ! isDeadNonce( error ) ) {
				throw error;
			}
		}
	}
	// Our own code, because core would retry its own.
	throw {
		code: 'counterdesk_session',
		message:
			state === 'unreachable'
				? __( 'The store could not be reached. Nothing was saved. Try again.', 'counterdesk-for-woocommerce' )
				: __( 'Your session ended, so this was not done. Log in again and retry.', 'counterdesk-for-woocommerce' ),
		data: { status: state === 'unreachable' ? 0 : 401 },
	};
} );

/** True while requests wait for the user to log in again. */
export function useSessionEnded(): boolean {
	return useSyncExternalStore(
		( listener ) => {
			listeners.add( listener );
			return () => listeners.delete( listener );
		},
		() => ended
	);
}

/** Checks for a new login. When there is one, the waiting requests go out and the dialog closes. */
export async function resumeSession(): Promise< Renewal > {
	const state = await renew();
	if ( state === 'renewed' && ended ) {
		settle( true );
	}
	return state;
}

/** "Not now": the waiting requests fail with a clear message and the page stays as it is. */
export function dismissSession(): void {
	quietUntil = Date.now() + QUIET_MS;
	settle( false );
}

export function loginUrl(): string {
	// Filled in by class-plugin.php from wp_login_url(), because some sites move the login page.
	const given = ( boot() as { loginUrl?: string } ).loginUrl;
	const url = new URL( given || '../wp-login.php', boot().adminUrl );
	url.searchParams.set( 'interim-login', '1' );
	return url.toString();
}
