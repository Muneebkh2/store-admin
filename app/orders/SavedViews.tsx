import { useState } from 'react';
import { __, sprintf } from '@wordpress/i18n';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SavedView } from '../../contracts/types';
import { apiDelete, apiGet, apiPost } from '../lib/api';
import { Button, Dialog, TextField, useToast } from '../ui';
import { errorMessage } from './helpers';

export type OrderFilters = SavedView[ 'filters' ];

// Not under 'orders', so order changes do not refetch it.
const KEY = [ 'order-views' ] as const;

const signature = ( filters: OrderFilters ): string =>
	JSON.stringify(
		Object.entries( filters )
			.filter( ( [ , value ] ) => value )
			.sort( ( [ a ], [ b ] ) => a.localeCompare( b ) )
	);

export function useSavedViews( filters: OrderFilters ) {
	const query = useQuery( {
		queryKey: KEY,
		queryFn: ( { signal } ) => apiGet< SavedView[] >( '/views', {}, signal ),
		staleTime: 5 * 60 * 1000,
	} );
	const views = query.data ?? [];
	const current = signature( filters );
	return { views, loaded: query.isSuccess, active: views.find( ( view ) => signature( view.filters ) === current ) };
}

/** Save the current filters, or delete the view that is showing. */
export function ViewActions( { views, filters }: { views: ReturnType< typeof useSavedViews >; filters: OrderFilters } ) {
	const client = useQueryClient();
	const toast = useToast();
	const [ naming, setNaming ] = useState( false );
	const [ name, setName ] = useState( '' );
	const refresh = () => client.invalidateQueries( { queryKey: KEY } );

	const save = useMutation( {
		mutationFn: ( view: Pick< SavedView, 'name' | 'filters' > ) => apiPost< SavedView >( '/views', view ),
		onSuccess: async ( view ) => {
			await refresh();
			setNaming( false );
			setName( '' );
			/* translators: %s: name of a saved view. */
			toast.show( sprintf( __( 'View “%s” saved.', 'counterdesk-for-woocommerce' ), view.name ), { tone: 'success' } );
		},
	} );
	const remove = useMutation( {
		mutationFn: ( view: SavedView ) => apiDelete( `/views/${ view.id }` ),
		onSuccess: async ( _result, view ) => {
			await refresh();
			/* translators: %s: name of a saved view. */
			toast.show( sprintf( __( 'View “%s” deleted.', 'counterdesk-for-woocommerce' ), view.name ), {
				action: {
					label: __( 'Undo', 'counterdesk-for-woocommerce' ),
					onClick: () =>
						save.mutate(
							{ name: view.name, filters: view.filters },
							{ onError: ( error ) => toast.show( errorMessage( error ), { tone: 'error' } ) }
						),
				},
			} );
		},
		onError: ( error ) => toast.show( errorMessage( error ), { tone: 'error' } ),
	} );

	if ( ! views.loaded ) {
		return null;
	}
	const { active } = views;
	const close = () => {
		if ( ! save.isPending ) {
			setNaming( false );
			save.reset();
		}
	};

	return (
		<>
			{ active ? (
				<Button variant="ghost" loading={ remove.isPending } onClick={ () => remove.mutate( active ) }>
					{ __( 'Delete view', 'counterdesk-for-woocommerce' ) }
				</Button>
			) : (
				<Button variant="ghost" onClick={ () => setNaming( true ) }>
					{ __( 'Save view', 'counterdesk-for-woocommerce' ) }
				</Button>
			) }
			<Dialog
				open={ naming }
				title={ __( 'Save view', 'counterdesk-for-woocommerce' ) }
				onClose={ close }
				footer={
					<>
						<Button onClick={ close } disabled={ save.isPending }>
							{ __( 'Cancel', 'counterdesk-for-woocommerce' ) }
						</Button>
						<Button
							type="submit"
							form="sa-orders-saveview"
							variant="primary"
							loading={ save.isPending }
							disabled={ ! name.trim() }
						>
							{ __( 'Save view', 'counterdesk-for-woocommerce' ) }
						</Button>
					</>
				}
			>
				<form
					id="sa-orders-saveview"
					className="sa-orders-stack"
					onSubmit={ ( event ) => {
						event.preventDefault();
						if ( name.trim() && ! save.isPending ) {
							save.mutate( { name: name.trim(), filters } );
						}
					} }
				>
					<TextField
						label={ __( 'Name', 'counterdesk-for-woocommerce' ) }
						value={ name }
						maxLength={ 40 }
						autoComplete="off"
						data-autofocus
						error={ save.error ? errorMessage( save.error ) : undefined }
						onChange={ ( event ) => setName( event.target.value ) }
					/>
					<p className="sa-orders-muted">
						{ __( 'Keeps the current search and filters as a tab. Only you can see it.', 'counterdesk-for-woocommerce' ) }
					</p>
				</form>
			</Dialog>
		</>
	);
}
