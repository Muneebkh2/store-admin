import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { __ } from '@wordpress/i18n';
import type { Preferences } from '../../contracts/types';
import { Banner, Button, Dialog, Skeleton, useToast } from '../ui';
import { apiGet, apiPost } from '../lib/api';
import { boot } from '../lib/format';
import { Icon } from './icons';

const KEY = [ 'preferences' ];

function PreferencesForm( { onClose }: { onClose: () => void } ) {
	const { caps } = boot();
	const client = useQueryClient();
	const toast = useToast();
	const [ changes, setChanges ] = useState< Partial< Preferences > >( {} );
	const saved = useQuery( { queryKey: KEY, queryFn: ( { signal } ) => apiGet< Preferences >( '/preferences', {}, signal ) } );
	const save = useMutation( {
		mutationFn: () => apiPost< Preferences >( '/preferences', changes ),
		onSuccess: ( data ) => {
			client.setQueryData( KEY, data );
			toast.show( __( 'Preferences saved.', 'counterdesk-for-woocommerce' ), { tone: 'success' } );
			onClose();
		},
	} );
	const values = saved.data && { ...saved.data, ...changes };
	const choice = ( name: keyof Preferences, label: string ) =>
		values && (
			<label className="sa-preferences__choice">
				<input
					type="checkbox"
					checked={ values[ name ] }
					onChange={ ( event ) => setChanges( { ...changes, [ name ]: event.target.checked } ) }
				/>
				{ label }
			</label>
		);

	return (
		<Dialog
			open
			title={ __( 'Preferences', 'counterdesk-for-woocommerce' ) }
			onClose={ onClose }
			footer={
				<>
					<Button onClick={ onClose }>{ __( 'Cancel', 'counterdesk-for-woocommerce' ) }</Button>
					<Button variant="primary" disabled={ ! values } loading={ save.isPending } onClick={ () => save.mutate() }>
						{ __( 'Save', 'counterdesk-for-woocommerce' ) }
					</Button>
				</>
			}
		>
			{ saved.isPending && <Skeleton lines={ 3 } /> }
			{ saved.error && (
				<Banner tone="danger" actions={ <Button size="sm" onClick={ () => void saved.refetch() }>{ __( 'Retry', 'counterdesk-for-woocommerce' ) }</Button> }>
					{ saved.error.message }
				</Banner>
			) }
			{ save.error && <Banner tone="danger">{ save.error.message }</Banner> }
			{ values && (
				<fieldset className="sa-preferences">
					<legend>{ __( 'When I open these from the WordPress menu, use Counterdesk', 'counterdesk-for-woocommerce' ) }</legend>
					{ caps.orders && choice( 'openOrdersHere', __( 'Orders', 'counterdesk-for-woocommerce' ) ) }
					{ caps.products && choice( 'openProductsHere', __( 'Products', 'counterdesk-for-woocommerce' ) ) }
					<p className="sa-preferences__hint">
						{ __( '"Open classic view" always opens the classic screens. This setting is only for you.', 'counterdesk-for-woocommerce' ) }
					</p>
				</fieldset>
			) }
		</Dialog>
	);
}

export function UserMenu( { onHelp }: { onHelp: () => void } ) {
	const { userName, links } = boot();
	const [ open, setOpen ] = useState( false );
	const [ preferences, setPreferences ] = useState( false );
	const root = useRef< HTMLDivElement >( null );
	const button = useRef< HTMLButtonElement >( null );

	useEffect( () => {
		if ( ! open ) {
			return;
		}
		const onOutside = ( event: Event ) => {
			if ( ! root.current?.contains( event.target as Node ) ) {
				setOpen( false );
			}
		};
		const onKeyDown = ( event: KeyboardEvent ) => {
			if ( event.key === 'Escape' ) {
				setOpen( false );
				button.current?.focus();
			}
		};
		document.addEventListener( 'pointerdown', onOutside );
		document.addEventListener( 'focusin', onOutside );
		document.addEventListener( 'keydown', onKeyDown );
		return () => {
			document.removeEventListener( 'pointerdown', onOutside );
			document.removeEventListener( 'focusin', onOutside );
			document.removeEventListener( 'keydown', onKeyDown );
		};
	}, [ open ] );

	return (
		<div ref={ root } className="sa-usermenu">
			<button
				ref={ button }
				type="button"
				className="sa-usermenu__button"
				onClick={ () => setOpen( ! open ) }
				aria-expanded={ open }
				aria-controls="sa-usermenu-list"
				aria-label={ userName }
			>
				<Icon name="customers" className="sa-usermenu__person" />
				<span className="sa-usermenu__name">{ userName }</span>
				<Icon name="chevron" className="sa-usermenu__chevron" />
			</button>
			<ul id="sa-usermenu-list" className="sa-usermenu__list" hidden={ ! open }>
				<li>
					<button
						type="button"
						className="sa-nav__link"
						onClick={ () => {
							// Focus first, so the dialog gives it back to a visible button.
							button.current?.focus();
							setOpen( false );
							setPreferences( true );
						} }
					>
						<Icon name="settings" />
						{ __( 'Preferences', 'counterdesk-for-woocommerce' ) }
					</button>
				</li>
				<li>
					<button
						type="button"
						className="sa-nav__link"
						onClick={ () => {
							button.current?.focus();
							setOpen( false );
							onHelp();
						} }
					>
						<Icon name="keyboard" />
						{ __( 'Keyboard shortcuts', 'counterdesk-for-woocommerce' ) }
					</button>
				</li>
				<li>
					<a className="sa-nav__link" href={ links.wordpress }>
						<Icon name="wordpress" />
						{ __( 'Back to WordPress', 'counterdesk-for-woocommerce' ) }
					</a>
				</li>
			</ul>
			{ preferences && <PreferencesForm onClose={ () => setPreferences( false ) } /> }
		</div>
	);
}
