import { useBlocker } from 'react-router-dom';
import { __ } from '@wordpress/i18n';
import { Button, Dialog } from '../ui';
import { hasUnsavedChanges } from '../lib/unsaved';

/** One for the whole app: the router supports a single blocker. Pages take part with useUnsavedGuard(). */
export function UnsavedPrompt() {
	const blocker = useBlocker(
		( { currentLocation, nextLocation } ) => currentLocation.pathname !== nextLocation.pathname && hasUnsavedChanges()
	);
	const stay = () => blocker.reset?.();

	return (
		<Dialog
			open={ blocker.state === 'blocked' }
			title={ __( 'Leave without saving?', 'counterdesk-for-woocommerce' ) }
			onClose={ stay }
			footer={
				<>
					<Button onClick={ stay } data-autofocus>
						{ __( 'Stay', 'counterdesk-for-woocommerce' ) }
					</Button>
					<Button variant="danger" onClick={ () => blocker.proceed?.() }>
						{ __( 'Leave', 'counterdesk-for-woocommerce' ) }
					</Button>
				</>
			}
		>
			{ __( 'Your changes on this page have not been saved and will be lost.', 'counterdesk-for-woocommerce' ) }
		</Dialog>
	);
}
