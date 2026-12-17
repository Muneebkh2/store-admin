import { __, sprintf } from '@wordpress/i18n';
import type { OrderRow } from '../../contracts/types';
import { ApiError } from '../lib/api';
import { boot } from '../lib/format';

/** The usual next step for an order, when there is an obvious one. */
const NEXT_STATUS: Record< string, string > = {
	pending: 'processing',
	'on-hold': 'processing',
	processing: 'completed',
};

export const isConflict = ( error: unknown ): boolean => error instanceof ApiError && error.code === 'counterdesk_conflict';

export const errorMessage = ( error: unknown ): string =>
	error instanceof Error && error.message ? error.message : __( 'Something went wrong. Try again.', 'counterdesk-for-woocommerce' );

export const isStandardOrder = ( order: Pick< OrderRow, 'type' > ): boolean => order.type === 'shop_order';

export const statusLabel = ( slug: string ): string =>
	boot().orderStatuses.find( ( status ) => status.slug === slug )?.label ?? slug;

/** An unknown status counts as emailing, so that we ask rather than surprise a customer. */
export const statusSendsEmail = ( slug: string ): boolean =>
	boot().orderStatuses.find( ( status ) => status.slug === slug )?.sendsEmail ?? true;

export function nextStatus( current: string ): string | null {
	const next = NEXT_STATUS[ current ];
	return next && boot().orderStatuses.some( ( status ) => status.slug === next ) ? next : null;
}

export const markAsLabel = ( slug: string ): string =>
	slug === 'completed'
		? __( 'Mark completed', 'counterdesk-for-woocommerce' )
		: /* translators: %s: order status. */
		  sprintf( __( 'Mark as %s', 'counterdesk-for-woocommerce' ), statusLabel( slug ) );

/* translators: %s: order number. */
export const orderTitle = ( number: string ): string => sprintf( __( 'Order #%s', 'counterdesk-for-woocommerce' ), number );

/** Plain text of a note. DOMParser documents are inert: no scripts run and no images load. */
export function plainText( html: string ): string {
	const spaced = html.replace( /<br\s*\/?>|<\/(p|div|li)>/gi, '\n' );
	const doc = new DOMParser().parseFromString( spaced, 'text/html' );
	doc.querySelectorAll( 'script, style' ).forEach( ( node ) => node.remove() );
	return ( doc.body.textContent ?? '' ).trim();
}

/** Statuses staff can set here. Refunds move money, so they stay in the classic screen. */
export const settableStatuses = () => boot().orderStatuses.filter( ( { slug } ) => slug !== 'refunded' && slug !== 'checkout-draft' );

/** A typed price as a plain decimal string, or null. Zero is allowed. Never goes through a float. */
export function parsePrice( typed: string ): string | null {
	const value = typed.trim();
	// "1,000" could mean a thousand or one, so ask instead of guessing.
	if ( /^\d{1,3}(,\d{3})+$/.test( value ) ) {
		return null;
	}
	const plain = value.replace( ',', '.' );
	return /^\d{1,12}(\.\d{1,8})?$/.test( plain ) ? plain : null;
}

/** Only http and https links may become an href. */
export function webUrl( value: string ): string | null {
	try {
		const url = new URL( value.trim() );
		return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
	} catch {
		return null;
	}
}

/** True when the request may have reached the store even though no clear answer came back. Our own errors say what happened. */
export const outcomeUnknown = ( error: unknown ): boolean =>
	! ( error instanceof ApiError ) ||
	( ! error.code.startsWith( 'counterdesk_' ) && ( error.status === 0 || error.status >= 500 ) );
