import { useState } from 'react';
import { __, sprintf } from '@wordpress/i18n';
import type { InventoryListParams, ProductRow } from '../../contracts/types';
import { Button, DataTable, EmptyState, ListFrame, Page, SearchField, SidePanel, StockBadge, Tabs } from '../ui';
import type { Column } from '../ui';
import { useList } from '../lib/api';
import { INVENTORY_LIST, ProductCell, useUrlFilters } from '../products/shared';
import { AdjustControl } from './AdjustControl';
import { StockLog } from './StockLog';

export default function Inventory() {
	const { get, setFilter } = useUrlFilters();
	const search = get( 'search' );
	const filter = ( [ 'low', 'out' ] as const ).find( ( value ) => value === get( 'filter' ) ) ?? 'all';
	/** null = closed, 'all' = the full log. */
	const [ history, setHistory ] = useState< ProductRow | 'all' | null >( null );

	const params: InventoryListParams = { search: search.trim() || undefined, filter };
	const list = useList< ProductRow >( INVENTORY_LIST, '/inventory', params );

	const columns: Column< ProductRow >[] = [
		{ id: 'name', header: __( 'Product', 'counterdesk-for-woocommerce' ), render: ( row ) => <ProductCell row={ row } /> },
		{ id: 'status', header: __( 'Status', 'counterdesk-for-woocommerce' ), hideOnMobile: true, render: ( row ) => <StockBadge product={ row } /> },
		{
			id: 'quantity',
			header: __( 'Quantity', 'counterdesk-for-woocommerce' ),
			align: 'end',
			render: ( row ) => <strong>{ row.stockQuantity ?? '—' }</strong>,
		},
		{
			id: 'adjust',
			header: __( 'Adjust', 'counterdesk-for-woocommerce' ),
			render: ( row ) => ( row.manageStock ? <AdjustControl row={ row } /> : __( 'Not tracked', 'counterdesk-for-woocommerce' ) ),
		},
		{
			id: 'history',
			header: __( 'History', 'counterdesk-for-woocommerce' ),
			render: ( row ) => (
				<Button
					type="button"
					size="sm"
					variant="ghost"
					/* translators: %s: product name. */
					aria-label={ sprintf( __( 'Stock history of %s', 'counterdesk-for-woocommerce' ), row.name ) }
					onClick={ () => setHistory( row ) }
				>
					{ __( 'View', 'counterdesk-for-woocommerce' ) }
				</Button>
			),
		},
	];

	return (
		<Page
			title={ __( 'Inventory', 'counterdesk-for-woocommerce' ) }
			actions={
				<Button type="button" onClick={ () => setHistory( 'all' ) }>
					{ __( 'History', 'counterdesk-for-woocommerce' ) }
				</Button>
			}
		>
			<Tabs
				tabs={ [
					{ id: 'all', label: __( 'All', 'counterdesk-for-woocommerce' ) },
					{ id: 'low', label: __( 'Low stock', 'counterdesk-for-woocommerce' ) },
					{ id: 'out', label: __( 'Out of stock', 'counterdesk-for-woocommerce' ) },
				] }
				active={ filter }
				onChange={ ( id: string ) => setFilter( 'filter', id === 'all' ? '' : id ) }
			/>
			<ListFrame
				filters={
			<div>
				<SearchField
					value={ search }
					onChange={ ( value: string ) => setFilter( 'search', value ) }
					placeholder={ __( 'Search by name or SKU', 'counterdesk-for-woocommerce' ) }
				/>
			</div>
				}
			>
			<DataTable< ProductRow >
				columns={ columns }
				rows={ list.rows }
				getRowId={ ( row ) => row.id }
				loading={ list.loading }
				error={ list.error }
				onRetry={ list.refetch }
				hasMore={ list.hasMore }
				onLoadMore={ list.loadMore }
				loadingMore={ list.loadingMore }
				empty={
					<EmptyState
						title={ __( 'Nothing to show', 'counterdesk-for-woocommerce' ) }
						body={ __( 'Only products with stock tracking turned on appear here.', 'counterdesk-for-woocommerce' ) }
					/>
				}
			/>
			</ListFrame>
			<SidePanel
				open={ history !== null }
				title={
					history && history !== 'all'
						? /* translators: %s: product name. */ sprintf( __( 'Stock history: %s', 'counterdesk-for-woocommerce' ), history.name )
						: __( 'Stock history', 'counterdesk-for-woocommerce' )
				}
				onClose={ () => setHistory( null ) }
			>
				{ history && <StockLog productId={ history === 'all' ? undefined : history.id } /> }
			</SidePanel>
		</Page>
	);
}
