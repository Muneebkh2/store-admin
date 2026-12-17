import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { __, sprintf } from '@wordpress/i18n';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Address, OrderCreate, OrderCustomerHit, OrderDetail } from '../../contracts/types';
import { apiPost } from '../lib/api';
import { boot } from '../lib/format';
import { useUnsavedGuard } from '../lib/unsaved';
import { Banner, Button, Card, ConfirmDialog, EmptyState, Page, SelectField, useToast } from '../ui';
import { AddressFields, asShipping, badEmail, emptyAddress, MessageField } from './AddressFields';
import { Lookup } from './Combobox';
import { useFocusFirstError } from './EditOrder';
import { errorMessage, outcomeUnknown, statusLabel, statusSendsEmail } from './helpers';
import { extrasPayload, itemProblems, ItemsEditor, newLinesPayload, NO_ITEMS } from './ItemsEditor';
import { orderKey, useRefreshOrders } from './useOrder';

const STATUSES: OrderCreate[ 'status' ][] = [ 'pending', 'processing', 'on-hold' ];

const same = ( a: unknown, b: unknown ): boolean => JSON.stringify( a ) === JSON.stringify( b );

interface Addresses {
	billing: Address;
	shipping: Address;
	/** Ship to the billing address. */
	together: boolean;
}

const blankAddresses = (): Addresses => {
	const country = boot().baseCountry.split( ':' )[ 0 ];
	return { billing: emptyAddress( country ), shipping: asShipping( emptyAddress( country ) ), together: true };
};

function addressesOf( customer: OrderCustomerHit ): Addresses {
	const billing = { ...emptyAddress(), ...customer.billing, email: customer.billing.email || customer.email };
	const shipping = asShipping( { ...emptyAddress(), ...customer.shipping } );
	const place = ( address: Address ) => [
		address.firstName,
		address.lastName,
		address.company,
		address.address1,
		address.address2,
		address.city,
		address.state,
		address.postcode,
		address.country,
	];
	return { billing, shipping, together: ! shipping.address1 || same( place( billing ), place( shipping ) ) };
}

export function CreateOrder() {
	if ( ! boot().caps.orders ) {
		return (
			<Page title={ __( 'Create order', 'counterdesk-for-woocommerce' ) }>
				<EmptyState title={ __( 'You do not have access to create orders', 'counterdesk-for-woocommerce' ) } />
			</Page>
		);
	}
	return <CreateForm />;
}

