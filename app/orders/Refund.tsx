import { useState } from 'react';
import { __, sprintf } from '@wordpress/i18n';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { OrderDetail, RefundQuote, RefundRequest, RefundSelection } from '../../contracts/types';
import { apiPost } from '../lib/api';
import { boot, currencySign, dateTime, money } from '../lib/format';
import { Banner, Button, ConfirmDialog, SidePanel, Tabs, TextField, useToast } from '../ui';
import { errorMessage, isConflict, orderTitle, outcomeUnknown } from './helpers';
import { orderKey, useRefreshOrders } from './useOrder';

type Mode = 'items' | 'amount';

/** A typed amount as a plain decimal string, or null. Never goes through a float. */
export function parseAmount( typed: string ): string | null {
	const value = typed.trim().replace( ',', '.' );
	return /^\d{1,12}(\.\d{1,8})?$/.test( value ) && /[1-9]/.test( value ) ? value : null;
}

export function RefundHistory( { order }: { order: OrderDetail } ) {
	if ( order.refunds.length === 0 ) {
		return null;
	}
	return (
		<div>
			<h3 className="sa-orders-subtitle">{ __( 'Refunds', 'counterdesk-for-woocommerce' ) }</h3>
			<ul className="sa-orders-lines">
				{ order.refunds.map( ( refund ) => (
					<li key={ refund.id }>
						<div className="sa-orders-grow">
							<div>{ refund.reason || __( 'No reason given', 'counterdesk-for-woocommerce' ) }</div>
							<div className="sa-orders-muted">
								{ [
									dateTime( refund.dateCreated ),
									refund.author,
									refund.viaGateway
										? __( 'Sent by the payment provider', 'counterdesk-for-woocommerce' )
										: __( 'Recorded only', 'counterdesk-for-woocommerce' ),
								]
									.filter( Boolean )
									.join( ' · ' ) }
							</div>
						</div>
						<div className="sa-orders-amount">{ money( refund.amount, order.currency ) }</div>
					</li>
				) ) }
			</ul>
		</div>
	);
}

interface Props {
	order: OrderDetail;
	onClose: () => void;
	onConflict: () => void;
}

