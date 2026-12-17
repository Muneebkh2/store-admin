import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { __, sprintf } from '@wordpress/i18n';
import type { ImageRef } from '../../contracts/types';
import { saveAlt } from '../lib/media';
import { Button, ConfirmDialog, Dialog, TextField } from '../ui';
import { Icon } from './Icon';

function AltEditor( { image, onSaved, onTyped }: { image: ImageRef; onSaved: ( alt: string ) => void; onTyped: ( typed: boolean ) => void } ) {
	const [ text, setText ] = useState( image.alt );
	const [ saving, setSaving ] = useState( false );
	const [ saved, setSaved ] = useState( false );
	const [ error, setError ] = useState( '' );

	useEffect( () => onTyped( text.trim() !== image.alt ), [ text, image.alt ] );

	const save = async ( event: FormEvent ) => {
		event.preventDefault();
		if ( saving || text === image.alt ) {
			return;
		}
		setSaving( true );
		setError( '' );
		try {
			const fresh = await saveAlt( image.id, text.trim() );
			setText( fresh.alt );
			setSaved( true );
			onSaved( fresh.alt );
		} catch ( problem ) {
			setError( ( problem as Error ).message );
		} finally {
			setSaving( false );
		}
	};

	return (
		<form className="sa-media-alt" noValidate onSubmit={ save }>
			<TextField
				label={ __( 'Alt text: describe the image for people who cannot see it', 'counterdesk-for-woocommerce' ) }
				value={ text }
				error={ error }
				readOnly={ saving }
				onChange={ ( event ) => {
					setText( event.target.value );
					setSaved( false );
				} }
			/>
			<Button type="submit" loading={ saving } disabled={ text === image.alt }>
				{ __( 'Save alt text', 'counterdesk-for-woocommerce' ) }
			</Button>
			<span role="status" className="sa-media-muted">
				{ saved ? __( 'Alt text saved', 'counterdesk-for-woocommerce' ) : '' }
			</span>
		</form>
	);
}

interface Props {
	images: ImageRef[];
	imageId: number;
	onShow: ( id: number ) => void;
	onAltSaved: ( id: number, alt: string ) => void;
	onClose: () => void;
}

export function ImageViewer( { images, imageId, onShow, onAltSaved, onClose }: Props ) {
	const index = images.findIndex( ( image ) => image.id === imageId );
	const image = images[ index ];
	const many = images.length > 1;
	const typed = useRef( false );
	/** What to do once the typed alt text may be dropped. */
	const [ leaving, setLeaving ] = useState< ( () => void ) | null >( null );
	const leave = ( then: () => void ) => ( typed.current ? setLeaving( () => then ) : then() );

	const go = ( by: number ) => leave( () => onShow( images[ ( index + by + images.length ) % images.length ].id ) );

	useEffect( () => {
		if ( leaving || ! many || index < 0 ) {
			return;
		}
		const onKeyDown = ( event: KeyboardEvent ) => {
			const typing = ( event.target as Element | null )?.closest?.( 'input, textarea, select' );
			if ( typing || event.altKey || event.ctrlKey || event.metaKey || ! [ 'ArrowLeft', 'ArrowRight' ].includes( event.key ) ) {
				return;
			}
			event.preventDefault();
			const forward = ( event.key === 'ArrowRight' ) !== ( document.documentElement.dir === 'rtl' );
			go( forward ? 1 : -1 );
		};
		document.addEventListener( 'keydown', onKeyDown );
		return () => document.removeEventListener( 'keydown', onKeyDown );
	} );

	if ( ! image ) {
		return null;
	}

	return (
		<Dialog open title={ image.name || __( 'Image', 'counterdesk-for-woocommerce' ) } onClose={ () => leave( onClose ) }>
			<div className="sa-media-viewer">
				<div className="sa-media-viewer__stage">
					<img key={ image.id } src={ image.url } alt={ image.alt || image.name } />
				</div>
				<div className="sa-media-viewer__nav">
					{ many && (
						<Button aria-label={ __( 'Previous image', 'counterdesk-for-woocommerce' ) } onClick={ () => go( -1 ) }>
							<Icon name="back" />
						</Button>
					) }
					<span role="status">
						{ sprintf(
							/* translators: 1: position of the image, 2: number of images. */
							__( '%1$d of %2$d', 'counterdesk-for-woocommerce' ),
							index + 1,
							images.length
						) }
					</span>
					{ many && (
						<Button aria-label={ __( 'Next image', 'counterdesk-for-woocommerce' ) } onClick={ () => go( 1 ) }>
							<Icon name="forward" />
						</Button>
					) }
				</div>
				<AltEditor key={ image.id } image={ image } onSaved={ ( alt ) => onAltSaved( image.id, alt ) } onTyped={ ( value ) => ( typed.current = value ) } />
			</div>
			<ConfirmDialog
				open={ leaving !== null }
				title={ __( 'Discard the alt text?', 'counterdesk-for-woocommerce' ) }
				body={ __( 'What you typed has not been saved.', 'counterdesk-for-woocommerce' ) }
				confirmLabel={ __( 'Discard', 'counterdesk-for-woocommerce' ) }
				onConfirm={ () => {
					typed.current = false;
					setLeaving( null );
					leaving?.();
				} }
				onCancel={ () => setLeaving( null ) }
			/>
		</Dialog>
	);
}
