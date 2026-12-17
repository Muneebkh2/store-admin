<?php
/**
 * Read-only product and stock queries with keyset paging (newest id first).
 *
 * @package Counterdesk
 */

namespace Counterdesk\Data;

use WC_Product;

defined( 'ABSPATH' ) || exit;

final class Product_Query {
	public const STATUSES = array( 'publish', 'draft', 'private', 'pending', 'future' );

	/** @return int[] */
	public static function products( array $filters, int $after, int $limit ): array {
		global $wpdb;
		$lookup   = $wpdb->prefix . 'wc_product_meta_lookup';
		$statuses = empty( $filters['status'] ) ? self::STATUSES : array( $filters['status'] );
		$where    = array( "p.post_type = 'product'", 'p.post_status IN (' . Order_Query::placeholders( $statuses ) . ')' );
		$args     = $statuses;

		if ( ! empty( $filters['stock_status'] ) ) {
			$where[] = 'l.stock_status = %s';
			$args[]  = $filters['stock_status'];
		}
		if ( ! empty( $filters['category'] ) ) {
			$children = get_term_children( (int) $filters['category'], 'product_cat' );
			$terms    = array_merge( array( (int) $filters['category'] ), is_array( $children ) ? array_map( 'intval', $children ) : array() );
			$where[]  = "p.ID IN ( SELECT tr.object_id FROM {$wpdb->term_relationships} tr JOIN {$wpdb->term_taxonomy} tt ON tt.term_taxonomy_id = tr.term_taxonomy_id WHERE tt.taxonomy = 'product_cat' AND tt.term_id IN (" . Order_Query::placeholders( $terms, '%d' ) . ') )';
			$args     = array_merge( $args, $terms );
		}
		if ( '' !== (string) ( $filters['search'] ?? '' ) ) {
			$like    = '%' . $wpdb->esc_like( $filters['search'] ) . '%';
			$where[] = "( p.post_title LIKE %s OR l.sku LIKE %s OR p.ID = %d
				OR p.ID IN ( SELECT v.post_parent FROM {$wpdb->posts} v JOIN {$lookup} vl ON vl.product_id = v.ID WHERE v.post_type = 'product_variation' AND vl.sku LIKE %s ) )";
			array_push( $args, $like, $like, ctype_digit( $filters['search'] ) ? (int) $filters['search'] : 0, $like );
		}
		return self::ids( "FROM {$wpdb->posts} p LEFT JOIN {$lookup} l ON l.product_id = p.ID", $where, $args, $after, $limit, 'p.ID DESC' );
	}

	/**
	 * Every record that holds its own stock: simple products, variations, and variable
	 * products whose variations share one stock pool.
	 *
	 * @return int[]
	 */
	public static function stock( string $filter, string $search, int $after, int $limit, bool $lowest_first = false ): array {
		global $wpdb;
		if ( 'yes' !== get_option( 'woocommerce_manage_stock' ) ) {
			return array();
		}
		$statuses = Order_Query::placeholders( self::STATUSES );
		$where    = array(
			"p.post_type IN ( 'product', 'product_variation' )",
			"p.post_status IN ({$statuses})",
			"( p.post_type = 'product' OR parent.post_status IN ({$statuses}) )",
			'l.stock_quantity IS NOT NULL',
		);
		$args     = array_merge( self::STATUSES, self::STATUSES );

		if ( 'out' === $filter ) {
			$where[] = "l.stock_status = 'outofstock'";
		} elseif ( 'low' === $filter ) {
			$amount  = "SELECT NULLIF( m.meta_value, '' ) FROM {$wpdb->postmeta} m WHERE m.meta_key = '_low_stock_amount' AND m.post_id =";
			$where[] = "l.stock_status <> 'outofstock' AND l.stock_quantity <= CAST( COALESCE( ( {$amount} p.ID LIMIT 1 ), ( {$amount} parent.ID LIMIT 1 ), %s ) AS SIGNED )";
			$args[]  = (string) (int) get_option( 'woocommerce_notify_low_stock_amount', 2 );
		}
		if ( '' !== $search ) {
			$like    = '%' . $wpdb->esc_like( $search ) . '%';
			$where[] = '( p.post_title LIKE %s OR parent.post_title LIKE %s OR l.sku LIKE %s OR p.ID = %d )';
			array_push( $args, $like, $like, $like, ctype_digit( $search ) ? (int) $search : 0 );
		}
		return self::ids(
			"FROM {$wpdb->posts} p JOIN {$wpdb->prefix}wc_product_meta_lookup l ON l.product_id = p.ID LEFT JOIN {$wpdb->posts} parent ON parent.ID = p.post_parent AND p.post_type = 'product_variation'",
			$where,
			$args,
			$after,
			$limit,
			$lowest_first ? 'l.stock_quantity ASC, p.ID DESC' : 'p.ID DESC'
		);
	}

	/**
	 * Loads products in sequence, without those the current user cannot edit.
	 *
	 * @param int[] $ids Product ids.
	 * @return WC_Product[]
	 */
	public static function load( array $ids ): array {
		if ( ! $ids ) {
			return array();
		}
		_prime_post_caches( $ids );
		$parents = array_filter( array_map( 'wp_get_post_parent_id', $ids ) );
		if ( $parents ) {
			_prime_post_caches( array_values( array_unique( $parents ) ) );
		}
		$products = array();
		foreach ( $ids as $id ) {
			$product = current_user_can( 'edit_product', $id ) ? wc_get_product( $id ) : null;
			if ( $product ) {
				$products[] = $product;
			}
		}
		return $products;
	}

	/** @return int[] */
	private static function ids( string $from, array $where, array $args, int $after, int $limit, string $order ): array {
		global $wpdb;
		if ( $after ) {
			$where[] = 'p.ID < %d';
			$args[]  = $after;
		}
		$args[] = $limit;
		$sql    = "SELECT p.ID {$from} WHERE " . implode( ' AND ', $where ) . " ORDER BY {$order} LIMIT %d";
		return array_map( 'intval', $wpdb->get_col( $wpdb->prepare( $sql, $args ) ) ); // phpcs:ignore WordPress.DB
	}
}
