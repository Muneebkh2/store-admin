import { __, sprintf } from '@wordpress/i18n';
import apiFetch from '@wordpress/api-fetch';
import type { ImageRef } from '../../contracts/types';
import { ApiError, coreGet } from './api';
import { boot } from './format';

export const IMAGE_TYPES = [ 'image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif' ];
const PER_PAGE = 24;

interface CoreMedia {
	id: number;
	source_url: string;
	alt_text: string;
	title: { raw?: string; rendered: string };
	media_details?: { sizes?: Record< string, { source_url: string } > };
}

/** Core sends titles as HTML with entities. */
const plain = ( html: string ): string => new DOMParser().parseFromString( html, 'text/html' ).body.textContent ?? '';

const toImage = ( media: CoreMedia ): ImageRef => {
	const sizes = media.media_details?.sizes ?? {};
	return {
		id: media.id,
		url: media.source_url,
		thumbnail: ( sizes.woocommerce_thumbnail ?? sizes.medium ?? sizes.thumbnail )?.source_url ?? media.source_url,
		alt: media.alt_text,
		name: plain( media.title.raw ?? media.title.rendered ),
	};
};

const toError = ( error: unknown ) => ( error instanceof ApiError ? error : new ApiError( ( error ?? {} ) as object ) );

/** A reason the file cannot be uploaded, or null. The server checks again. */
export function imageProblem( file: File ): string | null {
	if ( ! IMAGE_TYPES.includes( file.type ) ) {
		/* translators: %s: file name. */
		return sprintf( __( '%s is not a JPEG, PNG, GIF, WebP or AVIF image.', 'counterdesk-for-woocommerce' ), file.name );
	}
	const limit = boot().maxUploadBytes;
	if ( limit && file.size > limit ) {
		/* translators: 1: file name, 2: size in megabytes. */
		return sprintf( __( '%1$s is larger than %2$s MB, the limit on this site.', 'counterdesk-for-woocommerce' ), file.name, String( Math.floor( limit / 1048576 ) ) );
	}
	return null;
}

export async function uploadImage( file: File, signal?: AbortSignal ): Promise< ImageRef > {
	const problem = imageProblem( file );
	if ( problem ) {
		throw new ApiError( { code: 'counterdesk_invalid', message: problem, data: { status: 400 } } );
	}
	const body = new FormData();
	body.append( 'file', file, file.name );
	try {
		return toImage( ( await apiFetch( { path: '/wp/v2/media', method: 'POST', body, signal } ) ) as CoreMedia );
	} catch ( error ) {
		throw toError( error );
	}
}

export async function listImages( search: string, page: number ): Promise< { images: ImageRef[]; hasMore: boolean } > {
	const media = await coreGet< CoreMedia[] >( '/wp/v2/media', {
		media_type: 'image',
		per_page: PER_PAGE,
		// Core answers 400 for a page past the end, so never ask for one: see hasMore.
		page,
		search,
		orderby: 'date',
		_fields: 'id,source_url,alt_text,title,media_details',
	} );
	return { images: media.map( toImage ), hasMore: media.length === PER_PAGE };
}

export async function saveAlt( id: number, alt: string ): Promise< ImageRef > {
	try {
		return toImage( ( await apiFetch( { path: `/wp/v2/media/${ id }`, method: 'POST', data: { alt_text: alt } } ) ) as CoreMedia );
	} catch ( error ) {
		throw toError( error );
	}
}
