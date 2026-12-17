import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { __, _n, sprintf } from '@wordpress/i18n';
import type { AdminNotice } from '../../contracts/types';
import { Badge, Button, EmptyState, SidePanel, useToast } from '../ui';
import type { Tone } from '../ui';
import { apiDelete, apiGet } from '../lib/api';
import { Icon } from './icons';

const KEY = [ 'notices' ];

const tones = (): Record< AdminNotice[ 'tone' ], { tone: Tone; label: string } > => ( {
	error: { tone: 'danger', label: __( 'Error', 'counterdesk-for-woocommerce' ) },
	warning: { tone: 'warning', label: __( 'Warning', 'counterdesk-for-woocommerce' ) },
	success: { tone: 'success', label: __( 'Success', 'counterdesk-for-woocommerce' ) },
	info: { tone: 'info', label: __( 'Information', 'counterdesk-for-woocommerce' ) },
} );

/** What WordPress and other plugins say in the notices that this screen hides. */
export function NoticesButton() {
	const [ open, setOpen ] = useState( false );
	const client = useQueryClient();
	const toast = useToast();
	const { data: notices = [] } = useQuery( {
		queryKey: KEY,
		queryFn: ( { signal } ) => apiGet< AdminNotice[] >( '/notices', {}, signal ),
		// They are collected when the page loads, so asking again brings nothing new.
		staleTime: Infinity,
	} );
	const dismiss = useMutation( {
		mutationFn: ( id: string ) => apiDelete( `/notices/${ id }` ),
		onSuccess: ( _result, id ) =>
			client.setQueryData< AdminNotice[] >( KEY, ( list ) => list?.filter( ( notice ) => notice.id !== id ) ),
		onError: ( error ) => toast.show( error.message, { tone: 'error' } ),
	} );

	const count = notices.length;
	const label = count
		? /* translators: %d: number of notices. */
		  sprintf( _n( '%d notice', '%d notices', count, 'counterdesk-for-woocommerce' ), count )
		: __( 'Notices', 'counterdesk-for-woocommerce' );
	const looks = tones();

	return (
		<>
			<button
				type="button"
				className="sa-iconbutton sa-bell"
				onClick={ () => setOpen( true ) }
				aria-label={ label }
				title={ label }
				aria-haspopup="dialog"
			>
				<Icon name="bell" />
				{ count > 0 && (
					<span className="sa-bell__count" aria-hidden="true">
						{ count > 9 ? '9+' : count }
					</span>
				) }
			</button>
			<SidePanel open={ open } title={ __( 'Notices', 'counterdesk-for-woocommerce' ) } onClose={ () => setOpen( false ) }>
				{ count === 0 && (
					<EmptyState
						title={ __( 'No notices', 'counterdesk-for-woocommerce' ) }
						body={ __( 'Messages from WordPress and your plugins appear here.', 'counterdesk-for-woocommerce' ) }
					/>
				) }
				<ul className="sa-notices">
					{ notices.map( ( notice ) => (
						<li key={ notice.id } className="sa-notices__item">
							<Badge tone={ looks[ notice.tone ].tone }>{ looks[ notice.tone ].label }</Badge>
							<p className="sa-notices__text">{ notice.text }</p>
							<div className="sa-notices__actions">
								{ notice.links.map( ( link ) => (
									<a key={ link.url + link.label } href={ link.url }>
										{ link.label }
									</a>
								) ) }
								<Button
									variant="ghost"
									size="sm"
									loading={ dismiss.isPending && dismiss.variables === notice.id }
									onClick={ () => dismiss.mutate( notice.id ) }
								>
									{ __( 'Dismiss', 'counterdesk-for-woocommerce' ) }
								</Button>
							</div>
						</li>
					) ) }
				</ul>
			</SidePanel>
		</>
	);
}
