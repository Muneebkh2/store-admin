import { useState } from 'react';
import { __ } from '@wordpress/i18n';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ISODate, ImageRef, ProductVariation, StockStatus, VariationSave, VariationSaveResult } from '../../contracts/types';
import { ApiError, apiGet, apiPut } from '../lib/api';
import { normalisePrice } from './price';
import { priceErrors } from './form';

const variantsKey = ( id: number ) => [ 'products', 'variations', id ] as const;
/** The server takes at most this many in one request. */
const BATCH = 100;

export interface VariantValues {
	enabled: boolean;
	sku: string;
	regularPrice: string;
	salePrice: string;
	/** "tracked" = a quantity is kept. */
	stock: StockStatus | 'tracked';
	/** Typed change in quantity. */
	delta: string;
	image: ImageRef | null;
}
interface Draft {
	/** Taken at the first edit, so a background refresh cannot hide a conflict. */
	expectedModified: ISODate | null;
	/** The variant those edits were made on. */
	base: ProductVariation;
	values: Partial< VariantValues >;
}
export type VariantErrors = Partial< Record< keyof VariantValues, string > >;
export interface VariantRow {
	variation: ProductVariation;
	values: VariantValues;
	errors: VariantErrors;
	/** Why the server refused this row. */
	failure: string;
}

const saved = ( variation: ProductVariation ): VariantValues => ( {
	enabled: variation.enabled,
	sku: variation.sku,
	regularPrice: variation.regularPrice,
	salePrice: variation.salePrice,
	stock: variation.manageStock ? 'tracked' : variation.stockStatus,
	delta: '',
	image: variation.image,
} );

/** Typed change to an integer; 0 when blank, null when invalid. */
export function parseDelta( text: string ): number | null {
	const value = text.trim();
	if ( ! value ) {
		return 0;
	}
	return /^[+-]?\d{1,7}$/.test( value ) ? parseInt( value, 10 ) : null;
}

function toVariationSave( variation: ProductVariation, draft: Draft ): VariationSave | null {
	const before = saved( variation );
	const now = { ...before, ...draft.values };
	const body: Omit< VariationSave, 'id' | 'expectedModified' > = {};
	if ( now.enabled !== before.enabled ) {
		body.enabled = now.enabled;
	}
	if ( now.sku.trim() !== before.sku ) {
		body.sku = now.sku.trim();
	}
	( [ 'regularPrice', 'salePrice' ] as const ).forEach( ( key ) => {
		if ( now[ key ].trim() !== before[ key ] ) {
			body[ key ] = now[ key ].trim() ? normalisePrice( now[ key ] ) ?? now[ key ].trim() : '';
		}
	} );
	if ( now.stock !== before.stock ) {
		body.manageStock = now.stock === 'tracked';
		if ( now.stock !== 'tracked' ) {
			body.stockStatus = now.stock;
		}
	}
	if ( now.stock === 'tracked' && now.delta.trim() && parseDelta( now.delta ) !== 0 ) {
		body.stockDelta = parseDelta( now.delta ) ?? 0;
	}
	if ( ( now.image?.id ?? 0 ) !== ( before.image?.id ?? 0 ) ) {
		body.imageId = now.image?.id ?? 0;
	}
	return Object.keys( body ).length ? { id: variation.id, expectedModified: draft.expectedModified, ...body } : null;
}

/** A sale moves the quantity and the date of a variant, and puts nothing typed here at risk. */
const onlyStockMoved = ( a: ProductVariation, b: ProductVariation ): boolean => {
	const rest = ( item: ProductVariation ) =>
		JSON.stringify( { ...item, dateModified: null, stockQuantity: null, stockStatus: item.manageStock ? null : item.stockStatus } );
	return rest( a ) === rest( b );
};

