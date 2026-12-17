import { useEffect, useRef, useState } from 'react';
import { __, _n, sprintf } from '@wordpress/i18n';
import type { OrderExportBatch } from '../../contracts/types';
import { apiGet } from '../lib/api';
import { Banner, Button, Dialog, useToast } from '../ui';
import { errorMessage } from './helpers';
import type { OrderFilters } from './SavedViews';

function download( parts: string[] ) {
	// The byte order mark makes Excel read the file as UTF-8.
	const url = URL.createObjectURL( new Blob( [ '﻿', ...parts ], { type: 'text/csv;charset=utf-8' } ) );
	const link = document.createElement( 'a' );
	const now = new Date();
	const day = [ now.getFullYear(), now.getMonth() + 1, now.getDate() ].map( ( part ) => String( part ).padStart( 2, '0' ) );
	link.href = url;
	link.download = `orders-${ day.join( '-' ) }.csv`;
	document.body.append( link );
	link.click();
	link.remove();
	window.setTimeout( () => URL.revokeObjectURL( url ), 10000 );
}

/** Fetches the export in batches and joins them here, so no file with customer data stays on the server. */
export function ExportDialog( { filters, onClose }: { filters: OrderFilters; onClose: () => void } ) {
	const toast = useToast();
	const [ customerDetails, setCustomerDetails ] = useState( false );
	/** Orders fetched so far; null when not running. */
	const [ progress, setProgress ] = useState< number | null >( null );
	const [ error, setError ] = useState( '' );
	const controller = useRef< AbortController | null >( null );
	useEffect( () => () => controller.current?.abort(), [] );

	const running = progress !== null;
	const filtered = Object.keys( filters ).length > 0;

	const run = async () => {
		const abort = new AbortController();
		controller.current = abort;
		setError( '' );
		setProgress( 0 );
		const parts: string[] = [];
		let cursor: string | null = null;
		let count = 0;
		try {
			do {
				const batch: OrderExportBatch = await apiGet< OrderExportBatch >(
					'/orders/export',
					{ ...filters, customerDetails, cursor },
					abort.signal
				);
				parts.push( batch.csv );
				count += batch.count;
				cursor = batch.hasMore ? batch.nextCursor : null;
				if ( abort.signal.aborted ) {
					return;
				}
				setProgress( count );
			} while ( cursor );
			if ( count === 0 ) {
				setError( __( 'No orders match these filters, so there is nothing to export.', 'counterdesk-for-woocommerce' ) );
				setProgress( null );
				return;
			}
			download( parts );
			toast.show(
				/* translators: %d: number of orders. */
				sprintf( _n( '%d order exported.', '%d orders exported.', count, 'counterdesk-for-woocommerce' ), count ),
				{ tone: 'success' }
			);
			onClose();
		} catch ( failure ) {
			if ( ! abort.signal.aborted ) {
				setError( errorMessage( failure ) );
				setProgress( null );
			}
		}
	};

	return (
		<Dialog
			open
			title={ __( 'Export orders', 'counterdesk-for-woocommerce' ) }
			onClose={ onClose }
			footer={
				<>
					<Button onClick={ onClose }>{ __( 'Cancel', 'counterdesk-for-woocommerce' ) }</Button>
					<Button variant="primary" loading={ running } disabled={ running } data-autofocus onClick={ () => void run() }>
						{ __( 'Export CSV', 'counterdesk-for-woocommerce' ) }
					</Button>
				</>
			}
		>
			<div className="sa-orders-stack">
				{ error && <Banner tone="danger">{ error }</Banner> }
				<div>
					{ filtered
						? __( 'Exports every order that matches the current filters.', 'counterdesk-for-woocommerce' )
						: __( 'Exports every order in the store.', 'counterdesk-for-woocommerce' ) }
				</div>
				<label className="sa-orders-check">
					<input
						type="checkbox"
						checked={ customerDetails }
						disabled={ running }
						onChange={ ( event ) => setCustomerDetails( event.target.checked ) }
					/>
					<span>
						{ __( 'Include customer details', 'counterdesk-for-woocommerce' ) }
						<span className="sa-orders-muted sa-orders-block">
							{ __( 'Adds names, emails, phone numbers and addresses. Share the file with care.', 'counterdesk-for-woocommerce' ) }
						</span>
					</span>
				</label>
				<div role="status" className="sa-orders-muted">
					{ running &&
						/* translators: %d: number of orders. */
						sprintf( _n( '%d order so far…', '%d orders so far…', progress, 'counterdesk-for-woocommerce' ), progress ) }
				</div>
			</div>
		</Dialog>
	);
}
