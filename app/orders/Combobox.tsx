import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { __, _n, sprintf } from '@wordpress/i18n';
import { useQuery } from '@tanstack/react-query';
import { apiGet } from '../lib/api';
import { TextField } from '../ui';
import { errorMessage } from './helpers';

interface ComboboxProps< T > {
	label: ReactNode;
	text: string;
	onText: ( text: string ) => void;
	items: T[];
	itemKey: ( item: T ) => string;
	renderItem: ( item: T ) => ReactNode;
	onPick: ( item: T ) => void;
	/** Shown instead of the options, for example while loading. */
	message?: string;
	/** Open the list as soon as the field has focus. */
	openOnFocus?: boolean;
	placeholder?: string;
	error?: string;
	disabled?: boolean;
}

/** Text field with a list of options, following the ARIA combobox pattern. */
export function Combobox< T >( {
	label,
	text,
	onText,
	items,
	itemKey,
	renderItem,
	onPick,
	message,
	openOnFocus = false,
	placeholder,
	error,
	disabled,
}: ComboboxProps< T > ) {
	const id = useId();
	const list = useRef< HTMLUListElement >( null );
	const [ open, setOpen ] = useState( false );
	const [ active, setActive ] = useState( -1 );
	const shown = open && ! message && items.length > 0;
	const current = shown && active < items.length ? active : -1;

	useEffect( () => {
		if ( current >= 0 ) {
			list.current?.children[ current ]?.scrollIntoView( { block: 'nearest' } );
		}
	}, [ current ] );

	const pick = ( item: T ) => {
		setOpen( false );
		setActive( -1 );
		onPick( item );
	};

	return (
		<div className="sa-orders-combo">
			<TextField
				label={ label }
				role="combobox"
				aria-autocomplete="list"
				aria-expanded={ shown }
				aria-controls={ shown ? `${ id }-list` : undefined }
				aria-activedescendant={ current >= 0 ? `${ id }-${ current }` : undefined }
				autoComplete="off"
				value={ text }
				placeholder={ placeholder }
				error={ error }
				disabled={ disabled }
				onFocus={ () => openOnFocus && setOpen( true ) }
				onClick={ () => setOpen( true ) }
				onBlur={ () => setOpen( false ) }
				onChange={ ( event ) => {
					onText( event.target.value );
					setOpen( true );
					setActive( -1 );
				} }
				onKeyDown={ ( event ) => {
					if ( event.nativeEvent.isComposing ) {
						return;
					}
					if ( event.key === 'ArrowDown' || event.key === 'ArrowUp' ) {
						event.preventDefault();
						setOpen( true );
						if ( items.length > 0 && ! message ) {
							const step = event.key === 'ArrowDown' ? 1 : -1;
							setActive( current < 0 ? ( step > 0 ? 0 : items.length - 1 ) : ( current + step + items.length ) % items.length );
						}
					} else if ( event.key === 'Enter' ) {
						// Never submits the form around it: that would save an order by accident.
						event.preventDefault();
						if ( current >= 0 ) {
							pick( items[ current ] );
						}
					} else if ( event.key === 'Escape' && open ) {
						event.preventDefault();
						setOpen( false );
						setActive( -1 );
					}
				} }
			/>
			{ shown && (
				<ul
					ref={ list }
					id={ `${ id }-list` }
					role="listbox"
					aria-label={ __( 'Suggestions', 'counterdesk-for-woocommerce' ) }
					className="sa-orders-combo__list"
				>
					{ items.map( ( item, index ) => (
						<li
							key={ itemKey( item ) }
							id={ `${ id }-${ index }` }
							role="option"
							aria-selected={ index === current }
							className={ index === current ? 'is-active' : undefined }
							// Keeps focus in the field, so the list does not close before the click lands.
							onMouseDown={ ( event ) => event.preventDefault() }
							onClick={ () => pick( item ) }
						>
							{ renderItem( item ) }
						</li>
					) ) }
				</ul>
			) }
			{ open && message && <div className="sa-orders-combo__list sa-orders-combo__message">{ message }</div> }
			<span className="sa-sr-only" role="status">
				{ open &&
					( message ||
						( items.length > 0
							? sprintf(
									/* translators: %d: number of options. */
									_n( '%d result. Use the arrow keys.', '%d results. Use the arrow keys.', items.length, 'counterdesk-for-woocommerce' ),
									items.length
							  )
							: '' ) ) }
			</span>
		</div>
	);
}

function useDebounced( value: string, delay = 300 ): string {
	const [ settled, setSettled ] = useState( value );
	useEffect( () => {
		const timer = window.setTimeout( () => setSettled( value ), delay );
		return () => window.clearTimeout( timer );
	}, [ value, delay ] );
	return settled;
}

interface LookupProps< T > {
	label: string;
	path: string;
	placeholder: string;
	itemKey: ( item: T ) => string;
	renderItem: ( item: T ) => ReactNode;
	onPick: ( item: T ) => void;
	error?: string;
	disabled?: boolean;
}

/** Searches the store while typing. The field empties after a choice, ready for the next one. */
export function Lookup< T >( { path, onPick, ...rest }: LookupProps< T > ) {
	const [ text, setText ] = useState( '' );
	const wanted = text.trim();
	const q = useDebounced( wanted );
	const query = useQuery( {
		queryKey: [ 'order-lookup', path, q ],
		queryFn: ( { signal } ) => apiGet< T[] >( path, { q }, signal ),
		enabled: q.length >= 2,
		staleTime: 0,
		gcTime: 60_000,
	} );

	let message: string | undefined;
	if ( wanted.length < 2 ) {
		message = __( 'Type at least 2 characters', 'counterdesk-for-woocommerce' );
	} else if ( wanted !== q || query.isPending ) {
		message = __( 'Searching…', 'counterdesk-for-woocommerce' );
	} else if ( query.error ) {
		message = errorMessage( query.error );
	} else if ( query.data.length === 0 ) {
		message = __( 'Nothing found', 'counterdesk-for-woocommerce' );
	}

	return (
		<Combobox< T >
			{ ...rest }
			text={ text }
			onText={ setText }
			items={ message ? [] : query.data ?? [] }
			message={ message }
			onPick={ ( item ) => {
				setText( '' );
				onPick( item );
			} }
		/>
	);
}
