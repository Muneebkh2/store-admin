import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { __, sprintf } from '@wordpress/i18n';
import { useQueryClient } from '@tanstack/react-query';
import type { ProductRow, StockAdjustRequest, StockAdjustResult } from '../../contracts/types';
import { Button, SelectField, TextField, useToast } from '../ui';
import { ApiError, apiPost } from '../lib/api';
import { refreshCatalog, replaceCachedRow } from '../products/shared';
import { reasonOptions } from './reasons';

/** Typed change to an integer; 0 when blank, null when invalid. */
function parseDelta( text: string ): number | null {
	const value = text.trim();
	if ( ! value ) {
		return 0;
	}
	return /^[+-]?\d{1,7}$/.test( value ) ? parseInt( value, 10 ) : null;
}

export function AdjustControl( { row }: { row: ProductRow } ) {
	const client = useQueryClient();
	const toast = useToast();
	const busy = useRef( false );
	const form = useRef< HTMLFormElement >( null );
	const [ text, setText ] = useState( '' );
	const [ reason, setReason ] = useState( '' );
	const [ saving, setSaving ] = useState( false );
	const delta = parseDelta( text );
	const quantity = row.stockQuantity ?? 0;

	const step = ( by: number ) => {
		const next = ( delta ?? 0 ) + by;
		setText( next === 0 ? '' : String( next ) );
	};

	const save = async ( event: FormEvent ) => {
		event.preventDefault();
		if ( busy.current || ! delta ) {
			return;
		}
		busy.current = true;
		setSaving( true );
		try {
			const body: StockAdjustRequest = { delta, ...( reason ? { reason } : {} ) };
			const { product, entry } = await apiPost< StockAdjustResult >( `/inventory/${ row.id }/adjust`, body );
			replaceCachedRow( client, { ...product, stockQuantity: entry.quantityAfter } );
			// The Save button disappears with the change, so keep keyboard focus in this row.
			if ( form.current?.contains( document.activeElement ) ) {
				form.current.querySelector( 'input' )?.focus();
			}
			setText( '' );
			setReason( '' );
			toast.show(
				/* translators: 1: product name, 2: stock quantity. */
				sprintf( __( '%1$s: stock is now %2$d.', 'counterdesk-for-woocommerce' ), row.name, entry.quantityAfter ),
				{ tone: 'success' }
			);
		} catch ( error ) {
			// No clear answer from the server: the change may have been applied, and sending it twice would count twice.
			const unsure = ! ( error instanceof ApiError ) || error.status === 0 || error.status >= 500;
			toast.show(
				unsure
					? sprintf(
							/* translators: %s: error message. */
							__( '%s The change may have been saved: check the quantity before trying again.', 'counterdesk-for-woocommerce' ),
							( error as Error ).message
					  )
					: ( error as Error ).message,
				{ tone: 'error' }
			);
		} finally {
			refreshCatalog( client );
			busy.current = false;
			setSaving( false );
		}
	};

	return (
		<form
			ref={ form }
			noValidate
			onSubmit={ save }
			onKeyDown={ ( event ) => {
				if ( event.key === 'Escape' && ! busy.current ) {
					setText( '' );
				}
			} }
			/* translators: %s: product name. */
			aria-label={ sprintf( __( 'Adjust stock of %s', 'counterdesk-for-woocommerce' ), row.name ) }
			style={ { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 } }
		>
			<Button type="button" size="sm" disabled={ saving } aria-label={ __( 'Decrease by one', 'counterdesk-for-woocommerce' ) } onClick={ () => step( -1 ) }>
				−
			</Button>
			<div style={ { inlineSize: 80 } }>
				<TextField
					label={ __( 'Change in quantity', 'counterdesk-for-woocommerce' ) }
					hideLabel
					inputMode="numeric"
					autoComplete="off"
					placeholder="0"
					value={ text }
					readOnly={ saving }
					error={ delta === null && text.trim().length > 1 ? __( 'Whole numbers only', 'counterdesk-for-woocommerce' ) : undefined }
					onChange={ ( event ) => setText( event.target.value ) }
				/>
			</div>
			<Button type="button" size="sm" disabled={ saving } aria-label={ __( 'Increase by one', 'counterdesk-for-woocommerce' ) } onClick={ () => step( 1 ) }>
				+
			</Button>
			<span aria-live="polite" style={ { fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' } }>
				{ delta ? `${ quantity } → ${ quantity + delta }` : '' }
			</span>
			{ !! delta && (
				<>
					<SelectField
						label={ __( 'Reason', 'counterdesk-for-woocommerce' ) }
						hideLabel
						value={ reason }
						disabled={ saving }
						options={ [ { value: '', label: __( 'Reason (optional)', 'counterdesk-for-woocommerce' ) }, ...reasonOptions() ] }
						onChange={ ( event ) => setReason( event.target.value ) }
					/>
					<Button type="submit" size="sm" variant="primary" loading={ saving }>
						{ __( 'Save', 'counterdesk-for-woocommerce' ) }
					</Button>
				</>
			) }
		</form>
	);
}
