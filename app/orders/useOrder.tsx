import { useState } from 'react';
import { __, sprintf } from '@wordpress/i18n';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ISODate, OrderDetail, OrderUpdate } from '../../contracts/types';
import { ApiError, apiGet, apiPost } from '../lib/api';
import { Banner, Button, ConfirmDialog, useToast } from '../ui';
import { errorMessage, isConflict, markAsLabel, statusLabel, statusSendsEmail } from './helpers';

export const orderKey = ( id: number ) => [ 'orders', 'detail', id ] as const;

export function useOrder( id: number ) {
	return useQuery( {
		queryKey: orderKey( id ),
		queryFn: ( { signal } ) => apiGet< OrderDetail >( `/orders/${ id }`, {}, signal ),
		enabled: id > 0,
		staleTime: 0,
		retry: ( count, error ) =>
			count < 2 && ! ( error instanceof ApiError && error.status >= 400 && error.status < 500 ),
	} );
}

export function useRefreshOrders() {
	const client = useQueryClient();
	return () => {
		void client.invalidateQueries( { queryKey: [ 'orders' ] } );
		void client.invalidateQueries( { queryKey: [ 'home' ] } );
	};
}

interface PendingChange {
	status: string;
	/** Taken when the user chose the action, so a background refresh cannot hide a conflict. */
	expectedModified: ISODate | null;
}

/** Status changes for one order, shared by the side panel and the full page. */
export function useOrderStatus( id: number ) {
	const client = useQueryClient();
	const refresh = useRefreshOrders();
	const toast = useToast();
	const query = useOrder( id );
	const order = query.data;
	const [ confirming, setConfirming ] = useState< PendingChange | null >( null );
	const [ conflict, setConflict ] = useState( false );

	const mutation = useMutation( {
		mutationFn: ( change: PendingChange ) => {
			const body: OrderUpdate = { status: change.status, expectedModified: change.expectedModified };
			return apiPost< OrderDetail >( `/orders/${ id }`, body );
		},
		onSuccess: ( fresh ) => {
			client.setQueryData( orderKey( id ), fresh );
			refresh();
			toast.show(
				sprintf(
					/* translators: 1: order number, 2: order status. */
					__( 'Order #%1$s is now %2$s.', 'counterdesk-for-woocommerce' ),
					fresh.number,
					fresh.statusLabel
				),
				{ tone: 'success' }
			);
		},
		onError: ( error ) => {
			if ( isConflict( error ) ) {
				setConflict( true );
			} else {
				toast.show( errorMessage( error ), { tone: 'error' } );
			}
		},
		onSettled: () => setConfirming( null ),
	} );

	const changeStatus = ( status: string ) => {
		if ( ! order || mutation.isPending ) {
			return;
		}
		const change = { status, expectedModified: order.dateModified };
		if ( statusSendsEmail( status ) ) {
			setConfirming( change );
		} else {
			mutation.mutate( change );
		}
	};

	const reload = async () => {
		const result = await query.refetch();
		if ( result.error ) {
			toast.show( errorMessage( result.error ), { tone: 'error' } );
			return;
		}
		setConflict( false );
		refresh();
	};

	const conflictBanner = conflict && (
		<Banner
			tone="warning"
			actions={
				<Button size="sm" variant="secondary" loading={ query.isFetching } onClick={ () => void reload() }>
					{ __( 'Reload', 'counterdesk-for-woocommerce' ) }
				</Button>
			}
		>
			{ __( 'Changed by someone else since you opened it', 'counterdesk-for-woocommerce' ) }
		</Banner>
	);

	const dialog = (
		<ConfirmDialog
			open={ confirming !== null }
			title={ confirming ? markAsLabel( confirming.status ) : '' }
			body={
				confirming
					? sprintf(
							/* translators: 1: order number, 2: order status. */
							__( 'Order #%1$s will change to %2$s. The customer may be emailed about it.', 'counterdesk-for-woocommerce' ),
							order?.number ?? String( id ),
							statusLabel( confirming.status )
					  )
					: ''
			}
			confirmLabel={ confirming ? markAsLabel( confirming.status ) : '' }
			loading={ mutation.isPending }
			onConfirm={ () => {
				if ( confirming && ! mutation.isPending ) {
					mutation.mutate( confirming );
				}
			} }
			onCancel={ () => {
				if ( ! mutation.isPending ) {
					setConfirming( null );
				}
			} }
		/>
	);

	return {
		query,
		order,
		changeStatus,
		saving: mutation.isPending,
		conflict,
		onConflict: () => setConflict( true ),
		conflictBanner,
		dialog,
	};
}
