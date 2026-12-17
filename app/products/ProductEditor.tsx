import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { __ } from '@wordpress/i18n';
import { Link, useNavigate } from 'react-router-dom';
import type { ProductDetail } from '../../contracts/types';
import { ProductExtensions } from '../compat/parts';
import { boot } from '../lib/format';
import { ImageField } from '../media';
import { Banner, Button, Card, Page } from '../ui';
import { AttributesCard } from './AttributesCard';
import { GeneralCard, InventoryCard, PricingCard, ShippingCard } from './MainCards';
import { CategoriesCard, TagsCard, VisibilityCard } from './SideCards';
import { VariantsCard } from './VariantsCard';
import { useProductActions } from './useProductActions';
import { useProductEditor } from './useProductEditor';
import type { ProductEditor as Editor } from './useProductEditor';

function HeaderActions( { saved, editor }: { saved: ProductDetail; editor: Editor } ) {
	const navigate = useNavigate();
	const { busy, duplicate, trash } = useProductActions();
	const blocked = editor.dirty || editor.uploading || editor.working !== null;
	const why = blocked ? __( 'Save or discard your changes first', 'store-admin' ) : undefined;
	return (
		<>
			{ saved.status === 'publish' && saved.permalink && (
				<a className="sa-button sa-button--ghost sa-button--md" href={ saved.permalink } target="_blank" rel="noreferrer">
					{ __( 'View in store', 'store-admin' ) }
				</a>
			) }
			<a className="sa-button sa-button--ghost sa-button--md" href={ saved.classicUrl }>
				{ __( 'Open classic view', 'store-admin' ) }
			</a>
			<Button disabled={ blocked } title={ why } loading={ busy === 'duplicate' } onClick={ () => void duplicate( saved.id ) }>
				{ __( 'Duplicate', 'store-admin' ) }
			</Button>
			{ saved.canDelete && (
				<Button
					disabled={ blocked }
					title={ why }
					loading={ busy === 'trash' }
					onClick={ () =>
						void trash( saved.id, saved.name, () => {
							editor.allowNext();
							navigate( '/products' );
						} )
					}
				>
					{ __( 'Move to trash', 'store-admin' ) }
				</Button>
			) }
		</>
	);
}

function SaveBar( { editor }: { editor: Editor } ) {
	const { saved, form, dirty, conflict, message, working, uploading, save, discard, reload } = editor;
	const saving = working === 'save';
	const canPublish = boot().caps.publishProducts && ( ! saved || saved.canPublish );
	const offerPublish = canPublish && [ 'draft', 'pending', 'future' ].includes( form.status );
	return (
		<div className="sa-product-savebar">
			{ conflict && (
				<Banner
					tone="warning"
					actions={
						<Button size="sm" loading={ working === 'reload' } onClick={ () => void reload() }>
							{ __( 'Reload', 'store-admin' ) }
						</Button>
					}
				>
					{ __( 'Changed by someone else since you opened it', 'store-admin' ) }
					<p className="sa-product-hint">{ __( 'What you typed is still here. Reloading replaces it with the newest version, so copy anything you need first.', 'store-admin' ) }</p>
				</Banner>
			) }
			{ message && ! conflict && (
				<p className="sa-field__error" role="alert">
					{ message }
				</p>
			) }
			<div className="sa-product-savebar__row">
				<span role="status">
					{ uploading && __( 'Waiting for images to upload', 'store-admin' ) }
					{ ! uploading && dirty && __( 'Unsaved changes', 'store-admin' ) }
					{ ! uploading && ! dirty && saved && __( 'All changes saved', 'store-admin' ) }
				</span>
				{ dirty && (
					<Button variant="ghost" disabled={ working !== null } onClick={ discard }>
						{ __( 'Discard', 'store-admin' ) }
					</Button>
				) }
				{ dirty && offerPublish && (
					<Button disabled={ uploading || conflict || working !== null } onClick={ () => save( { status: 'publish' } ) }>
						{ __( 'Save and publish', 'store-admin' ) }
					</Button>
				) }
				<Button variant="primary" loading={ saving } disabled={ ! dirty || uploading || conflict || ( working !== null && ! saving ) } onClick={ () => save() }>
					{ form.status === 'draft' ? __( 'Save draft', 'store-admin' ) : __( 'Save', 'store-admin' ) }
				</Button>
			</div>
		</div>
	);
}

