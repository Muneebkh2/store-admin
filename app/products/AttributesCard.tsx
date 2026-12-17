import { useState } from 'react';
import { __, sprintf } from '@wordpress/i18n';
import type { ProductAttribute } from '../../contracts/types';
import { boot } from '../lib/format';
import { Button, Card, SelectField, TextField } from '../ui';
import type { CardProps } from './form';
import { Check, ChipInput } from './inputs';

export function AttributesCard( { form, set, errors }: CardProps ) {
	const [ choice, setChoice ] = useState( '' );
	const globals = boot().globalAttributes;
	const unused = globals.filter( ( item ) => ! form.attributes.some( ( attribute ) => attribute.taxonomy === item.taxonomy ) );
	const picked = unused.find( ( item ) => item.taxonomy === choice );
	const variable = form.type === 'variable';

	const patch = ( index: number, change: Partial< ProductAttribute > ) =>
		set( 'attributes', ( now ) => now.map( ( item, position ) => ( position === index ? { ...item, ...change } : item ) ) );

	const add = () => {
		set( 'attributes', ( now ) => [
			...now,
			{ taxonomy: picked?.taxonomy ?? '', name: picked?.name ?? '', options: [], visible: true, variation: variable },
		] );
		setChoice( '' );
	};

	return (
		<Card title={ __( 'Attributes', 'counterdesk-for-woocommerce' ) }>
			<div className="sa-product-stack">
				<p className="sa-product-hint">
					{ variable
						? __( 'For example Size with Small, Medium and Large. Variants are made from the attributes you mark for it.', 'counterdesk-for-woocommerce' )
						: __( 'Facts about the product, such as Material. To sell sizes or colours, choose the product type with variants.', 'counterdesk-for-woocommerce' ) }
				</p>
				{ form.attributes.map( ( attribute, index ) => {
					const global = globals.find( ( item ) => item.taxonomy === attribute.taxonomy );
					const error = errors.attributeRows?.[ index ];
					const nameMissing = ! attribute.taxonomy && ( ! attribute.name.trim() || ( !! error && attribute.options.length > 0 ) );
					const name = attribute.name || __( 'New attribute', 'counterdesk-for-woocommerce' );
					const missing = global?.options.filter( ( option ) => ! attribute.options.includes( option ) ) ?? [];
					return (
						<div key={ index } className="sa-product-attribute" role="group" aria-label={ name }>
							<div className="sa-product-labelrow">
								{ attribute.taxonomy ? (
									<h3>{ name }</h3>
								) : (
									<TextField
										label={ __( 'Attribute name', 'counterdesk-for-woocommerce' ) }
										autoComplete="off"
										value={ attribute.name }
										error={ nameMissing ? error : undefined }
										onChange={ ( event ) => patch( index, { name: event.target.value } ) }
									/>
								) }
								<Button
									size="sm"
									variant="ghost"
									aria-label={ `${ __( 'Remove attribute', 'counterdesk-for-woocommerce' ) }: ${ name }` }
									onClick={ () => set( 'attributes', ( now ) => now.filter( ( _, position ) => position !== index ) ) }
								>
									{ __( 'Remove', 'counterdesk-for-woocommerce' ) }
								</Button>
							</div>
							<ChipInput
								/* translators: %s: attribute name, such as Size. */
								label={ sprintf( __( 'Options for %s', 'counterdesk-for-woocommerce' ), name ) }
								values={ attribute.options }
								suggestions={ global?.options }
								error={ nameMissing ? undefined : error }
								onChange={ ( options ) => patch( index, { options } ) }
							/>
							{ missing.length > 0 && (
								<div>
									<Button size="sm" aria-label={ `${ __( 'Add all options', 'counterdesk-for-woocommerce' ) }: ${ name }` } onClick={ () => patch( index, { options: [ ...attribute.options, ...missing ] } ) }>
										{ __( 'Add all options', 'counterdesk-for-woocommerce' ) }
									</Button>
								</div>
							) }
							<div className="sa-product-inline">
								{ variable && <Check label={ __( 'Use for variants', 'counterdesk-for-woocommerce' ) } checked={ attribute.variation } onChange={ ( variation ) => patch( index, { variation } ) } /> }
								<Check label={ __( 'Show on the product page', 'counterdesk-for-woocommerce' ) } checked={ attribute.visible } onChange={ ( visible ) => patch( index, { visible } ) } />
							</div>
						</div>
					);
				} ) }
				<div className="sa-product-addrow">
					<SelectField
						label={ __( 'New attribute', 'counterdesk-for-woocommerce' ) }
						value={ picked ? choice : '' }
						options={ [ { value: '', label: __( 'Only for this product', 'counterdesk-for-woocommerce' ) }, ...unused.map( ( item ) => ( { value: item.taxonomy, label: item.name } ) ) ] }
						onChange={ ( event ) => setChoice( event.target.value ) }
					/>
					<Button onClick={ add }>{ __( 'Add attribute', 'counterdesk-for-woocommerce' ) }</Button>
				</div>
			</div>
		</Card>
	);
}
