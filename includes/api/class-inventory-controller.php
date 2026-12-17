<?php
/**
 * Inventory: stock list, relative adjustments and their log.
 *
 * @package Counterdesk
 */

namespace Counterdesk\Api;

use Counterdesk\Data\Product_Query;
use Counterdesk\Data\Schema;
use Counterdesk\Data\Serializer;
use WP_Error;
use WP_REST_Request;

defined( 'ABSPATH' ) || exit;

final class Inventory_Controller extends Controller {
	public function register_routes(): void {
		register_rest_route(
			self::NS,
			'/inventory',
			array(
				'methods'             => 'GET',
				'callback'            => array( $this, 'index' ),
				'permission_callback' => self::can( 'edit_products' ),
				'args'                => self::list_args(
					array(
						'search' => self::text_arg(),
						'filter' => self::choice_arg( array( 'all', 'low', 'out' ), 'all' ),
					)
				),
			)
		);
		register_rest_route(
			self::NS,
			'/inventory/(?P<id>\d+)/adjust',
			array(
				'methods'             => 'POST',
				'callback'            => array( $this, 'adjust' ),
				'permission_callback' => array( $this, 'can_edit_product' ),
				'args'                => self::id_arg() + array(
					'delta'  => array(
						'type'     => 'integer',
						'required' => true,
						'minimum'  => -1000000,
						'maximum'  => 1000000,
					),
					'reason' => self::text_arg( 200 ),
				),
			)
		);
		register_rest_route(
			self::NS,
			'/inventory/log',
			array(
				'methods'             => 'GET',
				'callback'            => array( $this, 'log' ),
				'permission_callback' => self::can( 'edit_products' ),
				'args'                => self::list_args(
					array(
						'productId' => array(
							'type'    => 'integer',
							'minimum' => 0,
							'default' => 0,
						),
					)
				),
			)
		);
	}

	public function index( WP_REST_Request $request ): array|WP_Error {
		$after = self::decode_cursor( $request, 'inventory' );
		if ( is_wp_error( $after ) ) {
			return $after;
		}
		$per_page = (int) $request['perPage'];
		$ids      = Product_Query::stock( (string) $request['filter'], trim( $request['search'] ), $after[0] ?? 0, $per_page + 1 );
		return self::product_list( $ids, $per_page, 'inventory' );
	}

	public function adjust( WP_REST_Request $request ): array|WP_Error {
		global $wpdb;
		$delta = (int) $request['delta'];
		if ( 0 === $delta ) {
			return self::invalid( __( 'Enter a change other than zero.', 'counterdesk-for-woocommerce' ) );
		}
		$product = wc_get_product( (int) $request['id'] );
		if ( ! $product ) {
			return self::not_found();
		}
		if ( ! $product->managing_stock() ) {
			return self::invalid( __( 'Stock is not tracked for this product.', 'counterdesk-for-woocommerce' ) );
		}
		// A variation can share its parent's stock: change and log the record that holds it.
		$holder_id = (int) $product->get_stock_managed_by_id();
		$holder    = $holder_id === $product->get_id() ? $product : wc_get_product( $holder_id );
		if ( ! $holder ) {
			return self::not_found();
		}
		if ( ! current_user_can( 'edit_product', $holder_id ) ) {
			return self::forbidden();
		}
		if ( $delta < 0 && ! $holder->backorders_allowed() && $holder->get_stock_quantity() + $delta < 0 ) {
			return self::invalid( __( 'There is not enough stock to remove that many.', 'counterdesk-for-woocommerce' ) );
		}

		$after = wc_update_product_stock( $holder, abs( $delta ), $delta > 0 ? 'increase' : 'decrease' );
		if ( is_wp_error( $after ) || false === $after || null === $after ) {
			return self::failed();
		}

		$user  = wp_get_current_user();
		$entry = array(
			'product_id'       => $holder_id,
			'product_name'     => wp_strip_all_tags( $holder->get_name() ),
			'sku'              => mb_substr( (string) $holder->get_sku(), 0, 100 ),
			'delta'            => $delta,
			'quantity_after'   => (float) $after,
			'reason'           => (string) $request['reason'],
			'user_id'          => $user->ID,
			'user_name'        => mb_substr( (string) $user->display_name, 0, 250 ),
			'date_created_gmt' => gmdate( 'Y-m-d H:i:s' ),
		);
		$saved = $wpdb->insert( Schema::table(), $entry, array( '%d', '%s', '%s', '%d', '%f', '%s', '%d', '%s', '%s' ) ); // phpcs:ignore WordPress.DB
		if ( ! $saved ) {
			// The stock did change, so the request must not look failed: a retry would change it twice.
			wc_get_logger()->error( 'Stock changed but the log entry could not be saved.', array( 'source' => 'counterdesk' ) + array_diff_key( $entry, array( 'user_name' => 1 ) ) );
		}
		$entry['id'] = $saved ? $wpdb->insert_id : 0;

		return array(
			'product' => Serializer::product_row( wc_get_product( $product->get_id() ) ?: $product ),
			'entry'   => self::entry( (object) $entry ),
		);
	}

	public function log( WP_REST_Request $request ): array|WP_Error {
		global $wpdb;
		$after = self::decode_cursor( $request, 'stock-log' );
		if ( is_wp_error( $after ) ) {
			return $after;
		}
		$where = array( '1 = 1' );
		$args  = array();
		if ( $request['productId'] ) {
			$product = wc_get_product( (int) $request['productId'] );
			$ids     = array( (int) $request['productId'], $product ? (int) $product->get_stock_managed_by_id() : 0 );
			$where[] = 'product_id IN (%d, %d)';
			$args    = $ids;
		}
		if ( $after ) {
			$where[] = 'id < %d';
			$args[]  = $after[0];
		}
		$per_page = (int) $request['perPage'];
		$args[]   = $per_page + 1;
		$table    = Schema::table();
		$rows     = $wpdb->get_results( $wpdb->prepare( "SELECT * FROM {$table} WHERE " . implode( ' AND ', $where ) . ' ORDER BY id DESC LIMIT %d', $args ) ); // phpcs:ignore WordPress.DB
		$has_more = count( $rows ) > $per_page;
		$rows     = array_slice( $rows, 0, $per_page );
		$next     = $rows ? self::encode_cursor( 'stock-log', array( (int) end( $rows )->id ) ) : null;

		_prime_post_caches( array_map( 'intval', array_unique( wp_list_pluck( $rows, 'product_id' ) ) ), false, false );
		$visible = array_filter(
			$rows,
			// History of deleted products has no owner left to check.
			static fn( $row ): bool => get_post( (int) $row->product_id ) ? current_user_can( 'edit_product', (int) $row->product_id ) : current_user_can( 'edit_others_products' )
		);
		return self::list_response( array_map( array( self::class, 'entry' ), array_values( $visible ) ), $has_more, $next );
	}

	private static function entry( object $row ): array {
		return array(
			'id'            => (int) $row->id,
			'productId'     => (int) $row->product_id,
			'productName'   => (string) $row->product_name,
			'sku'           => (string) $row->sku,
			'delta'         => (int) $row->delta,
			'quantityAfter' => Serializer::number( $row->quantity_after ),
			'reason'        => (string) $row->reason,
			'userName'      => (string) $row->user_name,
			'dateCreated'   => Serializer::sql_date( $row->date_created_gmt ),
		);
	}
}
