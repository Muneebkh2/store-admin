<?php
/**
 * What can be refunded on an order, what it costs, and making the refund.
 *
 * @package Counterdesk
 */

namespace Counterdesk\Data;

use WC_Order;
use WC_Order_Refund;
use WP_Error;

defined( 'ABSPATH' ) || exit;

final class Refunds {
	private const KINDS = array(
		'line_item' => 'line',
		'shipping'  => 'shipping',
		'fee'       => 'fee',
	);

	private static function round( float $value ): float {
		return round( $value, wc_get_price_decimals() );
	}

	/** Only money the store received can go back. */
	private static function was_paid( WC_Order $order ): bool {
		return $order->get_date_paid() || in_array( $order->get_status(), wc_get_is_paid_statuses(), true );
	}

	/**
	 * Items with something left to refund, keyed by order item id.
	 *
	 * @return array<int, array{kind: string, name: string, ordered: float, quantity: float, total: float, taxes: array<int, float>}>
	 */
	private static function items( WC_Order $order ): array {
		$out = array();
		foreach ( $order->get_items( array_keys( self::KINDS ) ) as $id => $item ) {
			$type     = $item->get_type();
			$is_line  = 'line_item' === $type;
			$ordered  = $is_line ? (float) $item->get_quantity() : 1.0;
			$quantity = $is_line ? $ordered - abs( (float) $order->get_qty_refunded_for_item( $id, $type ) ) : 1.0;
			$total    = self::round( (float) $item->get_total() - (float) $order->get_total_refunded_for_item( $id, $type ) );
			$taxes    = array();
			foreach ( (array) ( $item->get_taxes()['total'] ?? array() ) as $rate => $tax ) {
				if ( is_numeric( $tax ) ) {
					$taxes[ (int) $rate ] = self::round( (float) $tax - (float) $order->get_tax_refunded_for_item( $id, (int) $rate, $type ) );
				}
			}
			// Negative fees are discounts; they are not money to give back.
			if ( $ordered <= 0 || $quantity <= 0 || $total < 0 || ( ! $is_line && $total + array_sum( $taxes ) <= 0 ) ) {
				continue;
			}
			$out[ (int) $id ] = array(
				'kind'     => self::KINDS[ $type ],
				'name'     => html_entity_decode( wp_strip_all_tags( $item->get_name() ), ENT_QUOTES | ENT_HTML5, 'UTF-8' ),
				'ordered'  => $ordered,
				'quantity' => $quantity,
				'total'    => $total,
				'taxes'    => $taxes,
			);
		}
		return $out;
	}

	private static function gateway( WC_Order $order ): ?string {
		$gateway = wc_get_payment_gateway_by_order( $order );
		return $gateway && $gateway->can_refund_order( $order )
			? wp_strip_all_tags( $gateway->get_method_title() ?: $gateway->get_title() )
			: null;
	}

	public static function info( WC_Order $order ): array {
		$remaining = (float) $order->get_remaining_refund_amount();
		$allowed   = $remaining > 0 && self::was_paid( $order );
		$items     = array();
		foreach ( $allowed ? self::items( $order ) : array() as $id => $item ) {
			$items[] = array(
				'id'       => $id,
				'kind'     => $item['kind'],
				'name'     => $item['name'],
				'quantity' => $item['quantity'] + 0,
				'total'    => Serializer::money( $item['total'] + array_sum( $item['taxes'] ) ),
			);
		}
		return array(
			'allowed'   => $allowed,
			'remaining' => Serializer::money( max( 0, $remaining ) ),
			'gateway'   => $allowed ? self::gateway( $order ) : null,
			'items'     => $items,
		);
	}

	public static function history( WC_Order $order ): array {
		return array_map(
			static function ( WC_Order_Refund $refund ): array {
				$user = $refund->get_refunded_by() ? get_userdata( $refund->get_refunded_by() ) : null;
				return array(
					'id'          => $refund->get_id(),
					'amount'      => Serializer::money( $refund->get_amount() ),
					'reason'      => html_entity_decode( wp_strip_all_tags( (string) $refund->get_reason() ), ENT_QUOTES | ENT_HTML5, 'UTF-8' ),
					'author'      => $user ? $user->display_name : '',
					'dateCreated' => Serializer::date( $refund->get_date_created() ),
					'viaGateway'  => (bool) $refund->get_refunded_payment(),
				);
			},
			array_values( $order->get_refunds() )
		);
	}