/** The variants of one product, with edits that are kept apart until they are saved. */
export function useVariants( productId: number, active: boolean ) {
	const client = useQueryClient();
	const [ drafts, setDrafts ] = useState< Record< number, Draft > >( {} );
	const [ errors, setErrors ] = useState< Record< number, VariantErrors > >( {} );
	const [ failures, setFailures ] = useState< Record< number, string > >( {} );
	const query = useQuery( {
		queryKey: variantsKey( productId ),
		queryFn: ( { signal } ) => apiGet< ProductVariation[] >( `/products/${ productId }/variations`, {}, signal ),
		enabled: active && productId > 0,
		staleTime: 0,
	} );
	const variations = query.data ?? [];

	const pending = active
		? variations.flatMap( ( variation ) => {
				const draft = drafts[ variation.id ];
				const body = draft && toVariationSave( variation, draft );
				return body ? [ body ] : [];
		  } )
		: [];

	const edit = ( ids: number[], change: Partial< VariantValues > | ( ( now: VariantValues ) => Partial< VariantValues > ) ) => {
		setDrafts( ( now ) => {
			const next = { ...now };
			variations.forEach( ( variation ) => {
				if ( ! ids.includes( variation.id ) ) {
					return;
				}
				const draft = now[ variation.id ];
				const kept = draft && toVariationSave( variation, draft ) ? draft : null;
				const values = { ...saved( variation ), ...draft?.values };
				next[ variation.id ] = {
					expectedModified: kept ? kept.expectedModified : variation.dateModified,
					base: kept ? kept.base : variation,
					values: { ...draft?.values, ...( typeof change === 'function' ? change( values ) : change ) },
				};
			} );
			return next;
		} );
	};

	/** Checks only rows with changes. True when all can be sent. */
	const check = (): boolean => {
		const found: Record< number, VariantErrors > = {};
		pending.forEach( ( { id, regularPrice, salePrice } ) => {
			const variation = variations.find( ( item ) => item.id === id );
			if ( ! variation ) {
				return;
			}
			const values = { ...saved( variation ), ...drafts[ id ].values };
			const row: VariantErrors =
				regularPrice !== undefined || salePrice !== undefined ? priceErrors( values.regularPrice, values.salePrice ) : {};
			if ( values.stock === 'tracked' && parseDelta( values.delta ) === null ) {
				row.delta = __( 'Whole numbers only', 'counterdesk-for-woocommerce' );
			}
			if ( Object.keys( row ).length ) {
				found[ id ] = row;
			}
		} );
		setErrors( found );
		return Object.keys( found ).length === 0;
	};

	/** Returns how many rows were refused. Throws when a whole request failed. */
	const save = async (): Promise< number > => {
		const failed: Record< number, string > = {};
		setFailures( {} );
		for ( let start = 0; start < pending.length; start += BATCH ) {
			const batch = pending.slice( start, start + BATCH );
			try {
				const send = ( items: VariationSave[] ) =>
					apiPut< VariationSaveResult >( `/products/${ productId }/variations`, { variations: items } );
				let result = await send( batch );
				const fresh = new Map( result.variations.map( ( variation ) => [ variation.id, variation ] ) );
				// A conflict is found before anything is written, so these rows can be sent again, once.
				const again = result.failed.flatMap( ( { id, code } ) => {
					const item = batch.find( ( sent ) => sent.id === id );
					const now = fresh.get( id );
					return item && now && code === 'counterdesk_conflict' && onlyStockMoved( now, drafts[ id ].base )
						? [ { ...item, expectedModified: now.dateModified } ]
						: [];
				} );
				if ( again.length ) {
					const ids = again.map( ( item ) => item.id );
					const second = await send( again );
					second.variations.forEach( ( variation ) => fresh.set( variation.id, variation ) );
					result = { ...second, failed: [ ...result.failed.filter( ( item ) => ! ids.includes( item.id ) ), ...second.failed ] };
				}
				const conflicts = result.failed.filter( ( item ) => item.code === 'counterdesk_conflict' ).map( ( item ) => item.id );
				result.failed.forEach( ( { id, message } ) => {
					failed[ id ] = conflicts.includes( id )
						? __( 'This variant was changed by someone else. Your changes are still here: check them and save again.', 'counterdesk-for-woocommerce' )
						: message;
				} );
				await client.cancelQueries( { queryKey: variantsKey( productId ) } );
				client.setQueryData< ProductVariation[] >( variantsKey( productId ), ( now ) =>
					now?.map( ( variation ) => fresh.get( variation.id ) ?? variation )
				);
				setDrafts( ( now ) => {
					const next = { ...now };
					batch.forEach( ( { id } ) => {
						const variation = fresh.get( id );
						const draft = next[ id ];
						if ( ! failed[ id ] ) {
							delete next[ id ];
						} else if ( variation && draft && ! toVariationSave( variation, { ...draft, values: { ...draft.values, delta: '' } } ) ) {
							// Everything but the stock change was saved, so the next try starts from the new record.
							next[ id ] = { ...draft, base: variation, expectedModified: variation.dateModified };
						} else if ( variation && draft && conflicts.includes( id ) ) {
							// The row now shows the latest values around what was typed, and says so.
							next[ id ] = { ...draft, base: variation, expectedModified: variation.dateModified };
						}
					} );
					return next;
				} );
			} catch ( error ) {
				setFailures( failed );
				// No clear answer: stock changes may have been applied, and sending them twice would count twice.
				const unsure = ! ( error instanceof ApiError ) || error.status === 0 || error.status >= 500;
				if ( unsure && batch.some( ( item ) => item.stockDelta ) ) {
					throw new Error(
						`${ ( error as Error ).message } ${ __( 'Some stock changes may have been saved: reload the variants and check the quantities before trying again.', 'counterdesk-for-woocommerce' ) }`
					);
				}
				throw error;
			}
		}
		setFailures( failed );
		return Object.keys( failed ).length;
	};

	const discard = () => {
		setDrafts( {} );
		setErrors( {} );
		setFailures( {} );
	};

	const rows: VariantRow[] = variations.map( ( variation ) => ( {
		variation,
		values: { ...saved( variation ), ...drafts[ variation.id ]?.values },
		errors: errors[ variation.id ] ?? {},
		failure: failures[ variation.id ] ?? '',
	} ) );

	return { query, rows, edit, check, save, discard, dirty: pending.length > 0, changedIds: pending.map( ( item ) => item.id ) };
}

export type Variants = ReturnType< typeof useVariants >;
