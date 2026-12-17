<?php
/**
 * Creating orders and changing their addresses and items, the way classic does it.
 *
 * @package Counterdesk
 */

namespace Counterdesk\Data;

use Automattic\WooCommerce\Caches\OrderCache;
use WC_Customer;
use WC_Order;
use WC_Order_Item;
use WC_Order_Item_Fee;
use WC_Order_Item_Product;
use WC_Order_Item_Shipping;
use WC_Product;
use WP_Error;

defined( 'ABSPATH' ) || exit;

final class Order_Editor {
	private const MAX_HITS = 10;
	/** Statuses in which WooCommerce holds stock for an order. */
	private const STOCK_STATUSES = array( 'on-hold', 'processing', 'completed' );
	/** Types that are not sold by themselves. */
	private const NOT_SOLD = array( 'variable', 'grouped', 'external' );
	private const FIELDS   = array(
		'firstName' => 'first_name',
		'lastName'  => 'last_name',
		'company'   => 'company',
		'address1'  => 'address_1',
		'address2'  => 'address_2',
		'city'      => 'city',
		'state'     => 'state',
		'postcode'  => 'postcode',
		'country'   => 'country',
		'email'     => 'email',
		'phone'     => 'phone',
	);

	private static function error( string $message, string $code = 'counterdesk_invalid', int $status = 400 ): WP_Error {
		return new WP_Error( $code, $message, array( 'status' => $status ) );
	}

	private static function plain( string $text ): string {
		return trim( html_entity_decode( wp_strip_all_tags( $text ), ENT_QUOTES | ENT_HTML5, 'UTF-8' ) );
	}

	private static function precise( float $value ): string {
		return (string) wc_format_decimal( $value, wc_get_rounding_precision() );
	}

	/* ---------- Safety ---------- */

	/** Runs the callback while nobody else edits or ships this order. */
	public static function locked( int $order_id, callable $callback ): mixed {
		global $wpdb;
		// Lock names are server-wide and at most 64 characters.
		$name = 'sa_order_' . md5( DB_NAME . $wpdb->prefix . $order_id );
		if ( '1' !== (string) $wpdb->get_var( $wpdb->prepare( 'SELECT GET_LOCK( %s, 5 )', $name ) ) ) { // phpcs:ignore WordPress.DB
			return self::error( __( 'This order is being changed somewhere else. Try again in a moment.', 'counterdesk-for-woocommerce' ), 'counterdesk_order_busy', 409 );
		}
		try {
			// The order may have been read before the lock was ours.
			self::forget( $order_id );
			return $callback();
		} finally {
			$wpdb->query( $wpdb->prepare( 'SELECT RELEASE_LOCK( %s )', $name ) ); // phpcs:ignore WordPress.DB
		}
	}

	/**
	 * Drops cached copies, so the next read comes from the database.
	 *
	 * @param int[] $item_ids    Order items to forget as well.
	 * @param int[] $product_ids Products to forget as well.
	 */
	private static function forget( int $order_id, array $item_ids = array(), array $product_ids = array() ): void {
		wp_cache_delete( 'order-items-' . $order_id, 'orders' );
		foreach ( $item_ids as $id ) {
			wp_cache_delete( 'item-' . $id, 'order-items' );
			wp_cache_delete( $id, 'order_item_meta' );
		}
		foreach ( array_filter( array_unique( $product_ids ) ) as $id ) {
			clean_post_cache( $id );
			wp_cache_delete( 'lookup_table', 'object_' . $id );
			\WC_Cache_Helper::invalidate_cache_group( 'product_' . $id );
			wc_delete_product_transients( $id );
		}
		if ( ! $order_id ) {
			return;
		}
		clean_post_cache( $order_id );
		$store = \WC_Data_Store::load( 'order' );
		if ( $store->has_callable( 'clear_cached_data' ) ) {
			$store->clear_cached_data( array( $order_id ) );
		}
		if ( class_exists( OrderCache::class ) ) {
			wc_get_container()->get( OrderCache::class )->remove( $order_id );
		}
	}

	/** All or nothing. The callback returns an error or throws to undo everything. */
	private static function transaction( callable $callback, callable $on_rollback ): mixed {
		wc_transaction_query( 'start' );
		try {
			$result = $callback();
		} catch ( \Throwable $e ) {
			wc_get_logger()->error( 'Order change undone: ' . $e->getMessage(), array( 'source' => 'counterdesk' ) );
			$result = self::error( __( 'The change could not be saved. Nothing was changed.', 'counterdesk-for-woocommerce' ), 'counterdesk_failed', 500 );
		}
		wc_transaction_query( is_wp_error( $result ) ? 'rollback' : 'commit' );
		if ( is_wp_error( $result ) ) {
			$on_rollback();
		}
		return $result;
	}

