import { useEffect } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { __, _n, sprintf } from '@wordpress/i18n';
import { useQuery } from '@tanstack/react-query';
import type { Address, Country, OrderDetail } from '../../contracts/types';
import { apiGet } from '../lib/api';
import { boot, dateShort, money } from '../lib/format';
import { Banner, Button, Card, EmptyState, Skeleton } from '../ui';
import { useCountries } from './AddressFields';
import { errorMessage, isStandardOrder } from './helpers';
import { addressLines, OrderTotals } from './OrderParts';
import './print.css';

export const MAX_PRINT = 50;
/** Orders loaded at the same time, to go easy on the store. */
const PARALLEL = 4;

type Doc = 'packing' | 'invoice';
interface Loaded {
	orders: OrderDetail[];
	failed: { id: number; message: string }[];
}

async function loadOrders( ids: number[], signal: AbortSignal ): Promise< Loaded > {
	const found = new Map< number, OrderDetail >();
	const failed: Loaded[ 'failed' ] = [];
	const queue = [ ...ids ];
	const work = async () => {
		for ( let id = queue.shift(); id !== undefined; id = queue.shift() ) {
			try {
				const order = await apiGet< OrderDetail >( `/orders/${ id }`, {}, signal );
				if ( isStandardOrder( order ) ) {
					found.set( id, order );
				} else {
					failed.push( { id, message: __( 'This order type is managed in the classic view.', 'counterdesk-for-woocommerce' ) } );
				}
			} catch ( error ) {
				if ( signal.aborted ) {
					throw error;
				}
				failed.push( { id, message: errorMessage( error ) } );
			}
		}
	};
	await Promise.all( Array.from( { length: PARALLEL }, work ) );
	return { orders: ids.flatMap( ( id ) => found.get( id ) ?? [] ), failed };
}

/** One order at /orders/:id/print, or several at /orders/print?ids=1,2,3. */
export function PrintOrders() {
	const single = useParams().id;
	const [ params ] = useSearchParams();
	const back = useLocation().state as { search?: string } | null;
	const doc: Doc = params.get( 'doc' ) === 'invoice' ? 'invoice' : 'packing';
	const wanted = [
		...new Set(
			( single ?? params.get( 'ids' ) ?? '' )
				.split( ',' )
				.map( Number )
				.filter( ( id ) => Number.isInteger( id ) && id > 0 )
		),
	];
	const ids = wanted.slice( 0, MAX_PRINT );
	const countries = useCountries();
	const query = useQuery( {
		queryKey: [ 'orders', 'print', ids ],
		queryFn: ( { signal } ) => loadOrders( ids, signal ),
		enabled: ids.length > 0,
		staleTime: 0,
		gcTime: 0,
		// Closing the print dialog gives the window focus again.
		refetchOnWindowFocus: false,
	} );
	const data = query.data;
	const title = doc === 'invoice' ? __( 'Invoice', 'counterdesk-for-woocommerce' ) : __( 'Packing slip', 'counterdesk-for-woocommerce' );
	const fileName = data?.orders.length === 1 ? `${ title } ${ data.orders[ 0 ].number }` : title;

	// The browser suggests the page title as the name of a saved PDF.
	useEffect( () => {
		const previous = document.title;
		document.title = fileName;
		return () => {
			document.title = previous;
		};
	}, [ fileName ] );

	const refunded = data?.orders.filter( ( order ) => order.refunds.length > 0 ) ?? [];
	const ready = ! query.isFetching && ! countries.isLoading && Boolean( data && data.orders.length > 0 );

	return (
		<div className="sa-page">
			<header className="sa-page__header sa-print-hide">
				<h1 className="sa-page__title">{ title }</h1>
				<div className="sa-page__actions">
					<Link className="sa-orders-link" to={ single ? `/orders/${ single }` : `/orders${ back?.search ?? '' }` }>
						{ single ? __( 'Back to the order', 'counterdesk-for-woocommerce' ) : __( 'All orders', 'counterdesk-for-woocommerce' ) }
					</Link>
					<Button variant="primary" disabled={ ! ready } onClick={ () => window.print() }>
						{ __( 'Print', 'counterdesk-for-woocommerce' ) }
					</Button>
				</div>
			</header>
			<div className="sa-orders-stack sa-print-hide">
				{ wanted.length > MAX_PRINT && (
					<Banner tone="warning">
						{ /* translators: %d: number of orders. */ }
						{ sprintf( __( 'Only the first %d orders are shown.', 'counterdesk-for-woocommerce' ), MAX_PRINT ) }
					</Banner>
				) }
				{ data && data.failed.length > 0 && (
					<Banner
						tone="danger"
						actions={
							<Button size="sm" loading={ query.isFetching } onClick={ () => void query.refetch() }>
								{ __( 'Try again', 'counterdesk-for-woocommerce' ) }
							</Button>
						}
					>
						{ sprintf(
							/* translators: %d: number of orders. */
							_n(
								'%d order could not be loaded and is missing below.',
								'%d orders could not be loaded and are missing below.',
								data.failed.length,
								'counterdesk-for-woocommerce'
							),
							data.failed.length
						) }
						<ul className="sa-orders-failures">
							{ data.failed.map( ( item ) => (
								<li key={ item.id }>
									{ item.id }: { item.message }
								</li>
							) ) }
						</ul>
					</Banner>
				) }
				{ doc === 'packing' && refunded.length > 0 && (
					<Banner tone="warning">
						{ sprintf(
							/* translators: %s: list of order numbers. */
							__( 'Refunded quantities are left off. Refunds made as a plain amount do not change the slip, so check these orders: %s', 'counterdesk-for-woocommerce' ),
							refunded.map( ( order ) => `#${ order.number }` ).join( ', ' )
						) }
					</Banner>
				) }
				{ ids.length === 0 && <EmptyState title={ __( 'No orders to print', 'counterdesk-for-woocommerce' ) } /> }
				{ ids.length > 0 && ! data && (
					<Card>
						<Skeleton lines={ 10 } />
					</Card>
				) }
			</div>
			{ data?.orders.map( ( order ) => (
				<Sheet key={ order.id } order={ order } doc={ doc } title={ title } countries={ countries.data } />
			) ) }
		</div>
	);
}

