import { useState } from 'react';
import { __, _n, sprintf } from '@wordpress/i18n';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { ImageRef } from '../../contracts/types';
import { listImages } from '../lib/media';
import { Banner, Button, Dialog, EmptyState, SearchField, Skeleton } from '../ui';

interface Props {
	multiple: boolean;
	/** Images that are already on the product. */
	used: number[];
	onChoose: ( images: ImageRef[] ) => void;
	onClose: () => void;
}

/** Mounted only while open, so every visit starts with a fresh selection. */
export function MediaLibrary( { multiple, used, onChoose, onClose }: Props ) {
	const [ search, setSearch ] = useState( '' );
	const [ chosen, setChosen ] = useState< ImageRef[] >( [] );
	const query = useInfiniteQuery( {
		queryKey: [ 'media', search.trim() ],
		queryFn: ( { pageParam } ) => listImages( search.trim(), pageParam ),
		initialPageParam: 1,
		getNextPageParam: ( last, _all, page ) => ( last.hasMore ? page + 1 : undefined ),
		staleTime: 0,
	} );
	// An upload between two pages shifts the list, so the same image can arrive twice.
	const images = [
		...new Map( ( query.data?.pages ?? [] ).flatMap( ( page ) => page.images ).map( ( image ) => [ image.id, image ] ) ).values(),
	];

	const toggle = ( image: ImageRef ) => {
		if ( chosen.some( ( item ) => item.id === image.id ) ) {
			setChosen( chosen.filter( ( item ) => item.id !== image.id ) );
		} else {
			setChosen( multiple ? [ ...chosen, image ] : [ image ] );
		}
	};

	return (
		<Dialog
			open
			title={ __( 'Media library', 'counterdesk-for-woocommerce' ) }
			onClose={ onClose }
			footer={
				<>
					<Button onClick={ onClose }>{ __( 'Cancel', 'counterdesk-for-woocommerce' ) }</Button>
					<Button variant="primary" disabled={ chosen.length === 0 } onClick={ () => onChoose( chosen ) }>
						{ multiple && chosen.length > 0
							? sprintf(
									/* translators: %d: number of images. */
									_n( 'Add %d image', 'Add %d images', chosen.length, 'counterdesk-for-woocommerce' ),
									chosen.length
							  )
							: __( 'Use image', 'counterdesk-for-woocommerce' ) }
					</Button>
				</>
			}
		>
			<div className="sa-media-library">
				<SearchField value={ search } onChange={ setSearch } placeholder={ __( 'Search images', 'counterdesk-for-woocommerce' ) } />
				{ query.error && (
					<Banner
						tone="danger"
						actions={
							<Button size="sm" onClick={ () => void ( query.data ? query.fetchNextPage() : query.refetch() ) }>
								{ __( 'Retry', 'counterdesk-for-woocommerce' ) }
							</Button>
						}
					>
						{ query.error.message }
					</Banner>
				) }
				{ query.isPending && <Skeleton lines={ 6 } /> }
				{ query.data && images.length === 0 && (
					<EmptyState
						title={ search ? __( 'No images match', 'counterdesk-for-woocommerce' ) : __( 'No images yet', 'counterdesk-for-woocommerce' ) }
						body={ search ? __( 'Try another search.', 'counterdesk-for-woocommerce' ) : undefined }
					/>
				) }
				<ul className="sa-media-library__grid">
					{ images.map( ( image ) => {
						const already = used.includes( image.id );
						const position = chosen.findIndex( ( item ) => item.id === image.id );
						const name = image.name || image.alt || `#${ image.id }`;
						return (
							<li key={ image.id }>
								<button
									type="button"
									className="sa-media-pick"
									aria-pressed={ position >= 0 }
									disabled={ already }
									onClick={ () => toggle( image ) }
								>
									<img src={ image.thumbnail } alt="" loading="lazy" />
									<span className="sa-media-pick__name">{ name }</span>
									{ already && <span className="sa-media-pick__used">{ __( 'Already added', 'counterdesk-for-woocommerce' ) }</span> }
									{ position >= 0 && (
										<span className="sa-media-pick__mark" aria-hidden="true">
											{ multiple ? position + 1 : '✓' }
										</span>
									) }
								</button>
							</li>
						);
					} ) }
				</ul>
				{ query.hasNextPage && (
					<div className="sa-media-library__more">
						<Button loading={ query.isFetchingNextPage } onClick={ () => void query.fetchNextPage() }>
							{ __( 'Load more', 'counterdesk-for-woocommerce' ) }
						</Button>
					</div>
				) }
			</div>
		</Dialog>
	);
}
