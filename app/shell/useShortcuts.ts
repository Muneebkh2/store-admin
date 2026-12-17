import { useEffect, useRef } from 'react';

const TYPING = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]';
const SEQUENCE_MS = 1200;

interface Shortcuts {
	onPalette: () => void;
	onHelp: () => void;
	/** Called with the key pressed after "g". Returns true when it was used. */
	onGo: ( key: string ) => boolean;
}

export const isMac = /mac|iphone|ipad/i.test( navigator.platform );

export function useShortcuts( handlers: Shortcuts ): void {
	const latest = useRef( handlers );
	latest.current = handlers;

	useEffect( () => {
		let goAt = 0;
		const onKeyDown = ( event: KeyboardEvent ) => {
			if ( event.isComposing ) {
				return;
			}
			const key = event.key.toLowerCase();

			// Works in fields too. Stopped early because WordPress binds the same keys to its own palette.
			if ( key === 'k' && ( event.metaKey || event.ctrlKey ) && ! event.altKey && ! event.shiftKey ) {
				event.preventDefault();
				event.stopImmediatePropagation();
				if ( ! event.repeat ) {
					latest.current.onPalette();
				}
				return;
			}

			const target = event.target;
			if (
				event.metaKey ||
				event.ctrlKey ||
				event.altKey ||
				event.repeat ||
				( target instanceof Element && target.closest( TYPING ) ) ||
				document.querySelector( '[aria-modal="true"]' )
			) {
				goAt = 0;
				return;
			}
			if ( event.key === '?' ) {
				event.preventDefault();
				latest.current.onHelp();
				return;
			}
			if ( goAt && event.timeStamp - goAt < SEQUENCE_MS ) {
				goAt = 0;
				if ( latest.current.onGo( key ) ) {
					event.preventDefault();
				}
				return;
			}
			goAt = key === 'g' ? event.timeStamp : 0;
		};
		window.addEventListener( 'keydown', onKeyDown, true );
		return () => window.removeEventListener( 'keydown', onKeyDown, true );
	}, [] );
}
