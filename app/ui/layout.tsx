import type { ReactNode } from 'react';
import { __ } from '@wordpress/i18n';

export function Page( {
	title,
	back,
	actions,
	children,
}: {
	title: ReactNode;
	/** Link to the list this page belongs to. */
	back?: ReactNode;
	actions?: ReactNode;
	children?: ReactNode;
} ) {
	return (
		<div className="sa-page">
			{ back && (
				<div className="sa-page__back">
					<svg viewBox="0 0 20 20" aria-hidden="true">
						<path d="M16.5 10h-13M8 5.5 3.5 10 8 14.5" />
					</svg>
					{ back }
				</div>
			) }
			<header className="sa-page__header">
				<h1 className="sa-page__title">{ title }</h1>
				{ actions && <div className="sa-page__actions">{ actions }</div> }
			</header>
			{ children }
		</div>
	);
}

export function Card( { title, actions, children }: { title?: ReactNode; actions?: ReactNode; children?: ReactNode } ) {
	return (
		<section className="sa-card">
			{ ( title || actions ) && (
				<header className="sa-card__header">
					{ title && <h2 className="sa-card__title">{ title }</h2> }
					{ actions && <div className="sa-card__actions">{ actions }</div> }
				</header>
			) }
			<div className="sa-card__body">{ children }</div>
		</section>
	);
}

/** White frame around a table and the search and filters that belong to it. */
export function ListFrame( { filters, children }: { filters: ReactNode; children: ReactNode } ) {
	return (
		<div className="sa-list">
			<div className="sa-list__bar">{ filters }</div>
			{ children }
		</div>
	);
}

export function Banner( {
	tone = 'info',
	children,
	actions,
}: {
	tone?: 'info' | 'warning' | 'danger';
	children: ReactNode;
	actions?: ReactNode;
} ) {
	return (
		<div className={ `sa-banner sa-banner--${ tone }` } role={ tone === 'danger' ? 'alert' : 'status' }>
			<div className="sa-banner__body">{ children }</div>
			{ actions && <div className="sa-banner__actions">{ actions }</div> }
		</div>
	);
}

export function EmptyState( { title, body, action }: { title: ReactNode; body?: ReactNode; action?: ReactNode } ) {
	return (
		<div className="sa-empty">
			<p className="sa-empty__title">{ title }</p>
			{ body && <div className="sa-empty__body">{ body }</div> }
			{ action && <div className="sa-empty__action">{ action }</div> }
		</div>
	);
}

export function Skeleton( { lines = 3 }: { lines?: number } ) {
	return (
		<div className="sa-skeleton" role="status">
			<span className="sa-sr-only">{ __( 'Loading', 'counterdesk-for-woocommerce' ) }</span>
			{ Array.from( { length: lines }, ( _, index ) => (
				<span key={ index } className="sa-skeleton__line" aria-hidden="true" />
			) ) }
		</div>
	);
}

export function Stat( { label, value, hint }: { label: ReactNode; value: ReactNode; hint?: ReactNode } ) {
	return (
		<div className="sa-stat">
			<div className="sa-stat__label">{ label }</div>
			<div className="sa-stat__value">{ value }</div>
			{ hint && <div className="sa-stat__hint">{ hint }</div> }
		</div>
	);
}
