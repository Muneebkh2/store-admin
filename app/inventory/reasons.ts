import { __ } from '@wordpress/i18n';

/** The value is stored in the log; the label is translated when shown. */
export const reasonOptions = () => [
	{ value: 'received', label: __( 'Received', 'counterdesk-for-woocommerce' ) },
	{ value: 'damaged', label: __( 'Damaged', 'counterdesk-for-woocommerce' ) },
	{ value: 'recount', label: __( 'Recount', 'counterdesk-for-woocommerce' ) },
	{ value: 'return', label: __( 'Return', 'counterdesk-for-woocommerce' ) },
	{ value: 'other', label: __( 'Other', 'counterdesk-for-woocommerce' ) },
];

export const reasonLabel = ( reason: string ): string =>
	reasonOptions().find( ( option ) => option.value === reason )?.label ?? reason;
