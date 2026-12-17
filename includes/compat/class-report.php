<?php
/**
 * Turns findings into tiers and plain language.
 *
 * @package Counterdesk
 */

namespace Counterdesk\Compat;

defined( 'ABSPATH' ) || exit;

final class Report {
	public const TESTED_WOO = '11.3';

	/** Kinds that mean a single order or product has more to show in the classic view. */
	private const ON_RECORD = array(
		'order'   => array( 'order_box', 'order_box_hook', 'order_save', 'order_field', 'order_action_admin' ),
		'product' => array( 'product_box', 'product_box_hook', 'product_tab', 'product_save', 'product_field' ),
	);

	/** @return array<string, array<string, string[]>> Source, then kind, then labels. */
	private static function findings( array $snapshot ): array {
		$live   = Scanner::registered();
		$result = array();
		foreach ( array_merge( $snapshot['findings'], $live ) as list( $source, $kind, $label ) ) {
			$result[ $source ][ $kind ][ $label ] = $label;
		}
		$bridged = array();
		foreach ( $live as list( $source, $kind ) ) {
			$bridged[ $source ] = ( $bridged[ $source ] ?? false ) || 'order_action' === $kind;
		}
		foreach ( $result as $source => $kinds ) {
			// Seen in wp-admin but not here: the plugin only loads its actions when is_admin() is true.
			if ( isset( $kinds['order_action'] ) && empty( $bridged[ $source ] ) ) {
				unset( $result[ $source ]['order_action'] );
				$result[ $source ]['order_action_admin'] = array( '' => '' );
			}
			foreach ( array( 'order', 'product' ) as $area ) {
				// The named boxes say more than "adds boxes".
				if ( isset( $kinds[ $area . '_box' ] ) ) {
					unset( $result[ $source ][ $area . '_box_hook' ] );
				}
			}
		}
		return $result;
	}

	private static function sentence( string $kind, string $label ): string {
		return match ( $kind ) {
			/* translators: %s: box title */
			'order_box'          => sprintf( __( 'Box on the order page: %s', 'counterdesk-for-woocommerce' ), $label ),
			/* translators: %s: box title */
			'product_box'        => sprintf( __( 'Box on the product page: %s', 'counterdesk-for-woocommerce' ), $label ),
			/* translators: %s: order type name */
			'order_type'         => sprintf( __( 'Its own kind of order: %s', 'counterdesk-for-woocommerce' ), $label ),
			'order_box_hook'     => __( 'Boxes on the order page', 'counterdesk-for-woocommerce' ),
			'product_box_hook'   => __( 'Boxes on the product page', 'counterdesk-for-woocommerce' ),
			'order_action'       => __( 'Order actions', 'counterdesk-for-woocommerce' ),
			'order_action_admin' => __( 'Order actions that only load in the classic admin', 'counterdesk-for-woocommerce' ),
			'order_button'       => __( 'Buttons in the classic orders list', 'counterdesk-for-woocommerce' ),
			'order_save'         => __( 'Extra details saved with an order', 'counterdesk-for-woocommerce' ),
			'order_field'        => __( 'Details or fields on the order page', 'counterdesk-for-woocommerce' ),
			'order_column'       => __( 'Columns in the classic orders list', 'counterdesk-for-woocommerce' ),
			'order_bulk'         => __( 'Bulk actions in the classic orders list', 'counterdesk-for-woocommerce' ),
			'product_tab'        => __( 'Tabs in the product data box', 'counterdesk-for-woocommerce' ),
			'product_save'       => __( 'Extra details saved with a product', 'counterdesk-for-woocommerce' ),
			'product_field'      => __( 'Fields in the product data box', 'counterdesk-for-woocommerce' ),
			'product_column'     => __( 'Columns in the classic products list', 'counterdesk-for-woocommerce' ),
			'product_bulk'       => __( 'Bulk actions in the classic products list', 'counterdesk-for-woocommerce' ),
			'product_type'       => __( 'Its own product types', 'counterdesk-for-woocommerce' ),
			default              => $kind,
		};
	}