	/** WooCommerce logs save errors instead of throwing them. */
	private static function assert_saved( WC_Order $order ): void {
		$error = method_exists( $order, 'get_last_save_error' ) ? $order->get_last_save_error() : null;
		if ( $error ) {
			throw $error;
		}
	}

	/* ---------- Reading ---------- */

	private static function unit_price( WC_Order_Item_Product $item ): string {
		$quantity = (float) $item->get_quantity();
		return Serializer::money( $quantity > 0 ? (float) $item->get_subtotal() / $quantity : 0 );
	}

	public static function editor( WC_Order $order ): array {
		$detail = Serializer::order_detail( $order );
		$lines  = array();
		foreach ( $detail['lines'] as $line ) {
			$lines[] = array(
				'id'        => $line['id'],
				'name'      => self::plain( $line['name'] ),
				'sku'       => $line['sku'],
				'imageUrl'  => $line['imageUrl'],
				'quantity'  => $line['quantity'],
				'unitPrice' => self::unit_price( $order->get_item( $line['id'] ) ),
				'total'     => $line['total'],
			);
		}
		$extras = array();
		foreach ( $order->get_items( array( 'shipping', 'fee' ) ) as $id => $item ) {
			$extras[] = array(
				'id'    => (int) $id,
				'kind'  => $item->get_type(),
				'name'  => self::plain( $item->get_name() ),
				'total' => Serializer::money( $item->get_total() ),
			);
		}
		return array(
			'order'         => $detail,
			'itemsEditable' => (bool) $order->is_editable(),
			'lines'         => $lines,
			'extras'        => $extras,
		);
	}

	/* ---------- Addresses ---------- */

	/**
	 * Checks an address and turns it into WooCommerce's keys.
	 *
	 * @param array $input   In the contract's shape. Keys that are left out stay as they are.
	 * @param array $current What the order has now: values that did not change are always accepted.
	 */
	private static function address( array $input, string $kind, array $current = array() ): array|WP_Error {
		$out = array();
		foreach ( self::FIELDS as $key => $field ) {
			if ( isset( $input[ $key ] ) && ( 'email' !== $key || 'billing' === $kind ) ) {
				$out[ $field ] = sanitize_text_field( (string) $input[ $key ] );
			}
		}
		$country = strtoupper( $out['country'] ?? $current['country'] ?? '' );
		$state   = $out['state'] ?? $current['state'] ?? '';
		if ( isset( $out['country'] ) ) {
			$out['country'] = $country;
		}
		if ( $country !== ( $current['country'] ?? '' ) || $state !== ( $current['state'] ?? '' ) ) {
			if ( '' !== $country && ! isset( WC()->countries->get_countries()[ $country ] ) ) {
				return self::error( __( 'Choose a country from the list.', 'counterdesk-for-woocommerce' ) );
			}
			$states = '' === $country ? array() : (array) ( WC()->countries->get_states( $country ) ?: array() );
			if ( '' !== $state && $states && ! isset( $states[ $state ] ) ) {
				return self::error( __( 'Choose a state or county that belongs to the country.', 'counterdesk-for-woocommerce' ) );
			}
		}
		if ( '' !== ( $out['email'] ?? '' ) && $out['email'] !== ( $current['email'] ?? '' ) && ! is_email( $out['email'] ) ) {
			return self::error( __( 'The billing email address is not valid.', 'counterdesk-for-woocommerce' ) );
		}
		return $out;
	}

	private static function set_address( WC_Order $order, string $kind, array $props ): void {
		foreach ( $props as $field => $value ) {
			$order->{"set_{$kind}_{$field}"}( $value );
		}
	}

	/** @param array $input billing, shipping and customerMessage, each only when it should change. */
	public static function save_details( WC_Order $order, array $input ): true|WP_Error {
		$props = array();
		foreach ( array( 'billing', 'shipping' ) as $kind ) {
			if ( isset( $input[ $kind ] ) ) {
				$props[ $kind ] = self::address( $input[ $kind ], $kind, $order->get_address( $kind ) );
				if ( is_wp_error( $props[ $kind ] ) ) {
					return $props[ $kind ];
				}
			}
		}
		foreach ( $props as $kind => $address ) {
			self::set_address( $order, $kind, $address );
		}
		if ( isset( $input['customerMessage'] ) ) {
			$order->set_customer_note( sanitize_textarea_field( $input['customerMessage'] ) );
		}
		if ( ! $order->get_changes() ) {
			return true;
		}
		self::touch( $order, (int) $order->get_date_modified()?->getTimestamp() );
		$order->save();
		return method_exists( $order, 'get_last_save_error' ) && $order->get_last_save_error()
			? self::error( __( 'The change could not be saved.', 'counterdesk-for-woocommerce' ), 'counterdesk_failed', 500 )
			: true;
	}

