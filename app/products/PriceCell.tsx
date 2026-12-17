import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { __, sprintf } from '@wordpress/i18n';
import { useQueryClient } from '@tanstack/react-query';
import type { ProductRow, ProductUpdate } from '../../contracts/types';
import { Banner, Button, TextField, useToast } from '../ui';
import { ApiError, apiPost } from '../lib/api';
import { currencySign, money } from '../lib/format';
import { comparePrices, normalisePrice } from './price';
import { refreshCatalog, replaceCachedRow } from './shared';

export function PriceText( { row }: { row: ProductRow } ) {
	if ( ! row.price ) {
		return <>{ '—' }</>;
	}
	const onSale = !! row.salePrice && !! row.regularPrice && comparePrices( row.price, row.salePrice ) === 0;
	return onSale ? (
		<>
			<del style={ { opacity: 0.7 } }>{ money( row.regularPrice ) }</del> { money( row.salePrice ) }
		</>
	) : (
		<>{ money( row.price ) }</>
	);
}

function PriceEditor( { row, onClose }: { row: ProductRow; onClose: () => void } ) {
	const client = useQueryClient();
	const toast = useToast();
	const form = useRef< HTMLFormElement >( null );
	const busy = useRef( false );
	// The record as it was when the editor opened: background refetches must not hide a conflict.
	const [ base, setBase ] = useState( row );
	const [ regular, setRegular ] = useState( row.regularPrice );
	const [ sale, setSale ] = useState( row.salePrice );
	const [ errors, setErrors ] = useState< { regular?: string; sale?: string } >( {} );
	const [ conflict, setConflict ] = useState< { fresh: ProductRow | null } | null >( null );
	const [ saving, setSaving ] = useState( false );

	useEffect( () => {
		const input = form.current?.querySelector( 'input' );
		input?.focus();
		input?.select();
	}, [] );

	const save = async ( event: FormEvent ) => {
		event.preventDefault();
		if ( busy.current || conflict ) {
			return;
		}
		const invalid = __( 'Enter a price such as 12.50, without thousands separators.', 'counterdesk-for-woocommerce' );
		const regularChanged = regular.trim() !== base.regularPrice;
		const saleChanged = sale.trim() !== base.salePrice;
		const nextRegular = regularChanged ? normalisePrice( regular ) : base.regularPrice;
		const nextSale = saleChanged && sale.trim() ? normalisePrice( sale ) : sale.trim();
		const found: typeof errors = {};
		if ( nextRegular === null ) {
			found.regular = regular.trim() ? invalid : __( 'Enter a regular price.', 'counterdesk-for-woocommerce' );
		}
		if ( nextSale === null ) {
			found.sale = invalid;
		} else if ( nextSale && nextRegular === '' ) {
			found.regular = __( 'Enter a regular price.', 'counterdesk-for-woocommerce' );
		} else if ( nextSale && nextRegular && comparePrices( nextSale, nextRegular ) >= 0 ) {
			found.sale = __( 'The sale price must be lower than the regular price.', 'counterdesk-for-woocommerce' );
		}
		setErrors( found );
		if ( nextRegular === null || nextSale === null || found.regular || found.sale ) {
			return;
		}
		if ( ! regularChanged && ! saleChanged ) {
			onClose();
			return;
		}
		const body: ProductUpdate = { expectedModified: base.dateModified };
		if ( regularChanged ) {
			body.regularPrice = nextRegular;
		}
		if ( saleChanged ) {
			body.salePrice = nextSale;
		}
		busy.current = true;
		setSaving( true );
		try {
			const fresh = await apiPost< ProductRow >( `/products/${ row.id }`, body );
			replaceCachedRow( client, fresh );
			refreshCatalog( client );
			toast.show( __( 'Price saved.', 'counterdesk-for-woocommerce' ), { tone: 'success' } );
			onClose();
		} catch ( error ) {
			if ( error instanceof ApiError && error.status === 409 ) {
				setConflict( { fresh: ( error.current as ProductRow | undefined ) ?? null } );
			} else {
				toast.show( ( error as Error ).message, { tone: 'error' } );
			}
		} finally {
			busy.current = false;
			setSaving( false );
		}
	};

	/** Take the live record as the new base. Fields the user changed keep their text; the others update. */
	const reload = () => {
		const fresh = conflict?.fresh ?? row;
		if ( regular.trim() === base.regularPrice ) {
			setRegular( fresh.regularPrice );
		}
		if ( sale.trim() === base.salePrice ) {
			setSale( fresh.salePrice );
		}
		setBase( fresh );
		setConflict( null );
		if ( conflict?.fresh ) {
			replaceCachedRow( client, fresh );
		}
		refreshCatalog( client );
		form.current?.querySelector( 'input' )?.focus();
	};

	return (
		<form
			ref={ form }
			noValidate
			onSubmit={ save }
			onKeyDown={ ( event ) => {
				if ( event.key === 'Escape' && ! busy.current ) {
					event.stopPropagation();
					onClose();
				}
			} }
			/* translators: %s: product name. */
			aria-label={ sprintf( __( 'Edit price of %s', 'counterdesk-for-woocommerce' ), row.name ) }
			style={ { display: 'grid', gap: 8, minInlineSize: 200, textAlign: 'start' } }
		>
			{ conflict && (
				<Banner
					tone="warning"
					actions={
						<Button type="button" size="sm" onClick={ reload }>
							{ __( 'Reload', 'counterdesk-for-woocommerce' ) }
						</Button>
					}
				>
					{ __( 'Changed by someone else since you opened it.', 'counterdesk-for-woocommerce' ) }
					{ conflict.fresh && (
						<>
							{ ' ' }
							{ __( 'Current price:', 'counterdesk-for-woocommerce' ) } <PriceText row={ conflict.fresh } />
						</>
					) }
				</Banner>
			) }
			<TextField
				prefix={ currencySign() }
				label={ __( 'Regular price', 'counterdesk-for-woocommerce' ) }
				inputMode="decimal"
				autoComplete="off"
				value={ regular }
				error={ errors.regular }
				readOnly={ saving }
				onChange={ ( event ) => setRegular( event.target.value ) }
			/>
			<TextField
				prefix={ currencySign() }
				label={ __( 'Sale price', 'counterdesk-for-woocommerce' ) }
				inputMode="decimal"
				autoComplete="off"
				value={ sale }
				error={ errors.sale }
				readOnly={ saving }
				onChange={ ( event ) => setSale( event.target.value ) }
			/>
			<div style={ { display: 'flex', gap: 8 } }>
				<Button type="submit" size="sm" variant="primary" loading={ saving } aria-disabled={ !! conflict || undefined }>
					{ __( 'Save', 'counterdesk-for-woocommerce' ) }
				</Button>
				<Button type="button" size="sm" variant="ghost" disabled={ saving } onClick={ onClose }>
					{ __( 'Cancel', 'counterdesk-for-woocommerce' ) }
				</Button>
			</div>
		</form>
	);
}