function CreateForm() {
	const navigate = useNavigate();
	const client = useQueryClient();
	const refresh = useRefreshOrders();
	const toast = useToast();
	const [ customer, setCustomer ] = useState< OrderCustomerHit | null >( null );
	/** Addresses as filled in by us, to tell them from typed ones. */
	const [ prefilled, setPrefilled ] = useState( blankAddresses );
	const [ addresses, setAddresses ] = useState( prefilled );
	const [ items, setItems ] = useState( NO_ITEMS );
	const [ message, setMessage ] = useState( '' );
	const [ status, setStatus ] = useState< OrderCreate[ 'status' ] >( 'pending' );
	const [ attempted, setAttempted ] = useState( false );
	const [ confirming, setConfirming ] = useState( false );
	const [ createdId, setCreatedId ] = useState( 0 );
	const { form, focusFirstError } = useFocusFirstError();

	const typedAddress = ! same( addresses, prefilled );
	const noProducts = items.lines.length === 0;
	useUnsavedGuard( createdId === 0 && ( customer !== null || typedAddress || ! noProducts || items.extras.length > 0 || message !== '' ) );

	// Runs after the guard above has let go, so leaving does not ask about unsaved changes.
	useEffect( () => {
		if ( createdId > 0 ) {
			navigate( `/orders/${ createdId }`, { replace: true } );
		}
	}, [ createdId, navigate ] );

	const mutation = useMutation( {
		mutationFn: () => {
			const body: OrderCreate = {
				customerId: customer?.userId ?? 0,
				billing: addresses.billing,
				shipping: addresses.together ? asShipping( addresses.billing ) : addresses.shipping,
				customerMessage: message,
				lines: newLinesPayload( items ),
				extras: extrasPayload( items ),
				status,
			};
			return apiPost< OrderDetail >( '/orders', body );
		},
		retry: false,
		onSuccess: ( order ) => {
			client.setQueryData( orderKey( order.id ), order );
			refresh();
			void client.invalidateQueries( { queryKey: [ 'products' ] } );
			void client.invalidateQueries( { queryKey: [ 'inventory' ] } );
			toast.show(
				/* translators: %s: order number. */
				sprintf( __( 'Order #%s created.', 'counterdesk-for-woocommerce' ), order.number ),
				{ tone: 'success' }
			);
			setCreatedId( order.id );
		},
		onSettled: () => setConfirming( false ),
	} );
	const busy = mutation.isPending || createdId > 0;

	const pickCustomer = ( hit: OrderCustomerHit ) => {
		setCustomer( hit );
		if ( ! typedAddress ) {
			fillFrom( hit );
		}
	};
	const fillFrom = ( hit: OrderCustomerHit ) => {
		const next = addressesOf( hit );
		setPrefilled( next );
		setAddresses( next );
	};
	const clearCustomer = () => {
		setCustomer( null );
		if ( ! typedAddress ) {
			const next = blankAddresses();
			setPrefilled( next );
			setAddresses( next );
		}
	};

	const submit = ( event: FormEvent ) => {
		event.preventDefault();
		if ( busy ) {
			return;
		}
		setAttempted( true );
		if ( noProducts || badEmail( addresses.billing.email ) || Object.keys( itemProblems( items ) ).length > 0 ) {
			focusFirstError();
			return;
		}
		if ( statusSendsEmail( status ) ) {
			setConfirming( true );
		} else {
			mutation.mutate();
		}
	};

	return (
		<Page
			title={ __( 'Create order', 'counterdesk-for-woocommerce' ) }
			back={ <Link to="/orders">{ __( 'All orders', 'counterdesk-for-woocommerce' ) }</Link> }
		>
			<form ref={ form } className="sa-orders-stack" noValidate onSubmit={ submit }>
				{ mutation.error && (
					<Banner tone="danger">
						{ errorMessage( mutation.error ) }{ ' ' }
						{ outcomeUnknown( mutation.error ) &&
							__( 'The order may still have been created. Check the order list before you try again.', 'counterdesk-for-woocommerce' ) }
					</Banner>
				) }
				<fieldset className="sa-orders-choice sa-orders-stack" disabled={ busy }>
					<Card title={ __( 'Customer', 'counterdesk-for-woocommerce' ) }>
						<div className="sa-orders-stack">
							{ customer ? (
								<div className="sa-orders-actions">
									<div className="sa-orders-grow">
										<div className="sa-orders-strong">{ customer.name || customer.email }</div>
										<div className="sa-orders-muted">{ customer.email }</div>
									</div>
									<Button size="sm" onClick={ clearCustomer }>
										{ __( 'Remove customer', 'counterdesk-for-woocommerce' ) }
									</Button>
								</div>
							) : (
								<>
									{ boot().caps.customers && (
										<Lookup< OrderCustomerHit >
											label={ __( 'Find a customer', 'counterdesk-for-woocommerce' ) }
											path="/order-lookup/customers"
											placeholder={ __( 'Search by name or email', 'counterdesk-for-woocommerce' ) }
											itemKey={ ( hit ) => String( hit.userId ) }
											onPick={ pickCustomer }
											renderItem={ ( hit ) => (
												<span className="sa-orders-grow">
													<span className="sa-orders-block">{ hit.name || hit.email }</span>
													<span className="sa-orders-muted sa-orders-block">{ hit.email }</span>
												</span>
											) }
										/>
									) }
									<p className="sa-orders-muted">
										{ boot().caps.customers
											? __( 'Leave this empty to create the order for a guest.', 'counterdesk-for-woocommerce' )
											: __( 'The order is created for a guest.', 'counterdesk-for-woocommerce' ) }
									</p>
								</>
							) }
							{ customer && typedAddress && (
								<div>
									<Button size="sm" onClick={ () => fillFrom( customer ) }>
										{ __( 'Replace the addresses below with the ones on file', 'counterdesk-for-woocommerce' ) }
									</Button>
								</div>
							) }
						</div>
					</Card>
					<Card title={ __( 'Items', 'counterdesk-for-woocommerce' ) }>
						<ItemsEditor
							value={ items }
							onChange={ setItems }
							currency={ boot().currency }
							problems={ attempted ? itemProblems( items ) : {} }
							pickerError={ attempted && noProducts ? __( 'Add at least one product', 'counterdesk-for-woocommerce' ) : undefined }
						/>
					</Card>
					<div className="sa-orders-halves">
						<Card title={ __( 'Billing address', 'counterdesk-for-woocommerce' ) }>
							<AddressFields
								kind="billing"
								value={ addresses.billing }
								showErrors={ attempted }
								onChange={ ( billing ) => setAddresses( { ...addresses, billing } ) }
							/>
						</Card>
						<Card title={ __( 'Shipping address', 'counterdesk-for-woocommerce' ) }>
							<label className="sa-orders-check">
								<input
									type="checkbox"
									checked={ addresses.together }
									onChange={ ( event ) => setAddresses( { ...addresses, together: event.target.checked } ) }
								/>
								<span>{ __( 'Same as the billing address', 'counterdesk-for-woocommerce' ) }</span>
							</label>
							{ ! addresses.together && (
								<AddressFields
									kind="shipping"
									value={ addresses.shipping }
									onChange={ ( shipping ) => setAddresses( { ...addresses, shipping } ) }
								/>
							) }
						</Card>
					</div>
					<Card title={ __( 'Status', 'counterdesk-for-woocommerce' ) }>
						<div className="sa-orders-stack">
							<MessageField value={ message } onChange={ setMessage } />
							<SelectField
								label={ __( 'Order status', 'counterdesk-for-woocommerce' ) }
								value={ status }
								options={ STATUSES.map( ( slug ) => ( { value: slug, label: statusLabel( slug ) } ) ) }
								onChange={ ( event ) => setStatus( event.target.value as OrderCreate[ 'status' ] ) }
							/>
							<p className="sa-orders-muted">
								{ status === 'pending'
									? __( 'The customer is not emailed. No payment is taken here.', 'counterdesk-for-woocommerce' )
									: __( 'This status may email the customer. No payment is taken here.', 'counterdesk-for-woocommerce' ) }
							</p>
						</div>
					</Card>
				</fieldset>
				<div className="sa-orders-savebar">
					<Button type="submit" variant="primary" loading={ busy }>
						{ __( 'Create order', 'counterdesk-for-woocommerce' ) }
					</Button>
				</div>
			</form>
			<ConfirmDialog
				open={ confirming }
				title={ __( 'Create this order?', 'counterdesk-for-woocommerce' ) }
				body={ sprintf(
					/* translators: %s: order status. */
					__( 'It starts as %s, and the customer may be emailed about it.', 'counterdesk-for-woocommerce' ),
					statusLabel( status )
				) }
				confirmLabel={ __( 'Create order', 'counterdesk-for-woocommerce' ) }
				loading={ mutation.isPending }
				onConfirm={ () => {
					if ( ! mutation.isPending ) {
						mutation.mutate();
					}
				} }
				onCancel={ () => setConfirming( false ) }
			/>
		</Page>
	);
}