	/** Dates have one-second precision: make sure that every edit gets a later one. */
	private static function touch( WC_Order $order, int $before ): void {
		$order->set_date_modified( max( time(), $before + 1 ) );
	}

	/* ---------- Items ---------- */

	private static function quantity_error( mixed $quantity ): ?WP_Error {
		if ( (float) $quantity <= 0 ) {
			return self::error( __( 'Quantities must be more than zero. Remove the line instead.', 'counterdesk-for-woocommerce' ) );
		}
		return (float) wc_stock_amount( $quantity ) === (float) $quantity ? null : self::error( __( 'This store sells whole numbers only.', 'counterdesk-for-woocommerce' ) );
	}

	/** Checks a line for a product that is not on the order yet. */
	private static function new_line( array $line ): array|WP_Error {
		$error = self::quantity_error( $line['quantity'] );
		if ( $error ) {
			return $error;
		}
		$product_id   = (int) ( $line['productId'] ?? 0 );
		$variation_id = (int) ( $line['variationId'] ?? 0 );
		$product      = wc_get_product( $variation_id ?: $product_id );
		if ( ! $product || in_array( $product->get_status(), array( 'trash', 'auto-draft' ), true )
			|| ! current_user_can( 'edit_product', $product->get_id() )
			|| $product->is_type( 'variation' ) !== ( $variation_id > 0 )
			|| ( $variation_id && $product->get_parent_id() !== $product_id ) ) {
			return self::error( __( 'One of the products was not found. Remove it and choose it again.', 'counterdesk-for-woocommerce' ) );
		}
		$name = self::plain( $product->get_name() );
		if ( $product->is_type( self::NOT_SOLD ) ) {
			/* translators: %s: product name. */
			return self::error( sprintf( __( '%s cannot be ordered by itself. Choose one of its variations or another product.', 'counterdesk-for-woocommerce' ), $name ) );
		}
		$price = $line['unitPrice'] ?? null;
		// The lookup shows a rounded price: keep the exact one when it was not changed.
		if ( null !== $price && '' !== $product->get_price() && (float) $price === (float) self::price( $product ) ) {
			$price = null;
		}
		if ( null === $price && '' === $product->get_price() ) {
			/* translators: %s: product name. */
			return self::error( sprintf( __( '%s has no price. Enter one.', 'counterdesk-for-woocommerce' ), $name ) );
		}
		return array(
			'product'  => $product,
			'name'     => $name,
			'quantity' => wc_stock_amount( $line['quantity'] ),
			'price'    => null === $price ? null : (float) $price,
		);
	}

	/** Price without tax. */
	private static function price( WC_Product $product ): string {
		return Serializer::money( wc_get_price_excluding_tax( $product ) );
	}

	private static function add_line( WC_Order $order, array $line ): WC_Order_Item_Product {
		$args = array( 'order' => $order );
		if ( null !== $line['price'] ) {
			$args['subtotal'] = self::precise( $line['price'] * $line['quantity'] );
			$args['total']    = $args['subtotal'];
		}
		$item = $order->get_item( $order->add_product( $line['product'], $line['quantity'], $args ) );
		if ( ! $item instanceof WC_Order_Item_Product ) {
			throw new \RuntimeException( 'A line was not added.' );
		}
		return $item;
	}

	private static function new_extra( array $extra ): array|WP_Error {
		$name = sanitize_text_field( $extra['name'] );
		if ( '' === $name ) {
			return self::error( __( 'Give every shipping cost and fee a name.', 'counterdesk-for-woocommerce' ) );
		}
		if ( (float) $extra['total'] < 0 ) {
			return self::error( __( 'Amounts cannot be negative.', 'counterdesk-for-woocommerce' ) );
		}
		return array(
			'kind'  => $extra['kind'],
			'name'  => $name,
			'total' => (string) wc_format_decimal( $extra['total'] ),
		);
	}

	private static function set_extra( WC_Order_Item $item, ?string $name, ?string $total ): void {
		if ( null !== $name ) {
			$item instanceof WC_Order_Item_Shipping ? $item->set_method_title( $name ) : $item->set_name( $name );
		}
		if ( null !== $total ) {
			$item->set_total( $total );
			if ( $item instanceof WC_Order_Item_Fee ) {
				$item->set_amount( $total );
			}
		}
	}

	private static function add_extra( WC_Order $order, array $extra ): void {
		$item = 'shipping' === $extra['kind'] ? new WC_Order_Item_Shipping() : new WC_Order_Item_Fee();
		self::set_extra( $item, $extra['name'], $extra['total'] );
		$order->add_item( $item );
	}

