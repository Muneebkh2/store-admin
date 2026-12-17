import { __ } from '@wordpress/i18n';

/** The value is stored in the log; the label is translated when shown. */
export const reasonOptions = () => [
	{ value: 'received', label: __( 'Received', 'store-admin' ) },
	{ value: 'damaged', label: __( 'Damaged', 'store-admin' ) },
	{ value: 'recount', label: __( 'Recount', 'store-admin' ) },
	{ value: 'return', label: __( 'Return', 'store-admin' ) },
	{ value: 'other', label: __( 'Other', 'store-admin' ) },
];

export const reasonLabel = ( reason: string ): string =>
	reasonOptions().find( ( option ) => option.value === reason )?.label ?? reason;
