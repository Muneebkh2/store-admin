import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { __ } from '@wordpress/i18n';

export interface ToastOptions {
	tone?: 'success' | 'error';
	action?: { label: string; onClick: () => void };
}
interface ToastItem extends ToastOptions {
	id: number;
	message: string;
}
interface ToastApi {
	show: ( message: string, options?: ToastOptions ) => void;
}

const ToastContext = createContext< ToastApi | null >( null );

function Toast( { item, onDismiss }: { item: ToastItem; onDismiss: ( id: number ) => void } ) {
	const [ paused, setPaused ] = useState( false );
	const lifetime = item.action || item.tone === 'error' ? 10000 : 5000;

	useEffect( () => {
		if ( paused ) {
			return;
		}
		const timer = window.setTimeout( () => onDismiss( item.id ), lifetime );
		return () => window.clearTimeout( timer );
	}, [ paused, item.id, lifetime, onDismiss ] );

	return (
		<div
			className={ `sa-toast sa-toast--${ item.tone ?? 'success' }` }
			onMouseEnter={ () => setPaused( true ) }
			onMouseLeave={ () => setPaused( false ) }
			onFocus={ () => setPaused( true ) }
			onBlur={ () => setPaused( false ) }
		>
			<span className="sa-toast__message">{ item.message }</span>
			{ item.action && (
				<button
					type="button"
					className="sa-toast__action"
					onClick={ () => {
						item.action?.onClick();
						onDismiss( item.id );
					} }
				>
					{ item.action.label }
				</button>
			) }
			<button
				type="button"
				className="sa-toast__close"
				onClick={ () => onDismiss( item.id ) }
				aria-label={ __( 'Dismiss', 'counterdesk-for-woocommerce' ) }
			>
				<svg viewBox="0 0 20 20" aria-hidden="true">
					<path d="m6 6 8 8M14 6l-8 8" />
				</svg>
			</button>
		</div>
	);
}

export function ToastProvider( { children }: { children: ReactNode } ) {
	const [ items, setItems ] = useState< ToastItem[] >( [] );
	const nextId = useRef( 1 );

	const dismiss = useCallback( ( id: number ) => setItems( ( now ) => now.filter( ( item ) => item.id !== id ) ), [] );
	const show = useCallback( ( message: string, options: ToastOptions = {} ) => {
		const id = nextId.current++;
		setItems( ( now ) => [ ...now.slice( -2 ), { ...options, id, message } ] );
	}, [] );
	const api = useMemo( () => ( { show } ), [ show ] );

	const list = ( tone: 'success' | 'error' ) =>
		items
			.filter( ( item ) => ( item.tone ?? 'success' ) === tone )
			.map( ( item ) => <Toast key={ item.id } item={ item } onDismiss={ dismiss } /> );

	return (
		<ToastContext.Provider value={ api }>
			{ children }
			{ createPortal(
				<div className="sa-app sa-toasts">
					<div className="sa-toasts__region" aria-live="polite">
						{ list( 'success' ) }
					</div>
					<div className="sa-toasts__region" aria-live="assertive">
						{ list( 'error' ) }
					</div>
				</div>,
				document.body
			) }
		</ToastContext.Provider>
	);
}

export function useToast(): ToastApi {
	const api = useContext( ToastContext );
	if ( ! api ) {
		throw new Error( 'useToast needs a ToastProvider above it.' );
	}
	return api;
}
