import { __ } from '@wordpress/i18n';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import type { Address, CustomerDetail, OrderRow } from '../../contracts/types';
import { Badge, Banner, Button, Card, DataTable, EmptyState, OrderStatusBadge, Page, Skeleton, Stat } from '../ui';
import type { Column } from '../ui';
import { ApiError, apiGet } from '../lib/api';
import { boot, dateShort, money } from '../lib/format';
import { countryName, customerName } from './helpers';

const ORDER_COLUMNS: Column< OrderRow >[] = [
	{
		id: 'order',
		header: __( 'Order', 'counterdesk-for-woocommerce' ),
		render: ( order ) =>
			order.type === 'shop_order' && boot().caps.orders ? (
				<Link to={ `/orders/${ order.id }` }>#{ order.number }</Link>
			) : (
				<a href={ order.classicUrl }>#{ order.number }</a>
			),
	},
	{ id: 'date', header: __( 'Date', 'counterdesk-for-woocommerce' ), render: ( order ) => dateShort( order.dateCreated ) },
	{
		id: 'status',
		header: __( 'Status', 'counterdesk-for-woocommerce' ),
		render: ( order ) => <OrderStatusBadge status={ order.status } label={ order.statusLabel } />,
	},
	{ id: 'total', header: __( 'Total', 'counterdesk-for-woocommerce' ), align: 'end', render: ( order ) => money( order.total, order.currency ) },
];

function AddressBlock( { address, empty }: { address: Address | null; empty: string } ) {
	const lines = address
		? [
				[ address.firstName, address.lastName ].filter( Boolean ).join( ' ' ),
				address.company,
				address.address1,
				address.address2,
				[ address.city, address.state, address.postcode ].filter( Boolean ).join( ', ' ),
				countryName( address.country ),
		  ].filter( Boolean )
		: [];
	const phone = address?.phone;
	if ( ! lines.length && ! phone ) {
		return <p className="sa-customer-muted">{ empty }</p>;
	}
	return (
		<address className="sa-customer-address">
			{ lines.map( ( line, index ) => (
				<span key={ index }>{ line }</span>
			) ) }
			{ phone && (
				<a href={ `tel:${ phone.replace( /[^\d+]/g, '' ) }` }>
					<bdi>{ phone }</bdi>
				</a>
			) }
		</address>
	);
}

export default function CustomerProfile() {
	const id = Number( useParams().id );
	const valid = Number.isInteger( id ) && id > 0;
	const { data: customer, error, refetch, isFetching } = useQuery( {
		queryKey: [ 'customers', 'detail', id ],
		queryFn: ( { signal } ) => apiGet< CustomerDetail >( `/customers/${ id }`, {}, signal ),
		enabled: valid,
	} );
	const back = <Link to="/customers">{ __( 'All customers', 'counterdesk-for-woocommerce' ) }</Link>;

	if ( ! valid || ( error instanceof ApiError && error.status === 404 ) ) {
		return (
			<Page title={ __( 'Customer', 'counterdesk-for-woocommerce' ) }>
				<EmptyState
					title={ __( 'Customer not found', 'counterdesk-for-woocommerce' ) }
					body={ __( 'They may have been deleted, or the link is wrong.', 'counterdesk-for-woocommerce' ) }
					action={ back }
				/>
			</Page>
		);
	}

	const errorBanner = error && (
		<Banner
			tone="danger"
			actions={
				<Button size="sm" loading={ isFetching } onClick={ () => void refetch() }>
					{ __( 'Try again', 'counterdesk-for-woocommerce' ) }
				</Button>
			}
		>
			{ error.message }
		</Banner>
	);

	if ( ! customer ) {
		return (
			<Page title={ __( 'Customer', 'counterdesk-for-woocommerce' ) } back={ back }>
				{ errorBanner || (
					<Card>
						<Skeleton lines={ 8 } />
					</Card>
				) }
			</Page>
		);
	}

	return (
		<Page
			title={ customerName( customer ) }
			back={ back }
			actions={
				<div className="sa-customer-actions">
					{ customer.classicUrl && <a href={ customer.classicUrl }>{ __( 'Open classic view', 'counterdesk-for-woocommerce' ) }</a> }
				</div>
			}
		>
			<div className="sa-customer-profile">
				{ errorBanner }
				<div className="sa-customer-identity">
					{ customer.email ? (
						<a href={ `mailto:${ encodeURIComponent( customer.email ).replace( /%40/g, '@' ) }` }>{ customer.email }</a>
					) : (
						<span className="sa-customer-muted">{ __( 'No email address', 'counterdesk-for-woocommerce' ) }</span>
					) }
					{ customer.userId === null && <Badge>{ __( 'Guest', 'counterdesk-for-woocommerce' ) }</Badge> }
					{ customer.registered && (
						<span className="sa-customer-muted">
							{ __( 'Registered', 'counterdesk-for-woocommerce' ) } { dateShort( customer.registered ) }
						</span>
					) }
				</div>
				<Card>
					<div className="sa-customer-stats">
						<Stat label={ __( 'Lifetime value', 'counterdesk-for-woocommerce' ) } value={ money( customer.totalSpent ) } />
						<Stat label={ __( 'Orders', 'counterdesk-for-woocommerce' ) } value={ String( customer.orderCount ) } />
						<Stat
							label={ __( 'Average order', 'counterdesk-for-woocommerce' ) }
							value={ customer.orderCount ? money( customer.averageOrder ) : '—' }
						/>
					</div>
				</Card>
				<Card title={ __( 'Recent orders', 'counterdesk-for-woocommerce' ) }>
					<DataTable< OrderRow >
						columns={ ORDER_COLUMNS }
						rows={ customer.recentOrders }
						getRowId={ ( order ) => order.id }
						empty={
							<EmptyState
								title={ __( 'No orders yet', 'counterdesk-for-woocommerce' ) }
								body={ __( 'Orders this customer places will show here.', 'counterdesk-for-woocommerce' ) }
							/>
						}
					/>
				</Card>
				<div className="sa-customer-addresses">
					<Card title={ __( 'Billing address', 'counterdesk-for-woocommerce' ) }>
						<AddressBlock address={ customer.billing } empty={ __( 'No billing address saved.', 'counterdesk-for-woocommerce' ) } />
					</Card>
					<Card title={ __( 'Shipping address', 'counterdesk-for-woocommerce' ) }>
						<AddressBlock address={ customer.shipping } empty={ __( 'No shipping address saved.', 'counterdesk-for-woocommerce' ) } />
					</Card>
				</div>
			</div>
		</Page>
	);
}
