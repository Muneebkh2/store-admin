import { __ } from '@wordpress/i18n';
import type { StockLogEntry } from '../../contracts/types';
import { DataTable, EmptyState } from '../ui';
import type { Column } from '../ui';
import { useList } from '../lib/api';
import { dateTime } from '../lib/format';
import { reasonLabel } from './reasons';

/** Adjustment history of one product, or of the whole store when productId is missing. */
export function StockLog( { productId }: { productId?: number } ) {
	const list = useList< StockLogEntry >( [ 'inventory', 'log' ], '/inventory/log', { productId } );
	const columns: Column< StockLogEntry >[] = [
		{ id: 'date', header: __( 'Date', 'counterdesk-for-woocommerce' ), render: ( entry ) => dateTime( entry.dateCreated ) },
		...( productId
			? []
			: [
					{
						id: 'product',
						header: __( 'Product', 'counterdesk-for-woocommerce' ),
						render: ( entry: StockLogEntry ) =>
							entry.sku ? `${ entry.productName } (${ entry.sku })` : entry.productName,
					},
			  ] ),
		{
			id: 'delta',
			header: __( 'Change', 'counterdesk-for-woocommerce' ),
			align: 'end',
			render: ( entry ) => ( entry.delta > 0 ? `+${ entry.delta }` : `−${ Math.abs( entry.delta ) }` ),
		},
		{ id: 'after', header: __( 'Quantity after', 'counterdesk-for-woocommerce' ), align: 'end', render: ( entry ) => entry.quantityAfter },
		{ id: 'reason', header: __( 'Reason', 'counterdesk-for-woocommerce' ), render: ( entry ) => reasonLabel( entry.reason ) || '—' },
		{ id: 'user', header: __( 'By', 'counterdesk-for-woocommerce' ), render: ( entry ) => entry.userName || '—' },
	];
	return (
		<DataTable< StockLogEntry >
			columns={ columns }
			rows={ list.rows }
			getRowId={ ( entry ) => entry.id }
			loading={ list.loading }
			error={ list.error }
			onRetry={ list.refetch }
			hasMore={ list.hasMore }
			onLoadMore={ list.loadMore }
			loadingMore={ list.loadingMore }
			empty={ <EmptyState title={ __( 'No adjustments yet', 'counterdesk-for-woocommerce' ) } /> }
		/>
	);
}
