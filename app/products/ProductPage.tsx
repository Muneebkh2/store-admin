import { __ } from '@wordpress/i18n';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { ProductDetail } from '../../contracts/types';
import { ProductExtensions } from '../compat/parts';
import { ApiError, apiGet } from '../lib/api';
import { Badge, Banner, Button, Card, EmptyState, Page, Skeleton, Stat, StockBadge } from '../ui';
import { PriceText } from './PriceCell';
import { ProductEditor } from './ProductEditor';
import { statusLabel } from './form';
import { productKey } from './useProductActions';

/** Grouped, external, subscription and other types this editor must not touch. */
function ReadOnlyProduct( { product }: { product: ProductDetail } ) {
	const { row } = product;
	const classic = (
		<a className="sa-button sa-button--primary sa-button--md" href={ product.classicUrl }>
			{ __( 'Open classic view', 'counterdesk-for-woocommerce' ) }
		</a>
	);
	return (
		<Page title={ row.name || __( '(no name)', 'counterdesk-for-woocommerce' ) } back={ <Link to="/products">{ __( 'All products', 'counterdesk-for-woocommerce' ) }</Link> } actions={ classic }>
			<ProductExtensions productId={ product.id } />
			<Banner>{ __( 'This kind of product has settings that Counterdesk cannot edit yet. Use the classic view to change it, so nothing gets lost.', 'counterdesk-for-woocommerce' ) }</Banner>
			<Card>
				<div className="sa-product-sizes">
					<Stat label={ __( 'Status', 'counterdesk-for-woocommerce' ) } value={ <Badge>{ statusLabel( row.status ) }</Badge> } />
					<Stat label={ __( 'Type', 'counterdesk-for-woocommerce' ) } value={ row.type } />
					<Stat label={ __( 'Price', 'counterdesk-for-woocommerce' ) } value={ <PriceText row={ row } /> } />
					<Stat label={ __( 'Stock', 'counterdesk-for-woocommerce' ) } value={ <StockBadge product={ row } /> } hint={ row.sku } />
				</div>
			</Card>
		</Page>
	);
}

export function NewProductPage() {
	return <ProductEditor key="new" live={ null } />;
}

export function EditProductPage() {
	const param = useParams().id ?? '';
	const id = /^[1-9]\d*$/.test( param ) ? Number( param ) : 0;
	const query = useQuery( {
		queryKey: productKey( id ),
		queryFn: ( { signal } ) => apiGet< ProductDetail >( `/products/${ id }`, {}, signal ),
		enabled: id > 0,
		staleTime: 0,
	} );
	const product = query.data;

	if ( product ) {
		return product.editable ? <ProductEditor key={ id } live={ product } /> : <ReadOnlyProduct product={ product } />;
	}
	const missing = id === 0 || ( query.error instanceof ApiError && query.error.status === 404 );
	return (
		<Page title={ __( 'Product', 'counterdesk-for-woocommerce' ) } back={ <Link to="/products">{ __( 'All products', 'counterdesk-for-woocommerce' ) }</Link> }>
			{ missing && <EmptyState title={ __( 'Product not found', 'counterdesk-for-woocommerce' ) } body={ __( 'It may have been deleted or moved to trash.', 'counterdesk-for-woocommerce' ) } /> }
			{ ! missing && query.error && (
				<Banner
					tone="danger"
					actions={
						<Button size="sm" loading={ query.isFetching } onClick={ () => void query.refetch() }>
							{ __( 'Retry', 'counterdesk-for-woocommerce' ) }
						</Button>
					}
				>
					{ query.error.message }
				</Banner>
			) }
			{ ! missing && ! query.error && <Skeleton lines={ 10 } /> }
		</Page>
	);
}
