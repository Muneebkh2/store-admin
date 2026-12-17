import type { ReactNode } from 'react';
import { __, sprintf } from '@wordpress/i18n';
import type { ProductRow } from '../../contracts/types';

export type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'action';

export function Badge( { tone = 'neutral', children }: { tone?: Tone; children: ReactNode } ) {
	return <span className={ `sa-badge sa-badge--${ tone }` }>{ children }</span>;
}

const ORDER_TONES: Record< string, Tone > = {
	pending: 'warning',
	'on-hold': 'warning',
	processing: 'action',
	completed: 'success',
	failed: 'danger',
};

export function OrderStatusBadge( { status, label }: { status: string; label: string } ) {
	return <Badge tone={ ORDER_TONES[ status ] ?? 'neutral' }>{ label }</Badge>;
}

export function StockBadge( { product }: { product: ProductRow } ) {
	const { stockStatus, manageStock, stockQuantity, isLowStock } = product;
	if ( stockStatus === 'outofstock' ) {
		return <Badge tone="danger">{ __( 'Out of stock', 'counterdesk-for-woocommerce' ) }</Badge>;
	}
	if ( stockStatus === 'onbackorder' ) {
		return <Badge tone="info">{ __( 'On backorder', 'counterdesk-for-woocommerce' ) }</Badge>;
	}
	if ( ! manageStock || stockQuantity === null ) {
		return <Badge tone="success">{ __( 'In stock', 'counterdesk-for-woocommerce' ) }</Badge>;
	}
	return isLowStock ? (
		<Badge tone="warning">
			{ /* translators: %s: quantity left */ sprintf( __( 'Low: %s left', 'counterdesk-for-woocommerce' ), String( stockQuantity ) ) }
		</Badge>
	) : (
		<Badge tone="success">
			{ /* translators: %s: quantity in stock */ sprintf( __( '%s in stock', 'counterdesk-for-woocommerce' ), String( stockQuantity ) ) }
		</Badge>
	);
}
