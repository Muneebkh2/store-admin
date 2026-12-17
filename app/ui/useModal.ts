import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

const FOCUSABLE =
	'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

/** Open layers, innermost last. Only the innermost one reacts to keys. */
const layers: symbol[] = [];

/** Focus trap, Esc to close, page scroll lock and focus restore for one modal layer. */
export function useModal( open: boolean, container: RefObject< HTMLElement >, onClose: () => void ): void {
	const close = useRef( onClose );
	close.current = onClose;

	useEffect( () => {
		const element = container.current;
		if ( ! open || ! element ) {
			return;
		}
		const layer = Symbol( 'layer' );
		const previous = document.activeElement as HTMLElement | null;
		layers.push( layer );
		document.body.classList.add( 'sa-modal-open' );
		if ( ! element.contains( previous ) ) {
			( element.querySelector< HTMLElement >( '[data-autofocus]' ) ?? element ).focus();
		}

		const onKeyDown = ( event: KeyboardEvent ) => {
			if ( layers[ layers.length - 1 ] !== layer || event.defaultPrevented ) {
				return;
			}
			if ( event.key === 'Escape' ) {
				event.preventDefault();
				close.current();
				return;
			}
			if ( event.key !== 'Tab' ) {
				return;
			}
			const items = [ ...element.querySelectorAll< HTMLElement >( FOCUSABLE ) ].filter(
				( item ) => item.getClientRects().length > 0
			);
			const active = document.activeElement;
			const first = items[ 0 ];
			const last = items[ items.length - 1 ];
			if ( ! first ) {
				event.preventDefault();
				element.focus();
			} else if ( event.shiftKey && ( active === first || active === element || ! element.contains( active ) ) ) {
				event.preventDefault();
				last.focus();
			} else if ( ! event.shiftKey && ( active === last || ! element.contains( active ) ) ) {
				event.preventDefault();
				first.focus();
			}
		};
		document.addEventListener( 'keydown', onKeyDown );

		return () => {
			document.removeEventListener( 'keydown', onKeyDown );
			layers.splice( layers.indexOf( layer ), 1 );
			if ( layers.length === 0 ) {
				document.body.classList.remove( 'sa-modal-open' );
			}
			if ( previous?.isConnected ) {
				previous.focus( { preventScroll: true } );
			}
		};
	}, [ open, container ] );
}
