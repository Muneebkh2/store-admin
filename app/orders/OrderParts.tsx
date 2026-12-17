import { __, sprintf } from '@wordpress/i18n';
import type { Address, Country, OrderDetail } from '../../contracts/types';
import { money } from '../lib/format';

export function OrderLines( { order }: { order: OrderDetail } ) {
	if ( order.lines.length === 0 ) {
		return <p className="sa-orders-muted">{ __( 'This order has no products.', 'store-admin' ) }</p>;
	}
	return (
		<ul className="sa-orders-lines">
			{ order.lines.map( ( line ) => (
				<li key={ line.id }>
					{ line.imageUrl ? (
						<img src={ line.imageUrl } alt="" width={ 40 } height={ 40 } loading="lazy" />
					) : (
						<span className="sa-orders-noimage" aria-hidden="true" />
					) }
					<div className="sa-orders-grow">
						<div>{ line.name }</div>
						<div className="sa-orders-muted">
							{ line.quantity } ×{ ' ' }
							{ money( line.quantity ? Number( line.subtotal ) / line.quantity : line.subtotal, order.currency ) }
							{ line.sku &&
								' · ' +
									/* translators: %s: product SKU. */
									sprintf( __( 'SKU %s', 'store-admin' ), line.sku ) }
						</div>
					</div>
					<div className="sa-orders-amount">
						{ Number( line.subtotal ) !== Number( line.total ) && (
							<del className="sa-orders-muted">{ money( line.subtotal, order.currency ) }</del>
						) }
						<span>{ money( line.total, order.currency ) }</span>
					</div>
				</li>
			) ) }
		</ul>
	);
}

export function OrderTotals( { order }: { order: OrderDetail } ) {
	const refunded = Math.abs( Number( order.refundedTotal ) );
	const rows: { label: string; value: string | number; strong?: boolean }[] = [
		{ label: __( 'Subtotal', 'store-admin' ), value: order.subtotal },
	];
	if ( Number( order.discountTotal ) !== 0 ) {
		rows.push( { label: __( 'Discount', 'store-admin' ), value: -Math.abs( Number( order.discountTotal ) ) } );
	}
	if ( Number( order.feeTotal ) !== 0 ) {
		rows.push( { label: __( 'Fees', 'store-admin' ), value: order.feeTotal } );
	}
	rows.push( {
		label: order.shippingMethod
			? /* translators: %s: shipping method. */
			  sprintf( __( 'Shipping (%s)', 'store-admin' ), order.shippingMethod )
			: __( 'Shipping', 'store-admin' ),
		value: order.shippingTotal,
	} );
	rows.push( { label: __( 'Tax', 'store-admin' ), value: order.taxTotal } );
	rows.push( { label: __( 'Total', 'store-admin' ), value: order.total, strong: true } );
	if ( refunded > 0 ) {
		rows.push( { label: __( 'Refunded', 'store-admin' ), value: -refunded } );
		rows.push( { label: __( 'Net total', 'store-admin' ), value: Number( order.total ) - refunded, strong: true } );
	}
	return (
		<dl className="sa-orders-totals">
			{ rows.map( ( row ) => (
				<div key={ row.label } className={ row.strong ? 'sa-orders-strong' : undefined }>
					<dt>{ row.label }</dt>
					<dd>{ money( row.value, order.currency ) }</dd>
				</div>
			) ) }
		</dl>
	);
}

/** Uses full names instead of codes once the country list is known. */
export function addressLines( address: Address, countries?: Country[] ): string[] {
	const country = countries?.find( ( item ) => item.code === address.country );
	const state = country?.states.find( ( item ) => item.code === address.state )?.name ?? address.state;
	return [
		[ address.firstName, address.lastName ].filter( Boolean ).join( ' ' ),
		address.company,
		address.address1,
		address.address2,
		[ address.city, state, address.postcode ].filter( Boolean ).join( ', ' ),
		country?.name ?? address.country,
	].filter( Boolean );
}

function AddressBlock( { title, address, empty }: { title: string; address: Address; empty: string } ) {
	const lines = addressLines( address );
	return (
		<div>
			<h3 className="sa-orders-subhead">{ title }</h3>
			{ lines.length > 0 ? (
				<address className="sa-orders-address">
					{ lines.map( ( line, index ) => (
						<div key={ index }>{ line }</div>
					) ) }
				</address>
			) : (
				<p className="sa-orders-muted">{ empty }</p>
			) }
		</div>
	);
}

export function OrderCustomer( { order }: { order: OrderDetail } ) {
	const email = order.billing.email || order.customerEmail;
	const phone = order.billing.phone || order.shipping.phone;
	return (
		<div className="sa-orders-stack">
			<div>
				<div className="sa-orders-strong">{ order.customerName || __( 'Guest', 'store-admin' ) }</div>
				{ order.customerId === 0 && (
					<div className="sa-orders-muted">{ __( 'Ordered as a guest', 'store-admin' ) }</div>
				) }
				{ email && (
					<div className="sa-orders-wrap">
						<a href={ `mailto:${ email }` }>{ email }</a>
					</div>
				) }
				{ phone && (
					<div>
						<a href={ `tel:${ phone }` }>{ phone }</a>
					</div>
				) }
			</div>
			<div className="sa-orders-addresses">
				<AddressBlock
					title={ __( 'Shipping address', 'store-admin' ) }
					address={ order.shipping }
					empty={ __( 'No shipping address', 'store-admin' ) }
				/>
				<AddressBlock
					title={ __( 'Billing address', 'store-admin' ) }
					address={ order.billing }
					empty={ __( 'No billing address', 'store-admin' ) }
				/>
			</div>
			{ order.customerMessage && (
				<div>
					<h3 className="sa-orders-subhead">{ __( 'Message from the customer', 'store-admin' ) }</h3>
					<p className="sa-orders-text">{ order.customerMessage }</p>
				</div>
			) }
		</div>
	);
}
