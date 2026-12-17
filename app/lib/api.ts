import apiFetch from '@wordpress/api-fetch';
import { __ } from '@wordpress/i18n';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { ApiErrorBody, ListResponse } from '../../contracts/types';
// Registers the retry after an expired nonce or login for every apiFetch call.
import './session';

const NAMESPACE = '/counterdesk/v1';

export class ApiError extends Error {
	code: string;
	status: number;
	current: unknown;

	constructor( body: Partial< ApiErrorBody > ) {
		super( body.message || __( 'Something went wrong. Try again.', 'counterdesk-for-woocommerce' ) );
		this.name = 'ApiError';
		this.code = body.code || 'unknown';
		this.status = body.data?.status ?? 0;
		this.current = body.data?.current;
	}
}

async function request< T >( options: { path: string; method?: string; data?: unknown; signal?: AbortSignal } ): Promise< T > {
	try {
		return ( await apiFetch( options as Parameters< typeof apiFetch >[ 0 ] ) ) as T;
	} catch ( error ) {
		if ( error instanceof DOMException && error.name === 'AbortError' ) {
			throw error;
		}
		throw new ApiError( ( error ?? {} ) as Partial< ApiErrorBody > );
	}
}

function withQuery( path: string, params: object ): string {
	const query = new URLSearchParams();
	Object.entries( params ).forEach( ( [ key, value ] ) => {
		if ( value !== undefined && value !== null && value !== '' ) {
			query.set( key, String( value ) );
		}
	} );
	const suffix = query.toString();
	return path + ( suffix ? `?${ suffix }` : '' );
}

export function apiGet< T >( path: string, params: object = {}, signal?: AbortSignal ): Promise< T > {
	return request< T >( { path: withQuery( NAMESPACE + path, params ), signal } );
}

/** A WordPress core route, such as /wp/v2/media. */
export function coreGet< T >( path: string, params: object = {}, signal?: AbortSignal ): Promise< T > {
	return request< T >( { path: withQuery( path, params ), signal } );
}

export function apiPost< T >( path: string, body: unknown ): Promise< T > {
	return request< T >( { path: NAMESPACE + path, method: 'POST', data: body } );
}

export function apiPut< T >( path: string, body: unknown ): Promise< T > {
	return request< T >( { path: NAMESPACE + path, method: 'PUT', data: body } );
}

export function apiDelete< T >( path: string ): Promise< T > {
	return request< T >( { path: NAMESPACE + path, method: 'DELETE' } );
}

export function useList< T >( key: readonly unknown[], path: string, params: object = {} ) {
	const query = useInfiniteQuery( {
		queryKey: [ ...key, params ],
		queryFn: ( { pageParam, signal } ) =>
			apiGet< ListResponse< T > >( path, { ...params, cursor: pageParam }, signal ),
		initialPageParam: undefined as string | undefined,
		getNextPageParam: ( last ) => ( last.hasMore && last.nextCursor ? last.nextCursor : undefined ),
	} );
	return {
		rows: query.data?.pages.flatMap( ( page ) => page.items ) ?? [],
		loading: query.isPending,
		error: query.error ? query.error.message : null,
		hasMore: query.hasNextPage,
		loadMore: () => void query.fetchNextPage(),
		loadingMore: query.isFetchingNextPage,
		refetch: () => void query.refetch(),
	};
}
