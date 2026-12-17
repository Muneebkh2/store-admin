/** Helpers shared by the Products and Inventory screens. */
import { useCallback, useRef } from 'react';
import { __, sprintf } from '@wordpress/i18n';
import { Link, useSearchParams } from 'react-router-dom';
import type { InfiniteData, QueryClient } from '@tanstack/react-query';
import type { ListResponse, ProductRow } from '../../contracts/types';

export const PRODUCTS_LIST = [ 'products', 'list' ] as const;
export const INVENTORY_LIST = [ 'inventory', 'list' ] as const;

/** Put a server-confirmed row in the cached lists, so the next write sends the right dateModified. */
export function replaceCachedRow( client: QueryClient, fresh: ProductRow ): void {
	[ PRODUCTS_LIST, INVENTORY_LIST ].forEach( ( queryKey ) => {
		client.setQueriesData< InfiniteData< ListResponse< ProductRow > > >( { queryKey }, ( data ) =>
			data && {
				...data,
				pages: data.pages.map( ( page ) => ( {
					...page,
					items: page.items.map( ( item ) => ( item.id === fresh.id ? fresh : item ) ),
				} ) ),
			}
		);
	} );
}

export function refreshCatalog( client: QueryClient ): void {
	[ 'products', 'inventory', 'home' ].forEach( ( key ) => void client.invalidateQueries( { queryKey: [ key ] } ) );
}

/** Filters in the URL query string. The ref keeps a debounced search from undoing a newer filter change. */
export function useUrlFilters() {
	const [ params, setParams ] = useSearchParams();
	const latest = useRef( params );
	latest.current = params;
	const setFilter = useCallback(
		( key: string, value: string ) => {
			if ( ( latest.current.get( key ) ?? '' ) === value ) {
				return;
			}
			const next = new URLSearchParams( latest.current );
			if ( value ) {
				next.set( key, value );
			} else {
				next.delete( key );
			}
			latest.current = next;
			setParams( next, { replace: true } );
		},
		[ setParams ]
	);
	const get = ( key: string ) => params.get( key ) ?? '';
	return { get, setFilter };
}

export function ProductCell( { row }: { row: ProductRow } ) {
	return (
		<div className="sa-product-cell">
			{ row.imageUrl ? (
				<img src={ row.imageUrl } className="sa-thumb" alt="" loading="lazy" />
			) : (
				<span className="sa-thumb" aria-hidden="true" />
			) }
			<div>
				<Link to={ `/products/${ row.parentId || row.id }` }>{ row.name || __( '(no name)', 'counterdesk-for-woocommerce' ) }</Link>
				{ row.sku && (
					<div className="sa-product-hint">
						{ /* translators: %s: product SKU. */ sprintf( __( 'SKU %s', 'counterdesk-for-woocommerce' ), row.sku ) }
					</div>
				) }
			</div>
		</div>
	);
}
