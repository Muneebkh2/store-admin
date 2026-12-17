import { __, sprintf } from '@wordpress/i18n';
import { boot, currencySign } from '../lib/format';
import { AdjustControl } from '../inventory/AdjustControl';
import { Card, StockBadge, TextField } from '../ui';
import type { CardProps } from './form';
import { Check, ChoiceField, HtmlField } from './inputs';

export const stockOptions = () => [
	{ value: 'instock' as const, label: __( 'In stock', 'counterdesk-for-woocommerce' ) },
	{ value: 'outofstock' as const, label: __( 'Out of stock', 'counterdesk-for-woocommerce' ) },
	{ value: 'onbackorder' as const, label: __( 'On backorder', 'counterdesk-for-woocommerce' ) },
];

export function GeneralCard( { form, set, errors, restricted = [] }: CardProps & { restricted?: string[] } ) {
	const warning = __( 'This text contains something you are not allowed to save, such as an embedded video. If you change the text, that part is removed.', 'counterdesk-for-woocommerce' );
	return (
		<Card title={ __( 'Name and description', 'counterdesk-for-woocommerce' ) }>
			<div className="sa-product-stack">
				<TextField label={ __( 'Name', 'counterdesk-for-woocommerce' ) } value={ form.name } error={ errors.name } autoComplete="off" required onChange={ ( event ) => set( 'name', event.target.value ) } />
				<HtmlField label={ __( 'Description', 'counterdesk-for-woocommerce' ) } rows={ 8 } warning={ restricted.includes( 'description' ) ? warning : undefined } value={ form.description } onChange={ ( value ) => set( 'description', value ) } />
				<HtmlField label={ __( 'Short description', 'counterdesk-for-woocommerce' ) } rows={ 3 } warning={ restricted.includes( 'shortDescription' ) ? warning : undefined } value={ form.shortDescription } onChange={ ( value ) => set( 'shortDescription', value ) } />
			</div>
		</Card>
	);
}

export function PricingCard( { form, set, errors }: CardProps ) {
	const { currency, taxesEnabled, taxClasses } = boot();
	const simple = form.type === 'simple';
	const classes = taxClasses.map( ( { slug, name } ) => ( { value: slug, label: name } ) );
	if ( ! classes.some( ( { value } ) => value === '' ) ) {
		classes.unshift( { value: '', label: __( 'Standard', 'counterdesk-for-woocommerce' ) } );
	}
	return (
		<Card title={ __( 'Pricing', 'counterdesk-for-woocommerce' ) }>
			<div className="sa-product-stack">
				{ simple ? (
					<div className="sa-product-pair">
						<TextField
							/* translators: %s: currency code. */
							prefix={ currencySign() }
							label={ sprintf( __( 'Regular price (%s)', 'counterdesk-for-woocommerce' ), currency ) }
							inputMode="decimal"
							autoComplete="off"
							value={ form.regularPrice }
							error={ errors.regularPrice }
							onChange={ ( event ) => set( 'regularPrice', event.target.value ) }
						/>
						<TextField
							/* translators: %s: currency code. */
							prefix={ currencySign() }
							label={ sprintf( __( 'Sale price (%s)', 'counterdesk-for-woocommerce' ), currency ) }
							inputMode="decimal"
							autoComplete="off"
							value={ form.salePrice }
							error={ errors.salePrice }
							onChange={ ( event ) => set( 'salePrice', event.target.value ) }
						/>
						<TextField label={ __( 'Sale starts', 'counterdesk-for-woocommerce' ) } type="date" value={ form.saleFrom } error={ errors.saleFrom } onChange={ ( event ) => set( 'saleFrom', event.target.value ) } />
						<TextField label={ __( 'Sale ends', 'counterdesk-for-woocommerce' ) } type="date" value={ form.saleTo } error={ errors.saleTo } onChange={ ( event ) => set( 'saleTo', event.target.value ) } />
					</div>
				) : (
					<p className="sa-product-hint">{ __( 'Each variant has its own price. Set them under Variants.', 'counterdesk-for-woocommerce' ) }</p>
				) }
				{ taxesEnabled && (
					<div className="sa-product-pair">
						<ChoiceField
							label={ __( 'Tax status', 'counterdesk-for-woocommerce' ) }
							value={ form.taxStatus }
							options={ [
								{ value: 'taxable', label: __( 'Taxable', 'counterdesk-for-woocommerce' ) },
								{ value: 'shipping', label: __( 'Shipping only', 'counterdesk-for-woocommerce' ) },
								{ value: 'none', label: __( 'Not taxed', 'counterdesk-for-woocommerce' ) },
							] }
							onChange={ ( value ) => set( 'taxStatus', value ) }
						/>
						<ChoiceField label={ __( 'Tax class', 'counterdesk-for-woocommerce' ) } value={ form.taxClass } options={ classes } onChange={ ( value ) => set( 'taxClass', value ) } />
					</div>
				) }
			</div>
		</Card>
	);
}

