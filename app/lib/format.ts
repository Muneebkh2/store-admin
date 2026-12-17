import { __ } from '@wordpress/i18n';
import type { BootData } from '../../contracts/types';

export const boot = (): BootData => window.counterdesk;

/** WordPress may report an offset such as "+02:00", which older browsers reject. */
function intl< T >( make: ( timeZone?: string ) => T ): T {
	try {
		return make( boot().timezone );
	} catch {
		return make( undefined );
	}
}

export function money( value: string | number, currency = boot().currency ): string {
	try {
		return new Intl.NumberFormat( boot().locale, { style: 'currency', currency } ).format( Number( value ) );
	} catch {
		return `${ value } ${ currency }`;
	}
}

function format( iso: string | null, options: Intl.DateTimeFormatOptions ): string {
	if ( ! iso ) {
		return '—';
	}
	const date = new Date( iso );
	return intl( ( timeZone ) => new Intl.DateTimeFormat( boot().locale, { ...options, timeZone } ).format( date ) );
}

export const dateTime = ( iso: string | null ): string => format( iso, { dateStyle: 'medium', timeStyle: 'short' } );
export const dateShort = ( iso: string | null ): string => format( iso, { dateStyle: 'medium' } );

export function timeAgo( iso: string | null ): string {
	if ( ! iso ) {
		return '—';
	}
	const seconds = Math.round( ( new Date( iso ).getTime() - Date.now() ) / 1000 );
	const abs = Math.abs( seconds );
	if ( abs < 45 ) {
		return __( 'just now', 'counterdesk-for-woocommerce' );
	}
	const rtf = new Intl.RelativeTimeFormat( boot().locale, { numeric: 'auto' } );
	if ( abs < 3600 ) {
		return rtf.format( Math.round( seconds / 60 ), 'minute' );
	}
	if ( abs < 86400 ) {
		return rtf.format( Math.round( seconds / 3600 ), 'hour' );
	}
	if ( abs < 7 * 86400 ) {
		return rtf.format( Math.round( seconds / 86400 ), 'day' );
	}
	return dateShort( iso );
}

/** The short sign of a currency, such as "$". Undefined when it is too long to sit inside a field. */
export function currencySign( currency = boot().currency ): string | undefined {
	try {
		const sign = new Intl.NumberFormat( boot().locale, { style: 'currency', currency, currencyDisplay: 'narrowSymbol' } )
			.formatToParts( 0 )
			.find( ( part ) => part.type === 'currency' )?.value;
		return sign && sign.length <= 3 ? sign : undefined;
	} catch {
		return undefined;
	}
}
