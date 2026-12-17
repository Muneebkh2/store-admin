import { __, sprintf } from '@wordpress/i18n';
import { useQuery } from '@tanstack/react-query';
import type { CompatPlugin, CompatReport, CompatTier, ISODate } from '../../contracts/types';
import { apiGet } from '../lib/api';
import { dateTime } from '../lib/format';
import { Badge, Banner, Card, DataTable, EmptyState, Page } from '../ui';
import type { Column, Tone } from '../ui';
import './compat.css';

/** The server also says how complete its scan is (see docs/decisions/0004-compatibility-scan.md). */
type Report = CompatReport & { scan: { scannedAt: ISODate | null; complete: boolean; url: string } };
type Row = CompatPlugin & { index: number };

const TIERS: CompatTier[] = [ 'native', 'bridged', 'classic' ];

const TONES: Record< CompatTier, Tone > = { native: 'success', bridged: 'info', classic: 'warning' };

const tierLabel = ( tier: CompatTier ): string =>
	( {
		native: __( 'Works here', 'counterdesk-for-woocommerce' ),
		bridged: __( 'Connected', 'counterdesk-for-woocommerce' ),
		classic: __( 'Classic view', 'counterdesk-for-woocommerce' ),
	} )[ tier ];

const tierText = ( tier: CompatTier ): string =>
	( {
		native: __( 'We found nothing on orders or products that is missing here.', 'counterdesk-for-woocommerce' ),
		bridged: __( 'What it adds to orders can be used from here.', 'counterdesk-for-woocommerce' ),
		classic: __( 'Some of what it adds only shows in the classic WooCommerce screens.', 'counterdesk-for-woocommerce' ),
	} )[ tier ];

const columns = (): Column< Row >[] => [
	{
		id: 'plugin',
		header: __( 'Plugin', 'counterdesk-for-woocommerce' ),
		render: ( row ) => (
			<div className="sa-compat__plugin">
				<strong>{ row.name }</strong>
				{ row.version && (
					<span className="sa-compat__muted">
						{ /* translators: %s: version number */ sprintf( __( 'Version %s', 'counterdesk-for-woocommerce' ), row.version ) }
					</span>
				) }
				<Badge tone={ TONES[ row.tier ] }>{ tierLabel( row.tier ) }</Badge>
			</div>
		),
	},
	{
		id: 'findings',
		header: __( 'What it adds', 'counterdesk-for-woocommerce' ),
		render: ( row ) => (
			<>
				{ row.findings.length > 0 ? (
					<ul className="sa-compat__findings">
						{ row.findings.map( ( finding ) => (
							<li key={ finding }>{ finding }</li>
						) ) }
					</ul>
				) : (
					tierText( row.tier )
				) }
				<p className="sa-compat__muted">{ row.advice }</p>
			</>
		),
	},
];

export default function CompatibilityReport() {
	const query = useQuery( {
		queryKey: [ 'compat', 'report' ],
		queryFn: ( { signal } ) => apiGet< Report >( '/compat', {}, signal ),
		staleTime: 0,
	} );
	const report = query.data;
	const scanLink = ( label: string, primary = false ) =>
		report && (
			<a className={ `sa-button sa-button--${ primary ? 'primary' : 'secondary' }` } href={ report.scan.url }>
				{ label }
			</a>
		);
	const scanned = report?.scan.complete ?? false;

	return (
		<Page
			title={ __( 'Plugin compatibility', 'counterdesk-for-woocommerce' ) }
			actions={ scanned && scanLink( __( 'Scan again', 'counterdesk-for-woocommerce' ) ) }
		>
			<div className="sa-compat">
				<p className="sa-compat__intro">
					{ __( 'Other plugins can add details to orders and products. This page shows which of them work here and which need the classic WooCommerce screens.', 'counterdesk-for-woocommerce' ) }
				</p>
				{ report?.untested && (
					<Banner tone="warning">
						{ sprintf(
							/* translators: 1: installed WooCommerce version, 2: tested WooCommerce version */
							__( 'Your store runs WooCommerce %1$s. Counterdesk was tested up to %2$s. If something looks wrong, use the classic view.', 'counterdesk-for-woocommerce' ),
							report.wooVersion,
							report.testedWooVersion
						) }
					</Banner>
				) }
				{ report && ! scanned && (
					<Banner tone="info" actions={ scanLink( __( 'Scan now', 'counterdesk-for-woocommerce' ), true ) }>
						{ __( 'Your plugins have not been fully scanned yet, so this list may be incomplete. A scan takes a few seconds and changes nothing in your store.', 'counterdesk-for-woocommerce' ) }
					</Banner>
				) }
				<DataTable< Row >
					columns={ columns() }
					rows={ ( report?.plugins ?? [] ).map( ( plugin, index ) => ( { ...plugin, index } ) ) }
					getRowId={ ( row ) => row.index }
					loading={ query.isPending }
					error={ query.error && ! report ? query.error.message : null }
					onRetry={ () => void query.refetch() }
					empty={
						scanned ? (
							<EmptyState
								title={ __( 'No other plugins are active', 'counterdesk-for-woocommerce' ) }
								body={ __( 'Nothing is missing from your orders and products here.', 'counterdesk-for-woocommerce' ) }
							/>
						) : (
							<EmptyState
								title={ __( 'Nothing found yet', 'counterdesk-for-woocommerce' ) }
								body={ __( 'Run a scan to check your plugins.', 'counterdesk-for-woocommerce' ) }
							/>
						)
					}
				/>
				{ report?.scan.scannedAt && (
					<p className="sa-compat__muted">
						{ /* translators: %s: date and time */ sprintf( __( 'Last scan: %s', 'counterdesk-for-woocommerce' ), dateTime( report.scan.scannedAt ) ) }
					</p>
				) }
				<Card title={ __( 'What the labels mean', 'counterdesk-for-woocommerce' ) }>
					<dl className="sa-compat__tiers">
						{ TIERS.map( ( tier ) => [
							<dt key={ `${ tier }-label` }>
								<Badge tone={ TONES[ tier ] }>{ tierLabel( tier ) }</Badge>
							</dt>,
							<dd key={ `${ tier }-text` }>{ tierText( tier ) }</dd>,
						] ) }
					</dl>
				</Card>
			</div>
		</Page>
	);
}
