import { createRoot } from '@wordpress/element';
import App from './shell/App';

const root = document.getElementById( 'store-admin-root' );
if ( root ) {
	createRoot( root ).render( <App /> );
}