	/** Waits for other sales of these products, so stock is worked out from the latest quantities. */
	private static function lock_stock( array $product_ids ): void {
		global $wpdb;
		$ids = array_values( array_unique( array_filter( array_map( 'intval', $product_ids ) ) ) );
		if ( ! $ids ) {
			return;
		}
		// Always in the same order, so two orders with the same products cannot block each other.
		sort( $ids );
		$in = implode( ',', $ids );
		$wpdb->last_error = '';
		$wpdb->get_results( "SELECT meta_id FROM {$wpdb->postmeta} WHERE post_id IN ({$in}) AND meta_key = '_stock' ORDER BY post_id FOR UPDATE" ); // phpcs:ignore WordPress.DB
		if ( $wpdb->last_error ) {
			throw new \RuntimeException( 'Stock could not be locked.' );
		}
	}

	/**
	 * The tax of a changed item in proportion to its new amount, as it was charged: today's rates may differ,
	 * and another plugin may have set it. Null when there was nothing to scale from.
	 */
	private static function scaled_taxes( WC_Order_Item $item, string $total, ?string $subtotal = null ): ?array {
		$taxes = $item->get_taxes();
		$pairs = array( 'total' => array( (float) $item->get_total(), (float) $total ) );
		if ( null !== $subtotal ) {
			$pairs['subtotal'] = array( (float) $item->get_subtotal(), (float) $subtotal );
		}
		foreach ( $pairs as $key => list( $old, $new ) ) {
			if ( 0.0 === $old && 0.0 !== $new ) {
				return null;
			}
			$scale         = 0.0 === $old ? 0 : $new / $old;
			$taxes[ $key ] = array_map( static fn( $tax ) => self::precise( (float) $tax * $scale ), (array) ( $taxes[ $key ] ?? array() ) );
		}
		return $taxes;
	}

	/**
	 * Totals up the order.
	 *
	 * @param array $kept Taxes by item id that must stay. Items without one are taxed at today's rates.
	 */
	private static function recalculate( WC_Order $order, array $kept = array() ): void {
		$items = $order->get_items( array( 'line_item', 'shipping', 'fee' ) );
		if ( wc_tax_enabled() && array_diff_key( $items, $kept ) ) {
			$order->calculate_taxes();
			foreach ( array_intersect_key( $order->get_items( array( 'line_item', 'shipping', 'fee' ) ), $kept ) as $id => $item ) {
				$item->set_taxes( $kept[ $id ] );
				$item->save();
			}
		}
		$order->update_taxes();
		self::assert_saved( $order );
		$order->calculate_totals( false );
		self::assert_saved( $order );
	}

	/**
	 * What has to change on an item that stays, or an error.
	 *
	 * @return array{quantity?: int|float, subtotal?: string, total?: string, note?: string}|WP_Error Empty when nothing changes.
	 */
	private static function line_change( WC_Order $order, WC_Order_Item_Product $item, array $line ): array|WP_Error {
		$error = self::quantity_error( $line['quantity'] );
		if ( $error ) {
			return $error;
		}
		if ( ! isset( $line['unitPrice'] ) ) {
			return self::error( __( 'Every line needs a price.', 'counterdesk-for-woocommerce' ) );
		}
		$old      = (float) $item->get_quantity();
		$quantity = wc_stock_amount( $line['quantity'] );
		$shown    = self::unit_price( $item );
		// Compared as shown: 10.00 for 3 is sent back as 3.33 and must stay 10.00.
		$repriced = (float) $line['unitPrice'] !== (float) $shown;
		if ( ! $repriced && (float) $quantity === $old ) {
			return array();
		}
		if ( $quantity < abs( (float) $order->get_qty_refunded_for_item( $item->get_id() ) ) ) {
			/* translators: %s: product name. */
			return self::error( sprintf( __( 'More of %s was already refunded than that.', 'counterdesk-for-woocommerce' ), self::plain( $item->get_name() ) ) );
		}
		$subtotal = (float) $item->get_subtotal();
		$total    = (float) $item->get_total();
		$scale    = $old > 0 ? $quantity / $old : 1;
		$note     = array();
		if ( $repriced ) {
			$new_subtotal = (float) $line['unitPrice'] * $quantity;
			$new_total    = $subtotal > 0 ? $new_subtotal * $total / $subtotal : $new_subtotal;
			/* translators: 1: old price, 2: new price. */
			$note[] = sprintf( __( 'price %1$s to %2$s', 'counterdesk-for-woocommerce' ), $shown, Serializer::price( $line['unitPrice'] ) );
		} else {
			$new_subtotal = $subtotal * $scale;
			$new_total    = $total * $scale;
		}
		if ( (float) $quantity !== $old ) {
			/* translators: 1: old quantity, 2: new quantity. */
			array_unshift( $note, sprintf( __( 'quantity %1$s to %2$s', 'counterdesk-for-woocommerce' ), Serializer::number( $old ), Serializer::number( $quantity ) ) );
		}
		return array(
			'quantity' => $quantity,
			'subtotal' => self::precise( $new_subtotal ),
			'total'    => self::precise( $new_total ),
			'note'     => self::plain( $item->get_name() ) . ': ' . implode( ', ', $note ),
		);
	}

