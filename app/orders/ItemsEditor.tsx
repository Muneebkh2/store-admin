import { useRef } from 'react';
import { __, sprintf } from '@wordpress/i18n';
import type { OrderEditor, OrderItemsSave, OrderProductHit } from '../../contracts/types';
import { currencySign, money } from '../lib/format';
import { Button, TextField } from '../ui';
import { Lookup } from './Combobox';
import { parsePrice } from './helpers';

export interface DraftLine {
	key: string;
	/** Set for a line that is already on the order. */
	id?: number;
	productId: number;
	variationId: number;
	name: string;
	sku: string;
	imageUrl: string | null;
	quantity: string;
	unitPrice: string;
	/** The price before anyone typed. New lines leave it to the store, which knows about tax. */
	originalPrice: string;
	wholeOnly: boolean;
	stock: string;
}
export interface DraftExtra {
	key: string;
	id?: number;
	kind: 'shipping' | 'fee';
	name: string;
	total: string;
	originalTotal?: string;
}
/** A discount from another plugin is a negative fee. It may stay, but a new one cannot be typed in. */
const extraTotal = ( extra: DraftExtra ): string | null =>
	extra.total === extra.originalTotal ? extra.total : parsePrice( extra.total );

export interface ItemsDraft {
	lines: DraftLine[];
	extras: DraftExtra[];
}

export const NO_ITEMS: ItemsDraft = { lines: [], extras: [] };

let counter = 0;
const newKey = () => `new-${ ++counter }`;

export const itemsFromEditor = ( editor: OrderEditor ): ItemsDraft => ( {
	lines: editor.lines.map( ( line ) => ( {
		key: `line-${ line.id }`,
		id: line.id,
		productId: 0,
		variationId: 0,
		name: line.name,
		sku: line.sku,
		imageUrl: line.imageUrl,
		quantity: String( line.quantity ),
		unitPrice: line.unitPrice,
		originalPrice: line.unitPrice,
		wholeOnly: Number.isInteger( line.quantity ),
		stock: '',
	} ) ),
	extras: editor.extras.map( ( extra ) => ( { ...extra, key: `extra-${ extra.id }`, originalTotal: extra.total } ) ),
} );

/** Problems by field, keyed "<row key>.<field>". */
export function itemProblems( draft: ItemsDraft ): Record< string, string > {
	const problems: Record< string, string > = {};
	draft.lines.forEach( ( line ) => {
		const quantity = line.quantity.trim();
		if ( ! /^\d{1,9}(\.\d{1,4})?$/.test( quantity ) || Number( quantity ) <= 0 ) {
			problems[ `${ line.key }.quantity` ] = __( 'Enter 1 or more', 'counterdesk-for-woocommerce' );
		} else if ( line.wholeOnly && ! Number.isInteger( Number( quantity ) ) ) {
			problems[ `${ line.key }.quantity` ] = __( 'Enter a whole number', 'counterdesk-for-woocommerce' );
		}
		if ( ( line.unitPrice !== line.originalPrice || line.unitPrice === '' ) && parsePrice( line.unitPrice ) === null ) {
			problems[ `${ line.key }.price` ] = __( 'Enter a price such as 12.50', 'counterdesk-for-woocommerce' );
		}
	} );
	draft.extras.forEach( ( extra ) => {
		if ( ! extra.name.trim() ) {
			problems[ `${ extra.key }.name` ] = __( 'Enter a name', 'counterdesk-for-woocommerce' );
		}
		if ( extraTotal( extra ) === null ) {
			problems[ `${ extra.key }.total` ] = __( 'Enter an amount such as 5.00', 'counterdesk-for-woocommerce' );
		}
	} );
	return problems;
}

export const newLinesPayload = ( draft: ItemsDraft ) =>
	draft.lines
		.filter( ( line ) => line.id === undefined )
		.map( ( line ) => ( {
			productId: line.productId,
			variationId: line.variationId,
			quantity: Number( line.quantity ),
			...( line.unitPrice !== line.originalPrice ? { unitPrice: parsePrice( line.unitPrice ) ?? line.unitPrice } : {} ),
		} ) );

export const extrasPayload = ( draft: ItemsDraft ): OrderItemsSave[ 'extras' ] =>
	draft.extras.map( ( extra ) => ( {
		...( extra.id !== undefined ? { id: extra.id } : {} ),
		kind: extra.kind,
		name: extra.name.trim(),
		total: extraTotal( extra ) ?? extra.total,
	} ) );

