import { useState } from 'react';
import { __, sprintf } from '@wordpress/i18n';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ISODate, OrderDetail, Shipment, ShipmentInfo, ShipmentSave, ShippingProvider } from '../../contracts/types';
import { ApiError, apiDelete, apiGet, apiPost, apiPut } from '../lib/api';
import { dateTime } from '../lib/format';
import { Badge, Banner, Button, Card, ConfirmDialog, SidePanel, Skeleton, TextField, useToast } from '../ui';
import { Combobox } from './Combobox';
import { errorMessage, isConflict, orderTitle, outcomeUnknown, statusSendsEmail, webUrl } from './helpers';
import { orderKey, useRefreshOrders } from './useOrder';

/** WooCommerce's own id for a carrier that is not in its list. The API takes the typed name in its place. */
const OTHER = 'other';
/** WooCommerce does not ship orders in these states. */
const CLOSED = [ 'pending', 'cancelled', 'refunded', 'failed' ];

const shipmentsKey = ( id: number ) => [ 'orders', 'shipments', id ] as const;

export function useShipments( id: number, enabled = true ) {
	return useQuery( {
		queryKey: shipmentsKey( id ),
		queryFn: ( { signal } ) => apiGet< ShipmentInfo >( `/orders/${ id }/shipments`, {}, signal ),
		enabled: enabled && id > 0,
		staleTime: 0,
	} );
}

/** True when "Mark as shipped" makes sense for this order. */
export const canShip = ( order: OrderDetail, info: ShipmentInfo | undefined ): boolean =>
	Boolean( info?.enabled && info.remaining.length > 0 && ! CLOSED.includes( order.status ) );

/** Stores the answer and waits for the order, whose modified date the next write has to send. */
function useShipmentsChanged( id: number ) {
	const client = useQueryClient();
	const refresh = useRefreshOrders();
	return async ( info: ShipmentInfo ) => {
		client.setQueryData( shipmentsKey( id ), info );
		await client.refetchQueries( { queryKey: orderKey( id ) } );
		refresh();
	};
}

interface CardProps {
	order: OrderDetail;
	query: ReturnType< typeof useShipments >;
	disabled: boolean;
	onShip: () => void;
}