	/**
	 * Makes the order's items match the wanted state. Call inside locked().
	 *
	 * @param array $lines  OrderItemsSave lines.
	 * @param array $extras OrderItemsSave extras.
	 */
	public static function save_items( WC_Order $order, array $lines, array $extras ): true|WP_Error {
		if ( ! $order->is_editable() ) {
			return self::error( __( 'The items of this order can no longer be changed. Refund it instead, or create a new order.', 'counterdesk-for-woocommerce' ) );
		}
		if ( ! $lines && ! $extras ) {
			return self::error( __( 'An order needs at least one item.', 'counterdesk-for-woocommerce' ) );
		}

		// Everything is checked before anything is written.
		$items   = $order->get_items();
		$others  = $order->get_items( array( 'shipping', 'fee' ) );
		$kept    = array();
		$changed = array();
		$added   = array();
		$notes   = array();
		foreach ( $lines as $line ) {
			$id = (int) ( $line['id'] ?? 0 );
			if ( ! $id ) {
				$new = self::new_line( $line );
				if ( is_wp_error( $new ) ) {
					return $new;
				}
				$added[] = $new;
				continue;
			}
			if ( isset( $kept[ $id ] ) || ! ( $items[ $id ] ?? null ) instanceof WC_Order_Item_Product ) {
				return self::error( __( 'One of the lines is not on this order, or is listed twice. Reload the order and try again.', 'counterdesk-for-woocommerce' ) );
			}
			$kept[ $id ] = true;
			$change      = self::line_change( $order, $items[ $id ], $line );
			if ( is_wp_error( $change ) ) {
				return $change;
			}
			if ( $change ) {
				$changed[ $id ] = $change;
				$notes[]        = $change['note'];
			}
		}
		$new_extras     = array();
		$changed_extras = array();
		foreach ( $extras as $extra ) {
			$id = (int) ( $extra['id'] ?? 0 );
			if ( ! $id ) {
				$new = self::new_extra( $extra );
				if ( is_wp_error( $new ) ) {
					return $new;
				}
				$new_extras[] = $new;
				continue;
			}
			$item = $others[ $id ] ?? null;
			if ( isset( $kept[ $id ] ) || ! $item || $item->get_type() !== $extra['kind'] ) {
				return self::error( __( 'One of the shipping costs or fees is not on this order, or is listed twice. Reload the order and try again.', 'counterdesk-for-woocommerce' ) );
			}
			$kept[ $id ] = true;
			$old_name    = self::plain( $item->get_name() );
			$old_total   = Serializer::money( $item->get_total() );
			$name        = $extra['name'] === $old_name ? null : $extra['name'];
			$total       = (float) $extra['total'] === (float) $old_total ? null : $extra['total'];
			if ( null === $name && null === $total ) {
				continue;
			}
			// A discount from another plugin is a negative fee: it may stay, but not be typed in.
			$valid = self::new_extra(
				array(
					'kind'  => $extra['kind'],
					'name'  => $name ?? ( $old_name ?: $extra['kind'] ),
					'total' => $total ?? '0',
				)
			);
			if ( is_wp_error( $valid ) ) {
				return $valid;
			}
			if ( null !== $total && (float) $total < (float) $order->get_total_refunded_for_item( $id, $item->get_type() ) ) {
				/* translators: %s: name of a fee or shipping cost. */
				return self::error( sprintf( __( 'More of %s was already refunded than that.', 'counterdesk-for-woocommerce' ), $old_name ) );
			}
			$changed_extras[ $id ] = array( null === $name ? null : $valid['name'], null === $total ? null : $valid['total'] );
			$notes[]               = null === $total
				/* translators: 1: old name, 2: new name. */
				? sprintf( __( '%1$s renamed to %2$s', 'counterdesk-for-woocommerce' ), $old_name, $valid['name'] )
				: ( $name ? $valid['name'] : $old_name ) . ': ' . $old_total . ' → ' . Serializer::price( $total );
		}
		$removed = array_diff_key( $items + $others, $kept );
		foreach ( $removed as $id => $item ) {
			if ( $order->get_qty_refunded_for_item( $id, $item->get_type() ) || (float) $order->get_total_refunded_for_item( $id, $item->get_type() ) ) {
				/* translators: %s: item name. */
				return self::error( sprintf( __( '%s was partly refunded, so it has to stay on the order.', 'counterdesk-for-woocommerce' ), self::plain( $item->get_name() ) ) );
			}
			/* translators: %s: item name. */
			$notes[] = sprintf( __( 'removed %s', 'counterdesk-for-woocommerce' ), self::plain( $item->get_name() ) );
		}
		foreach ( $added as $line ) {
			/* translators: 1: product name, 2: quantity. */
			$notes[] = sprintf( __( 'added %1$s × %2$s', 'counterdesk-for-woocommerce' ), $line['name'], Serializer::number( $line['quantity'] ) );
		}
		foreach ( $new_extras as $extra ) {
			/* translators: 1: name, 2: amount. */
			$notes[] = sprintf( __( 'added %1$s (%2$s)', 'counterdesk-for-woocommerce' ), $extra['name'], Serializer::price( $extra['total'] ) );
		}
		if ( ! $notes ) {
			return true;
		}

		// Only loaded on admin screens, not for REST requests.
		if ( ! function_exists( 'wc_maybe_adjust_line_item_product_stock' ) ) {
			require_once WC_ABSPATH . 'includes/admin/wc-admin-functions.php';
		}
		$order_id = $order->get_id();
		$before   = (int) $order->get_date_modified()?->getTimestamp();
		$products = array();
		foreach ( $items as $item ) {
			if ( $item instanceof WC_Order_Item_Product ) {
				array_push( $products, $item->get_product_id(), $item->get_variation_id() );
			}
		}
		foreach ( $added as $line ) {
			array_push( $products, $line['product']->get_id(), $line['product']->get_parent_id() );
		}
		$item_ids = array_keys( $items + $others );

		return self::transaction(
			static function () use ( $order, $order_id, $before, $item_ids, $products, $items, $others, $changed, $added, $changed_extras, $new_extras, $removed, $notes ): true|WP_Error {
				self::lock_stock( $products );
				self::forget( 0, array(), $products );
				$taxes = array_map( static fn( $item ) => $item->get_taxes(), array_diff_key( $items + $others, $removed ) );
				$holds_stock = in_array( $order->get_status(), self::STOCK_STATUSES, true );
				$stock       = array();
				$adjust      = static function ( WC_Order_Item_Product $item, int $quantity = -1 ) use ( &$stock ): void {
					$result = wc_maybe_adjust_line_item_product_stock( $item, $quantity );
					if ( is_wp_error( $result ) ) {
						throw new \RuntimeException( $result->get_error_message() ); // phpcs:ignore WordPress.Security.EscapeOutput
					}
					if ( $result ) {
						$stock[] = self::plain( $item->get_name() ) . ' ' . Serializer::number( $result['from'] ) . ' → ' . Serializer::number( $result['to'] );
					}
				};

				foreach ( $removed as $id => $item ) {
					// Gives back what this line had taken, whatever the status.
					if ( $item instanceof WC_Order_Item_Product ) {
						$adjust( $item, 0 );
					}
					$order->remove_item( $id );
				}
				foreach ( $changed as $id => $change ) {
					$item         = $items[ $id ];
					$taxes[ $id ] = self::scaled_taxes( $item, $change['total'], $change['subtotal'] );
					if ( null !== $taxes[ $id ] ) {
						$item->set_taxes( $taxes[ $id ] );
					}
					$item->set_quantity( $change['quantity'] );
					$item->set_subtotal( $change['subtotal'] );
					$item->set_total( $change['total'] );
					$item->save();
				}
				// Classic corrects every line that stays, also one that a plugin had left behind.
				foreach ( $holds_stock ? array_diff_key( $items, $removed ) : array() as $item ) {
					if ( $item instanceof WC_Order_Item_Product ) {
						$adjust( $item );
					}
				}
				foreach ( $added as $line ) {
					$item = self::add_line( $order, $line );
					if ( $holds_stock ) {
						$adjust( $item );
					}
				}
				foreach ( $changed_extras as $id => list( $name, $total ) ) {
					if ( null !== $total ) {
						$taxes[ $id ] = self::scaled_taxes( $others[ $id ], $total );
						if ( null !== $taxes[ $id ] ) {
							$others[ $id ]->set_taxes( $taxes[ $id ] );
						}
					}
					self::set_extra( $others[ $id ], $name, $total );
					$others[ $id ]->save();
				}
				foreach ( $new_extras as $extra ) {
					self::add_extra( $order, $extra );
				}
				$order->save();
				self::assert_saved( $order );

				// Like classic, total up from a fresh copy.
				self::forget( $order_id, $item_ids );
				$fresh = wc_get_order( $order_id );
				self::recalculate( $fresh, array_filter( $taxes, 'is_array' ) );
				if ( (float) $fresh->get_total() < (float) $fresh->get_total_refunded() ) {
					return self::error( __( 'More than that was already refunded on this order.', 'counterdesk-for-woocommerce' ) );
				}
				self::touch( $fresh, $before );
				$fresh->save();
				self::assert_saved( $fresh );

				/* translators: %s: list of changes. */
				$note = sprintf( __( 'Items changed. %s.', 'counterdesk-for-woocommerce' ), implode( '; ', $notes ) );
				if ( $stock ) {
					/* translators: %s: list of products with old and new stock. */
					$note .= ' ' . sprintf( __( 'Stock: %s.', 'counterdesk-for-woocommerce' ), implode( ', ', $stock ) );
				}
				$fresh->add_order_note( esc_html( $note ), 0, true );
				return true;
			},
			static fn() => self::forget( $order_id, $item_ids, $products )
		);
	}

