import { __ } from '@wordpress/i18n';
import type { CustomerRow } from '../../contracts/types';
import { boot } from '../lib/format';

export function countryName( code: string ): string {
	if ( ! code ) {
		return '';
	}
	try {
		return new Intl.DisplayNames( [ boot().locale ], { type: 'region' } ).of( code ) ?? code;
	} catch {
		return code;
	}
}

export const customerName = ( customer: CustomerRow ): string =>
	customer.name.trim() || customer.email || __( 'Unnamed customer', 'counterdesk-for-woocommerce' );