export function RefundPanel( { order: live, onClose, onConflict }: Props ) {
	// Work from the order as it was when the panel opened, so a background refresh cannot hide a conflict.
	const [ order ] = useState( live );
	const { refund } = order;
	const client = useQueryClient();
	const refresh = useRefreshOrders();
	const toast = useToast();

	const [ mode, setMode ] = useState< Mode >( refund.items.length > 0 ? 'items' : 'amount' );
	const [ quantities, setQuantities ] = useState< Record< number, number > >( {} );
	const [ typed, setTyped ] = useState( '' );
	const [ reason, setReason ] = useState( '' );
	const [ restock, setRestock ] = useState( true );
	const [ method, setMethod ] = useState< RefundRequest[ 'method' ] | null >( refund.gateway ? null : 'manual' );
	const [ confirming, setConfirming ] = useState< RefundRequest | null >( null );
	const [ error, setError ] = useState( '' );

	const items: RefundSelection[] = refund.items
		.map( ( item ) => ( { id: item.id, quantity: quantities[ item.id ] ?? 0 } ) )
		.filter( ( item ) => item.quantity > 0 );
	const quote = useQuery( {
		queryKey: [ 'refund-quote', order.id, order.dateModified, items ],
		queryFn: () => apiPost< RefundQuote >( `/orders/${ order.id }/refunds/quote`, { items } ),
		enabled: mode === 'items' && items.length > 0,
		retry: false,
		gcTime: 0,
	} );

	const custom = parseAmount( typed );
	const tooMuch = custom !== null && Number( custom ) > Number( refund.remaining );
	const amount = mode === 'items' ? ( items.length > 0 ? quote.data?.amount ?? null : null ) : tooMuch ? null : custom;
	const hasProducts = refund.items.some( ( item ) => item.kind === 'line' && ( quantities[ item.id ] ?? 0 ) > 0 );

	const mutation = useMutation( {
		mutationFn: ( body: RefundRequest ) => apiPost< OrderDetail >( `/orders/${ order.id }/refunds`, body ),
		onSuccess: ( fresh, body ) => {
			client.setQueryData( orderKey( order.id ), fresh );
			refresh();
			if ( body.restock ) {
				void client.invalidateQueries( { queryKey: [ 'products' ] } );
				void client.invalidateQueries( { queryKey: [ 'inventory' ] } );
			}
			toast.show(
				sprintf(
					/* translators: 1: amount, 2: order number. */
					__( '%1$s refunded on order #%2$s.', 'counterdesk-for-woocommerce' ),
					money( body.amount, order.currency ),
					order.number
				),
				{ tone: 'success' }
			);
			onClose();
		},
		onError: ( failure ) => {
			setConfirming( null );
			if ( isConflict( failure ) ) {
				onConflict();
			} else {
				setError(
					outcomeUnknown( failure )
						? `${ errorMessage( failure ) } ${ __( 'The refund may still have gone through. Close this panel and check the order before you try again.', 'counterdesk-for-woocommerce' ) }`
						: errorMessage( failure )
				);
				refresh();
			}
		},
	} );

	const review = () => {
		if ( amount === null || method === null ) {
			return;
		}
		setError( '' );
		setConfirming( {
			items: mode === 'items' ? items : [],
			amount,
			reason: reason.trim(),
			restock: mode === 'items' && hasProducts && restock,
			method,
			expectedModified: order.dateModified,
			expectedRefunded: order.refundedTotal,
		} );
	};

	const close = () => {
		if ( ! mutation.isPending ) {
			onClose();
		}
	};
	const selectAll = () => setQuantities( Object.fromEntries( refund.items.map( ( item ) => [ item.id, item.quantity ] ) ) );
	const shown = confirming ? money( confirming.amount, order.currency ) : '';

	return (
		<SidePanel
			open
			/* translators: %s: order title, such as "Order #12". */
			title={ sprintf( __( 'Refund: %s', 'counterdesk-for-woocommerce' ), orderTitle( order.number ) ) }
			onClose={ close }
			footer={
				<>
					<Button onClick={ close }>{ __( 'Cancel', 'counterdesk-for-woocommerce' ) }</Button>
					<Button variant="primary" disabled={ amount === null || method === null || quote.isFetching } onClick={ review }>
						{ amount === null
							? __( 'Review refund', 'counterdesk-for-woocommerce' )
							: /* translators: %s: amount. */
							  sprintf( __( 'Review refund of %s', 'counterdesk-for-woocommerce' ), money( amount, order.currency ) ) }
					</Button>
				</>
			}
		>
			<div className="sa-orders-stack">
				{ error && <Banner tone="danger">{ error }</Banner> }
				<div>
					{ sprintf(
						/* translators: %s: amount. */
						__( '%s can still be refunded.', 'counterdesk-for-woocommerce' ),
						money( refund.remaining, order.currency )
					) }
				</div>
				{ refund.items.length > 0 && (
					<Tabs
						tabs={ [
							{ id: 'items', label: __( 'Items', 'counterdesk-for-woocommerce' ) },
							{ id: 'amount', label: __( 'Custom amount', 'counterdesk-for-woocommerce' ) },
						] }
						active={ mode }
						onChange={ ( id ) => setMode( id as Mode ) }
					/>
				) }
				{ mode === 'items' ? (
					<div>
						<Button size="sm" variant="ghost" className="sa-refund-all" onClick={ selectAll }>
							{ __( 'Select everything', 'counterdesk-for-woocommerce' ) }
						</Button>
						<ul className="sa-orders-lines">
							{ refund.items.map( ( item ) => {
								const value = quantities[ item.id ] ?? 0;
								const set = ( quantity: number ) =>
									setQuantities( ( old ) => ( {
										...old,
										[ item.id ]: Math.min( item.quantity, Math.max( 0, quantity || 0 ) ),
									} ) );
								return (
									<li key={ item.id }>
										<div className="sa-orders-grow">
											<div>{ item.name }</div>
											<div className="sa-orders-muted">
												{ item.kind === 'line'
													? sprintf(
															/* translators: 1: quantity, 2: amount. */
															__( '%1$s left to refund, %2$s', 'counterdesk-for-woocommerce' ),
															String( item.quantity ),
															money( item.total, order.currency )
													  )
													: money( item.total, order.currency ) }
											</div>
										</div>
										{ item.kind === 'line' ? (
											<div className="sa-orders-qty">
												<TextField
													type="number"
													min={ 0 }
													max={ item.quantity }
													step={ Number.isInteger( item.quantity ) ? 1 : 'any' }
													/* translators: %s: product name. */
													label={ sprintf( __( 'Quantity of %s to refund', 'counterdesk-for-woocommerce' ), item.name ) }
													hideLabel
													value={ value }
													onFocus={ ( event ) => event.target.select() }
													onChange={ ( event ) => set( Number( event.target.value ) ) }
												/>
											</div>
										) : (
											<input
												type="checkbox"
												/* translators: %s: shipping or fee name. */
												aria-label={ sprintf( __( 'Refund %s', 'counterdesk-for-woocommerce' ), item.name ) }
												checked={ value > 0 }
												onChange={ ( event ) => set( event.target.checked ? 1 : 0 ) }
											/>
										) }
									</li>
								);
							} ) }
						</ul>
						{ quote.error && items.length > 0 && <Banner tone="danger">{ errorMessage( quote.error ) }</Banner> }
						{ hasProducts && (
							<label className="sa-orders-check">
								<input type="checkbox" checked={ restock } onChange={ ( event ) => setRestock( event.target.checked ) } />
								<span>{ __( 'Put refunded products back in stock', 'counterdesk-for-woocommerce' ) }</span>
							</label>
						) }
					</div>
				) : (
					<TextField
						prefix={ currencySign( order.currency || boot().currency ) }
						/* translators: %s: currency code. */
						label={ sprintf( __( 'Amount (%s)', 'counterdesk-for-woocommerce' ), order.currency || boot().currency ) }
						inputMode="decimal"
						autoComplete="off"
						value={ typed }
						error={
							tooMuch
								? __( 'More than is left to refund', 'counterdesk-for-woocommerce' )
								: typed.trim() && custom === null
								? __( 'Enter an amount such as 12.50', 'counterdesk-for-woocommerce' )
								: undefined
						}
						onChange={ ( event ) => setTyped( event.target.value ) }
					/>
				) }
				<TextField
					label={ __( 'Reason (optional, the customer may see it)', 'counterdesk-for-woocommerce' ) }
					maxLength={ 500 }
					value={ reason }
					onChange={ ( event ) => setReason( event.target.value ) }
				/>
				{ refund.gateway ? (
					<fieldset className="sa-orders-choice">
						<legend>{ __( 'How the money goes back', 'counterdesk-for-woocommerce' ) }</legend>
						<label className="sa-orders-check">
							<input
								type="radio"
								name="sa-refund-method"
								checked={ method === 'gateway' }
								onChange={ () => setMethod( 'gateway' ) }
							/>
							{ /* translators: %s: payment provider. */ }
							<span>{ sprintf( __( 'Send it through %s', 'counterdesk-for-woocommerce' ), refund.gateway ) }</span>
						</label>
						<label className="sa-orders-check">
							<input
								type="radio"
								name="sa-refund-method"
								checked={ method === 'manual' }
								onChange={ () => setMethod( 'manual' ) }
							/>
							<span>{ __( 'Record it only. I will pay the customer back myself.', 'counterdesk-for-woocommerce' ) }</span>
						</label>
					</fieldset>
				) : (
					<Banner tone="info">
						{ __(
							'This payment method cannot send money back. The refund is recorded here, and you pay the customer back yourself.',
							'counterdesk-for-woocommerce'
						) }
					</Banner>
				) }
			</div>
			<ConfirmDialog
				open={ confirming !== null }
				danger
				/* translators: %s: amount. */
				title={ sprintf( __( 'Refund %s?', 'counterdesk-for-woocommerce' ), shown ) }
				body={
					confirming?.method === 'gateway'
						? sprintf(
								/* translators: 1: payment provider, 2: amount. */
								__( '%1$s will send %2$s to the customer, who may be emailed about it. This cannot be undone.', 'counterdesk-for-woocommerce' ),
								refund.gateway ?? '',
								shown
						  )
						: sprintf(
								/* translators: %s: amount. */
								__( '%s will be recorded as refunded and the customer may be emailed. No money is sent: you need to pay it back yourself.', 'counterdesk-for-woocommerce' ),
								shown
						  )
				}
				/* translators: %s: amount. */
				confirmLabel={ sprintf( __( 'Refund %s', 'counterdesk-for-woocommerce' ), shown ) }
				loading={ mutation.isPending }
				onConfirm={ () => {
					if ( confirming && ! mutation.isPending ) {
						mutation.mutate( confirming );
					}
				} }
				onCancel={ () => setConfirming( null ) }
			/>
		</SidePanel>
	);
}