	/* ---------- New orders ---------- */

	/** @param array $input OrderCreate. */
	public static function create( array $input ): WC_Order|WP_Error {
		$customer_id = (int) $input['customerId'];
		if ( $customer_id && ( ! self::can_see_customers() || ! get_userdata( $customer_id ) ) ) {
			return self::error( __( 'That customer was not found.', 'counterdesk-for-woocommerce' ) );
		}
		$addresses = array();
		foreach ( array( 'billing', 'shipping' ) as $kind ) {
			$addresses[ $kind ] = self::address( $input[ $kind ], $kind );
			if ( is_wp_error( $addresses[ $kind ] ) ) {
				return $addresses[ $kind ];
			}
		}
		if ( ! $input['lines'] ) {
			return self::error( __( 'An order needs at least one item.', 'counterdesk-for-woocommerce' ) );
		}
		$lines  = array_map( array( self::class, 'new_line' ), $input['lines'] );
		$extras = array_map( array( self::class, 'new_extra' ), $input['extras'] );
		foreach ( array_merge( $lines, $extras ) as $checked ) {
			if ( is_wp_error( $checked ) ) {
				return $checked;
			}
		}

		$order_id = 0;
		$order    = self::transaction(
			static function () use ( $input, $customer_id, $addresses, $lines, $extras, &$order_id ): WC_Order|WP_Error {
				$order = wc_create_order(
					array(
						'status'        => 'pending',
						'customer_id'   => $customer_id,
						'customer_note' => sanitize_textarea_field( $input['customerMessage'] ),
						'created_via'   => 'counterdesk',
					)
				);
				if ( is_wp_error( $order ) ) {
					throw new \RuntimeException( $order->get_error_message() ); // phpcs:ignore WordPress.Security.EscapeOutput
				}
				self::assert_saved( $order );
				$order_id = $order->get_id();
				// WooCommerce fills these in from the current visitor, who is staff here.
				$order->set_customer_ip_address( '' );
				$order->set_customer_user_agent( '' );
				foreach ( $addresses as $kind => $props ) {
					self::set_address( $order, $kind, $props );
				}
				foreach ( $lines as $line ) {
					self::add_line( $order, $line );
				}
				foreach ( $extras as $extra ) {
					self::add_extra( $order, $extra );
				}
				$order->save();
				self::assert_saved( $order );
				self::recalculate( $order );
				$order->add_order_note( esc_html__( 'Order created in Counterdesk.', 'counterdesk-for-woocommerce' ), 0, true );
				return $order;
			},
			static function () use ( &$order_id ): void {
				self::forget( $order_id );
			}
		);
		if ( is_wp_error( $order ) ) {
			return $order;
		}
		// Last, so that stock and emails see a complete order.
		if ( 'pending' !== $input['status'] && ! $order->update_status( $input['status'], '', true ) ) {
			/* translators: %s: order number. */
			return self::error( sprintf( __( 'Order %s was created, but its status could not be set. It is still pending.', 'counterdesk-for-woocommerce' ), $order->get_order_number() ), 'counterdesk_failed', 500 );
		}
		return wc_get_order( $order->get_id() ) ?: $order;
	}

