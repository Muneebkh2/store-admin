import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { __, sprintf } from '@wordpress/i18n';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Address, OrderDetailsSave, OrderEditor, OrderItemsSave } from '../../contracts/types';
import { apiGet, apiPut } from '../lib/api';
import { useUnsavedGuard } from '../lib/unsaved';
import { Banner, Button, Card, EmptyState, OrderStatusBadge, Page, Skeleton, useToast } from '../ui';
import { AddressFields, asShipping, badEmail, MessageField } from './AddressFields';
import { errorMessage, isConflict, isStandardOrder, orderTitle, outcomeUnknown } from './helpers';
import { itemProblems, itemsFromEditor, itemsPayload, ItemsEditor } from './ItemsEditor';
import type { ItemsDraft } from './ItemsEditor';
import { OrderLines, OrderTotals } from './OrderParts';
import { orderKey, useRefreshOrders } from './useOrder';

interface DetailsDraft {
	billing: Address;
	shipping: Address;
	customerMessage: string;
}

const detailsFromEditor = ( { order }: OrderEditor ): DetailsDraft => ( {
	billing: order.billing,
	shipping: order.shipping,
	customerMessage: order.customerMessage,
} );

const same = ( a: unknown, b: unknown ): boolean => JSON.stringify( a ) === JSON.stringify( b );

/** Moves focus to the first field with an error, after React has marked it. */
export function useFocusFirstError() {
	const form = useRef< HTMLFormElement >( null );
	const [ attempt, setAttempt ] = useState( 0 );
	useEffect( () => {
		if ( attempt > 0 ) {
			form.current?.querySelector< HTMLElement >( '[aria-invalid="true"]' )?.focus();
		}
	}, [ attempt ] );
	return { form, focusFirstError: () => setAttempt( ( old ) => old + 1 ) };
}

