<?php
/**
 * Global search across orders, products and customers.
 *
 * @package Counterdesk
 */

namespace Counterdesk\Search;

use Automattic\WooCommerce\Utilities\OrderUtil;
use WC_Order;
use WP_Error;
use WP_REST_Request;
use WP_REST_Response;
use WP_REST_Server;

defined( 'ABSPATH' ) || exit;

// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.PreparedSQLPlaceholders

final class Search_Controller {
	private const LIMIT = 5;

	/** Rows read per group, so that records the user may not edit do not empty the group. */
	private const FETCH = 25;

	private const MAX_LENGTH = 100;

	private const HIDDEN_ORDER_STATUSES = array( 'trash', 'auto-draft', 'draft', 'checkout-draft', 'wc-checkout-draft' );

	public function register_routes(): void {
		register_rest_route(
			'counterdesk/v1',
			'/search',
			array(
				'methods'             => WP_REST_Server::READABLE,
				'callback'            => array( $this, 'search' ),
				'permission_callback' => array( $this, 'can_search' ),
				'args'                => array(
					'q' => array(
						'type'              => 'string',
						'default'           => '',
						'sanitize_callback' => 'sanitize_text_field',
					),
				),
			)
		);
	}

	public function can_search(): bool|WP_Error {
		if ( current_user_can( 'edit_shop_orders' ) || current_user_can( 'edit_products' ) || self::can_see_customers() ) {
			return true;
		}
		return new WP_Error(
			'counterdesk_forbidden',
			__( 'You are not allowed to search this store.', 'counterdesk-for-woocommerce' ),
			array( 'status' => rest_authorization_required_code() )
		);
	}

	public function search( WP_REST_Request $request ): WP_REST_Response|WP_Error {
		$term = mb_substr( trim( (string) $request['q'] ), 0, self::MAX_LENGTH );
		if ( mb_strlen( $term ) < 2 ) {
			return new WP_Error(
				'counterdesk_invalid',
				__( 'Type at least 2 characters to search.', 'counterdesk-for-woocommerce' ),
				array( 'status' => 400 )
			);
		}

		$hits = array();
		if ( current_user_can( 'edit_shop_orders' ) ) {
			$hits = $this->orders( $term );
		}
		if ( current_user_can( 'edit_products' ) ) {
			$hits = array_merge( $hits, $this->products( $term ) );
		}
		if ( self::can_see_customers() ) {
			$hits = array_merge( $hits, $this->customers( $term ) );
		}
		return new WP_REST_Response( array( 'hits' => $hits ) );
	}

	private static function can_see_customers(): bool {
		return current_user_can( 'list_users' ) || current_user_can( 'manage_woocommerce' );
	}

	/* ---------- Orders ---------- */

	private function orders( string $term ): array {
		$types = array_values( array_diff( wc_get_order_types( 'view-orders' ), array( 'shop_order_refund' ) ) );
		if ( ! $types ) {
			return array();
		}

		$hits = array();
		foreach ( array( 'order_ids_by_number', 'order_ids_by_billing' ) as $source ) {
			foreach ( $this->$source( $term, $types ) as $id ) {
				if ( isset( $hits[ $id ] ) || ! current_user_can( 'edit_shop_order', $id ) ) {
					continue;
				}
				$order = wc_get_order( $id );
				if (
					! $order instanceof WC_Order
					|| ! in_array( $order->get_type(), $types, true )
					|| in_array( $order->get_status(), self::HIDDEN_ORDER_STATUSES, true )
				) {
					continue;
				}
				$hits[ $id ] = $this->order_hit( $order );
				if ( count( $hits ) >= self::LIMIT ) {
					break 2;
				}
			}
		}
		return array_values( $hits );
	}

