/** Inputs the shared kit does not have. */
import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { __ } from '@wordpress/i18n';
import { Button, SelectField } from '../ui';

export function Check( { label, hint, checked, onChange }: { label: ReactNode; hint?: ReactNode; checked: boolean; onChange: ( checked: boolean ) => void } ) {
	const id = useId();
	return (
		<div className="sa-product-check">
			<input id={ id } type="checkbox" checked={ checked } aria-describedby={ hint ? `${ id }-hint` : undefined } onChange={ ( event ) => onChange( event.target.checked ) } />
			<div>
				<label htmlFor={ id }>{ label }</label>
				{ hint && (
					<p id={ `${ id }-hint` } className="sa-product-hint">
						{ hint }
					</p>
				) }
			</div>
		</div>
	);
}

/** HTML source with a preview. The frame is sandboxed, so scripts in the text never run. */
export function HtmlField( { label, value, rows, warning, onChange }: { label: string; warning?: string; value: string; rows: number; onChange: ( value: string ) => void } ) {
	const id = useId();
	const [ preview, setPreview ] = useState( false );
	return (
		<div className="sa-field">
			<div className="sa-product-labelrow">
				<label htmlFor={ id } className="sa-field__label">
					{ label }
				</label>
				<Button size="sm" variant="ghost" aria-pressed={ preview } aria-label={ `${ __( 'Preview', 'counterdesk-for-woocommerce' ) }: ${ label }` } onClick={ () => setPreview( ! preview ) }>
					{ __( 'Preview', 'counterdesk-for-woocommerce' ) }
				</Button>
			</div>
			{ warning && <p className="sa-field__hint">{ warning }</p> }
			<textarea
				id={ id }
				className="sa-input sa-product-textarea"
				rows={ rows }
				value={ value }
				hidden={ preview }
				aria-describedby={ `${ id }-hint` }
				onChange={ ( event ) => onChange( event.target.value ) }
			/>
			{ preview && (
				<iframe
					className="sa-product-preview"
					title={ `${ __( 'Preview', 'counterdesk-for-woocommerce' ) }: ${ label }` }
					sandbox=""
					referrerPolicy="no-referrer"
					srcDoc={ `<!doctype html><meta charset="utf-8"><style>body{font:14px/1.5 system-ui,sans-serif;margin:12px;overflow-wrap:anywhere}img{max-width:100%;height:auto}</style>${ value }` }
				/>
			) }
			<p id={ `${ id }-hint` } className="sa-product-hint">
				{ __( 'HTML is allowed. Your theme decides the final look.', 'counterdesk-for-woocommerce' ) }
			</p>
		</div>
	);
}

interface ChipsProps {
	label: string;
	values: string[];
	suggestions?: string[];
	error?: string;
	hint?: string;
	onChange: ( values: string[] ) => void;
}

const same = ( a: string, b: string ) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

/** A list of short texts. Enter, a comma or leaving the field adds what was typed. */
export function ChipInput( { label, values, suggestions = [], error, hint, onChange }: ChipsProps ) {
	const id = useId();
	const [ text, setText ] = useState( '' );

	const add = ( typed: string ) => {
		const next = [ ...values ];
		// WooCommerce separates options with "|", so one can never contain it.
		typed.split( /[,|\n]/ ).forEach( ( part ) => {
			const value = part.trim();
			const known = suggestions.find( ( item ) => same( item, value ) ) ?? value;
			if ( value && ! next.some( ( item ) => same( item, known ) ) ) {
				next.push( known );
			}
		} );
		setText( '' );
		if ( next.length !== values.length ) {
			onChange( next );
		}
	};

	return (
		<div className="sa-field">
			<label htmlFor={ id } className="sa-field__label">
				{ label }
			</label>
			{ values.length > 0 && (
				<ul className="sa-product-chips">
					{ values.map( ( value ) => (
						<li key={ value }>
							<span>{ value }</span>
							<button
								type="button"
								aria-label={ `${ __( 'Remove', 'counterdesk-for-woocommerce' ) }: ${ value }` }
								onClick={ ( event ) => {
									event.currentTarget.closest( '.sa-field' )?.querySelector( 'input' )?.focus();
									onChange( values.filter( ( item ) => item !== value ) );
								} }
							>
								<span aria-hidden="true">×</span>
							</button>
						</li>
					) ) }
				</ul>
			) }
			<input
				id={ id }
				className="sa-input"
				value={ text }
				list={ suggestions.length ? `${ id }-list` : undefined }
				autoComplete="off"
				aria-invalid={ error ? true : undefined }
				aria-describedby={ `${ id }-hint${ error ? ` ${ id }-error` : '' }` }
				onChange={ ( event ) => ( /[,|]/.test( event.target.value ) ? add( event.target.value ) : setText( event.target.value ) ) }
				onKeyDown={ ( event ) => {
					if ( event.key === 'Enter' && ! event.nativeEvent.isComposing ) {
						event.preventDefault();
						add( text );
					} else if ( event.key === 'Backspace' && ! text && values.length ) {
						onChange( values.slice( 0, -1 ) );
					}
				} }
				onBlur={ () => text.trim() && add( text ) }
			/>
			{ suggestions.length > 0 && (
				<datalist id={ `${ id }-list` }>
					{ suggestions
						.filter( ( item ) => ! values.includes( item ) )
						.map( ( item ) => (
							<option key={ item } value={ item } />
						) ) }
				</datalist>
			) }
			<p id={ `${ id }-hint` } className="sa-product-hint">
				{ hint ?? __( 'Press Enter or type a comma to add.', 'counterdesk-for-woocommerce' ) }
			</p>
			{ error && (
				<p id={ `${ id }-error` } className="sa-field__error" role="alert">
					{ error }
				</p>
			) }
		</div>
	);
}

/** A select whose current value always shows, even when the store no longer offers it. */
export function ChoiceField< V extends string >( props: { label: string; value: V; options: { value: V; label: string }[]; onChange: ( value: V ) => void } ) {
	const { label, value, options, onChange } = props;
	const all = options.some( ( option ) => option.value === value ) ? options : [ ...options, { value, label: value } ];
	return <SelectField label={ label } value={ value } options={ all } onChange={ ( event ) => onChange( event.target.value as V ) } />;
}
