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
				sprintf( __( '%1$s: %2$s', 'counterdesk-for-woocommerce' ), fresh.name, statusLabel( fresh.status ) ),
				{ tone: 'success' }
			);
		} catch ( error ) {
			if ( error instanceof ApiError && error.status === 409 ) {
				toast.show( __( 'Changed by someone else since you opened it.', 'counterdesk-for-woocommerce' ), {
					tone: 'error',
					action: { label: __( 'Reload', 'counterdesk-for-woocommerce' ), onClick: () => refreshCatalog( client ) },
				} );
			} else {
				toast.show( ( error as Error ).message, { tone: 'error' } );
			}
		} finally {
			busy.current = false;
			setSaving( false );
		}
	};

	const action = published ? __( 'Switch to draft', 'counterdesk-for-woocommerce' ) : __( 'Publish', 'counterdesk-for-woocommerce' );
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
	const name = row.name || __( '(no name)', 'counterdesk-for-woocommerce' );
	return (
		<div className="sa-product-rowactions">
			<Button
				size="sm"
				variant="ghost"
				loading={ busy === 'duplicate' }
				aria-label={ `${ __( 'Duplicate', 'counterdesk-for-woocommerce' ) }: ${ name }` }
				onClick={ () => void duplicate( row.id ) }
			>
				{ __( 'Duplicate', 'counterdesk-for-woocommerce' ) }
			</Button>
			<Button
				size="sm"
				variant="ghost"
				loading={ busy === 'trash' }
				aria-label={ `${ __( 'Move to trash', 'counterdesk-for-woocommerce' ) }: ${ name }` }
				onClick={ () => void trash( row.id, name ) }
			>
				{ __( 'Trash', 'counterdesk-for-woocommerce' ) }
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
		{ id: 'name', header: __( 'Product', 'counterdesk-for-woocommerce' ), render: ( row ) => <ProductCell row={ row } /> },
		{ id: 'status', header: __( 'Status', 'counterdesk-for-woocommerce' ), render: ( row ) => <StatusCell row={ row } /> },
		{ id: 'price', header: __( 'Price', 'counterdesk-for-woocommerce' ), align: 'end', render: ( row ) => <PriceCell row={ row } /> },
		{
			id: 'stock',
			header: __( 'Stock', 'counterdesk-for-woocommerce' ),
			render: ( row ) => <StockBadge product={ row } />,
		},
		{
			id: 'categories',
			header: __( 'Categories', 'counterdesk-for-woocommerce' ),
			hideOnLaptop: true,
			render: ( row ) => row.categories.join( ', ' ) || '—',
		},
		{
			id: 'actions',
			header: __( 'Actions', 'counterdesk-for-woocommerce' ),
			hideOnMobile: true,
			render: ( row ) => <RowActions row={ row } />,
		},
	];

	return (
		<Page
			title={ __( 'Products', 'counterdesk-for-woocommerce' ) }
			actions={
				<Link className="sa-button sa-button--primary sa-button--md" to="/products/new">
					{ __( 'Add product', 'counterdesk-for-woocommerce' ) }
				</Link>
			}
		>
			<Tabs
				tabs={ [
					{ id: 'all', label: __( 'All', 'counterdesk-for-woocommerce' ) },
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
					placeholder={ __( 'Search by name or SKU', 'counterdesk-for-woocommerce' ) }
				/>
				<SelectField
					label={ __( 'Category', 'counterdesk-for-woocommerce' ) }
					hideLabel
					value={ category }
					options={ [
						{ value: '', label: __( 'All categories', 'counterdesk-for-woocommerce' ) },
						...boot().productCategories.map( ( { id, name } ) => ( { value: String( id ), label: name } ) ),
					] }
					onChange={ ( event ) => setFilter( 'category', event.target.value ) }
				/>
				<SelectField
					label={ __( 'Stock', 'counterdesk-for-woocommerce' ) }
					hideLabel
					value={ stock ?? '' }
					options={ [
						{ value: '', label: __( 'Any stock', 'counterdesk-for-woocommerce' ) },
						{ value: 'instock', label: __( 'In stock', 'counterdesk-for-woocommerce' ) },
						{ value: 'outofstock', label: __( 'Out of stock', 'counterdesk-for-woocommerce' ) },
						{ value: 'onbackorder', label: __( 'On backorder', 'counterdesk-for-woocommerce' ) },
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
						title={ filtered ? __( 'No products match', 'counterdesk-for-woocommerce' ) : __( 'No products yet', 'counterdesk-for-woocommerce' ) }
						body={ filtered ? __( 'Try another search or filter.', 'counterdesk-for-woocommerce' ) : undefined }
					/>
				}
			/>
			</ListFrame>
		</Page>
	);
}
