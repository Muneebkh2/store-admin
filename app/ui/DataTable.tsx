import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import { __, _n, sprintf } from '@wordpress/i18n';
import { Button } from './Button';
import { Banner, EmptyState } from './layout';

export interface Column< T > {
	id: string;
	header: string;
	render: ( row: T ) => ReactNode;
	align?: 'start' | 'end';
	hideOnMobile?: boolean;
	/** Also hidden on small laptops, where the navigation takes part of the width. */
	hideOnLaptop?: boolean;
}

export interface DataTableProps< T > {
	columns: Column< T >[];
	rows: T[];
	getRowId: ( row: T ) => number;
	loading?: boolean;
	error?: string | null;
	onRetry?: () => void;
	empty?: ReactNode;
	onRowClick?: ( row: T ) => void;
	selectable?: boolean;
	selected?: number[];
	onSelectedChange?: ( ids: number[] ) => void;
	bulkActions?: ReactNode;
	hasMore?: boolean;
	onLoadMore?: () => void;
	loadingMore?: boolean;
}

const INTERACTIVE = 'a, button, input, select, textarea, label, summary, [role="button"], [contenteditable="true"]';
const SKELETON_ROWS = 8;

const cellClass = ( column: { align?: string; hideOnMobile?: boolean; hideOnLaptop?: boolean } ) =>
	`sa-table__cell${ column.align === 'end' ? ' is-end' : '' }${ column.hideOnMobile ? ' is-wide-only' : '' }${
		column.hideOnLaptop ? ' is-roomy-only' : ''
	}`;