export const itemsPayload = ( draft: ItemsDraft ): Omit< OrderItemsSave, 'expectedModified' > => ( {
	lines: [
		...draft.lines.flatMap( ( line ) =>
			line.id === undefined
				? []
				: [
						{
							id: line.id,
							quantity: Number( line.quantity ),
							unitPrice:
								line.unitPrice === line.originalPrice
									? line.unitPrice
									: parsePrice( line.unitPrice ) ?? line.unitPrice,
						},
				  ]
		),
		...newLinesPayload( draft ),
	],
	extras: extrasPayload( draft ),
} );

/** For display only. The store works out the real totals. */
function estimate( draft: ItemsDraft ): number {
	const number = ( value: string | null ) => Number( value ?? 0 ) || 0;
	return (
		draft.lines.reduce( ( sum, line ) => sum + number( line.quantity ) * number( parsePrice( line.unitPrice ) ), 0 ) +
		draft.extras.reduce( ( sum, extra ) => sum + number( extraTotal( extra ) ), 0 )
	);
}

function stockText( hit: OrderProductHit ): string {
	if ( hit.stockQuantity !== null ) {
		/* translators: %s: quantity in stock. */
		return sprintf( __( '%s in stock', 'counterdesk-for-woocommerce' ), String( hit.stockQuantity ) );
	}
	return {
		instock: __( 'In stock', 'counterdesk-for-woocommerce' ),
		outofstock: __( 'Out of stock', 'counterdesk-for-woocommerce' ),
		onbackorder: __( 'On backorder', 'counterdesk-for-woocommerce' ),
	}[ hit.stockStatus ];
}

interface Props {
	value: ItemsDraft;
	onChange: ( value: ItemsDraft ) => void;
	currency: string;
	problems: Record< string, string >;
	pickerError?: string;
}