export function ShipmentsCard( { order, query, disabled, onShip }: CardProps ) {
	const info = query.data;
	const toast = useToast();
	const changed = useShipmentsChanged( order.id );
	const [ editing, setEditing ] = useState< Shipment | null >( null );
	const [ deleting, setDeleting ] = useState< Shipment | null >( null );
	const [ enabling, setEnabling ] = useState( false );

	const removal = useMutation( {
		mutationFn: ( shipment: Shipment ) => apiDelete< ShipmentInfo >( `/orders/${ order.id }/shipments/${ shipment.id }` ),
		onSuccess: async ( fresh ) => {
			await changed( fresh );
			toast.show( __( 'Shipment deleted.', 'counterdesk-for-woocommerce' ), { tone: 'success' } );
		},
		onError: ( error ) => {
			toast.show( errorMessage( error ), { tone: 'error' } );
			void query.refetch();
		},
		onSettled: () => setDeleting( null ),
	} );
	const enable = useMutation( {
		mutationFn: () => apiPost< { enabled: true } >( '/shipments/enable', {} ),
		onSuccess: async () => {
			await query.refetch();
			toast.show( __( 'Shipment tracking is on.', 'counterdesk-for-woocommerce' ), { tone: 'success' } );
		},
		onError: ( error ) => toast.show( errorMessage( error ), { tone: 'error' } ),
		onSettled: () => setEnabling( false ),
	} );

	if ( ! info && query.error instanceof ApiError && query.error.status === 403 ) {
		return (
			<Card title={ __( 'Shipping', 'counterdesk-for-woocommerce' ) }>
				<p className="sa-orders-muted">
					{ __( 'WooCommerce lets only store managers see and change shipments.', 'counterdesk-for-woocommerce' ) }
				</p>
			</Card>
		);
	}
	if ( ! info ) {
		return (
			<Card title={ __( 'Shipping', 'counterdesk-for-woocommerce' ) }>
				{ query.error ? (
					<Banner
						tone="danger"
						actions={
							<Button size="sm" loading={ query.isFetching } onClick={ () => void query.refetch() }>
								{ __( 'Try again', 'counterdesk-for-woocommerce' ) }
							</Button>
						}
					>
						{ query.error.message }
					</Banner>
				) : (
					<Skeleton lines={ 3 } />
				) }
			</Card>
		);
	}
	const closed = CLOSED.includes( order.status );
	const remaining = closed ? [] : info.remaining;
	// While the feature is off the API cannot say what is left, so go by whether the order has anything to do with shipping.
	const relevant = info.enabled
		? info.shipments.length > 0 || remaining.length > 0
		: ! closed && Boolean( order.shippingMethod || order.shipping.address1 );
	if ( ! relevant ) {
		return null;
	}

	if ( ! info.enabled ) {
		return (
			<Card title={ __( 'Shipping', 'counterdesk-for-woocommerce' ) }>
				<div className="sa-orders-stack">
					<p>
						{ __( 'WooCommerce’s shipment tracking is turned off, so shipments cannot be recorded here.', 'counterdesk-for-woocommerce' ) }
					</p>
					{ info.canEnable && (
						<div>
							<Button onClick={ () => setEnabling( true ) }>{ __( 'Turn on shipment tracking', 'counterdesk-for-woocommerce' ) }</Button>
						</div>
					) }
				</div>
				<ConfirmDialog
					open={ enabling }
					title={ __( 'Turn on shipment tracking?', 'counterdesk-for-woocommerce' ) }
					body={ __(
						'This turns on the shipments feature of WooCommerce for the whole store and everyone who works in it.',
						'counterdesk-for-woocommerce'
					) }
					confirmLabel={ __( 'Turn on', 'counterdesk-for-woocommerce' ) }
					loading={ enable.isPending }
					onConfirm={ () => {
						if ( ! enable.isPending ) {
							enable.mutate();
						}
					} }
					onCancel={ () => setEnabling( false ) }
				/>
			</Card>
		);
	}

	return (
		<Card
			title={ __( 'Shipping', 'counterdesk-for-woocommerce' ) }
			actions={
				canShip( order, info ) && (
					<Button size="sm" disabled={ disabled } onClick={ onShip }>
						{ __( 'Mark as shipped', 'counterdesk-for-woocommerce' ) }
					</Button>
				)
			}
		>
			<div className="sa-orders-stack">
				{ remaining.length > 0 ? (
					<div>
						<h3 className="sa-orders-subhead">{ __( 'Still to ship', 'counterdesk-for-woocommerce' ) }</h3>
						<ul className="sa-orders-plain">
							{ remaining.map( ( item ) => (
								<li key={ item.itemId }>
									{ item.quantity } × { item.name }
									{ item.sku && <span className="sa-orders-muted"> { item.sku }</span> }
								</li>
							) ) }
						</ul>
					</div>
				) : (
					! closed && <p className="sa-orders-muted">{ __( 'Everything has been shipped.', 'counterdesk-for-woocommerce' ) }</p>
				) }
				{ info.shipments.map( ( shipment ) => (
					<ShipmentEntry
						key={ shipment.id }
						shipment={ shipment }
						disabled={ disabled }
						onEdit={ () => setEditing( shipment ) }
						onDelete={ () => setDeleting( shipment ) }
					/>
				) ) }
			</div>
			<ConfirmDialog
				open={ deleting !== null }
				danger
				title={ __( 'Delete this shipment?', 'counterdesk-for-woocommerce' ) }
				body={ __(
					'Its items go back to “Still to ship” and the tracking details are lost. The order status does not change.',
					'counterdesk-for-woocommerce'
				) }
				confirmLabel={ __( 'Delete shipment', 'counterdesk-for-woocommerce' ) }
				loading={ removal.isPending }
				onConfirm={ () => {
					if ( deleting && ! removal.isPending ) {
						removal.mutate( deleting );
					}
				} }
				onCancel={ () => setDeleting( null ) }
			/>
			{ editing && <ShipPanel order={ order } info={ info } shipment={ editing } onClose={ () => setEditing( null ) } /> }
		</Card>
	);
}

interface EntryProps {
	shipment: Shipment;
	disabled: boolean;
	onEdit: () => void;
	onDelete: () => void;
}