export function ProductEditor( { live }: { live: ProductDetail | null } ) {
	const root = useRef< HTMLFieldSetElement >( null );
	const editor = useProductEditor( live );
	const { saved, form, set, errors, refused, working } = editor;
	const card = { form, set, errors, saved };

	const sections: { id: string; label: string; content: ReactNode }[] = [
		{ id: 'basics', label: __( 'Name and description', 'store-admin' ), content: <GeneralCard restricted={ saved?.restrictedHtml } { ...card } /> },
		{ id: 'status', label: __( 'Status', 'store-admin' ), content: <VisibilityCard { ...card } /> },
		{ id: 'categories', label: __( 'Categories', 'store-admin' ), content: <CategoriesCard { ...card } /> },
		{
			id: 'images',
			label: __( 'Images', 'store-admin' ),
			content: (
				<Card title={ __( 'Images', 'store-admin' ) }>
					<ImageField
						label={ __( 'Product images', 'store-admin' ) }
						images={ form.images }
						onChange={ ( update ) => set( 'images', update ) }
						onUploading={ editor.onUploading }
					/>
				</Card>
			),
		},
		{ id: 'pricing', label: __( 'Pricing', 'store-admin' ), content: <PricingCard { ...card } /> },
		{ id: 'inventory', label: __( 'Inventory', 'store-admin' ), content: <InventoryCard { ...card } /> },
		{ id: 'shipping', label: __( 'Shipping', 'store-admin' ), content: <ShippingCard { ...card } /> },
		{ id: 'attributes', label: __( 'Attributes', 'store-admin' ), content: <AttributesCard { ...card } /> },
		...( form.type === 'variable' ? [ { id: 'variants', label: __( 'Variants', 'store-admin' ), content: <VariantsCard editor={ editor } /> } ] : [] ),
		{ id: 'tags', label: __( 'Tags', 'store-admin' ), content: <TagsCard { ...card } /> },
	];
	const goTo = ( id: string ) => {
		const section = document.getElementById( `sa-product-${ id }` );
		section?.scrollIntoView( { block: 'start' } );
		section?.focus( { preventScroll: true } );
	};

	// After the fieldset is enabled again, otherwise the field cannot take focus.
	useEffect( () => {
		if ( refused && ! working ) {
			root.current?.querySelector< HTMLElement >( '[aria-invalid="true"]' )?.focus();
		}
	}, [ refused, working ] );

	return (
		<Page
			title={ saved ? saved.name || __( '(no name)', 'store-admin' ) : __( 'Add product', 'store-admin' ) }
			back={ <Link to="/products">{ __( 'All products', 'store-admin' ) }</Link> }
			actions={ saved && <HeaderActions saved={ saved } editor={ editor } /> }
		>
			{ saved && <ProductExtensions productId={ saved.id } /> }
			<div className="sa-product">
				<nav className="sa-product-sections" aria-label={ __( 'Parts of this form', 'store-admin' ) }>
					<ul>
						{ sections.map( ( section ) => (
							<li key={ section.id }>
								{ /* A button, because a "#" link would be read as a route. */ }
								<button type="button" onClick={ () => goTo( section.id ) }>
									{ section.label }
								</button>
							</li>
						) ) }
					</ul>
				</nav>
				<fieldset ref={ root } className="sa-product__main" disabled={ working !== null }>
					<legend className="sa-sr-only">{ __( 'Product details', 'store-admin' ) }</legend>
					{ sections.map( ( section ) => (
						<div key={ section.id } id={ `sa-product-${ section.id }` } className="sa-product-section" tabIndex={ -1 }>
							{ section.content }
						</div>
					) ) }
				</fieldset>
			</div>
			<SaveBar editor={ editor } />
		</Page>
	);
}
