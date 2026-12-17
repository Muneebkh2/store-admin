import { useState } from 'react';
import { __, _n, sprintf } from '@wordpress/i18n';
import { useMutation } from '@tanstack/react-query';
import type { BulkResult, BulkStatusRequest, OrderRow } from '../../contracts/types';
import { apiPost } from '../lib/api';
import { Button, ConfirmDialog, SelectField } from '../ui';
import { errorMessage, isStandardOrder, settableStatuses, statusLabel, statusSendsEmail } from './helpers';
import { useRefreshOrders } from './useOrder';

/** Limit set by the API. */
const BATCH = 50;

export interface BulkOutcome {
	updated: number;
	failed: { id: number; number: string; message: string }[];
}

async function updateAll( rows: OrderRow[], status: string ): Promise< BulkOutcome > {
	const result: BulkResult = {
		updated: [],
		failed: rows
			.filter( ( row ) => ! isStandardOrder( row ) )
			.map( ( row ) => ( {
				id: row.id,
				message: __( 'This order type is managed in the classic view.', 'counterdesk-for-woocommerce' ),
			} ) ),
	};
	const ids = rows.filter( isStandardOrder ).map( ( row ) => row.id );
	for ( let start = 0; start < ids.length; start += BATCH ) {
		const batch = ids.slice( start, start + BATCH );
		try {
			const body: BulkStatusRequest = { ids: batch, status };
			const part = await apiPost< BulkResult >( '/orders/bulk-status', body );
			result.updated.push( ...part.updated );
			result.failed.push( ...part.failed );
		} catch ( error ) {
			// Earlier batches are already saved, so report this one rather than throwing.
			result.failed.push( ...batch.map( ( id ) => ( { id, message: errorMessage( error ) } ) ) );
		}
	}
	const numbers = new Map( rows.map( ( row ) => [ row.id, row.number ] ) );
	return {
		updated: result.updated.length,
		failed: result.failed.map( ( item ) => ( { ...item, number: numbers.get( item.id ) ?? String( item.id ) } ) ),
	};
}

export function BulkStatus( { rows, onDone }: { rows: OrderRow[]; onDone: ( outcome: BulkOutcome ) => void } ) {
	const refresh = useRefreshOrders();
	const [ status, setStatus ] = useState( '' );
	/** The exact orders the user is asked about, even if the list refreshes meanwhile. */
	const [ confirming, setConfirming ] = useState< OrderRow[] | null >( null );

	const mutation = useMutation( {
		mutationFn: ( targets: OrderRow[] ) => updateAll( targets, status ),
		onSuccess: ( outcome ) => {
			setConfirming( null );
			setStatus( '' );
			refresh();
			onDone( outcome );
		},
	} );

	const count = confirming?.length ?? 0;
	const summary = sprintf(
		/* translators: 1: number of orders, 2: order status. */
		_n( '%1$d order will change to %2$s.', '%1$d orders will change to %2$s.', count, 'counterdesk-for-woocommerce' ),
		count,
		statusLabel( status )
	);

	return (
		<div className="sa-orders-actions">
			<SelectField
				label={ __( 'Change status to', 'counterdesk-for-woocommerce' ) }
				hideLabel
				value={ status }
				options={ [
					{ value: '', label: __( 'Change status to…', 'counterdesk-for-woocommerce' ) },
					...settableStatuses().map( ( item ) => ( { value: item.slug, label: item.label } ) ),
				] }
				onChange={ ( event ) => setStatus( event.target.value ) }
			/>
			<Button
				size="sm"
				variant="secondary"
				disabled={ ! status || rows.length === 0 }
				onClick={ () => setConfirming( rows ) }
			>
				{ __( 'Apply', 'counterdesk-for-woocommerce' ) }
			</Button>
			<ConfirmDialog
				open={ confirming !== null }
				title={ __( 'Change order status?', 'counterdesk-for-woocommerce' ) }
				body={
					status && statusSendsEmail( status )
						? `${ summary } ${ __( 'Each customer may be emailed about it.', 'counterdesk-for-woocommerce' ) }`
						: summary
				}
				confirmLabel={ __( 'Change status', 'counterdesk-for-woocommerce' ) }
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
		</div>
	);
}
