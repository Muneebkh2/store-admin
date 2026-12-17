import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import { __, sprintf } from '@wordpress/i18n';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { OrderDetail, OrderNote } from '../../contracts/types';
import { apiPost } from '../lib/api';
import { dateTime, timeAgo } from '../lib/format';
import { useUnsavedGuard } from '../lib/unsaved';
import { Badge, Button, ConfirmDialog, useToast } from '../ui';
import { errorMessage, isConflict, plainText } from './helpers';
import { orderKey, useRefreshOrders } from './useOrder';

interface NoteInput {
	content: string;
	customerNote: boolean;
}

function NoteForm( { order, onConflict }: { order: OrderDetail; onConflict: () => void } ) {
	const fieldId = useId();
	const client = useQueryClient();
	const refresh = useRefreshOrders();
	const toast = useToast();
	const [ content, setContent ] = useState( '' );
	const [ toCustomer, setToCustomer ] = useState( false );
	const [ confirming, setConfirming ] = useState( false );
	useUnsavedGuard( content.trim() !== '' );
	const email = order.billing.email || order.customerEmail;
	const sendToCustomer = toCustomer && Boolean( email );

	const mutation = useMutation( {
		mutationFn: ( note: NoteInput ) => apiPost< OrderNote >( `/orders/${ order.id }/notes`, note ),
		onSuccess: ( note ) => {
			client.setQueryData< OrderDetail >( orderKey( order.id ), ( old ) =>
				old ? { ...old, notes: [ note, ...old.notes.filter( ( item ) => item.id !== note.id ) ] } : old
			);
			setContent( '' );
			setToCustomer( false );
			refresh();
			toast.show(
				note.customerNote
					? __( 'Note sent to the customer.', 'counterdesk-for-woocommerce' )
					: __( 'Private note added.', 'counterdesk-for-woocommerce' ),
				{ tone: 'success' }
			);
		},
		// The typed note stays in the form on every error.
		onError: ( error ) => {
			if ( isConflict( error ) ) {
				onConflict();
			} else {
				toast.show( errorMessage( error ), { tone: 'error' } );
			}
		},
		onSettled: () => setConfirming( false ),
	} );

	const save = () => {
		if ( ! mutation.isPending ) {
			mutation.mutate( { content: content.trim(), customerNote: sendToCustomer } );
		}
	};

	const submit = ( event: FormEvent ) => {
		event.preventDefault();
		if ( ! content.trim() ) {
			return;
		}
		if ( sendToCustomer ) {
			setConfirming( true );
		} else {
			save();
		}
	};

	return (
		<>
			<form className="sa-orders-noteform" onSubmit={ submit }>
				<label htmlFor={ fieldId }>{ __( 'Add a note', 'counterdesk-for-woocommerce' ) }</label>
				<textarea
					id={ fieldId }
					rows={ 3 }
					value={ content }
					readOnly={ mutation.isPending }
					onChange={ ( event ) => setContent( event.target.value ) }
				/>
				<label className="sa-orders-check">
					<input
						type="checkbox"
						checked={ sendToCustomer }
						disabled={ ! email || mutation.isPending }
						onChange={ ( event ) => setToCustomer( event.target.checked ) }
					/>
					<span>
						{ __( 'Send to customer', 'counterdesk-for-woocommerce' ) }
						<span className="sa-orders-muted sa-orders-block">
							{ email
								? __( 'Emails this note to the customer. Otherwise only staff can see it.', 'counterdesk-for-woocommerce' )
								: __( 'This order has no email address, so notes are private.', 'counterdesk-for-woocommerce' ) }
						</span>
					</span>
				</label>
				<div>
					<Button
						type="submit"
						variant="secondary"
						loading={ mutation.isPending }
						disabled={ ! content.trim() || mutation.isPending }
					>
						{ sendToCustomer
							? __( 'Email note to customer', 'counterdesk-for-woocommerce' )
							: __( 'Add private note', 'counterdesk-for-woocommerce' ) }
					</Button>
				</div>
			</form>
			<ConfirmDialog
				open={ confirming }
				title={ __( 'Email this note to the customer?', 'counterdesk-for-woocommerce' ) }
				body={
					/* translators: %s: customer email address. */
					sprintf( __( 'The note will be emailed to %s. This cannot be undone.', 'counterdesk-for-woocommerce' ), email )
				}
				confirmLabel={ __( 'Send email', 'counterdesk-for-woocommerce' ) }
				loading={ mutation.isPending }
				onConfirm={ save }
				onCancel={ () => {
					if ( ! mutation.isPending ) {
						setConfirming( false );
					}
				} }
			/>
		</>
	);
}

const noteTime = ( note: OrderNote ): number => ( note.dateCreated ? Date.parse( note.dateCreated ) : 0 );

export function OrderNotes( { order, onConflict }: { order: OrderDetail; onConflict: () => void } ) {
	const notes = [ ...order.notes ].sort( ( a, b ) => noteTime( b ) - noteTime( a ) || b.id - a.id );
	return (
		<div className="sa-orders-stack">
			<NoteForm order={ order } onConflict={ onConflict } />
			{ notes.length === 0 ? (
				<p className="sa-orders-muted">{ __( 'No notes yet.', 'counterdesk-for-woocommerce' ) }</p>
			) : (
				<ol className="sa-orders-timeline">
					{ notes.map( ( note ) => (
						<li key={ note.id }>
							<p className="sa-orders-text">{ plainText( note.content ) }</p>
							<div className="sa-orders-meta sa-orders-muted">
								<span>{ note.author || __( 'System', 'counterdesk-for-woocommerce' ) }</span>
								<time dateTime={ note.dateCreated ?? undefined } title={ dateTime( note.dateCreated ) }>
									{ timeAgo( note.dateCreated ) }
								</time>
								{ note.customerNote && <Badge tone="info">{ __( 'Sent to customer', 'counterdesk-for-woocommerce' ) }</Badge> }
							</div>
						</li>
					) ) }
				</ol>
			) }
		</div>
	);
}