export function InventoryCard( { form, set, errors, saved }: CardProps ) {
	const { stockManaged } = boot();
	const tracked = !! saved?.manageStock && form.manageStock;
	return (
		<Card title={ __( 'Inventory', 'counterdesk-for-woocommerce' ) }>
			<div className="sa-product-stack">
				<div className="sa-product-pair">
					<TextField label={ __( 'SKU', 'counterdesk-for-woocommerce' ) } autoComplete="off" value={ form.sku } error={ errors.sku } onChange={ ( event ) => set( 'sku', event.target.value ) } />
					{ ! form.manageStock && form.type === 'simple' && (
						<ChoiceField label={ __( 'Stock status', 'counterdesk-for-woocommerce' ) } value={ form.stockStatus } options={ stockOptions() } onChange={ ( value ) => set( 'stockStatus', value ) } />
					) }
				</div>
				{ stockManaged ? (
					<Check
						label={ __( 'Track quantity', 'counterdesk-for-woocommerce' ) }
						hint={ form.type === 'variable' ? __( 'One quantity shared by all variants that do not track their own.', 'counterdesk-for-woocommerce' ) : undefined }
						checked={ form.manageStock }
						onChange={ ( value ) => set( 'manageStock', value ) }
					/>
				) : (
					<p className="sa-product-hint">{ __( 'Stock tracking is off in the WooCommerce settings.', 'counterdesk-for-woocommerce' ) }</p>
				) }
				{ form.manageStock && stockManaged && (
					<>
						{ saved && tracked && (
							<div className="sa-product-stock">
								<span className="sa-field__label">{ __( 'Quantity', 'counterdesk-for-woocommerce' ) }</span>
								<strong className="sa-product-quantity">{ saved.stockQuantity ?? 0 }</strong>
								<StockBadge product={ { ...saved.row, stockQuantity: saved.stockQuantity } } />
								<AdjustControl row={ { ...saved.row, stockQuantity: saved.stockQuantity } } />
								<p className="sa-product-hint">{ __( 'Stock changes are saved on their own, straight away.', 'counterdesk-for-woocommerce' ) }</p>
							</div>
						) }
						{ saved && ! tracked && <p className="sa-product-hint">{ __( 'Save the product first. Then you can set the quantity here.', 'counterdesk-for-woocommerce' ) }</p> }
						<div className="sa-product-pair">
							{ ! saved && (
								<TextField
									label={ __( 'Starting quantity', 'counterdesk-for-woocommerce' ) }
									inputMode="numeric"
									autoComplete="off"
									value={ form.initialStock }
									error={ errors.initialStock }
									onChange={ ( event ) => set( 'initialStock', event.target.value ) }
								/>
							) }
							<ChoiceField
								label={ __( 'Backorders', 'counterdesk-for-woocommerce' ) }
								value={ form.backorders }
								options={ [
									{ value: 'no', label: __( 'Do not allow', 'counterdesk-for-woocommerce' ) },
									{ value: 'notify', label: __( 'Allow, and tell the customer', 'counterdesk-for-woocommerce' ) },
									{ value: 'yes', label: __( 'Allow', 'counterdesk-for-woocommerce' ) },
								] }
								onChange={ ( value ) => set( 'backorders', value ) }
							/>
							<TextField
								label={ __( 'Low stock warning at', 'counterdesk-for-woocommerce' ) }
								inputMode="numeric"
								autoComplete="off"
								placeholder={ __( 'Store default', 'counterdesk-for-woocommerce' ) }
								value={ form.lowStockAmount }
								error={ errors.lowStockAmount }
								onChange={ ( event ) => set( 'lowStockAmount', event.target.value ) }
							/>
						</div>
					</>
				) }
			</div>
		</Card>
	);
}

export function ShippingCard( { form, set, errors }: CardProps ) {
	const { units, shippingClasses } = boot();
	const size = ( key: 'weight' | 'length' | 'width' | 'height', label: string, unit: string ) => (
		<TextField label={ `${ label } (${ unit })` } inputMode="decimal" autoComplete="off" value={ form[ key ] } error={ errors[ key ] } onChange={ ( event ) => set( key, event.target.value ) } />
	);
	return (
		<Card title={ __( 'Shipping', 'counterdesk-for-woocommerce' ) }>
			<div className="sa-product-stack">
				<Check
					label={ __( 'Virtual product', 'counterdesk-for-woocommerce' ) }
					hint={ __( 'A service or download. Nothing is shipped.', 'counterdesk-for-woocommerce' ) }
					checked={ form.virtual }
					onChange={ ( value ) => set( 'virtual', value ) }
				/>
				{ ! form.virtual && (
					<>
						<div className="sa-product-sizes">
							{ size( 'weight', __( 'Weight', 'counterdesk-for-woocommerce' ), units.weight ) }
							{ size( 'length', __( 'Length', 'counterdesk-for-woocommerce' ), units.dimension ) }
							{ size( 'width', __( 'Width', 'counterdesk-for-woocommerce' ), units.dimension ) }
							{ size( 'height', __( 'Height', 'counterdesk-for-woocommerce' ), units.dimension ) }
						</div>
						<ChoiceField
							label={ __( 'Shipping class', 'counterdesk-for-woocommerce' ) }
							value={ form.shippingClass }
							options={ [
								{ value: '', label: __( 'No shipping class', 'counterdesk-for-woocommerce' ) },
								...shippingClasses.filter( ( { slug } ) => slug ).map( ( { slug, name } ) => ( { value: slug, label: name } ) ),
							] }
							onChange={ ( value ) => set( 'shippingClass', value ) }
						/>
					</>
				) }
			</div>
		</Card>
	);
}
