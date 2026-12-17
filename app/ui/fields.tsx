import { forwardRef, useEffect, useId, useRef, useState } from 'react';
import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';

interface FieldProps {
	id: string;
	label: ReactNode;
	hideLabel?: boolean;
	error?: ReactNode;
	children: ReactNode;
}

function Field( { id, label, hideLabel, error, children }: FieldProps ) {
	return (
		<div className="sa-field">
			<label htmlFor={ id } className={ hideLabel ? 'sa-sr-only' : 'sa-field__label' }>
				{ label }
			</label>
			{ children }
			{ error && (
				<p id={ `${ id }-error` } className="sa-field__error" role="alert">
					{ error }
				</p>
			) }
		</div>
	);
}

const describedBy = ( own: string | undefined, error: ReactNode, id: string ) =>
	[ own, error ? `${ id }-error` : '' ].filter( Boolean ).join( ' ' ) || undefined;

export interface TextFieldProps extends InputHTMLAttributes< HTMLInputElement > {
	label: ReactNode;
	hideLabel?: boolean;
	error?: ReactNode;
	/** Shown inside the field, such as a currency sign. The label has to make sense without it. */
	prefix?: string;
}

export const TextField = forwardRef< HTMLInputElement, TextFieldProps >( function TextField(
	{ label, hideLabel, error, id, prefix, className = '', type = 'text', ...rest },
	ref
) {
	const autoId = useId();
	const fieldId = id ?? autoId;
	const input = (
			<input
				{ ...rest }
				ref={ ref }
				id={ fieldId }
				type={ type }
				className={ `sa-input ${ className }` }
				aria-invalid={ error ? true : rest[ 'aria-invalid' ] }
				aria-describedby={ describedBy( rest[ 'aria-describedby' ], error, fieldId ) }
			/>
	);
	return (
		<Field id={ fieldId } label={ label } hideLabel={ hideLabel } error={ error }>
			{ prefix ? (
				<div className="sa-affix">
					<span className="sa-affix__text" aria-hidden="true">
						{ prefix }
					</span>
					{ input }
				</div>
			) : (
				input
			) }
		</Field>
	);
} );

export interface SelectFieldProps extends SelectHTMLAttributes< HTMLSelectElement > {
	label: ReactNode;
	hideLabel?: boolean;
	options: { value: string | number; label: string }[];
}

export const SelectField = forwardRef< HTMLSelectElement, SelectFieldProps >( function SelectField(
	{ label, hideLabel, options, id, className = '', ...rest },
	ref
) {
	const autoId = useId();
	const fieldId = id ?? autoId;
	return (
		<Field id={ fieldId } label={ label } hideLabel={ hideLabel }>
			<select { ...rest } ref={ ref } id={ fieldId } className={ `sa-select ${ className }` }>
				{ options.map( ( option ) => (
					<option key={ option.value } value={ option.value }>
						{ option.label }
					</option>
				) ) }
			</select>
		</Field>
	);
} );

export interface SearchFieldProps {
	value: string;
	onChange: ( value: string ) => void;
	placeholder: string;
}

export function SearchField( { value, onChange, placeholder }: SearchFieldProps ) {
	const [ draft, setDraft ] = useState( value );
	const emitted = useRef( value );
	const callback = useRef( onChange );
	callback.current = onChange;

	// Follow outside changes (for example "Clear filters") without undoing what is being typed.
	useEffect( () => {
		if ( value !== emitted.current ) {
			emitted.current = value;
			setDraft( value );
		}
	}, [ value ] );

	useEffect( () => {
		if ( draft === emitted.current ) {
			return;
		}
		const timer = window.setTimeout( () => {
			emitted.current = draft;
			callback.current( draft );
		}, 300 );
		return () => window.clearTimeout( timer );
	}, [ draft ] );

	return (
		<div className="sa-search">
			<svg className="sa-search__icon" viewBox="0 0 20 20" aria-hidden="true">
				<circle cx="9" cy="9" r="5.25" />
				<path d="m13 13 3.5 3.5" />
			</svg>
			<input
				type="search"
				className="sa-input sa-search__input"
				value={ draft }
				placeholder={ placeholder }
				aria-label={ placeholder }
				autoComplete="off"
				onChange={ ( event ) => setDraft( event.target.value ) }
			/>
		</div>
	);
}