function AddressPart( { title, address, countries }: { title: string; address: Address; countries?: Country[] } ) {
	return (
		<div>
			<h3>{ title }</h3>
			<address>
				{ addressLines( address, countries ).map( ( line, index ) => (
					<div key={ index }>{ line }</div>
				) ) }
				{ address.phone && <div>{ address.phone }</div> }
				{ address.email && <div>{ address.email }</div> }
			</address>
		</div>
	);
}

interface SheetProps {
	order: OrderDetail;
	doc: Doc;
	title: string;
	countries?: Country[];
}

function Sheet( { order, doc, title, countries }: SheetProps ) {
	const invoice = doc === 'invoice';
	const hasShipping = addressLines( { ...order.shipping, country: '' } ).length > 0;
	// Never pack what was already refunded.
	const toPack = ( line: OrderDetail[ 'lines' ][ number ] ) => Math.max( 0, line.quantity - line.refundedQuantity );
	const lines = invoice ? order.lines : order.lines.filter( ( line ) => toPack( line ) > 0 );
	const unit = ( subtotal: string, quantity: number ) => money( quantity ? Number( subtotal ) / quantity : subtotal, order.currency );
	return (
		<article className="sa-print-sheet">
			<header>
				<div>
					<h2>{ boot().storeName }</h2>
					<p className="sa-orders-text">{ boot().storeAddress }</p>
				</div>
				<dl>
					<div>
						<dt>{ title }</dt>
						<dd>#{ order.number }</dd>
					</div>
					<div>
						<dt>{ __( 'Order date', 'counterdesk-for-woocommerce' ) }</dt>
						<dd>{ dateShort( order.dateCreated ) }</dd>
					</div>
					{ invoice && order.paymentMethodTitle && (
						<div>
							<dt>{ __( 'Payment', 'counterdesk-for-woocommerce' ) }</dt>
							<dd>{ order.paymentMethodTitle }</dd>
						</div>
					) }
					{ invoice && (
						<div>
							<dt>{ __( 'Paid', 'counterdesk-for-woocommerce' ) }</dt>
							<dd>{ order.datePaid ? dateShort( order.datePaid ) : __( 'Not paid', 'counterdesk-for-woocommerce' ) }</dd>
						</div>
					) }
					{ ! invoice && order.shippingMethod && (
						<div>
							<dt>{ __( 'Shipping', 'counterdesk-for-woocommerce' ) }</dt>
							<dd>{ order.shippingMethod }</dd>
						</div>
					) }
				</dl>
			</header>
			<div className="sa-print-addresses">
				{ ( invoice || ! hasShipping ) && (
					<AddressPart title={ __( 'Bill to', 'counterdesk-for-woocommerce' ) } address={ order.billing } countries={ countries } />
				) }
				{ hasShipping && (
					<AddressPart title={ __( 'Ship to', 'counterdesk-for-woocommerce' ) } address={ order.shipping } countries={ countries } />
				) }
			</div>
			<table>
				<thead>
					<tr>
						<th scope="col">{ __( 'Item', 'counterdesk-for-woocommerce' ) }</th>
						<th scope="col" className="is-end">
							{ __( 'Quantity', 'counterdesk-for-woocommerce' ) }
						</th>
						{ invoice && (
							<>
								<th scope="col" className="is-end">
									{ __( 'Unit price', 'counterdesk-for-woocommerce' ) }
								</th>
								<th scope="col" className="is-end">
									{ __( 'Amount', 'counterdesk-for-woocommerce' ) }
								</th>
							</>
						) }
					</tr>
				</thead>
				<tbody>
					{ lines.map( ( line ) => (
						<tr key={ line.id }>
							<td>
								{ line.name }
								{ line.sku && <small>{ line.sku }</small> }
							</td>
							<td className="is-end">{ invoice ? line.quantity : toPack( line ) }</td>
							{ invoice && (
								<>
									<td className="is-end">{ unit( line.subtotal, line.quantity ) }</td>
									<td className="is-end">{ money( line.subtotal, order.currency ) }</td>
								</>
							) }
						</tr>
					) ) }
				</tbody>
			</table>
			{ invoice && (
				<div className="sa-print-totals">
					<OrderTotals order={ order } />
				</div>
			) }
			{ invoice && boot().taxesEnabled && (
				<p>{ __( 'Item, shipping and fee amounts are shown before tax.', 'counterdesk-for-woocommerce' ) }</p>
			) }
			{ ! invoice && order.customerMessage && (
				<div>
					<h3>{ __( 'Message from the customer', 'counterdesk-for-woocommerce' ) }</h3>
					<p className="sa-orders-text">{ order.customerMessage }</p>
				</div>
			) }
		</article>
	);
}