export function DataTable< T >( {
	columns,
	rows,
	getRowId,
	loading = false,
	error,
	onRetry,
	empty,
	onRowClick,
	selectable = false,
	selected = [],
	onSelectedChange,
	bulkActions,
	hasMore = false,
	onLoadMore,
	loadingMore = false,
}: DataTableProps< T > ) {
	const scroller = useRef< HTMLDivElement >( null );
	const selectAll = useRef< HTMLInputElement >( null );
	const [ overflowing, setOverflowing ] = useState( false );

	// Only become a scroll container when the columns really do not fit: one would pin the sticky header to itself.
	useLayoutEffect( () => {
		const element = scroller.current;
		if ( ! element ) {
			return;
		}
		const measure = () => {
			const table = element.querySelector( 'table' );
			setOverflowing( !! table && table.offsetWidth > element.clientWidth + 1 );
		};
		measure();
		const observer = new ResizeObserver( measure );
		observer.observe( element );
		const table = element.querySelector( 'table' );
		if ( table ) {
			observer.observe( table );
		}
		return () => observer.disconnect();
	}, [ loading, rows.length === 0 ] );

	const ids = rows.map( getRowId );
	const chosen = new Set( selected );
	const chosenHere = ids.filter( ( id ) => chosen.has( id ) ).length;
	const allChosen = ids.length > 0 && chosenHere === ids.length;

	useEffect( () => {
		if ( selectAll.current ) {
			selectAll.current.indeterminate = chosenHere > 0 && ! allChosen;
		}
	}, [ chosenHere, allChosen ] );

	const retry = onRetry && (
		<Button size="sm" onClick={ onRetry }>
			{ __( 'Retry', 'counterdesk-for-woocommerce' ) }
		</Button>
	);

	if ( error && rows.length === 0 ) {
		return (
			<Banner tone="danger" actions={ retry }>
				{ error }
			</Banner>
		);
	}
	if ( ! loading && rows.length === 0 ) {
		return <>{ empty ?? <EmptyState title={ __( 'Nothing to show', 'counterdesk-for-woocommerce' ) } /> }</>;
	}

	const toggle = ( id: number ) => {
		const next = new Set( chosen );
		if ( ! next.delete( id ) ) {
			next.add( id );
		}
		onSelectedChange?.( [ ...next ] );
	};
	const toggleAll = () => {
		const here = new Set( ids );
		const elsewhere = selected.filter( ( id ) => ! here.has( id ) );
		onSelectedChange?.( allChosen ? elsewhere : [ ...elsewhere, ...ids ] );
	};

	const handleRowClick = ( event: MouseEvent< HTMLTableRowElement >, row: T ) => {
		const target = event.target as Element;
		// Clicks also arrive here from dialogs that a cell rendered through a portal.
		if ( ! event.currentTarget.contains( target ) || target.closest( INTERACTIVE ) || window.getSelection()?.toString() ) {
			return;
		}
		onRowClick?.( row );
	};

	return (
		<div className="sa-datatable">
			{ selectable && selected.length > 0 && (
				<div className="sa-bulkbar">
					<span className="sa-bulkbar__count" role="status">
						{ sprintf(
							/* translators: %d: number of selected rows */
							_n( '%d selected', '%d selected', selected.length, 'counterdesk-for-woocommerce' ),
							selected.length
						) }
					</span>
					{ bulkActions }
					<Button variant="ghost" size="sm" onClick={ () => onSelectedChange?.( [] ) }>
						{ __( 'Clear selection', 'counterdesk-for-woocommerce' ) }
					</Button>
				</div>
			) }
			{ error && (
				<Banner tone="danger" actions={ retry }>
					{ error }
				</Banner>
			) }
			<div
				ref={ scroller }
				className={ `sa-table-scroll${ overflowing ? ' is-overflowing' : '' }` }
				{ ...( overflowing
					? { tabIndex: 0, role: 'region', 'aria-label': __( 'Table, scrolls sideways', 'counterdesk-for-woocommerce' ) }
					: {} ) }
			>
				<table className="sa-table" aria-busy={ loading || undefined }>
					<thead>
						<tr>
							{ selectable && (
								<th scope="col" className="sa-table__cell sa-table__check">
									<input
										ref={ selectAll }
										type="checkbox"
										checked={ allChosen }
										disabled={ loading }
										onChange={ toggleAll }
										aria-label={ __( 'Select all loaded rows', 'counterdesk-for-woocommerce' ) }
									/>
								</th>
							) }
							{ columns.map( ( column ) => (
								<th key={ column.id } scope="col" className={ cellClass( column ) }>
									{ column.header }
								</th>
							) ) }
						</tr>
					</thead>
					<tbody>
						{ loading && rows.length === 0
							? Array.from( { length: SKELETON_ROWS }, ( _, index ) => (
									<tr key={ index } aria-hidden="true">
										{ selectable && <td className="sa-table__cell sa-table__check" /> }
										{ columns.map( ( column ) => (
											<td key={ column.id } className={ cellClass( column ) }>
												<span className="sa-skeleton__line" />
											</td>
										) ) }
									</tr>
							  ) )
							: rows.map( ( row, index ) => {
									const id = ids[ index ];
									return (
										<tr
											key={ id }
											className={ `${ onRowClick ? 'is-clickable' : '' }${ chosen.has( id ) ? ' is-selected' : '' }` }
											onClick={ onRowClick ? ( event ) => handleRowClick( event, row ) : undefined }
										>
											{ selectable && (
												<td className="sa-table__cell sa-table__check">
													<input
														type="checkbox"
														checked={ chosen.has( id ) }
														onChange={ () => toggle( id ) }
														aria-label={ sprintf(
															/* translators: %d: record ID */
															__( 'Select row %d', 'counterdesk-for-woocommerce' ),
															id
														) }
													/>
												</td>
											) }
											{ columns.map( ( column, position ) => (
												<td key={ column.id } className={ cellClass( column ) }>
													{ position === 0 && onRowClick ? (
														<button type="button" className="sa-rowlink" onClick={ () => onRowClick( row ) }>
															{ column.render( row ) }
														</button>
													) : (
														column.render( row )
													) }
												</td>
											) ) }
										</tr>
									);
							  } ) }
					</tbody>
				</table>
			</div>
			{ loading && (
				<span className="sa-sr-only" role="status">
					{ __( 'Loading', 'counterdesk-for-woocommerce' ) }
				</span>
			) }
			{ hasMore && onLoadMore && (
				<div className="sa-datatable__more">
					<Button onClick={ onLoadMore } loading={ loadingMore }>
						{ loadingMore ? __( 'Loading more', 'counterdesk-for-woocommerce' ) : __( 'Load more', 'counterdesk-for-woocommerce' ) }
					</Button>
				</div>
			) }
		</div>
	);
}
