/** The editor's form state: what was typed, what changed, and what is sent. No React here. */
import { __ } from '@wordpress/i18n';
import type { ProductAttribute, ProductDetail, ProductFields, ProductSave } from '../../contracts/types';
import { boot } from '../lib/format';
import { comparePrices, normalisePrice } from './price';

/** Numbers stay as typed text until they are sent. */
export interface ProductForm extends Omit< ProductFields, 'lowStockAmount' > {
	lowStockAmount: string;
	/** New products only. */
	initialStock: string;
}
export type FieldKey = keyof ProductForm;
export type FormErrors = Partial< Record< FieldKey, string > > & { attributeRows?: Record< number, string > };

export interface SetField {
	< K extends FieldKey >( key: K, value: ProductForm[ K ] | ( ( now: ProductForm[ K ] ) => ProductForm[ K ] ) ): void;
}
/** What every card of the editor receives. */
export interface CardProps {
	form: ProductForm;
	set: SetField;
	errors: FormErrors;
	/** null while the product is new. */
	saved: ProductDetail | null;
}

export function statusLabel( status: string ): string {
	const labels: Record< string, string > = {
		publish: __( 'Published', 'counterdesk-for-woocommerce' ),
		draft: __( 'Draft', 'counterdesk-for-woocommerce' ),
		private: __( 'Private', 'counterdesk-for-woocommerce' ),
		pending: __( 'Pending review', 'counterdesk-for-woocommerce' ),
		future: __( 'Scheduled', 'counterdesk-for-woocommerce' ),
	};
	return labels[ status ] ?? status;
}

export const blankForm = (): ProductForm => ( {
	name: '',
	slug: '',
	type: 'simple',
	status: 'draft',
	description: '',
	shortDescription: '',
	sku: '',
	regularPrice: '',
	salePrice: '',
	saleFrom: '',
	saleTo: '',
	taxStatus: 'taxable',
	taxClass: '',
	manageStock: false,
	stockStatus: 'instock',
	backorders: 'no',
	lowStockAmount: '',
	initialStock: '',
	virtual: false,
	weight: '',
	length: '',
	width: '',
	height: '',
	shippingClass: '',
	categoryIds: [],
	tags: [],
	featured: false,
	catalogVisibility: 'visible',
	images: [],
	attributes: [],
} );

const KEYS = Object.keys( blankForm() ) as FieldKey[];

export function toForm( detail: ProductDetail ): ProductForm {
	const form = blankForm();
	const values = { ...detail, lowStockAmount: detail.lowStockAmount === null ? '' : String( detail.lowStockAmount ), initialStock: '' };
	KEYS.forEach( ( key ) => Object.assign( form, { [ key ]: values[ key ] } ) );
	return form;
}

/** One comparable value per field. Order matters for images and attributes, not for categories and tags. */
function comparable( form: ProductForm, key: FieldKey ): string {
	if ( key === 'images' ) {
		return form.images.map( ( image ) => image.id ).join();
	}
	if ( key === 'categoryIds' ) {
		return [ ...form.categoryIds ].sort( ( a, b ) => a - b ).join();
	}
	if ( key === 'tags' ) {
		return JSON.stringify( [ ...form.tags ].sort() );
	}
	if ( key === 'attributes' ) {
		return JSON.stringify( form.attributes.map( ( a ) => [ a.taxonomy, a.name, a.options, a.visible, a.variation ] ) );
	}
	return String( form[ key ] );
}

export const changedKeys = ( form: ProductForm, base: ProductForm ): FieldKey[] =>
	KEYS.filter( ( key ) => comparable( form, key ) !== comparable( base, key ) );

/** Selling an item moves dateModified too. Only a change to something this form edits is a real conflict. */
export const sameFields = ( a: ProductDetail, b: ProductDetail ): boolean =>
	changedKeys( toForm( a ), toForm( b ) ).every(
		// Worked out by the server from the quantity, or from the variants.
		( key ) => key === 'stockStatus' && ( ( a.manageStock && b.manageStock ) || ( a.type === 'variable' && b.type === 'variable' ) )
	);

/** Take the server's values, except for fields with changes that are not saved yet. */
export function rebase( form: ProductForm, base: ProductForm, fresh: ProductForm, sent: FieldKey[] = [] ): ProductForm {
	const typed = changedKeys( form, base ).filter( ( key ) => ! sent.includes( key ) );
	const next = { ...fresh };
	typed.forEach( ( key ) => Object.assign( next, { [ key ]: form[ key ] } ) );
	return next;
}

const decimal = ( typed: string ): string | null => {
	const value = typed.trim().replace( ',', '.' );
	return value === '' || /^(\d{1,9}(\.\d{0,6})?|\.\d{1,6})$/.test( value ) ? value.replace( /\.$/, '' ).replace( /^\./, '0.' ) : null;
};

const SIZES = [ 'weight', 'length', 'width', 'height' ] as const;
const PRICES = [ 'regularPrice', 'salePrice' ] as const;

export const priceMessage = () => __( 'Enter a price such as 12.50, without thousands separators.', 'counterdesk-for-woocommerce' );

