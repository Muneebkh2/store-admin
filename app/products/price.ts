import { boot } from '../lib/format';

/** Decimal places of the store currency. */
function currencyDecimals(): number {
	try {
		return (
			new Intl.NumberFormat( 'en', { style: 'currency', currency: boot().currency } ).resolvedOptions()
				.maximumFractionDigits ?? 2
		);
	} catch {
		return 2;
	}
}

/**
 * Typed text to a plain decimal string, or null when invalid. Works on the text only, never on floats.
 * Excess decimals are refused, so a thousands separator ("1.234" or "1,234") is not read as a decimal.
 */
export function normalisePrice( typed: string ): string | null {
	const match = /^(\d*)(?:[.,](\d*))?$/.exec( typed.trim() );
	if ( ! match || ! ( match[ 1 ] || match[ 2 ] ) ) {
		return null;
	}
	const whole = match[ 1 ].replace( /^0+(?=\d)/, '' ) || '0';
	const fraction = match[ 2 ] ?? '';
	if ( fraction.length > currencyDecimals() ) {
		return null;
	}
	return fraction ? `${ whole }.${ fraction }` : whole;
}

/** Compare two plain decimal strings: negative, 0 or positive. */
export function comparePrices( a: string, b: string ): number {
	const split = ( value: string ) => {
		const [ whole, fraction = '' ] = value.split( '.' );
		return { whole: whole.replace( /^0+/, '' ), fraction };
	};
	const left = split( a );
	const right = split( b );
	if ( left.whole.length !== right.whole.length ) {
		return left.whole.length - right.whole.length;
	}
	const size = Math.max( left.fraction.length, right.fraction.length );
	const x = left.whole + left.fraction.padEnd( size, '0' );
	const y = right.whole + right.fraction.padEnd( size, '0' );
	if ( x === y ) {
		return 0;
	}
	return x < y ? -1 : 1;
}
