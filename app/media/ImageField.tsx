import { useEffect, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import { __, sprintf } from '@wordpress/i18n';
import type { ImageRef } from '../../contracts/types';
import { IMAGE_TYPES } from '../lib/media';
import { boot } from '../lib/format';
import { Badge, Button } from '../ui';
import { Icon } from './Icon';
import { ImageViewer } from './ImageViewer';
import { MediaLibrary } from './MediaLibrary';
import { useUploads } from './useUploads';

export interface ImageFieldProps {
	/** Names the group for screen readers. */
	label: string;
	images: ImageRef[];
	/** Always an updater: several uploads can finish between two renders. */
	onChange: ( update: ( now: ImageRef[] ) => ImageRef[] ) => void;
	/** One image only, in a compact layout. */
	single?: boolean;
	/** +1 when uploads start, -1 when they have all settled, so a form can wait before it saves. */
	onUploading?: ( change: 1 | -1 ) => void;
}

const append = ( now: ImageRef[], added: ImageRef[] ) => [
	...now,
	...added.filter( ( image ) => ! now.some( ( item ) => item.id === image.id ) ),
];

const hasFiles = ( event: DragEvent ) => event.dataTransfer.types.includes( 'Files' );

export function ImageField( { label, images, onChange, single = false, onUploading }: ImageFieldProps ) {
	const canUpload = boot().caps.upload;
	const root = useRef< HTMLDivElement >( null );
	const input = useRef< HTMLInputElement >( null );
	const dragged = useRef< number | null >( null );
	const nextFocus = useRef< string | null >( null );
	const [ over, setOver ] = useState< number | 'files' | null >( null );
	const [ library, setLibrary ] = useState( false );
	const [ viewing, setViewing ] = useState< number | null >( null );
	const [ announcement, setAnnouncement ] = useState( '' );

	const uploads = useUploads( ( image ) => onChange( ( now ) => ( single ? [ image ] : append( now, [ image ] ) ) ) );

	const report = useRef( onUploading );
	report.current = onUploading;
	useEffect( () => {
		if ( ! uploads.busy ) {
			return;
		}
		report.current?.( 1 );
		return () => report.current?.( -1 );
	}, [ uploads.busy ] );

	// Moving or removing a tile would drop keyboard focus.
	useEffect( () => {
		if ( nextFocus.current ) {
			root.current?.querySelector< HTMLElement >( nextFocus.current )?.focus();
			nextFocus.current = null;
		}
	}, [ images ] );

	const addFiles = ( files: FileList | null ) => {
		const list = [ ...( files ?? [] ) ];
		if ( list.length ) {
			uploads.add( single ? list.slice( 0, 1 ) : list );
		}
	};

	const move = ( id: number, to: number, focus?: string ) => {
		const from = images.findIndex( ( image ) => image.id === id );
		if ( from < 0 || to < 0 || to >= images.length || from === to ) {
			return;
		}
		nextFocus.current = focus ? `[data-image="${ id }"] [data-do="${ focus }"]` : null;
		onChange( ( now ) => {
			const moved = now.find( ( image ) => image.id === id );
			if ( ! moved ) {
				return now;
			}
			const rest = now.filter( ( image ) => image.id !== id );
			rest.splice( to, 0, moved );
			return rest;
		} );
		setAnnouncement(
			/* translators: 1: image name, 2: position, 3: number of images. */
			sprintf( __( '%1$s is now %2$d of %3$d.', 'store-admin' ), images[ from ].name, to + 1, images.length )
		);
	};

	const remove = ( image: ImageRef, index: number ) => {
		const neighbour = images[ index + 1 ] ?? images[ index - 1 ];
		nextFocus.current = neighbour ? `[data-image="${ neighbour.id }"] [data-do="remove"]` : '[data-do="add"]';
		onChange( ( now ) => now.filter( ( item ) => item.id !== image.id ) );
		/* translators: %s: image name. */
		setAnnouncement( sprintf( __( '%s removed.', 'store-admin' ), image.name ) );
	};

	const dropZone = canUpload && {
		onDragOver: ( event: DragEvent ) => {
			if ( dragged.current === null && hasFiles( event ) ) {
				event.preventDefault();
				event.dataTransfer.dropEffect = 'copy';
				setOver( 'files' );
			}
		},
		onDragLeave: ( event: DragEvent ) => {
			if ( ! event.currentTarget.contains( event.relatedTarget as Node | null ) ) {
				setOver( null );
			}
		},
		onDrop: ( event: DragEvent ) => {
			if ( dragged.current === null && hasFiles( event ) ) {
				event.preventDefault();
				setOver( null );
				addFiles( event.dataTransfer.files );
			}
		},
	};

	const tile = ( image: ImageRef, index: number ) => {
		const name = image.name || image.alt || `#${ image.id }`;
		const act = ( text: string ) => ( { 'aria-label': `${ text }: ${ name }`, title: text } );
		return (
			<li
				key={ image.id }
				data-image={ image.id }
				className={ `sa-media-tile${ over === image.id ? ' is-over' : '' }` }
				draggable={ ! single && images.length > 1 }
				onDragStart={ ( event ) => {
					dragged.current = image.id;
					event.dataTransfer.effectAllowed = 'move';
					event.dataTransfer.setData( 'text/plain', name );
				} }
				onDragEnd={ () => {
					dragged.current = null;
					setOver( null );
				} }
				onDragOver={ ( event ) => {
					if ( dragged.current !== null ) {
						event.preventDefault();
						setOver( image.id );
					}
				} }
				onDrop={ ( event ) => {
					if ( dragged.current !== null ) {
						event.preventDefault();
						move( dragged.current, index );
						dragged.current = null;
						setOver( null );
					}
				} }
			>
				<button type="button" className="sa-media-tile__image" { ...act( __( 'View full size', 'store-admin' ) ) } onClick={ () => setViewing( image.id ) }>
					<img src={ image.thumbnail } alt={ image.alt } loading="lazy" draggable={ false } />
				</button>
				{ ! single && index === 0 && (
					<span className="sa-media-tile__main">
						<Badge tone="info">{ __( 'Main image', 'store-admin' ) }</Badge>
					</span>
				) }
				<div className="sa-media-tile__actions">
					{ ! single && images.length > 1 && (
						<>
							<button
								type="button"
								className="sa-iconbutton"
								data-do="earlier"
								aria-disabled={ index === 0 }
								{ ...act( __( 'Move earlier', 'store-admin' ) ) }
								onClick={ () => move( image.id, index - 1, 'earlier' ) }
							>
								<Icon name="back" />
							</button>
							<button
								type="button"
								className="sa-iconbutton"
								data-do="later"
								aria-disabled={ index === images.length - 1 }
								{ ...act( __( 'Move later', 'store-admin' ) ) }
								onClick={ () => move( image.id, index + 1, 'later' ) }
							>
								<Icon name="forward" />
							</button>
							<button
								type="button"
								className="sa-iconbutton"
								data-do="main"
								aria-disabled={ index === 0 }
								{ ...act( __( 'Set as main image', 'store-admin' ) ) }
								onClick={ () => move( image.id, 0, 'main' ) }
							>
								<Icon name="star" />
							</button>
						</>
					) }
					<button
						type="button"
						className="sa-iconbutton"
						data-do="remove"
						{ ...act( __( 'Remove', 'store-admin' ) ) }
						onClick={ () => remove( image, index ) }
					>
						<Icon name="remove" />
					</button>
				</div>
				{ ! single && (
					<button type="button" className="sa-rowlink sa-media-tile__alt" onClick={ () => setViewing( image.id ) } aria-label={ `${ __( 'Edit alt text', 'store-admin' ) }: ${ name }` }>
						{ image.alt || __( 'Add alt text', 'store-admin' ) }
					</button>
				) }
			</li>
		);
	};

	const chooseLabel = __( 'Choose from library', 'store-admin' );
	return (
		<div
			ref={ root }
			role="group"
			aria-label={ label }
			className={ `sa-media${ single ? ' sa-media--single' : '' }${ over === 'files' ? ' is-dropping' : '' }` }
			{ ...dropZone }
		>
			{ images.length > 0 && <ul className="sa-media__tiles">{ images.map( tile ) }</ul> }
			{ uploads.jobs.length > 0 && (
				<ul className="sa-media__jobs">
					{ uploads.jobs.map( ( job ) => (
						<li key={ job.key } className={ job.status === 'error' ? 'is-error' : '' }>
							{ job.preview && <img src={ job.preview } alt="" /> }
							<span className="sa-media__job-text" role={ job.status === 'error' ? 'alert' : undefined }>
								<span>{ job.file.name }</span>
								<span>
									{ job.status === 'error' && job.error }
									{ job.status === 'waiting' && __( 'Waiting', 'store-admin' ) }
									{ job.status === 'uploading' && __( 'Uploading…', 'store-admin' ) }
									{ job.status === 'done' && __( 'Uploaded', 'store-admin' ) }
								</span>
							</span>
							{ job.status === 'error' && (
								<>
									{ job.canRetry && (
										<Button size="sm" aria-label={ `${ __( 'Retry', 'store-admin' ) }: ${ job.file.name }` } onClick={ () => uploads.retry( job.key ) }>
											{ __( 'Retry', 'store-admin' ) }
										</Button>
									) }
									<Button size="sm" variant="ghost" aria-label={ `${ __( 'Dismiss', 'store-admin' ) }: ${ job.file.name }` } onClick={ () => uploads.dismiss( job.key ) }>
										{ __( 'Dismiss', 'store-admin' ) }
									</Button>
								</>
							) }
						</li>
					) ) }
				</ul>
			) }
			<div className="sa-media__add">
				{ canUpload && (
					<>
						<input
							ref={ input }
							type="file"
							hidden
							multiple={ ! single }
							accept={ IMAGE_TYPES.join( ',' ) }
							onChange={ ( event ) => {
								addFiles( event.target.files );
								// The same file can be chosen again after it was removed.
								event.target.value = '';
							} }
						/>
						<Button size="sm" data-do="add" aria-label={ single ? `${ __( 'Upload image', 'store-admin' ) }: ${ label }` : undefined } onClick={ () => input.current?.click() }>
							{ single ? __( 'Upload', 'store-admin' ) : __( 'Upload images', 'store-admin' ) }
						</Button>
					</>
				) }
				<Button
					size="sm"
					variant={ canUpload ? 'ghost' : 'secondary' }
					data-do={ canUpload ? undefined : 'add' }
					aria-label={ single ? `${ chooseLabel }: ${ label }` : undefined }
					onClick={ () => setLibrary( true ) }
				>
					{ single ? __( 'Library', 'store-admin' ) : chooseLabel }
				</Button>
				{ canUpload && ! single && <span className="sa-media-muted">{ __( 'or drop images here', 'store-admin' ) }</span> }
			</div>
			<span className="sa-sr-only" aria-live="polite">
				{ announcement }
			</span>
			{ library && (
				<MediaLibrary
					multiple={ ! single }
					used={ images.map( ( image ) => image.id ) }
					onClose={ () => setLibrary( false ) }
					onChoose={ ( added ) => {
						onChange( ( now ) => ( single ? added.slice( 0, 1 ) : append( now, added ) ) );
						setLibrary( false );
					} }
				/>
			) }
			{ viewing !== null && (
				<ImageViewer
					images={ images }
					imageId={ viewing }
					onShow={ setViewing }
					onClose={ () => setViewing( null ) }
					onAltSaved={ ( id, alt ) => onChange( ( now ) => now.map( ( image ) => ( image.id === id ? { ...image, alt } : image ) ) ) }
				/>
			) }
		</div>
	);
}