	/** @return int[] */
	private function order_ids_by_number( string $term, array $types ): array {
		global $wpdb;

		$number = ltrim( $term, '# ' );
		if ( '' === $number ) {
			return array();
		}

		// Numbering plugins keep their number in this meta key. It wins over an order whose id happens to be the same.
		if ( OrderUtil::custom_orders_table_usage_is_enabled() ) {
			$ids = $wpdb->get_col( $wpdb->prepare( "SELECT order_id FROM {$wpdb->prefix}wc_orders_meta WHERE meta_key = '_order_number' AND meta_value = %s ORDER BY order_id DESC LIMIT %d", $number, self::LIMIT ) );
		} else {
			$ids = $wpdb->get_col( $wpdb->prepare( "SELECT post_id FROM {$wpdb->postmeta} WHERE meta_key = '_order_number' AND meta_value = %s ORDER BY post_id DESC LIMIT %d", $number, self::LIMIT ) );
		}

		// 18 digits always fit in a 64-bit integer.
		if ( ctype_digit( $number ) && strlen( $number ) <= 18 ) {
			$ids[] = $number;
		}
		return array_map( 'intval', $ids );
	}

	/** @return int[] Newest first. */
	private function order_ids_by_billing( string $term, array $types ): array {
		global $wpdb;

		if ( ! OrderUtil::custom_orders_table_usage_is_enabled() ) {
			$found = array_filter( array_map( 'intval', wc_order_search( $term ) ) );
			if ( ! $found ) {
				return array();
			}
			return array_map(
				'intval',
				wc_get_orders(
					array(
						'type'     => $types,
						'status'   => array_values( array_diff( array_keys( wc_get_order_statuses() ), self::HIDDEN_ORDER_STATUSES ) ),
						'post__in' => $found,
						'limit'    => self::FETCH,
						'orderby'  => 'date',
						'order'    => 'DESC',
						'return'   => 'ids',
					)
				)
			);
		}

		$like     = '%' . $wpdb->esc_like( $term ) . '%';
		$type_in  = implode( ',', array_fill( 0, count( $types ), '%s' ) );
		$state_in = implode( ',', array_fill( 0, count( self::HIDDEN_ORDER_STATUSES ), '%s' ) );
		$ids      = $wpdb->get_col(
			$wpdb->prepare(
				"SELECT o.id
				FROM {$wpdb->prefix}wc_orders o
				LEFT JOIN {$wpdb->prefix}wc_order_addresses a ON a.order_id = o.id AND a.address_type = 'billing'
				WHERE o.type IN ($type_in)
					AND o.status NOT IN ($state_in)
					AND ( CONCAT_WS( ' ', a.first_name, a.last_name ) LIKE %s OR o.billing_email LIKE %s )
				ORDER BY o.date_created_gmt DESC, o.id DESC
				LIMIT %d",
				array_merge( $types, self::HIDDEN_ORDER_STATUSES, array( $like, $like, self::FETCH ) )
			)
		);
		return array_map( 'intval', $ids );
	}

	private function order_hit( WC_Order $order ): array {
		$name   = trim( $order->get_formatted_billing_full_name() );
		$native = 'shop_order' === $order->get_type();
		$total  = wc_price( (float) $order->get_total(), array( 'currency' => $order->get_currency() ) );
		return array(
			'kind'     => 'order',
			'id'       => $order->get_id(),
			'title'    => self::text( '#' . $order->get_order_number() . ' ' . ( '' !== $name ? $name : __( 'Guest', 'counterdesk-for-woocommerce' ) ) ),
			'subtitle' => self::join(
				array( wc_get_order_status_name( $order->get_status() ), $total, $order->get_billing_email() )
			),
			'path'     => $native ? '/orders/' . $order->get_id() : null,
			// The app has no screen for custom order types.
			'url'      => $native ? null : $order->get_edit_order_url(),
		);
	}

	/* ---------- Products ---------- */

