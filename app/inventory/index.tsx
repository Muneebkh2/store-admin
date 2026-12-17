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
		{ id: 'name', header: __( 'Product', 'store-admin' ), render: ( row ) => <ProductCell row={ row } /> },
		{ id: 'status', header: __( 'Status', 'store-admin' ), hideOnMobile: true, render: ( row ) => <StockBadge product={ row } /> },
		{
			id: 'quantity',
			header: __( 'Quantity', 'store-admin' ),
			align: 'end',
			render: ( row ) => <strong>{ row.stockQuantity ?? '—' }</strong>,
		},
		{
			id: 'adjust',
			header: __( 'Adjust', 'store-admin' ),
			render: ( row ) => ( row.manageStock ? <AdjustControl row={ row } /> : __( 'Not tracked', 'store-admin' ) ),
		},
		{
			id: 'history',
			header: __( 'History', 'store-admin' ),
			render: ( row ) => (
				<Button
					type="button"
					size="sm"
					variant="ghost"
					/* translators: %s: product name. */
					aria-label={ sprintf( __( 'Stock history of %s', 'store-admin' ), row.name ) }
					onClick={ () => setHistory( row ) }
				>
					{ __( 'View', 'store-admin' ) }
				</Button>
			),
		},
	];

	return (
		<Page
			title={ __( 'Inventory', 'store-admin' ) }
			actions={
				<Button type="button" onClick={ () => setHistory( 'all' ) }>
					{ __( 'History', 'store-admin' ) }
				</Button>
			}
		>
			<Tabs
				tabs={ [
					{ id: 'all', label: __( 'All', 'store-admin' ) },
					{ id: 'low', label: __( 'Low stock', 'store-admin' ) },
					{ id: 'out', label: __( 'Out of stock', 'store-admin' ) },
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
					placeholder={ __( 'Search by name or SKU', 'store-admin' ) }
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
						title={ __( 'Nothing to show', 'store-admin' ) }
						body={ __( 'Only products with stock tracking turned on appear here.', 'store-admin' ) }
					/>
				}
			/>
			</ListFrame>
			<SidePanel
				open={ history !== null }
				title={
					history && history !== 'all'
						? /* translators: %s: product name. */ sprintf( __( 'Stock history: %s', 'store-admin' ), history.name )
						: __( 'Stock history', 'store-admin' )
				}
				onClose={ () => setHistory( null ) }
			>
				{ history && <StockLog productId={ history === 'all' ? undefined : history.id } /> }
			</SidePanel>
		</Page>
	);
}
