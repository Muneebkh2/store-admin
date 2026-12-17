import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { __, _n, sprintf } from '@wordpress/i18n';
import type { SearchHit, SearchResponse } from '../../contracts/types';
import { apiGet } from '../lib/api';
import { boot } from '../lib/format';
import './search.css';

const MIN_CHARS = 2;
const DEBOUNCE_MS = 200;

interface CommandPaletteProps {
	open: boolean;
	onClose: () => void;
}

interface Item {
	key: string;
	title: string;
	subtitle: string;
	path: string | null;
	url: string | null;
}

interface Group {
	id: string;
	label: string;
	items: Item[];
}

function screens(): Item[] {
	const { caps, links } = boot();
	const internal = ( key: string, title: string, path: string ): Item => ( { key, title, subtitle: '', path, url: null } );
	const external = ( key: string, title: string, url: string ): Item => ( {
		key,
		title,
		subtitle: __( 'Opens in WooCommerce', 'counterdesk-for-woocommerce' ),
		path: null,
		url,
	} );
	return [
		internal( 'home', __( 'Home', 'counterdesk-for-woocommerce' ), '/' ),
		...( caps.orders ? [ internal( 'orders', __( 'Orders', 'counterdesk-for-woocommerce' ), '/orders' ) ] : [] ),
		...( caps.products
			? [
					internal( 'products', __( 'Products', 'counterdesk-for-woocommerce' ), '/products' ),
					internal( 'inventory', __( 'Inventory', 'counterdesk-for-woocommerce' ), '/inventory' ),
			  ]
			: [] ),
		...( caps.customers ? [ internal( 'customers', __( 'Customers', 'counterdesk-for-woocommerce' ), '/customers' ) ] : [] ),
		external( 'discounts', __( 'Discounts', 'counterdesk-for-woocommerce' ), links.coupons ),
		external( 'analytics', __( 'Analytics', 'counterdesk-for-woocommerce' ), links.analytics ),
		external( 'settings', __( 'Settings', 'counterdesk-for-woocommerce' ), links.settings ),
	];
}

function hitGroups( hits: SearchHit[] ): Group[] {
	const labels: [ SearchHit[ 'kind' ], string ][] = [
		[ 'order', __( 'Orders', 'counterdesk-for-woocommerce' ) ],
		[ 'product', __( 'Products', 'counterdesk-for-woocommerce' ) ],
		[ 'customer', __( 'Customers', 'counterdesk-for-woocommerce' ) ],
	];
	return labels.map( ( [ kind, label ] ) => ( {
		id: kind,
		label,
		items: hits
			.filter( ( hit ) => hit.kind === kind )
			.map( ( { id, title, subtitle, path, url } ) => ( { key: `${ kind }-${ id }`, title, subtitle, path, url } ) ),
	} ) );
}