export function ItemsEditor( { value, onChange, currency, problems, pickerError }: Props ) {
	const root = useRef< HTMLDivElement >( null );
	const setLine = ( key: string, change: Partial< DraftLine > ) =>
		onChange( { ...value, lines: value.lines.map( ( line ) => ( line.key === key ? { ...line, ...change } : line ) ) } );
	const setExtra = ( key: string, change: Partial< DraftExtra > ) =>
		onChange( { ...value, extras: value.extras.map( ( extra ) => ( extra.key === key ? { ...extra, ...change } : extra ) ) } );
	const remove = ( key: string ) => {
		onChange( {
			lines: value.lines.filter( ( line ) => line.key !== key ),
			extras: value.extras.filter( ( extra ) => extra.key !== key ),
		} );
		// The button that had focus is gone.
		root.current?.focus();
	};

	const addProduct = ( hit: OrderProductHit ) => {
		const same = value.lines.find(
			( line ) => line.id === undefined && line.productId === hit.productId && line.variationId === hit.variationId
		);
		if ( same ) {
			setLine( same.key, { quantity: String( ( Number( same.quantity ) || 0 ) + 1 ) } );
			return;
		}
		onChange( {
			...value,
			lines: [
				...value.lines,
				{
					key: newKey(),
					productId: hit.productId,
					variationId: hit.variationId,
					name: hit.name,
					sku: hit.sku,
					imageUrl: hit.imageUrl,
					quantity: '1',
					unitPrice: hit.price,
					originalPrice: hit.price,
					wholeOnly: true,
					stock: stockText( hit ),
				},
			],
		} );
	};
	const addExtra = ( kind: DraftExtra[ 'kind' ] ) =>
		onChange( {
			...value,
			extras: [
				...value.extras,
				{
					key: newKey(),
					kind,
					name: kind === 'shipping' ? __( 'Shipping', 'counterdesk-for-woocommerce' ) : __( 'Fee', 'counterdesk-for-woocommerce' ),
					total: '',
				},
			],
		} );

	const removeButton = ( key: string, name: string ) => (
		<Button
			size="sm"
			variant="ghost"
			/* translators: %s: item name. */
			aria-label={ sprintf( __( 'Remove %s', 'counterdesk-for-woocommerce' ), name ) }
			onClick={ () => remove( key ) }
		>
			{ __( 'Remove', 'counterdesk-for-woocommerce' ) }
		</Button>
	);
	const labelled = ( label: string, name: string ) => (
		<>
			{ label }
			<span className="sa-sr-only">{ `: ${ name }` }</span>
		</>
	);

	return (
		<div
			ref={ root }
			className="sa-orders-stack"
			role="group"
			aria-label={ __( 'Order items', 'counterdesk-for-woocommerce' ) }
			tabIndex={ -1 }
		>
			<Lookup< OrderProductHit >
				label={ __( 'Add a product', 'counterdesk-for-woocommerce' ) }
				path="/order-lookup/products"
				placeholder={ __( 'Search by name or SKU', 'counterdesk-for-woocommerce' ) }
				itemKey={ ( hit ) => `${ hit.productId }-${ hit.variationId }` }
				error={ pickerError }
				onPick={ addProduct }
				renderItem={ ( hit ) => (
					<>
						{ hit.imageUrl ? (
							<img src={ hit.imageUrl } alt="" width={ 32 } height={ 32 } />
						) : (
							<span className="sa-orders-noimage" aria-hidden="true" />
						) }
						<span className="sa-orders-grow">
							<span className="sa-orders-block">{ hit.name }</span>
							<span className="sa-orders-muted sa-orders-block">
								{ [ hit.sku, stockText( hit ) ].filter( Boolean ).join( ' · ' ) }
							</span>
						</span>
						<span>{ hit.price === '' ? __( 'No price', 'counterdesk-for-woocommerce' ) : money( hit.price, currency ) }</span>
					</>
				) }
			/>
			{ value.lines.length + value.extras.length === 0 ? (
				<p className="sa-orders-muted">{ __( 'No items yet.', 'counterdesk-for-woocommerce' ) }</p>
			) : (
				<ul className="sa-orders-lines sa-orders-edit">
					{ value.lines.map( ( line ) => (
						<li key={ line.key }>
							{ line.imageUrl ? (
								<img src={ line.imageUrl } alt="" width={ 40 } height={ 40 } loading="lazy" />
							) : (
								<span className="sa-orders-noimage" aria-hidden="true" />
							) }
							<div className="sa-orders-grow">
								<div>{ line.name }</div>
								<div className="sa-orders-muted">
									{ [ line.sku, line.stock ].filter( Boolean ).join( ' · ' ) }
								</div>
							</div>
							<div className="sa-orders-edit__fields">
								<TextField
									label={ labelled( __( 'Quantity', 'counterdesk-for-woocommerce' ), line.name ) }
									inputMode={ line.wholeOnly ? 'numeric' : 'decimal' }
									autoComplete="off"
									value={ line.quantity }
									error={ problems[ `${ line.key }.quantity` ] }
									onChange={ ( event ) => setLine( line.key, { quantity: event.target.value } ) }
								/>
								<TextField
									prefix={ currencySign( currency ) }
									label={ labelled( __( 'Unit price', 'counterdesk-for-woocommerce' ), line.name ) }
									inputMode="decimal"
									autoComplete="off"
									value={ line.unitPrice }
									error={ problems[ `${ line.key }.price` ] }
									onChange={ ( event ) => setLine( line.key, { unitPrice: event.target.value } ) }
								/>
								{ removeButton( line.key, line.name ) }
							</div>
						</li>
					) ) }
					{ value.extras.map( ( extra ) => (
						<li key={ extra.key }>
							<div className="sa-orders-grow">
								<TextField
									label={
										extra.kind === 'shipping'
											? __( 'Shipping method name', 'counterdesk-for-woocommerce' )
											: __( 'Fee name', 'counterdesk-for-woocommerce' )
									}
									autoComplete="off"
									value={ extra.name }
									error={ problems[ `${ extra.key }.name` ] }
									onChange={ ( event ) => setExtra( extra.key, { name: event.target.value } ) }
								/>
							</div>
							<div className="sa-orders-edit__fields">
								<TextField
									prefix={ currencySign( currency ) }
									label={ labelled( __( 'Amount', 'counterdesk-for-woocommerce' ), extra.name ) }
									inputMode="decimal"
									autoComplete="off"
									value={ extra.total }
									error={ problems[ `${ extra.key }.total` ] }
									onChange={ ( event ) => setExtra( extra.key, { total: event.target.value } ) }
								/>
								{ removeButton( extra.key, extra.name ) }
							</div>
						</li>
					) ) }
				</ul>
			) }
			<div className="sa-orders-actions">
				<Button size="sm" onClick={ () => addExtra( 'shipping' ) }>
					{ __( 'Add shipping', 'counterdesk-for-woocommerce' ) }
				</Button>
				<Button size="sm" onClick={ () => addExtra( 'fee' ) }>
					{ __( 'Add fee', 'counterdesk-for-woocommerce' ) }
				</Button>
			</div>
			<div>
				<dl className="sa-orders-totals">
					<div className="sa-orders-strong">
						<dt>{ __( 'Estimated subtotal, before tax', 'counterdesk-for-woocommerce' ) }</dt>
						<dd>{ money( estimate( value ), currency ) }</dd>
					</div>
				</dl>
				<p className="sa-orders-muted">
					{ __( 'An estimate only. Tax, discounts and the real total are worked out when you save.', 'counterdesk-for-woocommerce' ) }
				</p>
			</div>
		</div>
	);
}