function ShipmentEntry( { shipment, disabled, onEdit, onDelete }: EntryProps ) {
	const link = webUrl( shipment.trackingUrl );
	const number = shipment.trackingNumber || ( link ? __( 'Track shipment', 'counterdesk-for-woocommerce' ) : '' );
	return (
		<section className="sa-orders-shipment">
			<div className="sa-orders-meta">
				<span className="sa-orders-strong">
					{ shipment.providerName || shipment.provider || __( 'No carrier given', 'counterdesk-for-woocommerce' ) }
				</span>
				{ ! shipment.shipped && <Badge tone="warning">{ __( 'Not sent yet', 'counterdesk-for-woocommerce' ) }</Badge> }
			</div>
			{ number && (
				<div className="sa-orders-wrap">
					{ link ? (
						<a href={ link } target="_blank" rel="noopener noreferrer">
							{ number }
							<span className="sa-sr-only"> { __( '(opens in a new tab)', 'counterdesk-for-woocommerce' ) }</span>
						</a>
					) : (
						number
					) }
				</div>
			) }
			<ul className="sa-orders-plain">
				{ shipment.items.map( ( item ) => (
					<li key={ item.itemId }>
						{ item.quantity } × { item.name }
					</li>
				) ) }
			</ul>
			<div className="sa-orders-muted">{ dateTime( shipment.dateShipped ?? shipment.dateUpdated ) }</div>
			<div className="sa-orders-actions">
				<Button size="sm" variant="ghost" disabled={ disabled } onClick={ onEdit }>
					{ __( 'Edit', 'counterdesk-for-woocommerce' ) }
				</Button>
				<Button size="sm" variant="ghost" disabled={ disabled } onClick={ onDelete }>
					{ __( 'Delete', 'counterdesk-for-woocommerce' ) }
				</Button>
			</div>
		</section>
	);
}

interface PanelProps {
	order: OrderDetail;
	info: ShipmentInfo;
	/** Set when changing an existing shipment. Its items stay as they are. */
	shipment?: Shipment;
	onClose: () => void;
}

