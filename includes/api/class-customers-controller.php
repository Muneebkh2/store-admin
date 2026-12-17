<?php
/**
 * Customers, guests included, from WooCommerce's lookup tables.
 *
 * @package Counterdesk
 */

namespace Counterdesk\Api;

use Counterdesk\Data\Order_Query;
use Counterdesk\Data\Serializer;
use WP_Error;
use WP_REST_Request;

defined( 'ABSPATH' ) || exit;

final class Customers_Controller extends Controller {
	public function register_routes(): void {
		register_rest_route(
			self::NS,
			'/customers',
			array(
				'methods'             => 'GET',
				'callback'            => array( $this, 'index' ),
				'permission_callback' => self::can( 'list_users', 'manage_woocommerce' ),
				'args'                => self::list_args(
					array(
						'search'  => self::text_arg(),
						'segment' => self::choice_arg( array( 'all', 'new', 'returning', 'top' ), 'all' ),
					)
				),
			)
		);
		register_rest_route(
			self::NS,
			'/customers/(?P<id>\d+)',
			array(
				'methods'             => 'GET',
				'callback'            => array( $this, 'show' ),
				'permission_callback' => self::can( 'list_users', 'manage_woocommerce' ),
				'args'                => self::id_arg(),
			)
		);
	}

	/**
	 * SQL and arguments for order totals per customer: paid orders, net of refunds.
	 *
	 * @param int[] $ids Limit to these customers; empty for all.
	 */
	private static function totals( array $ids = array() ): array {
		global $wpdb;
		$stats    = $wpdb->prefix . 'wc_order_stats';
		$statuses = Order_Query::revenue_statuses() ?: array( '' );
		$only     = $ids ? ' AND s.customer_id IN (' . Order_Query::placeholders( $ids, '%d' ) . ')' : '';
		$sql      = "SELECT s.customer_id, COUNT(*) AS order_count, MIN( s.date_created_gmt ) AS first_order, MAX( s.date_created_gmt ) AS last_order,
				CAST( SUM( s.total_sales + COALESCE( ( SELECT SUM( r.total_sales ) FROM {$stats} r WHERE r.parent_id = s.order_id ), 0 ) ) AS DECIMAL(26,4) ) AS spent
			FROM {$stats} s WHERE s.parent_id = 0 AND s.status IN (" . Order_Query::placeholders( $statuses ) . "){$only} GROUP BY s.customer_id";
		return array( $sql, array_merge( $statuses, $ids ) );
	}

	public function index( WP_REST_Request $request ): array|WP_Error {
		global $wpdb;
		$segment = $request['segment'] ?: 'all';
		$top     = 'top' === $segment;
		$sort    = $top ? 'customers-top' : 'customers';
		$after   = self::decode_cursor( $request, $sort, $top ? 2 : 1 );
		if ( is_wp_error( $after ) ) {
			return $after;
		}

		$join  = '';
		$args  = array();
		$where = array( '1 = 1' );
		if ( 'all' !== $segment ) {
			list( $totals, $args ) = self::totals();
			$join                  = "JOIN ( {$totals} ) t ON t.customer_id = c.customer_id";
		}
		if ( 'new' === $segment ) {
			$where[] = 't.first_order >= %s';
			$args[]  = gmdate( 'Y-m-d H:i:s', time() - 30 * DAY_IN_SECONDS );
		} elseif ( 'returning' === $segment ) {
			$where[] = 't.order_count >= 2';
		}
		$search = trim( $request['search'] );
		if ( '' !== $search ) {
			$like    = '%' . $wpdb->esc_like( $search ) . '%';
			$where[] = "( CONCAT_WS( ' ', c.first_name, c.last_name ) LIKE %s OR c.email LIKE %s OR c.username LIKE %s )";
			array_push( $args, $like, $like, $like );
		}
		if ( $after && $top ) {
			$where[] = '( t.spent < CAST( %s AS DECIMAL(26,4) ) OR ( t.spent = CAST( %s AS DECIMAL(26,4) ) AND c.customer_id < %d ) )';
			array_push( $args, (string) $after[0], (string) $after[0], $after[1] );
		} elseif ( $after ) {
			$where[] = 'c.customer_id < %d';
			$args[]  = $after[0];
		}

		$per_page = (int) $request['perPage'];
		$args[]   = $per_page + 1;
		$rows     = $wpdb->get_results( // phpcs:ignore WordPress.DB
			$wpdb->prepare(
				'SELECT c.*' . ( $top ? ', t.spent' : '' ) . " FROM {$wpdb->prefix}wc_customer_lookup c {$join} WHERE " . implode( ' AND ', $where ) . ' ORDER BY ' . ( $top ? 't.spent DESC, ' : '' ) . 'c.customer_id DESC LIMIT %d', // phpcs:ignore WordPress.DB
				$args
			)
		);
		$has_more = count( $rows ) > $per_page;
		$rows     = array_slice( $rows, 0, $per_page );
		$last     = end( $rows );
		$next     = null;
		if ( $last ) {
			$next = self::encode_cursor( $sort, $top ? array( (string) $last->spent, (int) $last->customer_id ) : array( (int) $last->customer_id ) );
		}
		return self::list_response( self::rows( $rows ), $has_more, $next );
	}

