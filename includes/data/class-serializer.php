<?php
/**
 * Turns WooCommerce objects into the shapes in contracts/types.ts.
 *
 * @package Counterdesk
 */

namespace Counterdesk\Data;

use WC_Order;
use WC_Order_Item_Product;
use WC_Product;

defined( 'ABSPATH' ) || exit;

final class Serializer {
	/** Product types whose own price can be edited directly. */
	private const PRICE_EDITABLE_TYPES = array( 'simple', 'external', 'variation' );

	public static function money( mixed $value ): string {
		return (string) wc_format_decimal( is_numeric( $value ) ? $value : 0, wc_get_price_decimals() );
	}

	/** A stored price: '' stays '' and extra decimals are kept, so saving a row back never changes it. */
	public static function price( mixed $value ): string {
		if ( ! is_numeric( $value ) ) {
			return '';
		}
		$value    = (string) wc_format_decimal( $value );
		$decimals = strlen( (string) strrchr( $value, '.' ) ) - 1;
		return $decimals > wc_get_price_decimals() ? $value : self::money( $value );
	}

	public static function date( ?\DateTimeInterface $date ): ?string {
		return $date ? gmdate( 'Y-m-d\TH:i:s\Z', $date->getTimestamp() ) : null;
	}

	/** Converts a MySQL GMT datetime. */
	public static function sql_date( ?string $gmt ): ?string {
		if ( ! $gmt || str_starts_with( $gmt, '0000' ) ) {
			return null;
		}
		return str_replace( ' ', 'T', substr( $gmt, 0, 19 ) ) . 'Z';
	}

	public static function order_row( WC_Order $order ): array {
		$name = trim( $order->get_formatted_billing_full_name() );
		if ( '' === $name ) {
			$name = $order->get_billing_company() ?: __( 'Guest', 'counterdesk-for-woocommerce' );
		}
		return array(
			'id'                 => $order->get_id(),
			'number'             => (string) $order->get_order_number(),
			'status'             => $order->get_status(),
			'statusLabel'        => wc_get_order_status_name( $order->get_status() ),
			'type'               => $order->get_type(),
			'customerName'       => $name,
			'customerEmail'      => (string) $order->get_billing_email(),
			'customerId'         => (int) $order->get_customer_id(),
			'total'              => self::money( $order->get_total() ),
			'currency'           => $order->get_currency(),
			'itemCount'          => (int) $order->get_item_count(),
			'paymentMethodTitle' => (string) $order->get_payment_method_title(),
			'dateCreated'        => self::date( $order->get_date_created() ),
			'dateModified'       => self::date( $order->get_date_modified() ),
			'classicUrl'         => $order->get_edit_order_url(),
		);
	}

	public static function order_detail( WC_Order $order ): array {
		$lines = array();
		foreach ( $order->get_items() as $item ) {
			if ( ! $item instanceof WC_Order_Item_Product ) {
				continue;
			}
			$product = $item->get_product();
			$lines[] = array(
				'id'          => $item->get_id(),
				'productId'   => $item->get_product_id(),
				'variationId' => $item->get_variation_id(),
				'name'        => wp_strip_all_tags( $item->get_name() ),
				'sku'         => $product ? (string) $product->get_sku() : '',
				'quantity'    => self::number( $item->get_quantity() ),
				'refundedQuantity' => abs( self::number( $order->get_qty_refunded_for_item( $item->get_id() ) ) ),
				'subtotal'    => self::money( $item->get_subtotal() ),
				'total'       => self::money( $item->get_total() ),
				'imageUrl'    => $product ? self::image( $product ) : null,
			);
		}

		return array_merge(
			self::order_row( $order ),
			array(
				'billing'         => self::address( $order->get_address( 'billing' ) ),
				'shipping'        => self::address( $order->get_address( 'shipping' ) ),
				'lines'           => $lines,
				'shippingMethod'  => wp_strip_all_tags( $order->get_shipping_method() ),
				'customerMessage' => (string) $order->get_customer_note(),
				'subtotal'        => self::money( $order->get_subtotal() ),
				'discountTotal'   => self::money( $order->get_total_discount() ),
				'feeTotal'        => self::money( $order->get_total_fees() ),
				'shippingTotal'   => self::money( $order->get_shipping_total() ),
				'taxTotal'        => self::money( $order->get_total_tax() ),
				'refundedTotal'   => self::money( $order->get_total_refunded() ),
				'datePaid'        => self::date( $order->get_date_paid() ),
				'dateCompleted'   => self::date( $order->get_date_completed() ),
				'notes'           => array_map( array( self::class, 'order_note' ), wc_get_order_notes( array( 'order_id' => $order->get_id() ) ) ),
				'refund'          => Refunds::info( $order ),
				'refunds'         => Refunds::history( $order ),
			)
		);
	}

