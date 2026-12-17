import { useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { __ } from '@wordpress/i18n';
import { OrderExtensions } from '../compat/parts';
import { dateTime } from '../lib/format';
import { Banner, Button, Card, EmptyState, OrderStatusBadge, Page, SelectField, Skeleton } from '../ui';
import { isStandardOrder, markAsLabel, nextStatus, orderTitle, settableStatuses } from './helpers';
import { OrderNotes } from './OrderNotes';
import { OrderCustomer, OrderLines, OrderTotals } from './OrderParts';
import { RefundHistory, RefundPanel } from './Refund';
import { canShip, ShipmentsCard, ShipPanel, useShipments } from './Shipments';
import { useOrderStatus } from './useOrder';

function BackLink() {
	// The list passes its filters along, so going back keeps them.
	const state = useLocation().state as { search?: string } | null;
	return (
		<Link className="sa-orders-link" to={ `/orders${ state?.search ?? '' }` }>
			{ __( 'All orders', 'counterdesk-for-woocommerce' ) }
		</Link>
	);
}

export function OrderPage() {
	const id = Number( useParams().id );
	if ( ! Number.isInteger( id ) || id <= 0 ) {
		return (
			<Page title={ __( 'Order', 'counterdesk-for-woocommerce' ) }>
				<EmptyState title={ __( 'Order not found', 'counterdesk-for-woocommerce' ) } action={ <BackLink /> } />
			</Page>
		);
	}
	// The key keeps a half-written note from following the user to another order.
	return <OrderView key={ id } id={ id } />;
}

function OrderView( { id }: { id: number } ) {
	const { query, order, changeStatus, saving, conflict, onConflict, conflictBanner, dialog } = useOrderStatus( id );
	const shipments = useShipments( id, Boolean( order && isStandardOrder( order ) ) );
	const [ shipping, setShipping ] = useState( false );
	const [ refunding, setRefunding ] = useState( false );
	const [ chosen, setChosen ] = useState< { from: string; to: string } | null >( null );

	if ( ! order ) {
		return (
			<Page title={ __( 'Order', 'counterdesk-for-woocommerce' ) } back={ <BackLink /> }>
				{ query.error ? (
					<EmptyState
						title={ __( 'This order could not be loaded', 'counterdesk-for-woocommerce' ) }
						body={ query.error.message }
						action={
							<Button loading={ query.isFetching } onClick={ () => void query.refetch() }>
								{ __( 'Try again', 'counterdesk-for-woocommerce' ) }
							</Button>
						}
					/>
				) : (
					<Card>
						<Skeleton lines={ 10 } />
					</Card>
				) }
			</Page>
		);
	}

	const classicLink = (
		<a className="sa-orders-link" href={ order.classicUrl }>
			{ __( 'Open classic view', 'counterdesk-for-woocommerce' ) }
		</a>
	);

	if ( ! isStandardOrder( order ) ) {
		return (
			<Page title={ orderTitle( order.number ) } back={ <BackLink /> }>
				<EmptyState
					title={ __( 'This order type is managed in the classic view', 'counterdesk-for-woocommerce' ) }
					action={ classicLink }
				/>
			</Page>
		);
	}

	const next = nextStatus( order.status );
	const shipFirst = order.status === 'processing' && canShip( order, shipments.data );
	// A choice only counts while the order is still in the status it was made from.
	const target = chosen && chosen.from === order.status ? chosen.to : order.status;
	const options = settableStatuses().map( ( status ) => ( { value: status.slug, label: status.label } ) );
	if ( ! options.some( ( option ) => option.value === order.status ) ) {
		options.unshift( { value: order.status, label: order.statusLabel } );
	}

	return (
		<Page
			title={ orderTitle( order.number ) }
			back={ <BackLink /> }
			actions={
				<div className="sa-orders-actions">
					{ classicLink }
					<Link className="sa-button sa-button--secondary sa-button--md" to={ `/orders/${ id }/edit` }>
						{ __( 'Edit order', 'counterdesk-for-woocommerce' ) }
					</Link>
					{ next && (
						<Button
							variant={ order.status === 'processing' && ! shipFirst ? 'primary' : 'secondary' }
							loading={ saving }
							disabled={ saving || conflict }
							onClick={ () => changeStatus( next ) }
						>
							{ markAsLabel( next ) }
						</Button>
					) }
					{ shipFirst && (
						<Button variant="primary" disabled={ saving || conflict } onClick={ () => setShipping( true ) }>
							{ __( 'Mark as shipped', 'counterdesk-for-woocommerce' ) }
						</Button>
					) }
				</div>
			}
		>
			<div className="sa-orders-stack">
				{ conflictBanner }
				{ query.error && ! conflict && <Banner tone="danger">{ query.error.message }</Banner> }
				<div className="sa-orders-meta">
					<OrderStatusBadge status={ order.status } label={ order.statusLabel } />
					<span className="sa-orders-muted">{ dateTime( order.dateCreated ) }</span>
					<Link className="sa-orders-link" to={ `/orders/${ id }/print?doc=packing` }>
						{ __( 'Print packing slip', 'counterdesk-for-woocommerce' ) }
					</Link>
					<Link className="sa-orders-link" to={ `/orders/${ id }/print?doc=invoice` }>
						{ __( 'Print invoice', 'counterdesk-for-woocommerce' ) }
					</Link>
				</div>
				<div className="sa-orders-columns">
					<div className="sa-orders-stack">
						<Card title={ __( 'Items', 'counterdesk-for-woocommerce' ) }>
							<OrderLines order={ order } />
							<OrderTotals order={ order } />
							{ order.refund.allowed && (
								<div>
									<Button variant="secondary" disabled={ saving || conflict } onClick={ () => setRefunding( true ) }>
										{ __( 'Refund', 'counterdesk-for-woocommerce' ) }
									</Button>
								</div>
							) }
							<RefundHistory order={ order } />
						</Card>
						<ShipmentsCard
							order={ order }
							query={ shipments }
							disabled={ saving || conflict }
							onShip={ () => setShipping( true ) }
						/>
						<Card title={ __( 'Timeline', 'counterdesk-for-woocommerce' ) }>
							<OrderNotes order={ order } onConflict={ onConflict } />
						</Card>
					</div>
					<div className="sa-orders-stack">
						<Card title={ __( 'Status', 'counterdesk-for-woocommerce' ) }>
							<form
								className="sa-orders-stack"
								onSubmit={ ( event ) => {
									event.preventDefault();
									if ( target !== order.status ) {
										changeStatus( target );
									}
								} }
							>
								<SelectField
									label={ __( 'Order status', 'counterdesk-for-woocommerce' ) }
									options={ options }
									value={ target }
									disabled={ saving || conflict }
									onChange={ ( event ) => setChosen( { from: order.status, to: event.target.value } ) }
								/>
								<div>
									<Button
										type="submit"
										variant="secondary"
										loading={ saving }
										disabled={ saving || conflict || target === order.status }
									>
										{ __( 'Update status', 'counterdesk-for-woocommerce' ) }
									</Button>
								</div>
							</form>
						</Card>
						<OrderExtensions orderId={ id } />
						<Card title={ __( 'Customer', 'counterdesk-for-woocommerce' ) }>
							<OrderCustomer order={ order } />
						</Card>
						<Card title={ __( 'Payment', 'counterdesk-for-woocommerce' ) }>
							<dl className="sa-orders-totals">
								<div>
									<dt>{ __( 'Method', 'counterdesk-for-woocommerce' ) }</dt>
									<dd>{ order.paymentMethodTitle || '—' }</dd>
								</div>
								<div>
									<dt>{ __( 'Paid', 'counterdesk-for-woocommerce' ) }</dt>
									<dd>{ order.datePaid ? dateTime( order.datePaid ) : __( 'Not paid', 'counterdesk-for-woocommerce' ) }</dd>
								</div>
								{ order.dateCompleted && (
									<div>
										<dt>{ __( 'Completed', 'counterdesk-for-woocommerce' ) }</dt>
										<dd>{ dateTime( order.dateCompleted ) }</dd>
									</div>
								) }
							</dl>
						</Card>
					</div>
				</div>
			</div>
			{ dialog }
			{ shipping && shipments.data && (
				<ShipPanel order={ order } info={ shipments.data } onClose={ () => setShipping( false ) } />
			) }
			{ refunding && (
				<RefundPanel
					order={ order }
					onClose={ () => setRefunding( false ) }
					onConflict={ () => {
						setRefunding( false );
						onConflict();
					} }
				/>
			) }
		</Page>
	);
}