	private function products( string $term ): array {
		global $wpdb;

		// Every word must be in the title, in any order. A variation is found by its SKU and shown as its parent.
		$words = array_slice( preg_split( '/\s+/u', $term, -1, PREG_SPLIT_NO_EMPTY ) ?: array( $term ), 0, 8 );
		$title = implode( ' AND ', array_fill( 0, count( $words ), 'p.post_title LIKE %s' ) );
		$args  = array_map( static fn( string $word ): string => '%' . $wpdb->esc_like( $word ) . '%', $words );
		$like  = $wpdb->esc_like( $term ) . '%';
		$rows  = $wpdb->get_results(
			$wpdb->prepare(
				"SELECT owner.ID AS id, owner.post_title AS title, owner.post_status AS status, l.sku AS sku
				FROM {$wpdb->posts} p
				INNER JOIN {$wpdb->posts} owner ON owner.ID = IF( p.post_type = 'product_variation', p.post_parent, p.ID )
				LEFT JOIN {$wpdb->prefix}wc_product_meta_lookup l ON l.product_id = p.ID
				WHERE p.post_type IN ( 'product', 'product_variation' )
					AND p.post_status NOT IN ( 'trash', 'auto-draft' )
					AND owner.post_type = 'product'
					AND owner.post_status NOT IN ( 'trash', 'auto-draft' )
					AND ( ( p.post_type = 'product' AND $title ) OR l.sku LIKE %s )
				ORDER BY ( COALESCE( l.sku, '' ) = %s ) DESC, ( p.post_title LIKE %s ) DESC, p.post_title ASC, p.ID ASC
				LIMIT %d",
				array_merge( $args, array( '%' . $like, $term, $like, self::FETCH ) )
			)
		);

		$hits = array();
		foreach ( $rows as $row ) {
			$id = (int) $row->id;
			if ( isset( $hits[ $id ] ) || ! current_user_can( 'edit_product', $id ) ) {
				continue;
			}
			$state       = 'publish' === $row->status ? null : get_post_status_object( $row->status );
			$hits[ $id ] = array(
				'kind'     => 'product',
				'id'       => $id,
				'title'    => self::text( $row->title ) ?: sprintf( /* translators: %d: product id */ __( 'Product %d', 'counterdesk-for-woocommerce' ), $id ),
				'subtitle' => self::join(
					array(
						$row->sku ? sprintf( /* translators: %s: SKU */ __( 'SKU %s', 'counterdesk-for-woocommerce' ), $row->sku ) : '',
						$state ? $state->label : '',
					)
				),
				'path'     => '/products/' . $id,
				'url'      => null,
			);
			if ( count( $hits ) >= self::LIMIT ) {
				break;
			}
		}
		return array_values( $hits );
	}

	/* ---------- Customers ---------- */

	private function customers( string $term ): array {
		global $wpdb;

		$like = '%' . $wpdb->esc_like( $term ) . '%';
		$rows = $wpdb->get_results(
			$wpdb->prepare(
				"SELECT customer_id, user_id, first_name, last_name, email
				FROM {$wpdb->prefix}wc_customer_lookup
				WHERE CONCAT_WS( ' ', first_name, last_name ) LIKE %s OR email LIKE %s
				ORDER BY ( email = %s ) DESC, date_last_active DESC, customer_id DESC
				LIMIT %d",
				$like,
				$like,
				$term,
				self::LIMIT
			)
		);

		$hits = array();
		foreach ( $rows as $row ) {
			$name   = self::text( $row->first_name . ' ' . $row->last_name );
			$email  = self::text( (string) $row->email );
			$hits[] = array(
				'kind'     => 'customer',
				'id'       => (int) $row->customer_id,
				'title'    => $name ?: ( $email ?: __( 'Guest', 'counterdesk-for-woocommerce' ) ),
				'subtitle' => self::join( array( $name ? $email : '', $row->user_id ? '' : __( 'Guest', 'counterdesk-for-woocommerce' ) ) ),
				'path'     => '/customers/' . (int) $row->customer_id,
				'url'      => null,
			);
		}
		return $hits;
	}

	/* ---------- Text ---------- */

	/** Plain text: React escapes it, so entities must be decoded here. */
	private static function text( string $value ): string {
		return trim( html_entity_decode( wp_strip_all_tags( $value ), ENT_QUOTES | ENT_HTML5, 'UTF-8' ) );
	}

	private static function join( array $parts ): string {
		return implode( ' · ', array_filter( array_map( array( self::class, 'text' ), $parts ), 'strlen' ) );
	}
}