	/** Note content is plain text: the client must render it as text, never as HTML. */
	public static function order_note( object $note ): array {
		return array(
			'id'           => (int) $note->id,
			'content'      => trim( html_entity_decode( wp_strip_all_tags( (string) $note->content ), ENT_QUOTES | ENT_HTML5, 'UTF-8' ) ),
			'author'       => 'system' === $note->added_by ? __( 'System', 'counterdesk-for-woocommerce' ) : (string) $note->added_by,
			'dateCreated'  => self::date( $note->date_created ),
			'customerNote' => (bool) $note->customer_note,
		);
	}

	public static function product_row( WC_Product $product ): array {
		$is_variation = $product->is_type( 'variation' );
		$owner_id     = $is_variation ? $product->get_parent_id() : $product->get_id();
		$manages      = $product->managing_stock();
		$quantity     = $manages ? $product->get_stock_quantity() : null;
		$threshold    = (int) wc_get_low_stock_amount( $product );
		$terms        = get_the_terms( $owner_id, 'product_cat' );

		return array(
			'id'                => $product->get_id(),
			'parentId'          => $is_variation ? $owner_id : 0,
			'name'              => html_entity_decode( wp_strip_all_tags( $product->get_name() ), ENT_QUOTES | ENT_HTML5, 'UTF-8' ),
			'sku'               => (string) $product->get_sku(),
			'type'              => $product->get_type(),
			'status'            => $product->get_status(),
			'price'             => self::price( $product->get_price( 'edit' ) ),
			'regularPrice'      => self::price( $product->get_regular_price( 'edit' ) ),
			'salePrice'         => self::price( $product->get_sale_price( 'edit' ) ),
			'priceEditable'     => self::price_editable( $product ),
			'manageStock'       => $manages,
			'stockQuantity'     => null === $quantity ? null : self::number( $quantity ),
			'stockStatus'       => $product->get_stock_status(),
			'lowStockThreshold' => $threshold,
			'isLowStock'        => null !== $quantity && 'outofstock' !== $product->get_stock_status() && $quantity <= $threshold,
			'categories'        => is_array( $terms ) ? array_map( static fn( $term ) => html_entity_decode( $term->name, ENT_QUOTES | ENT_HTML5, 'UTF-8' ), array_values( $terms ) ) : array(),
			'imageUrl'          => self::image( $product ),
			'dateModified'      => self::date( $product->get_date_modified() ),
			'classicUrl'        => admin_url( 'post.php?post=' . $owner_id . '&action=edit' ),
		);
	}

	public static function price_editable( WC_Product $product ): bool {
		return in_array( $product->get_type(), self::PRICE_EDITABLE_TYPES, true );
	}

	public static function address( array $address ): array {
		$out = array();
		foreach (
			array(
				'firstName' => 'first_name',
				'lastName'  => 'last_name',
				'company'   => 'company',
				'address1'  => 'address_1',
				'address2'  => 'address_2',
				'city'      => 'city',
				'state'     => 'state',
				'postcode'  => 'postcode',
				'country'   => 'country',
			) as $key => $source
		) {
			$out[ $key ] = (string) ( $address[ $source ] ?? '' );
		}
		foreach ( array( 'email', 'phone' ) as $key ) {
			if ( isset( $address[ $key ] ) ) {
				$out[ $key ] = (string) $address[ $key ];
			}
		}
		return $out;
	}

	/** Whole numbers as int, otherwise float (some stores sell fractions). */
	public static function number( mixed $value ): int|float {
		$float = (float) $value;
		return floor( $float ) === $float ? (int) $float : $float;
	}

	private static function image( WC_Product $product ): ?string {
		$id = (int) $product->get_image_id();
		return $id ? ( wp_get_attachment_image_url( $id, 'woocommerce_gallery_thumbnail' ) ?: null ) : null;
	}
}
