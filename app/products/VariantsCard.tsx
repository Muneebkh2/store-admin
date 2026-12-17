import { useState } from 'react';
import { __, _n, sprintf } from '@wordpress/i18n';
import { useQueryClient } from '@tanstack/react-query';
import type { ProductVariation } from '../../contracts/types';
import { apiDelete } from '../lib/api';
import { boot, currencySign } from '../lib/format';
import { ImageField } from '../media';
import { Banner, Button, Card, ConfirmDialog, SelectField, Skeleton, TextField, useToast } from '../ui';
import { priceMessage } from './form';
import { Check } from './inputs';
import { stockOptions } from './MainCards';
import { normalisePrice } from './price';
import { refreshCatalog } from './shared';
import type { ProductEditor } from './useProductEditor';
import { parseDelta } from './useVariants';
import type { VariantRow, VariantValues } from './useVariants';

/** The most combinations the server creates for one product. */
const MOST = 100;

interface RowProps {
	row: VariantRow;
	selected: boolean;
	onSelect: ( on: boolean ) => void;
	onEdit: ( change: Partial< VariantValues > | ( ( now: VariantValues ) => Partial< VariantValues > ) ) => void;
	onDelete: () => void;
	onUploading: ( change: 1 | -1 ) => void;
}

function Variant( { row: { variation, values, errors, failure }, selected, onSelect, onEdit, onDelete, onUploading }: RowProps ) {
	const name = variation.label || `#${ variation.id }`;
	const delta = parseDelta( values.delta );
	const quantity = variation.stockQuantity ?? 0;
	return (
		<li className={ `sa-variant${ failure ? ' is-failed' : '' }` } role="group" aria-label={ name }>
			<div className="sa-variant__head">
				<input
					type="checkbox"
					checked={ selected }
					/* translators: %s: variant name, such as "Small, Red". */
					aria-label={ sprintf( __( 'Select %s', 'counterdesk-for-woocommerce' ), name ) }
					onChange={ ( event ) => onSelect( event.target.checked ) }
				/>
				<strong>{ name }</strong>
				<Check label={ __( 'For sale', 'counterdesk-for-woocommerce' ) } checked={ values.enabled } onChange={ ( enabled ) => onEdit( { enabled } ) } />
				<Button size="sm" variant="ghost" aria-label={ `${ __( 'Delete', 'counterdesk-for-woocommerce' ) }: ${ name }` } onClick={ onDelete }>
					{ __( 'Delete', 'counterdesk-for-woocommerce' ) }
				</Button>
			</div>
			{ failure && (
				<p className="sa-field__error" role="alert">
					{ failure }
				</p>
			) }
			<div className="sa-variant__body">
				<ImageField
					single
					/* translators: %s: variant name. */
					label={ sprintf( __( 'Image of %s', 'counterdesk-for-woocommerce' ), name ) }
					images={ values.image ? [ values.image ] : [] }
					onUploading={ onUploading }
					onChange={ ( update ) => onEdit( ( now ) => ( { image: update( now.image ? [ now.image ] : [] )[ 0 ] ?? null } ) ) }
				/>
				<div className="sa-variant__fields">
					<TextField label={ __( 'SKU', 'counterdesk-for-woocommerce' ) } autoComplete="off" value={ values.sku } error={ errors.sku } onChange={ ( event ) => onEdit( { sku: event.target.value } ) } />
					<TextField prefix={ currencySign() } label={ __( 'Price', 'counterdesk-for-woocommerce' ) } inputMode="decimal" autoComplete="off" value={ values.regularPrice } error={ errors.regularPrice } onChange={ ( event ) => onEdit( { regularPrice: event.target.value } ) } />
					<TextField prefix={ currencySign() } label={ __( 'Sale price', 'counterdesk-for-woocommerce' ) } inputMode="decimal" autoComplete="off" value={ values.salePrice } error={ errors.salePrice } onChange={ ( event ) => onEdit( { salePrice: event.target.value } ) } />
					<SelectField
						label={ __( 'Stock', 'counterdesk-for-woocommerce' ) }
						value={ values.stock }
						options={ [ ...( boot().stockManaged || values.stock === 'tracked' ? [ { value: 'tracked', label: __( 'Track quantity', 'counterdesk-for-woocommerce' ) } ] : [] ), ...stockOptions() ] }
						onChange={ ( event ) => onEdit( { stock: event.target.value as VariantValues[ 'stock' ] } ) }
					/>
					{ values.stock === 'tracked' && (
						<div>
							<TextField
								/* translators: %d: quantity in stock now. */
								label={ sprintf( __( 'Change stock (now %d)', 'counterdesk-for-woocommerce' ), quantity ) }
								inputMode="numeric"
								autoComplete="off"
								placeholder="+0"
								value={ values.delta }
								error={ errors.delta }
								onChange={ ( event ) => onEdit( { delta: event.target.value } ) }
							/>
							<span className="sa-product-hint" aria-live="polite">
								{ delta ? `${ quantity } → ${ quantity + delta }` : '' }
							</span>
						</div>
					) }
				</div>
			</div>
		</li>
	);
}