export function EditOrder() {
	const id = Number( useParams().id );
	const valid = Number.isInteger( id ) && id > 0;
	const toast = useToast();
	const [ round, setRound ] = useState( 0 );
	const query = useQuery( {
		queryKey: [ 'orders', 'editor', id ],
		queryFn: ( { signal } ) => apiGet< OrderEditor >( `/orders/${ id }/editor`, {}, signal ),
		enabled: valid,
		staleTime: 0,
		// Always start from the live order, never from an earlier visit.
		gcTime: 0,
		refetchOnWindowFocus: false,
	} );
	const back = (
		<Link className="sa-orders-link" to={ valid ? `/orders/${ id }` : '/orders' }>
			{ valid ? __( 'Back to the order', 'counterdesk-for-woocommerce' ) : __( 'All orders', 'counterdesk-for-woocommerce' ) }
		</Link>
	);

	if ( ! valid ) {
		return (
			<Page title={ __( 'Edit order', 'counterdesk-for-woocommerce' ) }>
				<EmptyState title={ __( 'Order not found', 'counterdesk-for-woocommerce' ) } action={ back } />
			</Page>
		);
	}
	if ( ! query.data ) {
		return (
			<Page title={ __( 'Edit order', 'counterdesk-for-woocommerce' ) } back={ back }>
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
	if ( ! isStandardOrder( query.data.order ) ) {
		return (
			<Page title={ orderTitle( query.data.order.number ) } back={ back }>
				<EmptyState
					title={ __( 'This order type is managed in the classic view', 'counterdesk-for-woocommerce' ) }
					action={
						<a className="sa-orders-link" href={ query.data.order.classicUrl }>
							{ __( 'Open classic view', 'counterdesk-for-woocommerce' ) }
						</a>
					}
				/>
			</Page>
		);
	}

	const reload = async () => {
		const result = await query.refetch();
		if ( result.error ) {
			// What was typed stays on screen.
			toast.show( errorMessage( result.error ), { tone: 'error' } );
		} else {
			setRound( round + 1 );
		}
	};
	return (
		<EditForm key={ `${ id }-${ round }` } initial={ query.data } reload={ reload } reloading={ query.isFetching } />
	);
}

interface FormProps {
	/** Read once. Later background changes must not touch what is being typed. */
	initial: OrderEditor;
	reload: () => Promise< void >;
	reloading: boolean;
}

function EditForm( { initial, reload, reloading }: FormProps ) {
	const client = useQueryClient();
	const refresh = useRefreshOrders();
	const toast = useToast();
	/** The order as last saved. */
	const [ base, setBase ] = useState( initial );
	const [ details, setDetails ] = useState( () => detailsFromEditor( initial ) );
	const [ savedItems, setSavedItems ] = useState( () => itemsFromEditor( initial ) );
	const [ items, setItems ] = useState< ItemsDraft >( savedItems );
	const [ attempted, setAttempted ] = useState( false );
	const [ saving, setSaving ] = useState( false );
	const [ problem, setProblem ] = useState< { text: string; conflict: boolean } | null >( null );
	const { form, focusFirstError } = useFocusFirstError();

	const { order } = base;
	const savedDetails = detailsFromEditor( base );
	const detailsDirty = ! same( details, savedDetails );
	const itemsDirty = base.itemsEditable && ! same( items, savedItems );
	const dirty = detailsDirty || itemsDirty;
	useUnsavedGuard( dirty );

	const problems = attempted ? itemProblems( items ) : {};
	const nothingLeft = items.lines.length + items.extras.length === 0;

	const save = async ( event: FormEvent ) => {
		event.preventDefault();
		if ( saving || ! dirty || problem?.conflict ) {
			return;
		}
		setAttempted( true );
		if (
			( detailsDirty && badEmail( details.billing.email ) ) ||
			( itemsDirty && ( nothingLeft || Object.keys( itemProblems( items ) ).length > 0 ) )
		) {
			focusFirstError();
			return;
		}
		setSaving( true );
		setProblem( null );

		let modified = order.dateModified;
		let detailsSaved = false;
		try {
			if ( detailsDirty ) {
				const body: OrderDetailsSave = { expectedModified: modified };
				if ( ! same( details.billing, savedDetails.billing ) ) {
					body.billing = details.billing;
				}
				if ( ! same( details.shipping, savedDetails.shipping ) ) {
					body.shipping = details.shipping;
				}
				if ( details.customerMessage !== savedDetails.customerMessage ) {
					body.customerMessage = details.customerMessage;
				}
				const fresh = await apiPut< OrderEditor >( `/orders/${ order.id }/details`, body );
				detailsSaved = true;
				modified = fresh.order.dateModified;
				setBase( fresh );
				setDetails( detailsFromEditor( fresh ) );
				client.setQueryData( orderKey( order.id ), fresh.order );
			}
			if ( itemsDirty ) {
				const body: OrderItemsSave = { expectedModified: modified, ...itemsPayload( items ) };
				const fresh = await apiPut< OrderEditor >( `/orders/${ order.id }/items`, body );
				const freshItems = itemsFromEditor( fresh );
				setBase( fresh );
				setSavedItems( freshItems );
				setItems( freshItems );
				client.setQueryData( orderKey( order.id ), fresh.order );
				void client.invalidateQueries( { queryKey: [ 'products' ] } );
				void client.invalidateQueries( { queryKey: [ 'inventory' ] } );
			}
			setAttempted( false );
			toast.show( __( 'Order saved.', 'counterdesk-for-woocommerce' ), { tone: 'success' } );
		} catch ( error ) {
			const conflict = isConflict( error );
			const reason = conflict
				? __( 'This order was changed by someone else since you opened it.', 'counterdesk-for-woocommerce' )
				: errorMessage( error );
			let outcome = __( 'Nothing was saved.', 'counterdesk-for-woocommerce' );
			if ( detailsSaved ) {
				outcome = __( 'The addresses and message were saved. The items were not saved.', 'counterdesk-for-woocommerce' );
			} else if ( detailsDirty && itemsDirty ) {
				outcome = __( 'The addresses, message and items were not saved.', 'counterdesk-for-woocommerce' );
			}
			if ( outcomeUnknown( error ) ) {
				outcome = __( 'Your changes may or may not have been saved. Open the order in another tab and check before you try again.', 'counterdesk-for-woocommerce' );
			}
			setProblem( { conflict, text: `${ outcome } ${ reason }` } );
		} finally {
			setSaving( false );
			refresh();
		}
	};

	return (
		<Page
			/* translators: %s: order title, such as "Order #12". */
			title={ sprintf( __( 'Edit %s', 'counterdesk-for-woocommerce' ), orderTitle( order.number ) ) }
			back={ <Link to={ `/orders/${ order.id }` }>{ __( 'Back to the order', 'counterdesk-for-woocommerce' ) }</Link> }
			actions={
				<div className="sa-orders-actions">
					<OrderStatusBadge status={ order.status } label={ order.statusLabel } />
					<a className="sa-orders-link" href={ order.classicUrl }>
						{ __( 'Open classic view', 'counterdesk-for-woocommerce' ) }
					</a>
				</div>
			}
		>
			<form ref={ form } className="sa-orders-stack" noValidate onSubmit={ ( event ) => void save( event ) }>
				{ problem && (
					<Banner
						tone={ problem.conflict ? 'warning' : 'danger' }
						actions={
							problem.conflict && (
								<Button size="sm" loading={ reloading } onClick={ () => void reload() }>
									{ __( 'Reload', 'counterdesk-for-woocommerce' ) }
								</Button>
							)
						}
					>
						{ problem.text }
						{ problem.conflict && (
							<div>
								{ __( 'What you typed is still here. Reloading replaces it with the latest version.', 'counterdesk-for-woocommerce' ) }
							</div>
						) }
					</Banner>
				) }
				<fieldset className="sa-orders-choice sa-orders-stack" disabled={ saving }>
					<Card title={ __( 'Items', 'counterdesk-for-woocommerce' ) }>
						{ base.itemsEditable ? (
							<ItemsEditor
								value={ items }
								onChange={ setItems }
								currency={ order.currency }
								problems={ problems }
								pickerError={
									attempted && itemsDirty && nothingLeft ? __( 'An order needs at least one item', 'counterdesk-for-woocommerce' ) : undefined
								}
							/>
						) : (
							<>
								<Banner>
									{ sprintf(
										/* translators: %s: order status. */
										__(
											'Items can only change while an order is pending payment or on hold. This one is %s.',
											'counterdesk-for-woocommerce'
										),
										order.statusLabel
									) }{ ' ' }
									{ order.refund.allowed &&
										__( 'To take something off it, go back to the order and choose Refund.', 'counterdesk-for-woocommerce' ) }
								</Banner>
								<OrderLines order={ order } />
							</>
						) }
					</Card>
					<Card title={ __( 'Saved totals', 'counterdesk-for-woocommerce' ) }>
						<OrderTotals order={ order } />
						{ itemsDirty && (
							<p className="sa-orders-muted">
								{ __( 'These do not include your changes until you save.', 'counterdesk-for-woocommerce' ) }
							</p>
						) }
					</Card>
					<div className="sa-orders-halves">
						<Card title={ __( 'Billing address', 'counterdesk-for-woocommerce' ) }>
							<AddressFields
								kind="billing"
								value={ details.billing }
								showErrors={ attempted }
								onChange={ ( billing ) => setDetails( { ...details, billing } ) }
							/>
						</Card>
						<Card
							title={ __( 'Shipping address', 'counterdesk-for-woocommerce' ) }
							actions={
								<Button
									size="sm"
									variant="ghost"
									onClick={ () => setDetails( { ...details, shipping: asShipping( details.billing ) } ) }
								>
									{ __( 'Copy billing to shipping', 'counterdesk-for-woocommerce' ) }
								</Button>
							}
						>
							<AddressFields
								kind="shipping"
								value={ details.shipping }
								onChange={ ( shipping ) => setDetails( { ...details, shipping } ) }
							/>
						</Card>
					</div>
					<Card>
						<MessageField
							value={ details.customerMessage }
							onChange={ ( customerMessage ) => setDetails( { ...details, customerMessage } ) }
						/>
					</Card>
				</fieldset>
				{ ( dirty || saving ) && (
					<div className="sa-orders-savebar">
						<span className="sa-orders-grow">{ __( 'Unsaved changes', 'counterdesk-for-woocommerce' ) }</span>
						<Button
							disabled={ saving }
							onClick={ () => {
								setDetails( savedDetails );
								setItems( savedItems );
								setAttempted( false );
							} }
						>
							{ __( 'Discard', 'counterdesk-for-woocommerce' ) }
						</Button>
						<Button type="submit" variant="primary" loading={ saving } disabled={ problem?.conflict }>
							{ __( 'Save', 'counterdesk-for-woocommerce' ) }
						</Button>
					</div>
				) }
			</form>
		</Page>
	);
}