	/* ---------- Lookups ---------- */

	public static function can_see_customers(): bool {
		return current_user_can( 'list_users' ) || current_user_can( 'manage_woocommerce' ); // phpcs:ignore WordPress.WP.Capabilities
	}

	public static function find_products( string $query ): array {
		global $wpdb;
		$words = array_slice( preg_split( '/\s+/', trim( $query ), -1, PREG_SPLIT_NO_EMPTY ), 0, 8 );
		if ( ! $words ) {
			return array();
		}
		$exact = trim( $query );
		$id    = ctype_digit( $exact ) ? (int) $exact : 0;
		$match = array();
		foreach ( $words as $word ) {
			$like    = '%' . $wpdb->esc_like( $word ) . '%';
			$match[] = $wpdb->prepare( '( p.post_title LIKE %s OR parent.post_title LIKE %s OR l.sku LIKE %s OR pl.sku LIKE %s )', $like, $like, $like, $like );
		}
		$match = implode( ' AND ', $match );
		$types = "'" . implode( "','", self::NOT_SOLD ) . "'";
		// phpcs:disable WordPress.DB
		$ids = $wpdb->get_col(
			$wpdb->prepare(
				"SELECT p.ID FROM {$wpdb->posts} p
				LEFT JOIN {$wpdb->wc_product_meta_lookup} l ON l.product_id = p.ID
				LEFT JOIN {$wpdb->posts} parent ON p.post_type = 'product_variation' AND parent.ID = p.post_parent
				LEFT JOIN {$wpdb->wc_product_meta_lookup} pl ON pl.product_id = parent.ID
				WHERE p.post_type IN ( 'product', 'product_variation' ) AND p.post_status IN ( 'publish', 'private' )
				AND ( p.post_type = 'product' OR parent.post_status IN ( 'publish', 'private' ) )
				AND ( ( {$match} ) OR p.ID = %d OR parent.ID = %d )
				AND NOT EXISTS ( SELECT 1 FROM {$wpdb->term_relationships} r
					JOIN {$wpdb->term_taxonomy} tt ON tt.term_taxonomy_id = r.term_taxonomy_id AND tt.taxonomy = 'product_type'
					JOIN {$wpdb->terms} t ON t.term_id = tt.term_id
					WHERE r.object_id = p.ID AND t.slug IN ( {$types} ) )
				ORDER BY ( p.ID = %d OR l.sku = %s ) DESC, ( p.post_title LIKE %s ) DESC, p.post_title, p.ID
				LIMIT 50",
				$id,
				$id,
				$id,
				$exact,
				$wpdb->esc_like( $exact ) . '%'
			)
		);
		// phpcs:enable
		$hits = array();
		foreach ( $ids as $product_id ) {
			$product = current_user_can( 'edit_product', (int) $product_id ) ? wc_get_product( (int) $product_id ) : null;
			if ( ! $product || $product->is_type( self::NOT_SOLD ) ) {
				continue;
			}
			$row          = Serializer::product_row( $product );
			$is_variation = $product->is_type( 'variation' );
			$name         = $row['name'];
			if ( $is_variation ) {
				// Attributes that the name does not have yet.
				$choice = self::plain( wc_get_formatted_variation( $product, true, true, true ) );
				$name  .= '' === $choice ? '' : ' – ' . $choice;
			}
			$hits[] = array(
				'productId'     => $is_variation ? $product->get_parent_id() : $product->get_id(),
				'variationId'   => $is_variation ? $product->get_id() : 0,
				'name'          => $name,
				'sku'           => $row['sku'],
				'price'         => '' === $product->get_price() ? '' : self::price( $product ),
				'stockQuantity' => $row['stockQuantity'],
				'stockStatus'   => $row['stockStatus'],
				'imageUrl'      => $row['imageUrl'],
			);
			if ( count( $hits ) === self::MAX_HITS ) {
				break;
			}
		}
		return $hits;
	}

