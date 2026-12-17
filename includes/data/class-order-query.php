<?php
/**
 * Read-only order queries with keyset paging, for HPOS and for legacy post storage.
 *
 * @package Counterdesk
 */

namespace Counterdesk\Data;

use Automattic\WooCommerce\Utilities\OrderUtil;
use WC_Order;

defined( 'ABSPATH' ) || exit;

final class Order_Query {
	private const HIDDEN = array( 'wc-checkout-draft', 'checkout-draft', 'trash', 'auto-draft' );

	private static function hpos(): bool {
		return OrderUtil::custom_orders_table_usage_is_enabled();
	}

	/** Column names for the active storage. */
	private static function source(): array {
		global $wpdb;
		return self::hpos()
			? array(
				'table'  => $wpdb->prefix . 'wc_orders',
				'id'     => 'id',
				'date'   => 'date_created_gmt',
				'status' => 'status',
				'type'   => 'type',
				'parent' => 'parent_order_id',
			)
			: array(
				'table'  => $wpdb->posts,
				'id'     => 'ID',
				'date'   => 'post_date_gmt',
				'status' => 'post_status',
				'type'   => 'post_type',
				'parent' => 'post_parent',
			);
	}

	/** Statuses (with wc- prefix) that staff can see and set. */
	public static function statuses(): array {
		return array_values( array_diff( array_keys( wc_get_order_statuses() ), self::HIDDEN ) );
	}

	/** Statuses (with wc- prefix) that count as revenue. */
	public static function revenue_statuses(): array {
		return array_map( static fn( string $status ): string => 'wc-' . $status, array_values( wc_get_is_paid_statuses() ) );
	}

	public static function placeholders( array $values, string $type = '%s' ): string {
		return implode( ',', array_fill( 0, count( $values ), $type ) );
	}

	/**
	 * Newest first, by creation date then id.
	 *
	 * @param array $filters status (wc- prefixed), search, payment_method, from, to (GMT datetimes, to is exclusive), user_id, guest_email.
	 * @param array $after   Last row of the previous page: [ date or null, id ], or empty.
	 * @return array<int, array{0: ?string, 1: int}> Pairs of date and id.
	 */
	public static function page( array $filters, array $after, int $limit ): array {
		global $wpdb;
		$hpos     = self::hpos();
		$c        = self::source();
		$types    = array_values( array_diff( wc_get_order_types( 'view-orders' ), array( 'shop_order_refund' ) ) ) ?: array( 'shop_order' );
		$statuses = empty( $filters['status'] ) ? self::statuses() : array( $filters['status'] );
		$where    = array(
			"o.{$c['type']} IN (" . self::placeholders( $types ) . ')',
			"o.{$c['status']} IN (" . self::placeholders( $statuses ) . ')',
		);
		$args     = array_merge( $types, $statuses );

		if ( ! empty( $filters['from'] ) ) {
			$where[] = "o.{$c['date']} >= %s";
			$args[]  = $filters['from'];
		}
		if ( ! empty( $filters['to'] ) ) {
			$where[] = "o.{$c['date']} < %s";
			$args[]  = $filters['to'];
		}

		$equals = array();
		if ( ! empty( $filters['payment_method'] ) ) {
			$equals['payment_method'] = $filters['payment_method'];
		}
		if ( ! empty( $filters['user_id'] ) ) {
			$equals['customer_id'] = (int) $filters['user_id'];
		} elseif ( ! empty( $filters['guest_email'] ) ) {
			$equals['customer_id']   = 0;
			$equals['billing_email'] = $filters['guest_email'];
		}
		$meta_keys = array(
			'payment_method' => '_payment_method',
			'customer_id'    => '_customer_user',
			'billing_email'  => '_billing_email',
		);
		foreach ( $equals as $column => $value ) {
			if ( $hpos ) {
				$where[] = "o.{$column} = %s";
			} else {
				$where[] = "EXISTS (SELECT 1 FROM {$wpdb->postmeta} m WHERE m.post_id = o.ID AND m.meta_key = %s AND m.meta_value = %s)";
				$args[]  = $meta_keys[ $column ];
			}
			$args[] = (string) $value;
		}

		$search = trim( (string) ( $filters['search'] ?? '' ) );
		if ( '' !== $search ) {
			$term = ltrim( $search, '#' );
			if ( $hpos ) {
				$like    = '%' . $wpdb->esc_like( $term ) . '%';
				$where[] = "( o.id = %d OR o.billing_email LIKE %s
					OR o.id IN ( SELECT a.order_id FROM {$wpdb->prefix}wc_order_addresses a WHERE CONCAT_WS( ' ', a.first_name, a.last_name ) LIKE %s OR a.company LIKE %s )
					OR o.id IN ( SELECT n.order_id FROM {$wpdb->prefix}wc_orders_meta n WHERE n.meta_key = '_order_number' AND n.meta_value = %s ) )";
				array_push( $args, ctype_digit( $term ) ? (int) $term : 0, $like, $like, $like, $term );
			} else {
				$ids     = array_map( 'absint', wc_order_search( $term ) ) ?: array( 0 );
				$where[] = 'o.ID IN (' . self::placeholders( $ids, '%d' ) . ')';
				$args    = array_merge( $args, $ids );
			}
		}