/** Shared by the product and its variants. Returns a message per field. */
export function priceErrors( regular: string, sale: string ): { regularPrice?: string; salePrice?: string } {
	const errors: { regularPrice?: string; salePrice?: string } = {};
	const regularValue = regular.trim() ? normalisePrice( regular ) : '';
	const saleValue = sale.trim() ? normalisePrice( sale ) : '';
	if ( regularValue === null ) {
		errors.regularPrice = priceMessage();
	}
	if ( saleValue === null ) {
		errors.salePrice = priceMessage();
	} else if ( saleValue && regularValue === '' ) {
		errors.regularPrice = __( 'Enter a regular price.', 'counterdesk-for-woocommerce' );
	} else if ( saleValue && regularValue && comparePrices( saleValue, regularValue ) >= 0 ) {
		errors.salePrice = __( 'The sale price must be lower than the regular price.', 'counterdesk-for-woocommerce' );
	}
	return errors;
}

export function attributeErrors( attributes: ProductAttribute[] ): Record< number, string > {
	const errors: Record< number, string > = {};
	const seen = new Set< string >();
	attributes.forEach( ( attribute, index ) => {
		const name = ( attribute.taxonomy || attribute.name ).trim().toLowerCase();
		if ( ! name ) {
			errors[ index ] = __( 'Enter a name, such as Size.', 'counterdesk-for-woocommerce' );
		} else if ( seen.has( name ) ) {
			errors[ index ] = __( 'This attribute is already in the list.', 'counterdesk-for-woocommerce' );
		} else if ( attribute.options.length === 0 ) {
			errors[ index ] = __( 'Add at least one option.', 'counterdesk-for-woocommerce' );
		}
		seen.add( name );
	} );
	return errors;
}

/** Only looks at what changed, so an old oddity in one field never blocks an edit of another. */
export function validate( form: ProductForm, changed: FieldKey[], isNew: boolean ): FormErrors {
	const errors: FormErrors = {};
	const touched = ( ...keys: FieldKey[] ) => keys.some( ( key ) => changed.includes( key ) );

	if ( ( isNew || touched( 'name' ) ) && ! form.name.trim() ) {
		errors.name = __( 'Enter a product name.', 'counterdesk-for-woocommerce' );
	}
	if ( form.type === 'simple' && touched( ...PRICES ) ) {
		Object.assign( errors, priceErrors( form.regularPrice, form.salePrice ) );
	}
	if ( form.type === 'simple' && touched( 'saleFrom', 'saleTo' ) && form.saleFrom && form.saleTo && form.saleTo < form.saleFrom ) {
		errors.saleTo = __( 'The sale cannot end before it starts.', 'counterdesk-for-woocommerce' );
	}
	SIZES.forEach( ( key ) => {
		if ( touched( key ) && decimal( form[ key ] ) === null ) {
			errors[ key ] = __( 'Enter a number such as 1.5.', 'counterdesk-for-woocommerce' );
		}
	} );
	if ( form.manageStock && touched( 'lowStockAmount' ) && ! /^\d{0,9}$/.test( form.lowStockAmount.trim() ) ) {
		errors.lowStockAmount = __( 'Enter a whole number, or leave it empty.', 'counterdesk-for-woocommerce' );
	}
	if ( isNew && form.manageStock && ! /^\d{0,9}$/.test( form.initialStock.trim() ) ) {
		errors.initialStock = __( 'Enter a whole number.', 'counterdesk-for-woocommerce' );
	}
	if ( touched( 'attributes' ) ) {
		const rows = attributeErrors( form.attributes );
		if ( Object.keys( rows ).length ) {
			errors.attributeRows = rows;
		}
	}
	return errors;
}

/** The request body for these fields. Call it only after validate() found nothing. */
export function toSave( form: ProductForm, keys: FieldKey[] ): ProductSave {
	const body: ProductSave = {};
	keys.forEach( ( key ) => {
		switch ( key ) {
			case 'saleFrom':
			case 'saleTo':
				// Variants carry their own prices: these fields are hidden and were not checked.
				if ( form.type === 'simple' ) {
					body[ key ] = form[ key ];
				}
				break;
			case 'regularPrice':
			case 'salePrice':
				if ( form.type !== 'simple' ) {
					break;
				}
				body[ key ] = form[ key ].trim() ? normalisePrice( form[ key ] ) ?? form[ key ].trim() : '';
				break;
			case 'weight':
			case 'length':
			case 'width':
			case 'height':
				body[ key ] = decimal( form[ key ] ) ?? form[ key ].trim();
				break;
			case 'lowStockAmount': {
				const value = form.lowStockAmount.trim();
				// Out of sight while stock is not tracked, so it was not checked.
				body.lowStockAmount = /^\d+$/.test( value ) ? Number( value ) : null;
				break;
			}
			case 'initialStock':
				if ( form.manageStock && form.initialStock.trim() ) {
					body.initialStock = Number( form.initialStock.trim() );
				}
				break;
			case 'images':
				body.images = form.images.map( ( { id } ) => ( { id } ) );
				break;
			case 'name':
			case 'sku':
			case 'slug':
				body[ key ] = form[ key ].trim();
				break;
			default:
				Object.assign( body, { [ key ]: form[ key ] } );
		}
	} );
	return body;
}

/** Statuses this user may choose, always with the current one. */
export function statusOptions( form: ProductForm, saved: ProductDetail | null ) {
	const allowed: string[] = boot().caps.publishProducts && ( ! saved || saved.canPublish ) ? [ 'publish', 'draft', 'private' ] : [ 'draft' ];
	const current = saved?.status ?? form.status;
	return [ ...new Set( [ ...allowed, current ] ) ].map( ( value ) => ( { value, label: statusLabel( value ) } ) );
}