	public static function find_customers( string $query ): array {
		$words = preg_split( '/\s+/', trim( $query ), -1, PREG_SPLIT_NO_EMPTY );
		if ( ! $words ) {
			return array();
		}
		$store = \WC_Data_Store::load( 'customer' );
		if ( 1 === count( $words ) ) {
			$ids = $store->search_customers( $words[0], self::MAX_HITS );
			if ( ctype_digit( $words[0] ) && get_userdata( (int) $words[0] ) ) {
				array_unshift( $ids, (int) $words[0] );
			}
		} else {
			// WooCommerce looks for the text in one field at a time, so match "first last" word by word.
			$ids = array_intersect( ...array_map( static fn( string $word ): array => $store->search_customers( $word, 500 ), array_slice( $words, 0, 4 ) ) );
		}
		$hits = array();
		foreach ( array_slice( array_unique( array_map( 'intval', $ids ) ), 0, self::MAX_HITS ) as $id ) {
			$customer = new WC_Customer( $id );
			$hits[]   = array(
				'userId'   => $id,
				'name'     => trim( $customer->get_first_name() . ' ' . $customer->get_last_name() ) ?: $customer->get_display_name(),
				'email'    => $customer->get_email(),
				'billing'  => Serializer::address( $customer->get_billing() ),
				'shipping' => Serializer::address( $customer->get_shipping() ),
			);
		}
		return $hits;
	}

	public static function countries(): array {
		$out = array();
		foreach ( WC()->countries->get_countries() as $code => $name ) {
			$states = array();
			foreach ( (array) ( WC()->countries->get_states( $code ) ?: array() ) as $state => $label ) {
				$states[] = array(
					'code' => (string) $state,
					'name' => self::plain( $label ),
				);
			}
			$out[] = array(
				'code'   => (string) $code,
				'name'   => self::plain( $name ),
				'states' => $states,
			);
		}
		return $out;
	}
}
