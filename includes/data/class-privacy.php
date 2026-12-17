<?php
/**
 * Personal data export and erasure for the stock log (staff names).
 *
 * @package Counterdesk
 */

namespace Counterdesk\Data;

defined( 'ABSPATH' ) || exit;

final class Privacy {
	private const PER_PAGE = 100;

	public static function register(): void {
		add_filter( 'wp_privacy_personal_data_exporters', array( self::class, 'exporters' ) );
		add_filter( 'wp_privacy_personal_data_erasers', array( self::class, 'erasers' ) );
	}

	public static function exporters( array $exporters ): array {
		$exporters['counterdesk-stock-log'] = array(
			'exporter_friendly_name' => __( 'Counterdesk stock log', 'counterdesk-for-woocommerce' ),
			'callback'               => array( self::class, 'export' ),
		);
		return $exporters;
	}

	public static function erasers( array $erasers ): array {
		$erasers['counterdesk-stock-log'] = array(
			'eraser_friendly_name' => __( 'Counterdesk stock log', 'counterdesk-for-woocommerce' ),
			'callback'             => array( self::class, 'erase' ),
		);
		return $erasers;
	}

	public static function export( string $email, int $page = 1 ): array {
		global $wpdb;
		$user = get_user_by( 'email', $email );
		if ( ! $user ) {
			return array(
				'data' => array(),
				'done' => true,
			);
		}
		$table = Schema::table();
		$rows  = $wpdb->get_results( // phpcs:ignore WordPress.DB
			$wpdb->prepare(
				"SELECT * FROM {$table} WHERE user_id = %d ORDER BY id ASC LIMIT %d OFFSET %d", // phpcs:ignore WordPress.DB
				$user->ID,
				self::PER_PAGE,
				( max( 1, $page ) - 1 ) * self::PER_PAGE
			)
		);
		$data  = array();
		foreach ( $rows as $row ) {
			$data[] = array(
				'group_id'    => 'counterdesk-stock-log',
				'group_label' => __( 'Stock changes', 'counterdesk-for-woocommerce' ),
				'item_id'     => 'stock-log-' . $row->id,
				'data'        => array(
					array(
						'name'  => __( 'Staff name', 'counterdesk-for-woocommerce' ),
						'value' => $row->user_name,
					),
					array(
						'name'  => __( 'Product', 'counterdesk-for-woocommerce' ),
						'value' => $row->product_name,
					),
					array(
						'name'  => __( 'Change', 'counterdesk-for-woocommerce' ),
						'value' => $row->delta,
					),
					array(
						'name'  => __( 'Reason', 'counterdesk-for-woocommerce' ),
						'value' => $row->reason,
					),
					array(
						'name'  => __( 'Date (UTC)', 'counterdesk-for-woocommerce' ),
						'value' => $row->date_created_gmt,
					),
				),
			);
		}
		return array(
			'data' => $data,
			'done' => count( $rows ) < self::PER_PAGE,
		);
	}

	/** Keeps the stock history but removes who made each change. */
	public static function erase( string $email, int $page = 1 ): array { // phpcs:ignore Generic.CodeAnalysis.UnusedFunctionParameter
		global $wpdb;
		$user    = get_user_by( 'email', $email );
		$removed = 0;
		$failed  = false;
		if ( $user ) {
			$table   = Schema::table();
			$result  = $wpdb->query( // phpcs:ignore WordPress.DB
				$wpdb->prepare(
					"UPDATE {$table} SET user_id = 0, user_name = '' WHERE user_id = %d LIMIT %d", // phpcs:ignore WordPress.DB
					$user->ID,
					self::PER_PAGE
				)
			);
			$failed  = false === $result;
			$removed = (int) $result;
		}
		return array(
			'items_removed'  => $removed > 0,
			'items_retained' => $failed,
			'messages'       => $failed ? array( __( 'The stock log could not be anonymised.', 'counterdesk-for-woocommerce' ) ) : array(),
			'done'           => $removed < self::PER_PAGE,
		);
	}
}
