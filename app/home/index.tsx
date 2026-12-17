import { useState } from 'react';
import { __, _n, sprintf } from '@wordpress/i18n';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { HomeSummary, OrderRow } from '../../contracts/types';
import { Banner, Button, Card, EmptyState, OrderStatusBadge, Page, Skeleton, Stat, StockBadge } from '../ui';
import { apiGet } from '../lib/api';
import { boot, money, timeAgo } from '../lib/format';
import './home.css';

const ACTIONS: { key: keyof HomeSummary[ 'needsAction' ]; status: string; label: string; hint: string }[] = [
	{ key: 'processing', status: 'processing', label: __( 'To send', 'counterdesk-for-woocommerce' ), hint: __( 'Paid and waiting to be packed', 'counterdesk-for-woocommerce' ) },
	{ key: 'onHold', status: 'on-hold', label: __( 'On hold', 'counterdesk-for-woocommerce' ), hint: __( 'Waiting for you to confirm payment', 'counterdesk-for-woocommerce' ) },
	{ key: 'pending', status: 'pending', label: __( 'Pending payment', 'counterdesk-for-woocommerce' ), hint: __( 'Not paid yet', 'counterdesk-for-woocommerce' ) },
	{ key: 'failed', status: 'failed', label: __( 'Failed', 'counterdesk-for-woocommerce' ), hint: __( 'Payment did not go through', 'counterdesk-for-woocommerce' ) },
];

const orderCount = ( count: number ) =>
	/* translators: %d: number of orders. */
	sprintf( _n( '%d order', '%d orders', count, 'counterdesk-for-woocommerce' ), count );

/** Today is still running, so this always compares with the whole of yesterday and shows its figure. */
function compare( today: number, yesterday: number, show: ( value: number ) => string ): string {
	// Before the first order of the day a percentage says nothing.
	if ( yesterday <= 0 || today === 0 ) {
		return yesterday === 0 && today === 0
			? __( 'None yesterday either', 'counterdesk-for-woocommerce' )
			: /* translators: %s: yesterday's figure. */
			  sprintf( __( 'Yesterday: %s', 'counterdesk-for-woocommerce' ), show( yesterday ) );
	}
	const percent = Math.round( ( Math.abs( today - yesterday ) / yesterday ) * 100 );
	if ( percent === 0 ) {
		/* translators: %s: yesterday's figure. */
		return sprintf( __( 'About the same as all of yesterday (%s)', 'counterdesk-for-woocommerce' ), show( yesterday ) );
	}
	return sprintf(
		today > yesterday
			? /* translators: 1: percentage, 2: yesterday's figure. */
			  __( '%1$d%% more than all of yesterday (%2$s)', 'counterdesk-for-woocommerce' )
			: /* translators: 1: percentage, 2: yesterday's figure. */
			  __( '%1$d%% less than all of yesterday (%2$s)', 'counterdesk-for-woocommerce' ),
		percent,
		show( yesterday )
	);
}

/** "YYYY-MM-DD" is already a store-timezone day, so format it in UTC to keep it on that day. */
function day( date: string, options: Intl.DateTimeFormatOptions ): string {
	return new Intl.DateTimeFormat( boot().locale, { ...options, timeZone: 'UTC' } ).format( new Date( `${ date }T00:00:00Z` ) );
}