	private static function advice( string $tier, array $kinds ): string {
		if ( 'native' === $tier ) {
			return __( 'Nothing to do.', 'counterdesk-for-woocommerce' );
		}
		if ( 'bridged' === $tier ) {
			return __( 'Run its order actions from the order page here.', 'counterdesk-for-woocommerce' );
		}
		$names    = implode( ' ', array_keys( $kinds ) );
		$orders   = str_contains( $names, 'order_' );
		$products = str_contains( $names, 'product_' );
		$advice   = match ( true ) {
			$orders && $products => __( 'Use the classic view of an order or product for what this plugin adds.', 'counterdesk-for-woocommerce' ),
			$orders              => __( 'Use the classic view of an order for what this plugin adds.', 'counterdesk-for-woocommerce' ),
			default              => __( 'Use the classic view of a product for what this plugin adds.', 'counterdesk-for-woocommerce' ),
		};
		return isset( $kinds['order_action'] ) ? $advice . ' ' . __( 'Its order actions also work here.', 'counterdesk-for-woocommerce' ) : $advice;
	}

	public static function build(): array {
		$snapshot = Scanner::snapshot();
		$findings = self::findings( $snapshot );
		if ( Scanner::is_complete( $snapshot ) ) {
			// Only a complete scan may say that a plugin adds nothing.
			$own = array( plugin_basename( COUNTERDESK_FILE ), plugin_basename( WC_PLUGIN_FILE ) );
			$findings += array_fill_keys( array_diff( Attribution::active_plugins(), $own ), array() );
		}
		$plugins = array();
		foreach ( $findings as $source => $kinds ) {
			$tier  = match ( true ) {
				! $kinds                              => 'native',
				array( 'order_action' ) === array_keys( $kinds ) => 'bridged',
				default                               => 'classic',
			};
			$lines = array();
			foreach ( $kinds as $kind => $labels ) {
				foreach ( $labels as $label ) {
					$lines[] = self::sentence( $kind, $label );
				}
			}
			$plugins[] = array( 'file' => $source ) + Attribution::describe( $source ) + array(
				'tier'     => $tier,
				'findings' => $lines,
				'advice'   => self::advice( $tier, $kinds ),
			);
		}
		$rank = array(
			'classic' => 0,
			'bridged' => 1,
			'native'  => 2,
		);
		usort( $plugins, static fn( array $a, array $b ): int => array( $rank[ $a['tier'] ], strtolower( $a['name'] ) ) <=> array( $rank[ $b['tier'] ], strtolower( $b['name'] ) ) );
		return array(
			'plugins'          => $plugins,
			'wooVersion'       => WC_VERSION,
			'testedWooVersion' => self::TESTED_WOO,
			'untested'         => self::is_untested( WC_VERSION ),
			'scan'             => array(
				'scannedAt' => $snapshot['time'] ? gmdate( 'Y-m-d\TH:i:s\Z', $snapshot['time'] ) : null,
				'complete'  => Scanner::is_complete( $snapshot ),
				'url'       => Scanner::scan_url(),
			),
		);
	}

	public static function is_untested( string $version ): bool {
		return version_compare( implode( '.', array_slice( explode( '.', $version ), 0, 2 ) ), self::TESTED_WOO, '>' );
	}

	/** @return array|null ExtensionNotice, or null when nothing is known to be missing. */
	public static function notice( string $area, string $classic_url ): ?array {
		$plugins = array();
		$boxes   = array();
		foreach ( self::findings( Scanner::snapshot() ) as $source => $kinds ) {
			if ( array_intersect( self::ON_RECORD[ $area ], array_keys( $kinds ) ) ) {
				$plugins[] = Attribution::describe( $source )['name'];
				$boxes     = array_merge( $boxes, array_values( $kinds[ $area . '_box' ] ?? array() ) );
			}
		}
		return $plugins ? array(
			'plugins'    => $plugins,
			'boxes'      => array_values( array_unique( $boxes ) ),
			'classicUrl' => $classic_url,
		) : null;
	}
}
