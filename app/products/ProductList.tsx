import { useRef, useState } from 'react';
import { __, sprintf } from '@wordpress/i18n';
import { useQueryClient } from '@tanstack/react-query';
import type { ProductListParams, ProductRow, ProductUpdate, StockStatus } from '../../contracts/types';
import { Badge, Button, DataTable, EmptyState, ListFrame, Page, SearchField, SelectField, StockBadge, Tabs, useToast } from '../ui';
import type { Column } from '../ui';
import { Link } from 'react-router-dom';
import { ApiError, apiPost, useList } from '../lib/api';
import { boot } from '../lib/format';
import { PriceCell } from './PriceCell';
import { PRODUCTS_LIST, ProductCell, refreshCatalog, replaceCachedRow, useUrlFilters } from './shared';
import { statusLabel } from './form';
import { useProductActions } from './useProductActions';

const STATUSES = [ 'publish', 'draft', 'private' ];
const STOCK: StockStatus[] = [ 'instock', 'outofstock', 'onbackorder' ];

function StatusCell( { row }: { row: ProductRow } ) {
	const client = useQueryClient();
	const toast = useToast();
	const busy = useRef( false );
	const [ saving, setSaving ] = useState( false );
	const published = row.status === 'publish';

	const toggle = async () => {
		if ( busy.current ) {
			return;
		}
		busy.current = true;
		setSaving( true );
		try {
			const body: ProductUpdate = {
				status: published ? 'draft' : 'publish',
				expectedModified: row.dateModified,
			};
			const fresh = await apiPost< ProductRow >( `/products/${ row.id }`, body );
			replaceCachedRow( client, fresh );
			refreshCatalog( client );
			toast.show(
				/* translators: 1: product name, 2: new status. */
				sprintf( __( '%1$s: %2$s', 'store-admin' ), fresh.name, statusLabel( fresh.status ) ),
				{ tone: 'success' }
			);
		} catch ( error ) {
			if ( error instanceof ApiError && error.status === 409 ) {
				toast.show( __( 'Changed by someone else since you opened it.', 'store-admin' ), {
					tone: 'error',
					action: { label: __( 'Reload', 'store-admin' ), onClick: () => refreshCatalog( client ) },
				} );
			} else {
				toast.show( ( error as Error ).message, { tone: 'error' } );
			}
		} finally {
			busy.current = false;
			setSaving( false );
		}
	};

	const action = published ? __( 'Switch to draft', 'store-admin' ) : __( 'Publish', 'store-admin' );
	return (
		<div style={ { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 } }>
			<Badge tone={ published ? 'success' : 'neutral' }>{ statusLabel( row.status ) }</Badge>
			{ ( published || row.status === 'draft' ) && (
				<Button
					type="button"
					size="sm"
					variant="ghost"
					loading={ saving }
					aria-label={ `${ action }: ${ row.name }` }
					onClick={ () => void toggle() }
				>
					{ action }
				</Button>
			) }
		</div>
	);
}

function RowActions( { row }: { row: ProductRow } ) {
	const { busy, duplicate, trash } = useProductActions();
	const name = row.name || __( '(no name)', 'store-admin' );
	return (
		<div className="sa-product-rowactions">
			<Button
				size="sm"
				variant="ghost"
				loading={ busy === 'duplicate' }
				aria-label={ `${ __( 'Duplicate', 'store-admin' ) }: ${ name }` }
				onClick={ () => void duplicate( row.id ) }
			>
				{ __( 'Duplicate', 'store-admin' ) }
			</Button>
			<Button
				size="sm"
				variant="ghost"
				loading={ busy === 'trash' }
				aria-label={ `${ __( 'Move to trash', 'store-admin' ) }: ${ name }` }
				onClick={ () => void trash( row.id, name ) }
			>
				{ __( 'Trash', 'store-admin' ) }
			</Button>
		</div>
	);
}

export function ProductList() {
	const { get, setFilter } = useUrlFilters();
	const search = get( 'search' );
	const status = STATUSES.includes( get( 'status' ) ) ? get( 'status' ) : '';
	const stock = STOCK.find( ( value ) => value === get( 'stock' ) );
	const category = /^[1-9]\d*$/.test( get( 'category' ) ) ? get( 'category' ) : '';

	const params: ProductListParams = {
		search: search.trim() || undefined,
		status: status || undefined,
		stockStatus: stock,
		category: category ? Number( category ) : undefined,
	};
	const list = useList< ProductRow >( PRODUCTS_LIST, '/products', params );
	const filtered = !! ( search || status || stock || category );

	const columns: Column< ProductRow >[] = [
		{ id: 'name', header: __( 'Product', 'store-admin' ), render: ( row ) => <ProductCell row={ row } /> },
		{ id: 'status', header: __( 'Status', 'store-admin' ), render: ( row ) => <StatusCell row={ row } /> },
		{ id: 'price', header: __( 'Price', 'store-admin' ), align: 'end', render: ( row ) => <PriceCell row={ row } /> },
		{
			id: 'stock',
			header: __( 'Stock', 'store-admin' ),
			render: ( row ) => <StockBadge product={ row } />,
		},
		{
			id: 'categories',
			header: __( 'Categories', 'store-admin' ),
			hideOnLaptop: true,
			render: ( row ) => row.categories.join( ', ' ) || '—',
		},
		{
			id: 'actions',
			header: __( 'Actions', 'store-admin' ),
			hideOnMobile: true,
			render: ( row ) => <RowActions row={ row } />,
		},
	];

	return (
		<Page
			title={ __( 'Products', 'store-admin' ) }
			actions={
				<Link className="sa-button sa-button--primary sa-button--md" to="/products/new">
					{ __( 'Add product', 'store-admin' ) }
				</Link>
			}
		>
			<Tabs
				tabs={ [
					{ id: 'all', label: __( 'All', 'store-admin' ) },
					...STATUSES.map( ( id ) => ( { id, label: statusLabel( id ) } ) ),
				] }
				active={ status || 'all' }
				onChange={ ( id: string ) => setFilter( 'status', id === 'all' ? '' : id ) }
			/>
			<ListFrame
				filters={
			<div className="sa-product-filters">
				<SearchField
					value={ search }
					onChange={ ( value: string ) => setFilter( 'search', value ) }
					placeholder={ __( 'Search by name or SKU', 'store-admin' ) }
				/>
				<SelectField
					label={ __( 'Category', 'store-admin' ) }
					hideLabel
					value={ category }
					options={ [
						{ value: '', label: __( 'All categories', 'store-admin' ) },
						...boot().productCategories.map( ( { id, name } ) => ( { value: String( id ), label: name } ) ),
					] }
					onChange={ ( event ) => setFilter( 'category', event.target.value ) }
				/>
				<SelectField
					label={ __( 'Stock', 'store-admin' ) }
					hideLabel
					value={ stock ?? '' }
					options={ [
						{ value: '', label: __( 'Any stock', 'store-admin' ) },
						{ value: 'instock', label: __( 'In stock', 'store-admin' ) },
						{ value: 'outofstock', label: __( 'Out of stock', 'store-admin' ) },
						{ value: 'onbackorder', label: __( 'On backorder', 'store-admin' ) },
					] }
					onChange={ ( event ) => setFilter( 'stock', event.target.value ) }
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
						title={ filtered ? __( 'No products match', 'store-admin' ) : __( 'No products yet', 'store-admin' ) }
						body={ filtered ? __( 'Try another search or filter.', 'store-admin' ) : undefined }
					/>
				}
			/>
			</ListFrame>
		</Page>
	);
}