function WeekChart( { week }: { week: HomeSummary[ 'week' ] } ) {
	const [ active, setActive ] = useState< number | null >( null );
	const max = Math.max( 0, ...week.map( ( item ) => Number( item.sales ) ) );
	const describe = ( item: HomeSummary[ 'week' ][ number ] ) =>
		/* translators: 1: day, 2: sales amount, 3: order count such as "3 orders". */
		sprintf(
			__( '%1$s: %2$s from %3$s', 'counterdesk-for-woocommerce' ),
			day( item.date, { weekday: 'long', day: 'numeric', month: 'short' } ),
			money( item.sales ),
			orderCount( item.orders )
		);
	const current = active === null ? undefined : week[ active ];

	return (
		<figure className="sa-home-chart">
			<figcaption>
				<span className="sa-home-chart__readout">{ current ? describe( current ) : __( 'Sales per day', 'counterdesk-for-woocommerce' ) }</span>
			</figcaption>
			<ol className="sa-home-chart__bars" onMouseLeave={ () => setActive( null ) }>
				{ week.map( ( item, index ) => (
					<li key={ item.date }>
						<div
							className="sa-home-chart__day"
							role="img"
							aria-label={ describe( item ) }
							tabIndex={ 0 }
							onMouseEnter={ () => setActive( index ) }
							onFocus={ () => setActive( index ) }
							onBlur={ () => setActive( null ) }
						>
							<span className="sa-home-chart__track">
								<span
									className="sa-home-chart__bar"
									style={ { blockSize: `${ max > 0 ? Math.max( 0, ( Number( item.sales ) / max ) * 100 ) : 0 }%` } }
								/>
							</span>
							<span className="sa-home-chart__label">{ day( item.date, { weekday: 'short' } ) }</span>
						</div>
					</li>
				) ) }
			</ol>
		</figure>
	);
}

function OrderLink( { order }: { order: OrderRow } ) {
	const text = `#${ order.number }`;
	return order.type === 'shop_order' ? (
		<Link to={ `/orders/${ order.id }` }>{ text }</Link>
	) : (
		<a href={ order.classicUrl }>{ text }</a>
	);
}

function NeedsAction( { counts }: { counts: HomeSummary[ 'needsAction' ] } ) {
	const waiting = ACTIONS.filter( ( action ) => counts[ action.key ] > 0 );
	if ( ! waiting.length ) {
		return <p className="sa-home-clear">{ __( 'You are all caught up. No orders are waiting on you.', 'counterdesk-for-woocommerce' ) }</p>;
	}
	return (
		<section className="sa-home-section" aria-labelledby="sa-home-waiting">
			<h2 id="sa-home-waiting">{ __( 'Orders waiting for you', 'counterdesk-for-woocommerce' ) }</h2>
			<ul className="sa-home-queue">
				{ waiting.map( ( action ) => (
					<li key={ action.key }>
						<Link to={ `/orders?status=${ action.status }` }>
							<strong>{ counts[ action.key ] }</strong>
							<span>
								{ action.label }
								<small className="sa-home-queue__hint">{ action.hint }</small>
							</span>
						</Link>
					</li>
				) ) }
			</ul>
		</section>
	);
}

function LowStock( { products }: { products: HomeSummary[ 'lowStock' ] } ) {
	return (
		<Card
			title={ __( 'Low stock', 'counterdesk-for-woocommerce' ) }
			actions={ <Link to="/inventory?filter=low">{ __( 'View all low stock', 'counterdesk-for-woocommerce' ) }</Link> }
		>
			{ products.length ? (
				<ul className="sa-home-list">
					{ products.map( ( product ) => (
						<li key={ product.id }>
							<span className="sa-home-list__main">
								<Link to="/inventory?filter=low">{ product.name }</Link>
								{ product.sku && <small>{ product.sku }</small> }
							</span>
							<StockBadge product={ product } />
						</li>
					) ) }
				</ul>
			) : (
				<p>{ __( 'Nothing is running low.', 'counterdesk-for-woocommerce' ) }</p>
			) }
		</Card>
	);
}

function NewStore() {
	const { caps, links } = boot();
	return (
		<Card>
			<EmptyState
				title={ __( 'Your store is ready for its first order', 'counterdesk-for-woocommerce' ) }
				body={ __( 'Check that your products are published and that payments and shipping are set up. New orders and sales will show here.', 'counterdesk-for-woocommerce' ) }
				action={
					<div className="sa-home-links">
						{ caps.products && <Link to="/products">{ __( 'Check your products', 'counterdesk-for-woocommerce' ) }</Link> }
						{ links.settings && <a href={ links.settings }>{ __( 'Review store settings', 'counterdesk-for-woocommerce' ) }</a> }
					</div>
				}
			/>
		</Card>
	);
}

