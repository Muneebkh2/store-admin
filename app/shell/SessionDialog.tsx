import { useEffect, useState } from 'react';
import { __ } from '@wordpress/i18n';
import { Button, Dialog } from '../ui';
import { dismissSession, loginUrl, resumeSession, useSessionEnded } from '../lib/session';

/**
 * Login opens in a new tab, not in an iframe as core does it: single sign-on, two-factor and security
 * plugins often refuse to be framed. Coming back to this tab is noticed, and the waiting requests go out.
 */
function EndedDialog() {
	const [ checking, setChecking ] = useState( false );
	const [ problem, setProblem ] = useState( '' );

	useEffect( () => {
		const onReturn = () => {
			if ( document.visibilityState === 'visible' ) {
				void resumeSession();
			}
		};
		window.addEventListener( 'focus', onReturn );
		document.addEventListener( 'visibilitychange', onReturn );
		return () => {
			window.removeEventListener( 'focus', onReturn );
			document.removeEventListener( 'visibilitychange', onReturn );
		};
	}, [] );

	const onContinue = async () => {
		setChecking( true );
		setProblem( '' );
		const state = await resumeSession();
		if ( state !== 'renewed' ) {
			setChecking( false );
			setProblem(
				state === 'logged-out'
					? __( 'You are not logged in yet.', 'counterdesk-for-woocommerce' )
					: __( 'The store could not be reached. Try again.', 'counterdesk-for-woocommerce' )
			);
		}
	};

	return (
		<Dialog
			open
			title={ __( 'Your session ended', 'counterdesk-for-woocommerce' ) }
			onClose={ dismissSession }
			footer={
				<>
					<Button variant="ghost" onClick={ dismissSession }>
						{ __( 'Not now', 'counterdesk-for-woocommerce' ) }
					</Button>
					<Button loading={ checking } onClick={ () => void onContinue() }>
						{ __( 'Continue', 'counterdesk-for-woocommerce' ) }
					</Button>
					<a
						className="sa-button sa-button--primary sa-button--md"
						href={ loginUrl() }
						target="_blank"
						rel="noopener"
						data-autofocus
					>
						{ __( 'Log in again', 'counterdesk-for-woocommerce' ) }
						<span className="sa-sr-only">{ __( '(opens in a new tab)', 'counterdesk-for-woocommerce' ) }</span>
					</a>
				</>
			}
		>
			<p>{ __( 'Your unsaved work is still here. Log in in the new tab, then return to this one to carry on.', 'counterdesk-for-woocommerce' ) }</p>
			<p role="alert">{ problem }</p>
		</Dialog>
	);
}

export function SessionDialog() {
	return useSessionEnded() ? <EndedDialog /> : null;
}