export function ShipPanel( { order, info, shipment, onClose }: PanelProps ) {
	const client = useQueryClient();
	const toast = useToast();
	const changed = useShipmentsChanged( order.id );
	// What staff saw when the panel opened, so a background refresh cannot hide a conflict.
	const [ expected, setExpected ] = useState< ISODate | null >( order.dateModified );
	const [ remaining, setRemaining ] = useState( info.remaining );
	const [ quantities, setQuantities ] = useState< Record< number, string > >( () => allOf( info ) );
	const [ provider, setProvider ] = useState( shipment?.provider ?? '' );
	const [ carrier, setCarrier ] = useState( () => {
		if ( shipment?.provider === OTHER ) {
			return __( 'Other', 'counterdesk-for-woocommerce' );
		}
		return shipment ? shipment.providerName || shipment.provider : '';
	} );
	// The list is filtered by typed text only, so it opens in full after a choice.
	const [ typing, setTyping ] = useState( false );
	const [ otherName, setOtherName ] = useState( shipment?.provider === OTHER ? shipment.providerName : '' );
	const [ number, setNumber ] = useState( shipment?.trackingNumber ?? '' );
	const [ url, setUrl ] = useState( shipment?.trackingUrl ?? '' );
	const email = order.billing.email || order.customerEmail;
	const [ notify, setNotify ] = useState( ! shipment && Boolean( email ) );
	const alreadyCompleted = order.status === 'completed';
	const [ wantsComplete, setWantsComplete ] = useState( true );
	const [ attempted, setAttempted ] = useState( false );
	const [ confirming, setConfirming ] = useState< ShipmentSave | null >( null );
	const [ error, setError ] = useState( '' );
	const [ conflict, setConflict ] = useState( false );
	const [ leaving, setLeaving ] = useState( false );
	const [ reloading, setReloading ] = useState( false );

	const quantityOk = ( item: ShipmentInfo[ 'remaining' ][ number ] ) => {
		const typed = ( quantities[ item.itemId ] ?? '' ).trim();
		const value = Number( typed );
		return (
			/^\d+(\.\d+)?$/.test( typed ) &&
			value <= item.quantity &&
			( Number.isInteger( value ) || ! Number.isInteger( item.quantity ) )
		);
	};
	const items = remaining
		.map( ( item ) => ( { itemId: item.itemId, quantity: Number( quantities[ item.itemId ] ) || 0 } ) )
		.filter( ( item ) => item.quantity > 0 );
	const badQuantity = ! shipment && remaining.some( ( item ) => ! quantityOk( item ) );
	const everything = remaining.every( ( item ) => Number( quantities[ item.itemId ] ) === item.quantity );
	const draftLeft = info.shipments.some( ( item ) => ! item.shipped );
	const canComplete = ! shipment && ! alreadyCompleted && everything && ! draftLeft;
	const complete = canComplete && wantsComplete;
	const badUrl = url.trim() !== '' && webUrl( url ) === null;
	const badCarrier = carrier.trim() !== '' && provider === '';
	const badOther = provider === OTHER && otherName.trim() === '';

	/** The saved link points at the old parcel once the carrier or number changes. */
	const dropOldLink = () => {
		if ( shipment && url === shipment.trackingUrl ) {
			setUrl( '' );
		}
	};
	const chooseProvider = ( id: string ) => {
		if ( id !== provider ) {
			setProvider( id );
			dropOldLink();
		}
	};

	const mutation = useMutation( {
		mutationFn: ( body: ShipmentSave ) =>
			shipment
				? apiPut< ShipmentInfo >( `/orders/${ order.id }/shipments/${ shipment.id }`, body )
				: apiPost< ShipmentInfo >( `/orders/${ order.id }/shipments`, body ),
		retry: false,
		onSuccess: async ( fresh, body ) => {
			await changed( fresh );
			let text = __( 'Marked as shipped.', 'counterdesk-for-woocommerce' );
			if ( shipment ) {
				text = __( 'Shipment saved.', 'counterdesk-for-woocommerce' );
			} else if ( body.completeOrder ) {
				text = __( 'Marked as shipped and completed.', 'counterdesk-for-woocommerce' );
			}
			toast.show( text, { tone: 'success' } );
			onClose();
		},
		onError: ( failure ) => {
			setConfirming( null );
			if ( isConflict( failure ) ) {
				setConflict( true );
				return;
			}
			setError(
				outcomeUnknown( failure )
					? `${ errorMessage( failure ) } ${ __(
							'The shipment may still have been saved. Close this panel and check before you try again.',
							'counterdesk-for-woocommerce'
					  ) }`
					: errorMessage( failure )
			);
			void client.invalidateQueries( { queryKey: shipmentsKey( order.id ) } );
		},
	} );

	const reload = async () => {
		setReloading( true );
		try {
			const [ freshOrder, freshInfo ] = await Promise.all( [
				apiGet< OrderDetail >( `/orders/${ order.id }` ),
				apiGet< ShipmentInfo >( `/orders/${ order.id }/shipments` ),
			] );
			client.setQueryData( orderKey( order.id ), freshOrder );
			client.setQueryData( shipmentsKey( order.id ), freshInfo );
			setExpected( freshOrder.dateModified );
			setRemaining( freshInfo.remaining );
			setQuantities( allOf( freshInfo ) );
			setConflict( false );
			setError( '' );
		} catch ( failure ) {
			setError( errorMessage( failure ) );
		} finally {
			setReloading( false );
		}
	};

	const busy = mutation.isPending || reloading;
	const typed =
		number !== ( shipment?.trackingNumber ?? '' ) || url !== ( shipment?.trackingUrl ?? '' ) || provider !== ( shipment?.provider ?? '' );
	const close = () => {
		if ( mutation.isPending ) {
			return;
		}
		if ( typed ) {
			setLeaving( true );
		} else {
			onClose();
		}
	};
	const submit = () => {
		setAttempted( true );
		setError( '' );
		if ( badQuantity || badUrl || badCarrier || badOther || ( ! shipment && items.length === 0 ) ) {
			return;
		}
		const body: ShipmentSave = {
			items: shipment ? shipment.items.map( ( { itemId, quantity } ) => ( { itemId, quantity } ) ) : items,
			provider: provider === OTHER ? otherName.trim() : provider,
			trackingNumber: number.trim(),
			trackingUrl: url.trim(),
			notifyCustomer: notify,
			completeOrder: complete,
			expectedModified: expected,
		};
		if ( notify || ( complete && statusSendsEmail( 'completed' ) ) ) {
			setConfirming( body );
		} else {
			mutation.mutate( body );
		}
	};

	const known = [
		...info.providers.filter( ( item ) => item.id !== OTHER ),
		{ id: OTHER, name: __( 'Other', 'counterdesk-for-woocommerce' ) },
	];
	const search = typing ? carrier.trim().toLowerCase() : '';
	const matches = known.filter( ( item ) => item.id === OTHER || item.name.toLowerCase().includes( search ) );
	let completeHint = '';
	if ( alreadyCompleted ) {
		completeHint = __( 'This order is already completed.', 'counterdesk-for-woocommerce' );
	} else if ( ! everything ) {
		completeHint = __( 'Only possible when everything that is left is being shipped.', 'counterdesk-for-woocommerce' );
	} else if ( draftLeft ) {
		completeHint = __( 'Another shipment on this order has not been sent yet.', 'counterdesk-for-woocommerce' );
	} else if ( statusSendsEmail( 'completed' ) ) {
		completeHint = __( 'The customer may also get the order completed email.', 'counterdesk-for-woocommerce' );
	}

	return (
		<SidePanel
			open
			title={
				shipment
					? __( 'Edit shipment', 'counterdesk-for-woocommerce' )
					: /* translators: %s: order title, such as "Order #12". */
					  sprintf( __( 'Ship: %s', 'counterdesk-for-woocommerce' ), orderTitle( order.number ) )
			}
			onClose={ close }
			footer={
				<>
					<Button onClick={ close } disabled={ mutation.isPending }>
						{ __( 'Cancel', 'counterdesk-for-woocommerce' ) }
					</Button>
					<Button variant="primary" loading={ mutation.isPending } disabled={ conflict || reloading } onClick={ submit }>
						{ shipment ? __( 'Save shipment', 'counterdesk-for-woocommerce' ) : __( 'Mark as shipped', 'counterdesk-for-woocommerce' ) }
					</Button>
				</>
			}
		>
			<div className="sa-orders-stack">
				{ error && <Banner tone="danger">{ error }</Banner> }
				{ conflict && (
					<Banner
						tone="warning"
						actions={
							<Button size="sm" loading={ reloading } onClick={ () => void reload() }>
								{ __( 'Reload', 'counterdesk-for-woocommerce' ) }
							</Button>
						}
					>
						{ __(
							'Changed by someone else since you opened it. Reloading updates the items and keeps the tracking details you typed.',
							'counterdesk-for-woocommerce'
						) }
					</Banner>
				) }
				{ shipment ? (
					<ul className="sa-orders-plain">
						{ shipment.items.map( ( item ) => (
							<li key={ item.itemId }>
								{ item.quantity } × { item.name }
							</li>
						) ) }
					</ul>
				) : (
					<div>
						<ul className="sa-orders-lines">
							{ remaining.map( ( item ) => (
								<li key={ item.itemId }>
									{ item.imageUrl ? (
										<img src={ item.imageUrl } alt="" width={ 40 } height={ 40 } loading="lazy" />
									) : (
										<span className="sa-orders-noimage" aria-hidden="true" />
									) }
									<div className="sa-orders-grow">
										<div>{ item.name }</div>
										<div className="sa-orders-muted">
											{ /* translators: %s: quantity. */ }
											{ sprintf( __( '%s left to ship', 'counterdesk-for-woocommerce' ), String( item.quantity ) ) }
										</div>
									</div>
									<div className="sa-orders-qty">
										<TextField
											type="number"
											min={ 0 }
											max={ item.quantity }
											step={ Number.isInteger( item.quantity ) ? 1 : 'any' }
											label={
												<>
													{ __( 'Quantity', 'counterdesk-for-woocommerce' ) }
													<span className="sa-sr-only">{ `: ${ item.name }` }</span>
												</>
											}
											disabled={ busy }
											value={ quantities[ item.itemId ] ?? '' }
											error={
												quantityOk( item )
													? undefined
													: /* translators: %s: highest quantity. */
													  sprintf( __( '0 to %s', 'counterdesk-for-woocommerce' ), String( item.quantity ) )
											}
											onFocus={ ( event ) => event.target.select() }
											onChange={ ( event ) =>
												setQuantities( { ...quantities, [ item.itemId ]: event.target.value } )
											}
										/>
									</div>
								</li>
							) ) }
						</ul>
						{ attempted && ! badQuantity && items.length === 0 && (
							<p className="sa-field__error" role="alert">
								{ __( 'Choose at least one item to ship', 'counterdesk-for-woocommerce' ) }
							</p>
						) }
					</div>
				) }
				<Combobox< ShippingProvider >
					label={ __( 'Carrier (optional)', 'counterdesk-for-woocommerce' ) }
					placeholder={ __( 'Search carriers', 'counterdesk-for-woocommerce' ) }
					text={ carrier }
					disabled={ busy }
					openOnFocus
					onText={ ( text ) => {
						setCarrier( text );
						setTyping( true );
						const exact = known.find( ( item ) => item.name.toLowerCase() === text.trim().toLowerCase() );
						chooseProvider( exact?.id ?? '' );
					} }
					items={ matches }
					itemKey={ ( item ) => item.id }
					renderItem={ ( item ) => item.name }
					error={ attempted && badCarrier ? __( 'Choose a carrier from the list, or Other', 'counterdesk-for-woocommerce' ) : undefined }
					onPick={ ( item ) => {
						chooseProvider( item.id );
						setCarrier( item.name );
						setTyping( false );
					} }
				/>
				{ provider === OTHER && (
					<TextField
						label={ __( 'Carrier name', 'counterdesk-for-woocommerce' ) }
						autoComplete="off"
						maxLength={ 200 }
						disabled={ busy }
						value={ otherName }
						error={ attempted && badOther ? __( 'Enter the name of the carrier', 'counterdesk-for-woocommerce' ) : undefined }
						onChange={ ( event ) => setOtherName( event.target.value ) }
					/>
				) }
				<TextField
					label={ __( 'Tracking number', 'counterdesk-for-woocommerce' ) }
					autoComplete="off"
					disabled={ busy }
					value={ number }
					onChange={ ( event ) => {
						setNumber( event.target.value );
						dropOldLink();
					} }
				/>
				<TextField
					type="url"
					label={ __( 'Tracking link (optional, filled in for carriers that have one)', 'counterdesk-for-woocommerce' ) }
					placeholder="https://"
					autoComplete="off"
					disabled={ busy }
					value={ url }
					error={ attempted && badUrl ? __( 'Enter a link that starts with https://', 'counterdesk-for-woocommerce' ) : undefined }
					onChange={ ( event ) => setUrl( event.target.value ) }
				/>
				<div>
					<label className="sa-orders-check">
						<input
							type="checkbox"
							checked={ notify }
							disabled={ busy || ! email }
							onChange={ ( event ) => setNotify( event.target.checked ) }
						/>
						<span>
							{ __( 'Email tracking to the customer', 'counterdesk-for-woocommerce' ) }
							<span className="sa-orders-muted sa-orders-block">
								{ email
									? /* translators: %s: customer email address. */
									  sprintf( __( 'Sends an email to %s as soon as you save.', 'counterdesk-for-woocommerce' ), email )
									: __( 'This order has no email address.', 'counterdesk-for-woocommerce' ) }
							</span>
						</span>
					</label>
					{ ! shipment && (
						<label className="sa-orders-check">
							<input
								type="checkbox"
								checked={ complete }
								disabled={ busy || ! canComplete }
								onChange={ ( event ) => setWantsComplete( event.target.checked ) }
							/>
							<span>
								{ __( 'Mark the order completed', 'counterdesk-for-woocommerce' ) }
								{ completeHint && <span className="sa-orders-muted sa-orders-block">{ completeHint }</span> }
							</span>
						</label>
					) }
				</div>
			</div>
			<ConfirmDialog
				open={ leaving }
				title={ __( 'Discard the tracking details?', 'counterdesk-for-woocommerce' ) }
				body={ __( 'What you typed has not been saved.', 'counterdesk-for-woocommerce' ) }
				confirmLabel={ __( 'Discard', 'counterdesk-for-woocommerce' ) }
				onConfirm={ onClose }
				onCancel={ () => setLeaving( false ) }
			/>
			<ConfirmDialog
				open={ confirming !== null }
				title={ shipment ? __( 'Save and email the customer?', 'counterdesk-for-woocommerce' ) : __( 'Mark as shipped?', 'counterdesk-for-woocommerce' ) }
				body={ [
					confirming?.notifyCustomer &&
						/* translators: %s: customer email address. */
						sprintf( __( 'The tracking details will be emailed to %s.', 'counterdesk-for-woocommerce' ), email ),
					confirming?.completeOrder &&
						__( 'The order changes to completed, and the customer may be emailed about that.', 'counterdesk-for-woocommerce' ),
				]
					.filter( Boolean )
					.join( ' ' ) }
				confirmLabel={ shipment ? __( 'Save shipment', 'counterdesk-for-woocommerce' ) : __( 'Mark as shipped', 'counterdesk-for-woocommerce' ) }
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

const allOf = ( info: ShipmentInfo ): Record< number, string > =>
	Object.fromEntries( info.remaining.map( ( item ) => [ item.itemId, String( item.quantity ) ] ) );
