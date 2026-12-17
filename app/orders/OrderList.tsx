import { useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { __, _n, sprintf } from '@wordpress/i18n';
import type { OrderListParams, OrderPeriod, OrderRow } from '../../contracts/types';
import { useList } from '../lib/api';
import { boot, dateShort, dateTime, money } from '../lib/format';
import {
	Banner,
	Button,
	DataTable,
	EmptyState,
	ListFrame,
	OrderStatusBadge,
	Page,
	SearchField,
	SelectField,
	Tabs,
	TextField,
	useToast,
} from '../ui';
import type { Column } from '../ui';
import { BulkStatus } from './BulkStatus';
import type { BulkOutcome } from './BulkStatus';
import { ExportDialog } from './ExportDialog';
import { isStandardOrder } from './helpers';
import { OrderPreview } from './OrderPreview';
import { MAX_PRINT } from './PrintOrders';
import { useSavedViews, ViewActions } from './SavedViews';
import type { OrderFilters } from './SavedViews';

const ALL = 'all';
const CUSTOM = 'custom';
/** Prefix that keeps view ids apart from status slugs in the tabs. */
const VIEW = 'view:';
const TAB_STATUSES = [ 'processing', 'on-hold', 'pending', 'completed' ];
const FILTERS = [ 'status', 'search', 'paymentMethod', 'period', 'dateFrom', 'dateTo' ] as const;
type Filter = ( typeof FILTERS )[ number ];

function useFilters() {
	const [ params, setParams ] = useSearchParams();
	// The search box calls back after a delay, so always build on the latest URL.
	const latest = useRef( params );
	latest.current = params;

	const values: Partial< Record< Filter, string > > = {};
	FILTERS.forEach( ( name ) => {
		const value = params.get( name );
		if ( value ) {
			values[ name ] = value;
		}
	} );
	const filters = values as OrderListParams;

	/** Returns false when nothing changed. */
	const setFilter = ( name: Filter, value: string, replace = false ): boolean => {
		if ( ( latest.current.get( name ) ?? '' ) === value ) {
			return false;
		}
		const next = new URLSearchParams( latest.current );
		if ( value ) {
			next.set( name, value );
		} else {
			next.delete( name );
		}
		setParams( next, { replace } );
		return true;
	};
	/** Replaces every filter at once. */
	const apply = ( all: OrderFilters ) => {
		const next = new URLSearchParams();
		FILTERS.forEach( ( name ) => {
			const value = all[ name ];
			if ( value ) {
				next.set( name, value );
			}
		} );
		setParams( next );
	};
	return { filters, setFilter, apply };
}

export function OrderList() {
	const toast = useToast();
	const navigate = useNavigate();
	const { search } = useLocation();
	const { filters, setFilter, apply } = useFilters();
	const views = useSavedViews( filters );
	const [ customDates, setCustomDates ] = useState( false );
	const [ exporting, setExporting ] = useState( false );
	const list = useList< OrderRow >( [ 'orders', 'list' ], '/orders', filters );
	const [ preview, setPreview ] = useState< OrderRow | null >( null );
	const [ selected, setSelected ] = useState< number[] >( [] );
	const [ outcome, setOutcome ] = useState< BulkOutcome | null >( null );

	// Only orders on screen count as selected, so a filter never hides what will be changed.
	const selectedRows = list.rows.filter( ( row ) => selected.includes( row.id ) );
	const printable = selectedRows.filter( isStandardOrder );
	const status = filters.status ?? '';
	const filtered = Object.keys( filters ).length > 0;
	const badRange = Boolean( filters.dateFrom && filters.dateTo && filters.dateFrom > filters.dateTo );

	const change = ( name: Filter, value: string, replace = false ) => {
		if ( setFilter( name, value, replace ) ) {
			setSelected( [] );
		}
	};

	const replaceAll = ( all: OrderFilters ) => {
		apply( all );
		setSelected( [] );
		setCustomDates( false );
	};

	const showDates = customDates || Boolean( filters.dateFrom || filters.dateTo );
	const changeDates = ( value: string ) => {
		const { period, dateFrom, dateTo, ...others } = filters;
		if ( value === CUSTOM ) {
			apply( others );
			setCustomDates( true );
		} else {
			replaceAll( { ...others, period: ( value || undefined ) as OrderPeriod | undefined } );
		}
		setSelected( [] );
	};

	const openRow = ( row: OrderRow ) => {
		if ( isStandardOrder( row ) ) {
			setPreview( row );
		} else {
			window.location.assign( row.classicUrl );
		}
	};

	const bulkDone = ( result: BulkOutcome ) => {
		// Leave the failed ones selected, ready for another try.
		setSelected( result.failed.map( ( item ) => item.id ) );
		setOutcome( result.failed.length > 0 ? result : null );
		if ( result.failed.length === 0 ) {
			toast.show(
				sprintf(
					/* translators: %d: number of orders. */
					_n( '%d order updated.', '%d orders updated.', result.updated, 'counterdesk-for-woocommerce' ),
					result.updated
				),
				{ tone: 'success' }
			);
		}
	};

	const columns: Column< OrderRow >[] = [
		{
			id: 'order',
			header: __( 'Order', 'counterdesk-for-woocommerce' ),
			// DataTable wraps this cell in a button that opens the row, so it holds no links.
			render: ( row ) => (
				<>
					<span className="sa-orders-strong sa-orders-block">#{ row.number }</span>
					<span className="sa-orders-muted sa-orders-block" title={ dateTime( row.dateCreated ) }>{ dateShort( row.dateCreated ) }</span>
				</>
			),
		},
		{
			id: 'customer',
			header: __( 'Customer', 'counterdesk-for-woocommerce' ),
			render: ( row ) => (
				<span className="sa-orders-wrap">
					{ row.customerName || row.customerEmail || __( 'Guest', 'counterdesk-for-woocommerce' ) }
				</span>
			),
		},
		{
			id: 'status',
			header: __( 'Status', 'counterdesk-for-woocommerce' ),
			render: ( row ) => <OrderStatusBadge status={ row.status } label={ row.statusLabel } />,
		},
		{
			id: 'items',
			header: __( 'Items', 'counterdesk-for-woocommerce' ),
			align: 'end',
			hideOnMobile: true,
			render: ( row ) => row.itemCount,
		},
		{
			id: 'payment',
			header: __( 'Payment method', 'counterdesk-for-woocommerce' ),
			hideOnMobile: true,
			render: ( row ) => row.paymentMethodTitle || '—',
		},
		{
			id: 'total',
			header: __( 'Total', 'counterdesk-for-woocommerce' ),
			align: 'end',
			render: ( row ) => money( row.total, row.currency ),
		},
	];

	const statuses = boot().orderStatuses;
	const labelOf = ( slug: string, fallback: string ) =>
		statuses.find( ( item ) => item.slug === slug )?.label ?? fallback;

	return (
		<Page
			title={ __( 'Orders', 'counterdesk-for-woocommerce' ) }
			actions={
				<div className="sa-orders-actions">
					<a className="sa-orders-link" href={ boot().links.classicOrders }>
						{ __( 'Open classic view', 'counterdesk-for-woocommerce' ) }
					</a>
					<Button disabled={ badRange } onClick={ () => setExporting( true ) }>
						{ __( 'Export CSV', 'counterdesk-for-woocommerce' ) }
					</Button>
					{ boot().caps.orders && (
						<Link className="sa-button sa-button--primary sa-button--md" to="/orders/new">
							{ __( 'Create order', 'counterdesk-for-woocommerce' ) }
						</Link>
					) }
				</div>
			}
		>
			<div className="sa-orders-stack">
				<Tabs
					tabs={ [
						{ id: ALL, label: __( 'All', 'counterdesk-for-woocommerce' ) },
						{ id: 'processing', label: labelOf( 'processing', __( 'Processing', 'counterdesk-for-woocommerce' ) ) },
						{ id: 'on-hold', label: labelOf( 'on-hold', __( 'On hold', 'counterdesk-for-woocommerce' ) ) },
						{ id: 'pending', label: __( 'Pending', 'counterdesk-for-woocommerce' ) },
						{ id: 'completed', label: labelOf( 'completed', __( 'Completed', 'counterdesk-for-woocommerce' ) ) },
						...views.views.map( ( view ) => ( { id: VIEW + view.id, label: view.name } ) ),
					] }
					active={ views.active ? VIEW + views.active.id : status || ALL }
					onChange={ ( id ) => {
						const view = views.views.find( ( item ) => VIEW + item.id === id );
						if ( view ) {
							replaceAll( view.filters );
						} else if ( views.active ) {
							// Leaving a view drops its other filters too.
							replaceAll( id === ALL ? {} : { status: id } );
						} else {
							change( 'status', id === ALL ? '' : id );
						}
					} }
				/>
				{ outcome && (
					<Banner
						tone="warning"
						actions={
							<Button size="sm" variant="ghost" onClick={ () => setOutcome( null ) }>
								{ __( 'Dismiss', 'counterdesk-for-woocommerce' ) }
							</Button>
						}
					>
						<div>
							{ sprintf(
								/* translators: 1: number of updated orders, 2: number of failed orders. */
								__( 'Updated: %1$d. Not updated: %2$d.', 'counterdesk-for-woocommerce' ),
								outcome.updated,
								outcome.failed.length
							) }
						</div>
						<ul className="sa-orders-failures">
							{ outcome.failed.map( ( item ) => (
								<li key={ item.id }>
									#{ item.number }: { item.message }
								</li>
							) ) }
						</ul>
					</Banner>
				) }
				<ListFrame
					filters={
				<div className="sa-orders-filters">
					<SearchField
						value={ filters.search ?? '' }
						onChange={ ( value ) => change( 'search', value, true ) }
						placeholder={ __( 'Search orders', 'counterdesk-for-woocommerce' ) }
					/>
					<SelectField
						label={ __( 'Other statuses', 'counterdesk-for-woocommerce' ) }
						hideLabel
						value={ TAB_STATUSES.includes( status ) ? '' : status }
						options={ [
							{ value: '', label: __( 'Other statuses', 'counterdesk-for-woocommerce' ) },
							...statuses
								.filter( ( item ) => ! TAB_STATUSES.includes( item.slug ) )
								.map( ( item ) => ( { value: item.slug, label: item.label } ) ),
						] }
						onChange={ ( event ) => change( 'status', event.target.value ) }
					/>
					<SelectField
						label={ __( 'Payment method', 'counterdesk-for-woocommerce' ) }
						hideLabel
						value={ filters.paymentMethod ?? '' }
						options={ [
							{ value: '', label: __( 'Any payment method', 'counterdesk-for-woocommerce' ) },
							...boot().paymentMethods.map( ( item ) => ( { value: item.id, label: item.title } ) ),
						] }
						onChange={ ( event ) => change( 'paymentMethod', event.target.value ) }
					/>
					<SelectField
						label={ __( 'Date', 'counterdesk-for-woocommerce' ) }
						hideLabel
						value={ showDates ? CUSTOM : filters.period ?? '' }
						options={ [
							{ value: '', label: __( 'Any date', 'counterdesk-for-woocommerce' ) },
							{ value: 'today', label: __( 'Today', 'counterdesk-for-woocommerce' ) },
							{ value: 'last7', label: __( 'Last 7 days', 'counterdesk-for-woocommerce' ) },
							{ value: 'last30', label: __( 'Last 30 days', 'counterdesk-for-woocommerce' ) },
							{ value: CUSTOM, label: __( 'Custom dates', 'counterdesk-for-woocommerce' ) },
						] }
						onChange={ ( event ) => changeDates( event.target.value ) }
					/>
					{ showDates && (
						<>
							<TextField
								type="date"
								label={ __( 'From', 'counterdesk-for-woocommerce' ) }
								value={ filters.dateFrom ?? '' }
								onChange={ ( event ) => change( 'dateFrom', event.target.value, true ) }
							/>
							<TextField
								type="date"
								label={ __( 'To', 'counterdesk-for-woocommerce' ) }
								value={ filters.dateTo ?? '' }
								error={ badRange ? __( 'Must be after the start date', 'counterdesk-for-woocommerce' ) : undefined }
								onChange={ ( event ) => change( 'dateTo', event.target.value, true ) }
							/>
						</>
					) }
					{ filtered && (
						<Button variant="ghost" onClick={ () => replaceAll( {} ) }>
							{ __( 'Clear filters', 'counterdesk-for-woocommerce' ) }
						</Button>
					) }
					{ filtered && ! badRange && <ViewActions views={ views } filters={ filters } /> }
				</div>
					}
				>
				<DataTable< OrderRow >
					columns={ columns }
					rows={ list.rows }
					getRowId={ ( row ) => row.id }
					loading={ list.loading }
					error={ list.error }
					onRetry={ list.refetch }
					onRowClick={ openRow }
					selectable
					selected={ selectedRows.map( ( row ) => row.id ) }
					onSelectedChange={ setSelected }
					bulkActions={
						<>
							<BulkStatus rows={ selectedRows } onDone={ bulkDone } />
							<Button
								size="sm"
								disabled={ printable.length === 0 || printable.length > MAX_PRINT }
								onClick={ () =>
									navigate( `/orders/print?ids=${ printable.map( ( row ) => row.id ).join( ',' ) }&doc=packing`, {
										state: { search },
									} )
								}
							>
								{ printable.length > MAX_PRINT
									? /* translators: %d: number of orders. */
									  sprintf( __( 'Print packing slips (at most %d)', 'counterdesk-for-woocommerce' ), MAX_PRINT )
									: __( 'Print packing slips', 'counterdesk-for-woocommerce' ) }
							</Button>
						</>
					}
					hasMore={ list.hasMore }
					onLoadMore={ list.loadMore }
					loadingMore={ list.loadingMore }
					empty={
						filtered ? (
							<EmptyState
								title={ __( 'No orders match these filters', 'counterdesk-for-woocommerce' ) }
								body={ __( 'Try other filters, or clear them to see every order.', 'counterdesk-for-woocommerce' ) }
							/>
						) : (
							<EmptyState
								title={ __( 'No orders yet', 'counterdesk-for-woocommerce' ) }
								body={ __( 'New orders appear here as soon as they are placed.', 'counterdesk-for-woocommerce' ) }
							/>
						)
					}
				/>
				</ListFrame>
			</div>
			{ exporting && <ExportDialog filters={ filters } onClose={ () => setExporting( false ) } /> }
			{ preview && <OrderPreview key={ preview.id } row={ preview } onClose={ () => setPreview( null ) } /> }
		</Page>
	);
}