	/** Adds order totals to lookup rows and shapes them as CustomerRow. */
	private static function rows( array $rows ): array {
		global $wpdb;
		if ( ! $rows ) {
			return array();
		}
		list( $sql, $args ) = self::totals( array_map( 'intval', wp_list_pluck( $rows, 'customer_id' ) ) );
		$totals             = $wpdb->get_results( $wpdb->prepare( $sql, $args ), OBJECT_K ); // phpcs:ignore WordPress.DB
		return array_map(
			static function ( $row ) use ( $totals ): array {
				$total = $totals[ $row->customer_id ] ?? null;
				$name  = trim( $row->first_name . ' ' . $row->last_name );
				return array(
					'id'         => (int) $row->customer_id,
					'userId'     => $row->user_id ? (int) $row->user_id : null,
					'name'       => $name ?: ( $row->username ?: __( 'Guest', 'counterdesk-for-woocommerce' ) ),
					'email'      => (string) $row->email,
					'city'       => (string) $row->city,
					'country'    => (string) $row->country,
					'orderCount' => (int) ( $total->order_count ?? 0 ),
					'totalSpent' => Serializer::money( $total->spent ?? 0 ),
					'lastOrder'  => Serializer::sql_date( $total->last_order ?? null ),
					'registered' => Serializer::sql_date( $row->date_registered ),
				);
			},
			$rows
		);
	}

	public function show( WP_REST_Request $request ): array|WP_Error {
		global $wpdb;
		$row = $wpdb->get_row( $wpdb->prepare( "SELECT * FROM {$wpdb->prefix}wc_customer_lookup WHERE customer_id = %d", (int) $request['id'] ) ); // phpcs:ignore WordPress.DB
		if ( ! $row ) {
			return self::not_found();
		}
		$customer = self::rows( array( $row ) )[0];
		$orders   = array();
		if ( current_user_can( 'edit_shop_orders' ) && ( $customer['userId'] || $customer['email'] ) ) {
			$found  = Order_Query::page( $customer['userId'] ? array( 'user_id' => $customer['userId'] ) : array( 'guest_email' => $customer['email'] ), array(), 10 );
			$orders = Order_Query::load( array_column( $found, 1 ) );
		}

		$source = null;
		if ( $customer['userId'] && get_userdata( $customer['userId'] ) ) {
			$source = new \WC_Customer( $customer['userId'] );
		}
		$billing  = $source ? $source->get_billing() : ( $orders ? $orders[0]->get_address( 'billing' ) : array() );
		$shipping = $source ? $source->get_shipping() : ( $orders ? $orders[0]->get_address( 'shipping' ) : array() );

		return $customer + array(
			'averageOrder' => Serializer::money( $customer['orderCount'] ? (float) $customer['totalSpent'] / $customer['orderCount'] : 0 ),
			'billing'      => array_filter( $billing ) ? Serializer::address( $billing ) : null,
			'shipping'     => array_filter( $shipping ) ? Serializer::address( $shipping ) : null,
			'recentOrders' => array_map( array( Serializer::class, 'order_row' ), $orders ),
			'classicUrl'   => $source && current_user_can( 'edit_user', $customer['userId'] ) ? admin_url( 'user-edit.php?user_id=' . $customer['userId'] ) : null,
		);
	}
}