		if ( $after ) {
			list( $date, $id ) = $after;
			if ( null === $date ) {
				$where[] = "o.{$c['date']} IS NULL AND o.{$c['id']} < %d";
				$args[]  = $id;
			} else {
				// NULL dates sort last in descending order.
				$where[] = "( o.{$c['date']} < %s OR ( o.{$c['date']} = %s AND o.{$c['id']} < %d ) OR o.{$c['date']} IS NULL )";
				array_push( $args, $date, $date, $id );
			}
		}

		$args[] = $limit;
		$rows   = $wpdb->get_results( // phpcs:ignore WordPress.DB
			$wpdb->prepare(
				"SELECT o.{$c['id']} AS id, o.{$c['date']} AS created FROM {$c['table']} o WHERE " . implode( ' AND ', $where ) . " ORDER BY o.{$c['date']} DESC, o.{$c['id']} DESC LIMIT %d", // phpcs:ignore WordPress.DB
				$args
			)
		);
		return array_map( static fn( $row ): array => array( $row->created, (int) $row->id ), $rows );
	}

	/**
	 * Loads orders in the given sequence, without those the current user cannot edit.
	 *
	 * @param int[] $ids Order ids.
	 * @return WC_Order[]
	 */
	public static function load( array $ids ): array {
		if ( ! $ids ) {
			return array();
		}
		$orders = array();
		$found  = wc_get_orders(
			array(
				'post__in' => $ids,
				'type'     => wc_get_order_types( 'view-orders' ),
				'status'   => self::statuses(),
				'limit'    => count( $ids ),
			)
		);
		foreach ( $found as $order ) {
			if ( $order instanceof WC_Order && current_user_can( 'edit_shop_order', $order->get_id() ) ) {
				$orders[ $order->get_id() ] = $order;
			}
		}
		return array_values( array_filter( array_map( static fn( int $id ) => $orders[ $id ] ?? null, $ids ) ) );
	}

	/**
	 * Paid sales per period, net of refunds, straight from order storage so new orders count at once.
	 *
	 * @param string[] $bounds Ascending GMT datetimes; period i runs from bounds[i] to bounds[i + 1].
	 * @return array<int, array{sales: string, orders: int}>
	 */
	public static function sales( array $bounds ): array {
		global $wpdb;
		$hpos     = self::hpos();
		$c        = self::source();
		$statuses = self::revenue_statuses();
		$periods  = count( $bounds ) - 1;
		$out      = array_fill(
			0,
			$periods,
			array(
				'sales'  => Serializer::money( 0 ),
				'orders' => 0,
			)
		);
		if ( ! $statuses ) {
			return $out;
		}

		$case = '';
		$args = array();
		for ( $i = $periods - 1; $i >= 0; $i-- ) {
			$case  .= ' WHEN o.' . $c['date'] . ' >= %s THEN ' . $i;
			$args[] = $bounds[ $i ];
		}
		$amount = $hpos
			? "o.total_amount + COALESCE( ( SELECT SUM( r.total_amount ) FROM {$c['table']} r WHERE r.parent_order_id = o.id AND r.type = 'shop_order_refund' ), 0 )"
			: "COALESCE( ( SELECT CAST( m.meta_value AS DECIMAL(26,8) ) FROM {$wpdb->postmeta} m WHERE m.post_id = o.ID AND m.meta_key = '_order_total' LIMIT 1 ), 0 )
				+ COALESCE( ( SELECT SUM( CAST( rm.meta_value AS DECIMAL(26,8) ) ) FROM {$wpdb->posts} r JOIN {$wpdb->postmeta} rm ON rm.post_id = r.ID AND rm.meta_key = '_order_total' WHERE r.post_parent = o.ID AND r.post_type = 'shop_order_refund' ), 0 )";
		$args   = array_merge( $args, $statuses, array( $bounds[0], $bounds[ $periods ] ) );

		$in = self::placeholders( $statuses );
		// phpcs:disable WordPress.DB, PluginCheck.Security.DirectDB -- Only table and column names, fixed SQL and %s placeholders are interpolated. Every value goes through prepare().
		$rows = $wpdb->get_results(
			$wpdb->prepare(
				"SELECT period, COUNT(*) AS orders, SUM( amount ) AS sales FROM (
					SELECT CASE {$case} END AS period, {$amount} AS amount FROM {$c['table']} o
					WHERE o.{$c['type']} = 'shop_order' AND o.{$c['status']} IN ({$in}) AND o.{$c['date']} >= %s AND o.{$c['date']} < %s
				) t GROUP BY period",
				$args
			)
		);
		// phpcs:enable
		foreach ( $rows as $row ) {
			$out[ (int) $row->period ] = array(
				'sales'  => Serializer::money( $row->sales ),
				'orders' => (int) $row->orders,
			);
		}
		return $out;
	}

	/** @return array<string, int> Counts keyed by status with the wc- prefix. */
	public static function counts( array $statuses ): array {
		global $wpdb;
		$c    = self::source();
		$rows = $wpdb->get_results( // phpcs:ignore WordPress.DB
			$wpdb->prepare(
				"SELECT o.{$c['status']} AS status, COUNT(*) AS total FROM {$c['table']} o WHERE o.{$c['type']} = 'shop_order' AND o.{$c['status']} IN (" . self::placeholders( $statuses ) . ") GROUP BY o.{$c['status']}", // phpcs:ignore WordPress.DB
				$statuses
			)
		);
		return array_map( 'intval', wp_list_pluck( $rows, 'total', 'status' ) ) + array_fill_keys( $statuses, 0 );
	}
}