export function VariantsCard( { editor }: { editor: ProductEditor } ) {
	const { form, saved, variants, working, generate, onUploading } = editor;
	const client = useQueryClient();
	const toast = useToast();
	const [ selected, setSelected ] = useState< number[] >( [] );
	const [ price, setPrice ] = useState( '' );
	const [ priceError, setPriceError ] = useState( '' );
	const [ deleting, setDeleting ] = useState< ProductVariation | null >( null );
	const [ busy, setBusy ] = useState( false );

	const { rows, query } = variants;
	const chosen = rows.filter( ( { variation } ) => selected.includes( variation.id ) ).map( ( { variation } ) => variation.id );
	const used = form.attributes.filter( ( attribute ) => attribute.variation && attribute.options.length > 0 );
	const combinations = used.reduce( ( total, attribute ) => total * attribute.options.length, used.length ? 1 : 0 );
	const failed = rows.some( ( row ) => row.failure );

	const applyPrice = () => {
		const value = normalisePrice( price );
		if ( value === null ) {
			setPriceError( priceMessage() );
			return;
		}
		variants.edit( chosen, { regularPrice: value } );
		setPrice( '' );
		setPriceError( '' );
	};

	const remove = async () => {
		if ( ! deleting || ! saved || busy ) {
			return;
		}
		setBusy( true );
		try {
			await apiDelete( `/products/${ saved.id }/variations/${ deleting.id }` );
			await query.refetch();
			toast.show( __( 'Variant deleted.', 'counterdesk-for-woocommerce' ), { tone: 'success' } );
		} catch ( error ) {
			toast.show( ( error as Error ).message, { tone: 'error' } );
		} finally {
			setBusy( false );
			setDeleting( null );
			refreshCatalog( client );
		}
	};

	const reloadRows = async () => {
		const { error } = await query.refetch();
		if ( error ) {
			toast.show( error.message, { tone: 'error' } );
		} else {
			variants.discard();
		}
	};

	return (
		<Card
			title={ __( 'Variants', 'counterdesk-for-woocommerce' ) }
			actions={
				saved && (
					<Button size="sm" loading={ working === 'generate' } disabled={ combinations === 0 || combinations > MOST } onClick={ generate }>
						{ __( 'Create variants', 'counterdesk-for-woocommerce' ) }
					</Button>
				)
			}
		>
			<div className="sa-product-stack">
				<p className="sa-product-hint">
					{ ! saved && __( 'Save the product first. Then you can create its variants here.', 'counterdesk-for-woocommerce' ) }
					{ saved && combinations === 0 && __( 'Add an attribute with options above and mark it “Use for variants”.', 'counterdesk-for-woocommerce' ) }
					{ saved &&
						combinations > 0 &&
						combinations <= MOST &&
						sprintf(
							/* translators: %d: number of combinations. */
							_n(
								'Your attributes make %d combination. “Create variants” saves the attributes and adds it if it is missing.',
								'Your attributes make %d combinations. “Create variants” saves the attributes and adds the missing ones.',
								combinations,
								'counterdesk-for-woocommerce'
							),
							combinations
						) }
					{ saved &&
						combinations > MOST &&
						/* translators: 1: number of combinations, 2: the limit. */
						sprintf( __( 'Your attributes make %1$d combinations. At most %2$d can be created, so use fewer options.', 'counterdesk-for-woocommerce' ), combinations, MOST ) }
				</p>
				{ query.error && (
					<Banner
						tone="danger"
						actions={
							<Button size="sm" onClick={ () => void query.refetch() }>
								{ __( 'Retry', 'counterdesk-for-woocommerce' ) }
							</Button>
						}
					>
						{ query.error.message }
					</Banner>
				) }
				{ failed && (
					<Banner
						tone="warning"
						actions={
							<Button size="sm" loading={ query.isFetching } onClick={ () => void reloadRows() }>
								{ __( 'Reload variants', 'counterdesk-for-woocommerce' ) }
							</Button>
						}
					>
						{ __( 'Some variants were not saved. Correct them and save again, or reload to drop the changes to variants.', 'counterdesk-for-woocommerce' ) }
					</Banner>
				) }
				{ query.isLoading && <Skeleton lines={ 4 } /> }
				{ rows.length > 0 && (
					<>
						<div className="sa-product-inline">
							<Check
								label={ __( 'Select all', 'counterdesk-for-woocommerce' ) }
								checked={ chosen.length === rows.length }
								onChange={ ( on ) => setSelected( on ? rows.map( ( { variation } ) => variation.id ) : [] ) }
							/>
						</div>
						{ chosen.length > 0 && (
							<div className="sa-bulkbar sa-variant-bulk">
								<span className="sa-bulkbar__count" role="status">
									{ /* translators: %d: number of selected variants. */ sprintf( _n( '%d selected', '%d selected', chosen.length, 'counterdesk-for-woocommerce' ), chosen.length ) }
								</span>
								<TextField
									label={ __( 'Price', 'counterdesk-for-woocommerce' ) }
									inputMode="decimal"
									autoComplete="off"
									value={ price }
									error={ priceError }
									onChange={ ( event ) => {
										setPrice( event.target.value );
										setPriceError( '' );
									} }
									onKeyDown={ ( event ) => {
										if ( event.key === 'Enter' ) {
											event.preventDefault();
											applyPrice();
										}
									} }
								/>
								<Button size="sm" onClick={ applyPrice }>
									{ __( 'Set price for selected', 'counterdesk-for-woocommerce' ) }
								</Button>
							</div>
						) }
						<ul className="sa-variants">
							{ rows.map( ( row ) => {
								const { id } = row.variation;
								return (
									<Variant
										key={ id }
										row={ row }
										selected={ selected.includes( id ) }
										onSelect={ ( on ) => setSelected( ( now ) => ( on ? [ ...now, id ] : now.filter( ( item ) => item !== id ) ) ) }
										onEdit={ ( change ) => variants.edit( [ id ], change ) }
										onDelete={ () => setDeleting( row.variation ) }
										onUploading={ onUploading }
									/>
								);
							} ) }
						</ul>
					</>
				) }
			</div>
			<ConfirmDialog
				open={ deleting !== null }
				title={ __( 'Delete this variant?', 'counterdesk-for-woocommerce' ) }
				/* translators: %s: variant name. */
				body={ sprintf( __( '%s will be deleted for good. Existing orders keep their details.', 'counterdesk-for-woocommerce' ), deleting?.label ?? '' ) }
				confirmLabel={ __( 'Delete variant', 'counterdesk-for-woocommerce' ) }
				danger
				loading={ busy }
				onConfirm={ () => void remove() }
				onCancel={ () => setDeleting( null ) }
			/>
		</Card>
	);
}
