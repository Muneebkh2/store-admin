import { useEffect, useRef, useState } from 'react';
import { __ } from '@wordpress/i18n';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import type { ProductDetail, ProductVariation } from '../../contracts/types';
import { ApiError, apiGet, apiPost, apiPut } from '../lib/api';
import { useUnsavedGuard } from '../lib/unsaved';
import { useToast } from '../ui';
import { attributeErrors, blankForm, changedKeys, rebase, sameFields, toForm, toSave, validate } from './form';
import type { FieldKey, FormErrors, ProductForm, SetField } from './form';
import { refreshCatalog, replaceCachedRow } from './shared';
import { productKey } from './useProductActions';
import { useVariants } from './useVariants';

const isConflict = ( error: unknown ): error is ApiError => error instanceof ApiError && error.code === 'counterdesk_conflict';
const isUnsure = ( error: unknown ) => ! ( error instanceof ApiError ) || error.status === 0 || error.status >= 500;

/** Form state and saving. `live` is the newest server copy, null for a new product. */
export function useProductEditor( live: ProductDetail | null ) {
	const client = useQueryClient();
	const navigate = useNavigate();
	const toast = useToast();
	const running = useRef( false );
	/** The server copy that the typed changes are based on. */
	const [ saved, setSaved ] = useState( live );
	const [ form, setForm ] = useState< ProductForm >( () => ( live ? toForm( live ) : blankForm() ) );
	const [ errors, setErrors ] = useState< FormErrors >( {} );
	const [ message, setMessage ] = useState( '' );
	const [ working, setWorking ] = useState< 'save' | 'generate' | 'reload' | null >( null );
	const [ uploads, setUploads ] = useState( 0 );
	/** Counts failed checks, to move focus once the messages are on screen. */
	const [ refused, setRefused ] = useState( 0 );

	const id = saved?.id ?? 0;
	const base = saved ? toForm( saved ) : blankForm();
	const changed = changedKeys( form, base );
	const variants = useVariants( id, saved?.type === 'variable' && form.type === 'variable' );
	const dirty = changed.length > 0 || variants.dirty;
	const { allowNext } = useUnsavedGuard( dirty || uploads > 0 );

	const newer = !! live && !! saved && live !== saved && ( live.dateModified ?? '' ) >= ( saved.dateModified ?? '' );
	const harmless = newer && ( changed.length === 0 || sameFields( live, saved ) );
	const conflict = newer && ! harmless;

	const adopt = ( fresh: ProductDetail, sent: FieldKey[] = [] ) => {
		setForm( ( now ) => rebase( now, base, toForm( fresh ), sent ) );
		setSaved( fresh );
	};
	useEffect( () => {
		if ( harmless && live && ! working ) {
			adopt( live );
		}
	}, [ live, harmless, working ] );

	const set: SetField = ( key, value ) => {
		setForm( ( now ) => ( { ...now, [ key ]: typeof value === 'function' ? value( now[ key ] ) : value } ) );
		setErrors( ( now ) => ( { ...now, [ key ]: undefined, ...( key === 'attributes' ? { attributeRows: undefined } : {} ) } ) );
	};

	const keep = async ( fresh: ProductDetail ) => {
		// A read that started before this write would bring the old copy back.
		await client.cancelQueries( { queryKey: productKey( fresh.id ) } );
		client.setQueryData( productKey( fresh.id ), fresh );
		replaceCachedRow( client, fresh.row );
	};

	/** Send these fields. Null when the product was changed elsewhere; the banner then explains it. */
	const put = async ( values: ProductForm, keys: FieldKey[] ): Promise< ProductDetail | null > => {
		if ( ! saved ) {
			return null;
		}
		let expected = saved;
		for ( let attempt = 0; ; attempt++ ) {
			try {
				const fresh = await apiPut< ProductDetail >( `/products/${ id }`, {
					...toSave( values, keys ),
					expectedModified: expected.dateModified,
				} );
				await keep( fresh );
				adopt( fresh, keys );
				return fresh;
			} catch ( error ) {
				if ( ! isConflict( error ) ) {
					throw error;
				}
				const current = ( error.current as ProductDetail | undefined ) ?? ( await apiGet< ProductDetail >( `/products/${ id }` ) );
				// Only stock or a variant moved: nothing typed here is at risk.
				if ( attempt === 0 && sameFields( current, saved ) ) {
					expected = current;
					continue;
				}
				client.setQueryData( productKey( id ), current );
				return null;
			}
		}
	};

	const refuse = ( found: FormErrors ) => {
		setErrors( found );
		setMessage( __( 'Some fields need attention.', 'counterdesk-for-woocommerce' ) );
		setRefused( ( now ) => now + 1 );
	};

	const fail = ( error: unknown ) => {
		// The API has no field names in its errors, and a duplicate SKU is the one only it can find.
		if ( error instanceof ApiError && error.status === 400 && changed.includes( 'sku' ) && /\bSKU\b/i.test( error.message ) ) {
			refuse( { sku: error.message } );
			return;
		}
		setMessage( ( error as Error ).message );
	};

	const run = async ( kind: 'save' | 'generate', work: () => Promise< void > ) => {
		if ( running.current ) {
			return;
		}
		running.current = true;
		setWorking( kind );
		setMessage( '' );
		setErrors( {} );
		try {
			await work();
		} catch ( error ) {
			fail( error );
		} finally {
			running.current = false;
			setWorking( null );
			refreshCatalog( client );
		}
	};

	const create = async ( values: ProductForm, keys: FieldKey[] ) => {
		let fresh: ProductDetail;
		try {
			fresh = await apiPost< ProductDetail >( '/products', toSave( values, [ ...new Set< FieldKey >( [ 'name', 'type', 'status', ...keys ] ) ] ) );
		} catch ( error ) {
			if ( isUnsure( error ) ) {
				throw new Error(
					`${ ( error as Error ).message } ${ __( 'The product may have been created: check the product list before trying again.', 'counterdesk-for-woocommerce' ) }`
				);
			}
			throw error;
		}
		client.setQueryData( productKey( fresh.id ), fresh );
		toast.show( __( 'Product created.', 'counterdesk-for-woocommerce' ), { tone: 'success' } );
		allowNext();
		navigate( `/products/${ fresh.id }`, { replace: true } );
	};

	const save = ( override: Partial< ProductForm > = {} ) => {
		const values = { ...form, ...override };
		const keys = changedKeys( values, base );
		if ( running.current || uploads > 0 || conflict ) {
			return;
		}
		const found = validate( values, keys, ! saved );
		const rowsFine = variants.check();
		if ( Object.keys( found ).length || ! rowsFine ) {
			refuse( found );
			return;
		}
		setForm( values );
		void run( 'save', async () => {
			if ( ! saved ) {
				await create( values, keys );
				return;
			}
			if ( keys.length && ! ( await put( values, keys ) ) ) {
				return;
			}
			if ( variants.dirty && values.type === 'variable' && ( await variants.save() ) > 0 ) {
				setMessage( __( 'Some variants were not saved. The reason is shown next to each one.', 'counterdesk-for-woocommerce' ) );
				return;
			}
			toast.show( __( 'Product saved.', 'counterdesk-for-woocommerce' ), { tone: 'success' } );
		} );
	};

	/** Saves only the attributes, then asks for the missing combinations. */
	const generate = () => {
		if ( ! saved || running.current || conflict ) {
			return;
		}
		const rows = attributeErrors( form.attributes );
		if ( Object.keys( rows ).length ) {
			refuse( { attributeRows: rows } );
			return;
		}
		void run( 'generate', async () => {
			const keys = changed.filter( ( key ) => key === 'type' || key === 'attributes' );
			if ( keys.length && ! ( await put( form, keys ) ) ) {
				return;
			}
			const before = variants.rows.length;
			await apiPost< ProductVariation[] >( `/products/${ id }/variations/generate`, {} );
			const { data, error } = await variants.query.refetch();
			if ( error ) {
				throw error;
			}
			toast.show(
				( data?.length ?? 0 ) > before
					? __( 'Variants created. Set their prices next.', 'counterdesk-for-woocommerce' )
					: __( 'Every combination already has a variant.', 'counterdesk-for-woocommerce' ),
				{ tone: 'success' }
			);
		} );
	};

	const discard = () => {
		setForm( base );
		setErrors( {} );
		setMessage( '' );
		variants.discard();
	};

	/** Drops what was typed, on request, and shows the newest copy. */
	const reload = async () => {
		setWorking( 'reload' );
		try {
			const fresh = await apiGet< ProductDetail >( `/products/${ id }` );
			await keep( fresh );
			setSaved( fresh );
			setForm( toForm( fresh ) );
			setErrors( {} );
			setMessage( '' );
			variants.discard();
			refreshCatalog( client );
		} catch ( error ) {
			setMessage( ( error as Error ).message );
		} finally {
			setWorking( null );
		}
	};

	return {
		saved,
		form,
		set,
		errors,
		message,
		working,
		dirty,
		conflict,
		refused,
		variants,
		uploading: uploads > 0,
		onUploading: ( change: 1 | -1 ) => setUploads( ( now ) => now + change ),
		save,
		generate,
		discard,
		reload,
		allowNext,
	};
}

export type ProductEditor = ReturnType< typeof useProductEditor >;
