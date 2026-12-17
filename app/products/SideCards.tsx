import { useRef, useState } from 'react';
import { __ } from '@wordpress/i18n';
import { apiPost } from '../lib/api';
import { boot } from '../lib/format';
import { Button, Card, TextField } from '../ui';
import { statusOptions } from './form';
import type { CardProps, ProductForm } from './form';
import { Check, ChipInput, ChoiceField } from './inputs';

export function VisibilityCard( { form, set, errors, saved }: CardProps ) {
	const options = statusOptions( form, saved );
	return (
		<Card title={ __( 'Status', 'store-admin' ) }>
			<div className="sa-product-stack">
				<ChoiceField< string > label={ __( 'Status', 'store-admin' ) } value={ form.status } options={ options } onChange={ ( value ) => set( 'status', value as ProductForm[ 'status' ] ) } />
				{ ! options.some( ( { value } ) => value === 'publish' ) && <p className="sa-product-hint">{ __( 'Your role cannot publish products.', 'store-admin' ) }</p> }
				<ChoiceField
					label={ __( 'Shown in', 'store-admin' ) }
					value={ form.catalogVisibility }
					options={ [
						{ value: 'visible', label: __( 'Shop and search', 'store-admin' ) },
						{ value: 'catalog', label: __( 'Shop only', 'store-admin' ) },
						{ value: 'search', label: __( 'Search only', 'store-admin' ) },
						{ value: 'hidden', label: __( 'Hidden', 'store-admin' ) },
					] }
					onChange={ ( value ) => set( 'catalogVisibility', value ) }
				/>
				<Check label={ __( 'Featured product', 'store-admin' ) } checked={ form.featured } onChange={ ( value ) => set( 'featured', value ) } />
				<ChoiceField
					label={ __( 'Product type', 'store-admin' ) }
					value={ form.type }
					options={ [
						{ value: 'simple', label: __( 'One product', 'store-admin' ) },
						{ value: 'variable', label: __( 'With variants, such as sizes', 'store-admin' ) },
					] }
					onChange={ ( value ) => set( 'type', value ) }
				/>
				<TextField
					label={ __( 'Web address ending', 'store-admin' ) }
					autoComplete="off"
					placeholder={ __( 'Made from the name', 'store-admin' ) }
					value={ form.slug }
					error={ errors.slug }
					onChange={ ( event ) => set( 'slug', event.target.value ) }
				/>
			</div>
		</Card>
	);
}

export function CategoriesCard( { form, set }: CardProps ) {
	const [ search, setSearch ] = useState( '' );
	const [ name, setName ] = useState( '' );
	const [ error, setError ] = useState( '' );
	const [ adding, setAdding ] = useState( false );
	const running = useRef( false );
	const all = boot().productCategories;
	const wanted = search.trim().toLocaleLowerCase();
	const shown = all.filter( ( category ) => category.name.toLocaleLowerCase().includes( wanted ) );

	const toggle = ( id: number, on: boolean ) =>
		set( 'categoryIds', ( now ) => ( on ? [ ...now.filter( ( item ) => item !== id ), id ] : now.filter( ( item ) => item !== id ) ) );

	const create = async () => {
		const wantedName = name.trim();
		if ( ! wantedName || running.current ) {
			return;
		}
		running.current = true;
		setAdding( true );
		setError( '' );
		try {
			const category = await apiPost< { id: number; name: string } >( '/product-categories', { name: wantedName, parent: 0 } );
			// The boot list feeds every category picker until the next page load.
			if ( ! all.some( ( item ) => item.id === category.id ) ) {
				all.push( category );
			}
			toggle( category.id, true );
			setName( '' );
			setSearch( '' );
		} catch ( problem ) {
			setError( ( problem as Error ).message );
		} finally {
			running.current = false;
			setAdding( false );
		}
	};

	return (
		<Card title={ __( 'Categories', 'store-admin' ) }>
			<div className="sa-product-stack">
				{ all.length > 8 && <TextField label={ __( 'Find a category', 'store-admin' ) } type="search" autoComplete="off" value={ search } onChange={ ( event ) => setSearch( event.target.value ) } /> }
				<div className="sa-product-checklist" role="group" aria-label={ __( 'Categories', 'store-admin' ) }>
					{ shown.map( ( category ) => (
						<Check key={ category.id } label={ category.name } checked={ form.categoryIds.includes( category.id ) } onChange={ ( on ) => toggle( category.id, on ) } />
					) ) }
					{ shown.length === 0 && <p className="sa-product-hint">{ all.length ? __( 'No category matches.', 'store-admin' ) : __( 'No categories yet.', 'store-admin' ) }</p> }
				</div>
				<div className="sa-product-addrow">
					<TextField
						label={ __( 'New category', 'store-admin' ) }
						autoComplete="off"
						value={ name }
						error={ error }
						onChange={ ( event ) => setName( event.target.value ) }
						onKeyDown={ ( event ) => {
							if ( event.key === 'Enter' && ! event.nativeEvent.isComposing ) {
								event.preventDefault();
								void create();
							}
						} }
					/>
					<Button loading={ adding } disabled={ ! name.trim() } onClick={ () => void create() }>
						{ __( 'Add category', 'store-admin' ) }
					</Button>
				</div>
			</div>
		</Card>
	);
}

export function TagsCard( { form, set }: CardProps ) {
	return (
		<Card title={ __( 'Tags', 'store-admin' ) }>
			<ChipInput label={ __( 'Tags', 'store-admin' ) } values={ form.tags } onChange={ ( value ) => set( 'tags', value ) } />
		</Card>
	);
}
