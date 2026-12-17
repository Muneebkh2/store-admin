import { useRef, useState } from 'react';
import { __, sprintf } from '@wordpress/i18n';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import type { ProductDetail } from '../../contracts/types';
import { apiPost } from '../lib/api';
import { useToast } from '../ui';
import { refreshCatalog } from './shared';

export const productKey = ( id: number ) => [ 'products', 'detail', id ] as const;

/** Duplicate and trash, shared by the list and the editor. */
export function useProductActions() {
	const client = useQueryClient();
	const navigate = useNavigate();
	const toast = useToast();
	const running = useRef( false );
	const [ busy, setBusy ] = useState< 'duplicate' | 'trash' | null >( null );

	const run = async ( action: 'duplicate' | 'trash', work: () => Promise< void > ) => {
		if ( running.current ) {
			return;
		}
		running.current = true;
		setBusy( action );
		try {
			await work();
		} catch ( error ) {
			toast.show( ( error as Error ).message, { tone: 'error' } );
		} finally {
			running.current = false;
			setBusy( null );
		}
	};

	const restore = async ( id: number, name: string ) => {
		try {
			await apiPost( `/products/${ id }/restore`, {} );
			/* translators: %s: product name. */
			toast.show( sprintf( __( '%s is back.', 'counterdesk-for-woocommerce' ), name ), { tone: 'success' } );
		} catch ( error ) {
			toast.show( ( error as Error ).message, { tone: 'error' } );
		}
		refreshCatalog( client );
	};

	return {
		busy,
		duplicate: ( id: number ) =>
			run( 'duplicate', async () => {
				const copy = await apiPost< ProductDetail >( `/products/${ id }/duplicate`, {} );
				refreshCatalog( client );
				client.setQueryData( productKey( copy.id ), copy );
				toast.show( __( 'Copied. This is the new draft.', 'counterdesk-for-woocommerce' ), { tone: 'success' } );
				navigate( `/products/${ copy.id }` );
			} ),
		trash: ( id: number, name: string, after?: () => void ) =>
			run( 'trash', async () => {
				await apiPost( `/products/${ id }/trash`, {} );
				// Leave the editor first, or it would ask for a product that is in the trash.
				after?.();
				/* translators: %s: product name. */
				toast.show( sprintf( __( '%s moved to trash.', 'counterdesk-for-woocommerce' ), name ), {
					tone: 'success',
					action: { label: __( 'Undo', 'counterdesk-for-woocommerce' ), onClick: () => void restore( id, name ) },
				} );
				refreshCatalog( client );
			} ),
	};
}