	/**
	 * Prices a selection.
	 *
	 * @param array<int, float> $selection Quantity by order item id.
	 * @return array{amount: string, line_items: array}|WP_Error Line items are in the form wc_create_refund() takes.
	 */
	public static function quote( WC_Order $order, array $selection ): array|WP_Error {
		$items      = self::items( $order );
		$remaining  = (float) $order->get_remaining_refund_amount();
		$line_items = array();
		$amount     = 0.0;
		$everything = count( $selection ) === count( $items );
		foreach ( $selection as $id => $quantity ) {
			$item = $items[ $id ] ?? null;
			if ( ! $item || $quantity <= 0 || $quantity > $item['quantity'] || ( 'line' !== $item['kind'] && 1.0 !== (float) $quantity ) ) {
				return self::error( __( 'Part of this selection was already refunded, or is not on this order. Reload the order and try again.', 'counterdesk-for-woocommerce' ) );
			}
			if ( 'line' === $item['kind'] && (float) wc_stock_amount( $quantity ) !== (float) $quantity ) {
				return self::error( __( 'Products on this store are refunded in whole numbers.', 'counterdesk-for-woocommerce' ) );
			}
			$all        = $quantity >= $item['quantity'];
			$everything = $everything && $all;
			$part       = static fn( float $left, float $full ): float => $all ? $left : min( $left, self::round( $full * $quantity / $item['ordered'] ) );
			$source     = $order->get_item( $id );
			$full_taxes = (array) ( $source->get_taxes()['total'] ?? array() );
			$total      = $part( $item['total'], (float) $source->get_total() );
			$taxes      = array();
			foreach ( $item['taxes'] as $rate => $left ) {
				$taxes[ $rate ] = $part( $left, (float) ( $full_taxes[ $rate ] ?? 0 ) );
			}
			$line_items[ $id ] = array(
				'qty'          => 'line' === $item['kind'] ? $quantity + 0 : 0,
				'refund_total' => $total,
				'refund_tax'   => $taxes,
			);
			$amount           += $total + array_sum( $taxes );
		}
		$amount = self::round( $amount );
		// Per-item rounding can drift by a cent or so from the order total. Refunding everything means all of it.
		$drift = count( $line_items ) / ( 10 ** wc_get_price_decimals() );
		if ( $everything && abs( $amount - $remaining ) <= $drift + 0.000001 ) {
			$amount = $remaining;
		}
		if ( $amount > $remaining ) {
			return self::error( __( 'These items come to more than is left to refund. Use a custom amount instead.', 'counterdesk-for-woocommerce' ) );
		}
		return array(
			'amount'     => Serializer::money( $amount ),
			'line_items' => $line_items,
		);
	}

	private static function error( string $message, string $code = 'counterdesk_invalid', int $status = 400 ): WP_Error {
		return new WP_Error( $code, $message, array( 'status' => $status ) );
	}

	/** Creates the refund. Call inside Order_Editor::locked(), after checking for conflicts. */
	public static function create( WC_Order $order, string $amount, array $line_items, string $reason, bool $restock, bool $via_gateway ): true|WP_Error {
		if ( $via_gateway && null === self::gateway( $order ) ) {
			return self::error( __( 'The payment provider cannot refund this order. Record the refund and pay the customer back yourself.', 'counterdesk-for-woocommerce' ) );
		}
		$refund = wc_create_refund(
			array(
				'order_id'       => $order->get_id(),
				'amount'         => $amount,
				'reason'         => $reason,
				'line_items'     => $line_items,
				'refund_payment' => $via_gateway,
				'restock_items'  => $restock && $line_items,
			)
		);
		if ( is_wp_error( $refund ) ) {
			$message = wp_strip_all_tags( $refund->get_error_message() );
			return self::error(
				$via_gateway
					/* translators: %s: message from the payment provider. */
					? sprintf( __( 'The refund was not recorded: %s Check with the payment provider before you try again.', 'counterdesk-for-woocommerce' ), rtrim( $message, '. ' ) . '.' )
					: $message,
				'counterdesk_refund_failed',
				422
			);
		}
		return true;
	}
}
