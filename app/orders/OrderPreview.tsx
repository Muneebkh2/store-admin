import { Link, useLocation } from 'react-router-dom';
import { __ } from '@wordpress/i18n';
import type { OrderRow } from '../../contracts/types';
import { dateTime } from '../lib/format';
import { Banner, Button, OrderStatusBadge, SidePanel, Skeleton } from '../ui';
import { markAsLabel, nextStatus, orderTitle } from './helpers';
import { OrderCustomer, OrderLines, OrderTotals } from './OrderParts';
import { useOrderStatus } from './useOrder';

export function OrderPreview( { row, onClose }: { row: OrderRow; onClose: () => void } ) {
	const { search } = useLocation();
	const { query, order, changeStatus, saving, conflict, conflictBanner, dialog } = useOrderStatus( row.id );
	const next = order ? nextStatus( order.status ) : null;

	return (
		<>
			<SidePanel
				open
				title={ orderTitle( row.number ) }
				onClose={ onClose }
				footer={
					<div className="sa-orders-actions">
						{ next && (
							<Button
								variant="primary"
								loading={ saving }
								disabled={ saving || conflict }
								onClick={ () => changeStatus( next ) }
							>
								{ markAsLabel( next ) }
							</Button>
						) }
						<Link className="sa-orders-link" to={ `/orders/${ row.id }` } state={ { search } }>
							{ __( 'Open full order', 'counterdesk-for-woocommerce' ) }
						</Link>
					</div>
				}
			>
				<div className="sa-orders-stack">
					{ conflictBanner }
					{ query.error && (
						<Banner
							tone="danger"
							actions={
								<Button size="sm" loading={ query.isFetching } onClick={ () => void query.refetch() }>
									{ __( 'Try again', 'counterdesk-for-woocommerce' ) }
								</Button>
							}
						>
							{ query.error.message }
						</Banner>
					) }
					{ query.isPending && <Skeleton lines={ 8 } /> }
					{ order && (
						<>
							<div className="sa-orders-meta">
								<OrderStatusBadge status={ order.status } label={ order.statusLabel } />
								<span className="sa-orders-muted">{ dateTime( order.dateCreated ) }</span>
								<span className="sa-orders-muted">{ order.paymentMethodTitle }</span>
							</div>
							<OrderLines order={ order } />
							<OrderTotals order={ order } />
							<OrderCustomer order={ order } />
						</>
					) }
				</div>
			</SidePanel>
			{ dialog }
		</>
	);
}
