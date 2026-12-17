import { useCallback, useEffect, useRef } from 'react';

/**
 * Warns before unsaved changes are lost.
 *
 *   const { allowNext } = useUnsavedGuard( dirty );
 *   // After a successful save, when `dirty` is still true in this render:
 *   allowNext();
 *   navigate( `/products/${ saved.id }` );
 *
 * Covers links, navigate(), the back button and the "g" shortcuts (app/shell/UnsavedPrompt.tsx asks),
 * and closing or leaving the tab (the browser asks). A change of only the search string never asks.
 * allowNext() covers one navigation made right after it; it expires by itself if none follows.
 */

interface Guard {
	dirty: boolean;
	allowedUntil: number;
}

const ALLOW_MS = 1000;
const guards = new Set< Guard >();

const blocks = ( guard: Guard ) => guard.dirty && Date.now() > guard.allowedUntil;

/** For the shell: should leaving the current page be confirmed? */
export const hasUnsavedChanges = (): boolean => [ ...guards ].some( blocks );

export function useUnsavedGuard( dirty: boolean ): { allowNext: () => void } {
	// A mutable record, so the check at navigation time always sees the latest value.
	const guard = useRef< Guard >( { dirty, allowedUntil: 0 } ).current;
	guard.dirty = dirty;

	useEffect( () => {
		guards.add( guard );
		return () => {
			guards.delete( guard );
		};
	}, [ guard ] );

	// Only while dirty: a permanent listener would keep the page out of the back/forward cache.
	useEffect( () => {
		if ( ! dirty ) {
			return;
		}
		const onBeforeUnload = ( event: BeforeUnloadEvent ) => {
			if ( blocks( guard ) ) {
				event.preventDefault();
				event.returnValue = '';
			}
		};
		window.addEventListener( 'beforeunload', onBeforeUnload );
		return () => window.removeEventListener( 'beforeunload', onBeforeUnload );
	}, [ dirty, guard ] );

	const allowNext = useCallback( () => {
		guard.allowedUntil = Date.now() + ALLOW_MS;
	}, [ guard ] );

	return { allowNext };
}