export function PriceCell( { row }: { row: ProductRow } ) {
	const [ open, setOpen ] = useState( false );
	const wrapper = useRef< HTMLDivElement >( null );
	const returnFocus = useRef( false );

	useEffect( () => {
		if ( ! open && returnFocus.current ) {
			returnFocus.current = false;
			wrapper.current?.querySelector( 'button' )?.focus();
		}
	}, [ open ] );

	if ( ! row.priceEditable ) {
		return <PriceText row={ row } />;
	}
	return (
		<div ref={ wrapper }>
			{ open ? (
				<PriceEditor
					row={ row }
					onClose={ () => {
						returnFocus.current = true;
						setOpen( false );
					} }
				/>
			) : (
				<Button
					type="button"
					size="sm"
					variant="ghost"
					title={ __( 'Edit price', 'counterdesk-for-woocommerce' ) }
					aria-label={ sprintf(
						/* translators: 1: product name, 2: current price. */
						__( 'Edit price of %1$s, now %2$s', 'counterdesk-for-woocommerce' ),
						row.name,
						row.price ? money( row.price ) : __( 'not set', 'counterdesk-for-woocommerce' )
					) }
					onClick={ () => setOpen( true ) }
				>
					<PriceText row={ row } />
				</Button>
			) }
		</div>
	);
}
