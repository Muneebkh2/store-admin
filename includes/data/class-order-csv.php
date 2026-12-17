<?php
/**
 * CSV rows for the orders export.
 *
 * @package StoreAdmin
 */

namespace StoreAdmin\Data;

use WC_Order;

defined( 'ABSPATH' ) || exit;

final class Order_Csv {
	/** A spreadsheet runs a cell that starts like a formula, even after spaces. The apostrophe stops that. */
	private static function text( string $value ): string {
		$value = html_entity_decode( wp_strip_all_tags( $value ), ENT_QUOTES | ENT_HTML5, 'UTF-8' );
		return preg_match( '/^[\s\x{00A0}]*[=+\-@\x{FF1D}\x{FF0B}\x{FF0D}\x{FF20}]|^[\t\r\n]/u', $value ) ? "'" . $value : $value;
	}

	/** @param WC_Order[] $orders Orders. */
	public static function build( array $orders, bool $header, bool $customer_details ): string {
		$stream = fopen( 'php://temp', 'r+' ); // phpcs:ignore WordPress.WP.AlternativeFunctions
		$put    = static fn( array $row ) => fputcsv( $stream, $row, ',', '"', '', "\r\n" );
		if ( $header ) {
			$columns = array(
				__( 'Order number', 'store-admin' ),
				__( 'Date', 'store-admin' ),
				__( 'Status', 'store-admin' ),
				__( 'Items', 'store-admin' ),
				__( 'Subtotal', 'store-admin' ),
				__( 'Discount', 'store-admin' ),
				__( 'Fees', 'store-admin' ),
				__( 'Shipping', 'store-admin' ),
				__( 'Tax', 'store-admin' ),
				__( 'Total', 'store-admin' ),
				__( 'Refunded', 'store-admin' ),
				__( 'Currency', 'store-admin' ),
				__( 'Payment method', 'store-admin' ),
				__( 'Shipping method', 'store-admin' ),
			);
			if ( $customer_details ) {
				array_push(
					$columns,
					__( 'Customer', 'store-admin' ),
					__( 'Email', 'store-admin' ),
					__( 'Phone', 'store-admin' ),
					__( 'Billing address', 'store-admin' ),
					__( 'Shipping address', 'store-admin' )
				);
			}
			$put( $columns );
		}
		foreach ( $orders as $order ) {
			$date = $order->get_date_created();
			$row  = array(
				self::text( (string) $order->get_order_number() ),
				$date ? wp_date( 'Y-m-d H:i', $date->getTimestamp() ) : '',
				self::text( wc_get_order_status_name( $order->get_status() ) ),
				(int) $order->get_item_count(),
				Serializer::money( $order->get_subtotal() ),
				Serializer::money( $order->get_total_discount() ),
				Serializer::money( $order->get_total_fees() ),
				Serializer::money( $order->get_shipping_total() ),
				Serializer::money( $order->get_total_tax() ),
				Serializer::money( $order->get_total() ),
				Serializer::money( $order->get_total_refunded() ),
				self::text( $order->get_currency() ),
				self::text( (string) $order->get_payment_method_title() ),
				self::text( (string) $order->get_shipping_method() ),
			);
			if ( $customer_details ) {
				array_push(
					$row,
					self::text( trim( $order->get_formatted_billing_full_name() ) ),
					self::text( (string) $order->get_billing_email() ),
					self::text( (string) $order->get_billing_phone() ),
					self::text( str_replace( '<br/>', ', ', (string) $order->get_formatted_billing_address() ) ),
					self::text( str_replace( '<br/>', ', ', (string) $order->get_formatted_shipping_address() ) )
				);
			}
			$put( $row );
		}
		rewind( $stream );
		return (string) stream_get_contents( $stream );
	}
}
