import { useState } from 'react';
import { __, _n, sprintf } from '@wordpress/i18n';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ExtensionAction, ExtensionNotice, OrderDetail } from '../../contracts/types';
import { apiGet, apiPost } from '../lib/api';
import { Card, Banner, Button, ConfirmDialog, SelectField, useToast } from '../ui';
import './compat.css';

function Notice( { notice }: { notice: ExtensionNotice } ) {
	const { plugins, boxes, classicUrl } = notice;
	return (
		<Banner actions={ <a href={ classicUrl }>{ __( 'Open classic view', 'counterdesk-for-woocommerce' ) }</a> }>
			{ sprintf(
				/* translators: 1: number of plugins, 2: plugin names */
				_n(
					'%1$d plugin adds details here that only show in the classic view: %2$s.',
					'%1$d plugins add details here that only show in the classic view: %2$s.',
					plugins.length,
					'counterdesk-for-woocommerce'
				),
				plugins.length,
				plugins.join( ', ' )
			) }
			{ boxes.length > 0 && (
				<p className="sa-compat__muted">
					{ /* translators: %s: box titles */ sprintf( __( 'Boxes: %s', 'counterdesk-for-woocommerce' ), boxes.join( ', ' ) ) }
				</p>
			) }
		</Banner>
	);
}

function RunAction( { orderId, actions }: { orderId: number; actions: ExtensionAction[] } ) {
	const client = useQueryClient();
	const toast = useToast();
	const [ chosen, setChosen ] = useState( '' );
	const [ confirming, setConfirming ] = useState( false );
	// The list can change after a run, so the choice only counts while it is still offered.
	const action = actions.find( ( item ) => item.id === chosen );

	const run = useMutation( {
		mutationFn: ( id: string ) => apiPost< OrderDetail >( `/orders/${ orderId }/extensions/run`, { action: id } ),
		onSuccess: () => {
			setChosen( '' );
			toast.show( __( 'Action done.', 'counterdesk-for-woocommerce' ), { tone: 'success' } );
		},
		onError: ( error ) => toast.show( error.message, { tone: 'error' } ),
		onSettled: () => {
			setConfirming( false );
			// Also after an error: the action may have done part of its work, stock included.
			[ 'orders', 'products', 'inventory', 'home' ].forEach( ( key ) => void client.invalidateQueries( { queryKey: [ key ] } ) );
		},
	} );

	return (
		<div className="sa-compat-run">
			<SelectField
				label={ __( 'More order actions', 'counterdesk-for-woocommerce' ) }
				value={ action?.id ?? '' }
				onChange={ ( event ) => setChosen( event.target.value ) }
				options={ [
					{ value: '', label: __( 'Choose an action', 'counterdesk-for-woocommerce' ) },
					...actions.map( ( { id, label } ) => ( { value: id, label } ) ),
				] }
			/>
			<Button disabled={ ! action } onClick={ () => setConfirming( true ) }>
				{ __( 'Run', 'counterdesk-for-woocommerce' ) }
			</Button>
			<ConfirmDialog
				open={ confirming && !! action }
				title={ /* translators: %s: action name */ sprintf( __( 'Run "%s"?', 'counterdesk-for-woocommerce' ), action?.label ?? '' ) }
				body={ __( 'This action may email the customer or change the order. It may not be possible to undo it.', 'counterdesk-for-woocommerce' ) }
				confirmLabel={ __( 'Run action', 'counterdesk-for-woocommerce' ) }
				loading={ run.isPending }
				onConfirm={ () => action && run.mutate( action.id ) }
				onCancel={ () => setConfirming( false ) }
			/>
		</div>
	);
}

export function OrderExtensions( { orderId }: { orderId: number } ) {
	const { data } = useQuery( {
		queryKey: [ 'orders', 'extensions', orderId ],
		queryFn: ( { signal } ) =>
			apiGet< { notice: ExtensionNotice | null; actions: ExtensionAction[] } >( `/orders/${ orderId }/extensions`, {}, signal ),
		enabled: orderId > 0,
	} );
	if ( ! data || ( ! data.notice && data.actions.length === 0 ) ) {
		return null;
	}
	return (
		<div className="sa-compat-order">
			{ data.notice && <Notice notice={ data.notice } /> }
			{ data.actions.length > 0 && (
				<Card title={ __( 'More actions', 'counterdesk-for-woocommerce' ) }>
					<RunAction key={ orderId } orderId={ orderId } actions={ data.actions } />
				</Card>
			) }
		</div>
	);
}

export function ProductExtensions( { productId }: { productId: number } ) {
	const { data } = useQuery( {
		queryKey: [ 'products', 'extensions', productId ],
		queryFn: ( { signal } ) => apiGet< { notice: ExtensionNotice | null } >( `/products/${ productId }/extensions`, {}, signal ),
		enabled: productId > 0,
	} );
	return data?.notice ? <Notice notice={ data.notice } /> : null;
}
