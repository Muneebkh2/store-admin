import { useEffect, useRef } from 'react';
import { __ } from '@wordpress/i18n';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { CustomerListParams, CustomerRow, CustomerSegment } from '../../contracts/types';
import { Badge, Button, DataTable, EmptyState, ListFrame, Page, SearchField, Tabs } from '../ui';
import type { Column } from '../ui';
import { useList } from '../lib/api';
import { dateShort, money } from '../lib/format';
import { countryName, customerName } from './helpers';

const SEGMENTS: { id: CustomerSegment; label: string }[] = [
	{ id: 'all', label: __( 'All', 'counterdesk-for-woocommerce' ) },
	{ id: 'new', label: __( 'New', 'counterdesk-for-woocommerce' ) },
	{ id: 'returning', label: __( 'Returning', 'counterdesk-for-woocommerce' ) },
	{ id: 'top', label: __( 'Top spenders', 'counterdesk-for-woocommerce' ) },
];

const COLUMNS: Column< CustomerRow >[] = [
	{
		id: 'customer',
		header: __( 'Customer', 'counterdesk-for-woocommerce' ),
		// DataTable wraps this cell in the button that opens the profile, so it holds phrasing content only.
		render: ( row ) => (
			<span className="sa-customer-cell">
				<span className="sa-customer-cell__name">
					{ customerName( row ) }
					{ row.userId === null && <Badge>{ __( 'Guest', 'counterdesk-for-woocommerce' ) }</Badge> }
				</span>
				{ row.email && row.name.trim() && <span className="sa-customer-muted">{ row.email }</span> }
			</span>
		),
	},
	{
		id: 'location',
		header: __( 'Location', 'counterdesk-for-woocommerce' ),
		hideOnMobile: true,
		render: ( row ) => [ row.city, countryName( row.country ) ].filter( Boolean ).join( ', ' ) || '—',
	},
	{ id: 'orders', header: __( 'Orders', 'counterdesk-for-woocommerce' ), align: 'end', render: ( row ) => row.orderCount },
	{ id: 'spent', header: __( 'Total spent', 'counterdesk-for-woocommerce' ), align: 'end', render: ( row ) => money( row.totalSpent ) },
	{
		id: 'last',
		header: __( 'Last order', 'counterdesk-for-woocommerce' ),
		hideOnMobile: true,
		render: ( row ) => ( row.lastOrder ? dateShort( row.lastOrder ) : __( 'No orders yet', 'counterdesk-for-woocommerce' ) ),
	},
];

export default function CustomerList() {
	const navigate = useNavigate();
	const [ searchParams, setSearchParams ] = useSearchParams();
	// The search field is debounced, so read the latest URL when it fires, not the one it was typed under.
	const latest = useRef( searchParams );
	useEffect( () => {
		latest.current = searchParams;
	}, [ searchParams ] );

	const segment = SEGMENTS.find( ( item ) => item.id === searchParams.get( 'segment' ) )?.id ?? 'all';
	const search = searchParams.get( 'search' ) ?? '';

	const setParam = ( key: string, value: string ) => {
		const next = new URLSearchParams( latest.current );
		if ( value ) {
			next.set( key, value );
		} else {
			next.delete( key );
		}
		latest.current = next;
		setSearchParams( next, { replace: true } );
	};

	const params: CustomerListParams = { segment, search: search.trim() || undefined };
	const list = useList< CustomerRow >( [ 'customers', 'list' ], '/customers', params );
	const filtered = segment !== 'all' || search !== '';

	return (
		<Page title={ __( 'Customers', 'counterdesk-for-woocommerce' ) }>
			<Tabs
				tabs={ SEGMENTS }
				active={ segment }
				onChange={ ( id: string ) => setParam( 'segment', id === 'all' ? '' : id ) }
			/>
			<ListFrame
				filters={
					<SearchField
						value={ search }
						onChange={ ( value: string ) => setParam( 'search', value ) }
						placeholder={ __( 'Search by name or email', 'counterdesk-for-woocommerce' ) }
					/>
				}
			>
				<DataTable< CustomerRow >
					columns={ COLUMNS }
					rows={ list.rows }
					getRowId={ ( row ) => row.id }
					loading={ list.loading }
					error={ list.error }
					onRetry={ list.refetch }
					onRowClick={ ( row ) => navigate( `/customers/${ row.id }` ) }
					hasMore={ list.hasMore }
					onLoadMore={ list.loadMore }
					loadingMore={ list.loadingMore }
					empty={
						filtered ? (
							<EmptyState
								title={ __( 'No customers match', 'counterdesk-for-woocommerce' ) }
								body={ __( 'Try another group or a different search.', 'counterdesk-for-woocommerce' ) }
								action={
									<Button
										onClick={ () => {
											latest.current = new URLSearchParams();
											setSearchParams( {}, { replace: true } );
										} }
									>
										{ __( 'Show all customers', 'counterdesk-for-woocommerce' ) }
									</Button>
								}
							/>
						) : (
							<EmptyState
								title={ __( 'No customers yet', 'counterdesk-for-woocommerce' ) }
								body={ __( 'People appear here when they register or place an order, including guests.', 'counterdesk-for-woocommerce' ) }
							/>
						)
					}
				/>
			</ListFrame>
		</Page>
	);
}