function Palette( { onClose }: { onClose: () => void } ) {
	const navigate = useNavigate();
	const baseId = useId();
	const dialogRef = useRef< HTMLDivElement >( null );
	const inputRef = useRef< HTMLInputElement >( null );
	const [ value, setValue ] = useState( '' );
	const [ debounced, setDebounced ] = useState( '' );
	const [ activeIndex, setActiveIndex ] = useState( 0 );

	const term = value.trim();
	const searching = term.length >= MIN_CHARS;

	useEffect( () => {
		const previous = document.activeElement;
		inputRef.current?.focus();
		return () => {
			if ( previous instanceof HTMLElement && previous.isConnected ) {
				previous.focus();
			}
		};
	}, [] );

	useEffect( () => {
		const timer = window.setTimeout( () => setDebounced( term ), DEBOUNCE_MS );
		return () => window.clearTimeout( timer );
	}, [ term ] );

	// The term is in the key, so a late response for an older term can never show under the current one.
	const query = useQuery( {
		queryKey: [ 'search', debounced ],
		queryFn: ( { signal } ) => apiGet< SearchResponse >( '/search', { q: debounced }, signal ),
		enabled: debounced.length >= MIN_CHARS,
		staleTime: 15_000,
		retry: false,
	} );
	const settled = searching && debounced === term;
	const hits = settled ? query.data?.hits : undefined;
	const error = settled && ! query.isFetching ? query.error : null;
	const loading = searching && ! error && ! hits;

	const groups = useMemo( () => {
		const needle = term.toLocaleLowerCase();
		const matching = screens().filter( ( item ) => item.title.toLocaleLowerCase().includes( needle ) );
		return [ { id: 'screens', label: __( 'Go to', 'counterdesk-for-woocommerce' ), items: matching }, ...hitGroups( hits ?? [] ) ].filter(
			( group ) => group.items.length > 0
		);
	}, [ term, hits ] );

	const items = groups.flatMap( ( group ) => group.items );
	const active = items.length ? Math.min( activeIndex, items.length - 1 ) : -1;
	const listId = `${ baseId }-list`;
	const optionId = ( item: Item ) => `${ baseId }-${ item.key }`;
	const activeId = active >= 0 ? optionId( items[ active ] ) : undefined;

	useEffect( () => {
		if ( activeId ) {
			document.getElementById( activeId )?.scrollIntoView( { block: 'nearest' } );
		}
	}, [ activeId ] );

	const select = ( item: Item ) => {
		onClose();
		if ( item.path ) {
			navigate( item.path );
		} else if ( item.url ) {
			window.location.assign( item.url );
		}
	};

	const onInputKeyDown = ( event: KeyboardEvent< HTMLInputElement > ) => {
		if ( event.nativeEvent.isComposing || ! items.length ) {
			return;
		}
		const last = items.length - 1;
		switch ( event.key ) {
			case 'ArrowDown':
				setActiveIndex( active >= last ? 0 : active + 1 );
				break;
			case 'ArrowUp':
				setActiveIndex( active <= 0 ? last : active - 1 );
				break;
			case 'Home':
				setActiveIndex( 0 );
				break;
			case 'End':
				setActiveIndex( last );
				break;
			case 'Enter':
				select( items[ active ] );
				break;
			default:
				return;
		}
		event.preventDefault();
	};

	const onDialogKeyDown = ( event: KeyboardEvent< HTMLDivElement > ) => {
		if ( event.nativeEvent.isComposing ) {
			return;
		}
		if ( event.key === 'Escape' ) {
			event.preventDefault();
			event.stopPropagation();
			onClose();
			return;
		}
		if ( event.key !== 'Tab' ) {
			return;
		}
		const focusable = Array.from( dialogRef.current?.querySelectorAll< HTMLElement >( 'input, button' ) ?? [] );
		const edge = event.shiftKey ? focusable[ 0 ] : focusable[ focusable.length - 1 ];
		const inside = focusable.includes( document.activeElement as HTMLElement );
		if ( ! inside || document.activeElement === edge ) {
			event.preventDefault();
			( event.shiftKey ? focusable[ focusable.length - 1 ] : focusable[ 0 ] )?.focus();
		}
	};

	let status = '';
	if ( loading ) {
		status = __( 'Searching…', 'counterdesk-for-woocommerce' );
	} else if ( ! error && term && ! items.length ) {
		status = searching
			? /* translators: %s: search text */ sprintf( __( 'No results for “%s”.', 'counterdesk-for-woocommerce' ), term )
			: __( 'Type at least 2 characters to search.', 'counterdesk-for-woocommerce' );
	}
	const count =
		settled && hits && items.length
			? /* translators: %d: number of results */
			  sprintf( _n( '%d result', '%d results', items.length, 'counterdesk-for-woocommerce' ), items.length )
			: '';

	return (
		<div
			className="sa-palette-overlay"
			onMouseDown={ ( event ) => {
				if ( event.target === event.currentTarget ) {
					onClose();
				}
			} }
		>
			<div
				ref={ dialogRef }
				className="sa-palette"
				role="dialog"
				aria-modal="true"
				aria-label={ __( 'Search the store', 'counterdesk-for-woocommerce' ) }
				onKeyDown={ onDialogKeyDown }
			>
				<div className="sa-palette-head">
					<input
						ref={ inputRef }
						className="sa-palette-input"
						type="text"
						role="combobox"
						aria-label={ __( 'Search orders, products and customers', 'counterdesk-for-woocommerce' ) }
						aria-autocomplete="list"
						aria-haspopup="listbox"
						aria-expanded={ items.length > 0 }
						aria-controls={ listId }
						aria-activedescendant={ activeId }
						autoComplete="off"
						spellCheck={ false }
						maxLength={ 100 }
						placeholder={ __( 'Search orders, products, customers…', 'counterdesk-for-woocommerce' ) }
						value={ value }
						onChange={ ( event ) => {
							setValue( event.target.value );
							setActiveIndex( 0 );
						} }
						onKeyDown={ onInputKeyDown }
					/>
					<button type="button" className="sa-palette-button" onClick={ onClose }>
						{ __( 'Close', 'counterdesk-for-woocommerce' ) }
					</button>
				</div>
				<div className="sa-palette-body">
					<div
						id={ listId }
						role="listbox"
						aria-label={ __( 'Results', 'counterdesk-for-woocommerce' ) }
						aria-busy={ loading }
						hidden={ ! items.length }
					>
						{ groups.map( ( group ) => (
							<div key={ group.id } role="group" aria-labelledby={ `${ baseId }-group-${ group.id }` }>
								<div id={ `${ baseId }-group-${ group.id }` } className="sa-palette-group" role="presentation">
									{ group.label }
								</div>
								{ group.items.map( ( item ) => {
									const index = items.indexOf( item );
									return (
										<div
											key={ item.key }
											id={ optionId( item ) }
											className="sa-palette-option"
											role="option"
											aria-selected={ index === active }
											// Keeps focus in the input.
											onMouseDown={ ( event ) => event.preventDefault() }
											onMouseMove={ () => setActiveIndex( index ) }
											onClick={ () => select( item ) }
										>
											<span className="sa-palette-title">{ item.title }</span>
											{ item.subtitle && <span className="sa-palette-subtitle">{ item.subtitle }</span> }
										</div>
									);
								} ) }
							</div>
						) ) }
					</div>
					{ error && (
						<div className="sa-palette-message" role="alert">
							<span>{ error.message }</span>
							<button
								type="button"
								className="sa-palette-button"
								onClick={ () => {
									inputRef.current?.focus();
									void query.refetch();
								} }
							>
								{ __( 'Try again', 'counterdesk-for-woocommerce' ) }
							</button>
						</div>
					) }
					<div role="status">
						{ status && <div className="sa-palette-message">{ status }</div> }
						{ count && <span className="screen-reader-text">{ count }</span> }
					</div>
				</div>
			</div>
		</div>
	);
}

/** Mounted only while open, so each opening starts empty and closing restores focus. */
export default function CommandPalette( { open, onClose }: CommandPaletteProps ) {
	return open ? <Palette onClose={ onClose } /> : null;
}