function Summary( { data }: { data: HomeSummary } ) {
	const { caps } = boot();
	const isNew =
		! data.recentOrders.length &&
		Object.values( data.needsAction ).every( ( count ) => count === 0 ) &&
		data.week.every( ( item ) => item.orders === 0 );

	if ( isNew ) {
		return (
			<>
				<NewStore />
				{ caps.products && data.lowStock.length > 0 && <LowStock products={ data.lowStock } /> }
			</>
		);
	}

	const weekSales = data.week.reduce( ( sum, item ) => sum + Number( item.sales ), 0 );
	const weekOrders = data.week.reduce( ( sum, item ) => sum + item.orders, 0 );

	return (
		<>
			<NeedsAction counts={ data.needsAction } />
			<section className="sa-home-section" aria-labelledby="sa-home-performance">
				<h2 id="sa-home-performance">{ __( 'Store performance', 'counterdesk-for-woocommerce' ) }</h2>
				<div className="sa-home-stats">
					<Stat
						label={ __( 'Sales today', 'counterdesk-for-woocommerce' ) }
						value={ money( data.today.sales ) }
						hint={ compare( Number( data.today.sales ), Number( data.yesterday.sales ), money ) }
					/>
					<Stat
						label={ __( 'Orders today', 'counterdesk-for-woocommerce' ) }
						value={ String( data.today.orders ) }
						hint={ compare( data.today.orders, data.yesterday.orders, String ) }
					/>
					<Stat label={ __( 'Sales, last 7 days', 'counterdesk-for-woocommerce' ) } value={ money( weekSales ) } hint={ __( 'Including today', 'counterdesk-for-woocommerce' ) } />
					<Stat label={ __( 'Orders, last 7 days', 'counterdesk-for-woocommerce' ) } value={ String( weekOrders ) } hint={ __( 'Including today', 'counterdesk-for-woocommerce' ) } />
				</div>
				<div className="sa-home-week">
					<WeekChart week={ data.week } />
				</div>
			</section>
			<div className="sa-home-columns">
				<Card
					title={ __( 'Recent orders', 'counterdesk-for-woocommerce' ) }
					actions={ <Link to="/orders">{ __( 'View all orders', 'counterdesk-for-woocommerce' ) }</Link> }
				>
					{ data.recentOrders.length ? (
						<ul className="sa-home-list">
							{ data.recentOrders.map( ( order ) => (
								<li key={ order.id }>
									<span className="sa-home-list__main">
										<span>
											<OrderLink order={ order } /> { order.customerName || __( 'Guest', 'counterdesk-for-woocommerce' ) }
										</span>
										<small>{ timeAgo( order.dateCreated ) }</small>
									</span>
									<OrderStatusBadge status={ order.status } label={ order.statusLabel } />
									<span className="sa-home-list__total">{ money( order.total, order.currency ) }</span>
								</li>
							) ) }
						</ul>
					) : (
						<p>{ __( 'No recent orders.', 'counterdesk-for-woocommerce' ) }</p>
					) }
				</Card>
				{ caps.products && <LowStock products={ data.lowStock } /> }
			</div>
		</>
	);
}

export default function Home() {
	const { data, error, refetch, isFetching } = useQuery( {
		queryKey: [ 'home' ],
		queryFn: ( { signal } ) => apiGet< HomeSummary >( '/home', {}, signal ),
		refetchInterval: 60_000,
		refetchIntervalInBackground: false,
	} );

	return (
		<Page title={ data ? day( data.week[ data.week.length - 1 ].date, { weekday: 'long', day: 'numeric', month: 'long' } ) : __( 'Home', 'counterdesk-for-woocommerce' ) }>
			<div className="sa-home">
				{ error && (
					<Banner
						tone={ data ? 'warning' : 'danger' }
						actions={
							<Button size="sm" loading={ isFetching } onClick={ () => void refetch() }>
								{ __( 'Try again', 'counterdesk-for-woocommerce' ) }
							</Button>
						}
					>
						{ data ? __( 'Could not refresh. These figures may be out of date.', 'counterdesk-for-woocommerce' ) : error.message }
					</Banner>
				) }
				{ data && <Summary data={ data } /> }
				{ ! data && ! error && (
					<Card>
						<Skeleton lines={ 10 } />
					</Card>
				) }
			</div>
		</Page>
	);
}
